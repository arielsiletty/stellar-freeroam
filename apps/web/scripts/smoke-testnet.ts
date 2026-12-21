/**
 * Opt-in live Stellar testnet smoke test (manual or scheduled only; never
 * imported by tests or CI).
 *
 * Run from the repository root:
 *   STELLAR_LIVE_SMOKE=1 node apps/web/scripts/smoke-testnet.ts
 *   STELLAR_LIVE_SMOKE=1 node apps/web/scripts/smoke-testnet.ts --live
 *
 * Node 22.24+ strips the TypeScript types natively, so no build step or
 * `vite-node` is needed. The file has alias-free imports at the top level; it
 * loads `src/stellar/liveService.ts` through Vite's programmatic SSR loader
 * (`createServer` + `ssrLoadModule`), which resolves the `@core`/`@stellar`
 * path aliases from `apps/web/vite.config.ts` and uses the real testnet
 * endpoints and lazily loaded `@stellar/stellar-sdk`.
 *
 * Without `STELLAR_LIVE_SMOKE=1` or `--live`, the script only prints usage and
 * exits 0 without creating a Vite server or touching the network.
 *
 * Optional environment variables:
 *   STELLAR_LIVE_SMOKE=1              opt in to real testnet calls
 *   STELLAR_SMOKE_DESTINATION=G...    funded testnet account for the payment
 *   STELLAR_SMOKE_PAYMENT_XLM=0.1     payment amount in XLM
 *
 * Payment destination note: classic Stellar payments require the destination
 * account to already exist (a payment to a brand-new keypair fails with
 * `op_no_destination`), so the default check is a 0.1 XLM self-payment. Set
 * STELLAR_SMOKE_DESTINATION to pay another funded account instead.
 *
 * Contract manifest note: deploy/invoke are skipped with a clear message while
 * `apps/web/public/contracts/templates.json` is absent (WP04). When present,
 * each template entry may provide `id`, `wasmHash`, either `wasmBase64` or a
 * `wasmFile`/`wasmPath` relative to the manifest directory, optional
 * `initArgs`/`schema`, `functions`, and an optional `invoke` hint
 * (`{ fn, args }`). Missing arg metadata falls back to typed schema defaults
 * (address => smoke wallet, number => 0/step=>1, string => safe sample, bool =>
 * false) and known function-name fallbacks.
 *
 * Exit codes: 0 when all performed checks pass; 1 when any check fails
 * (failed/unknown/timeout transaction, account still unfunded after Friendbot,
 * malformed manifest, etc.).
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';

// ---- Minimal structural view of the loaded modules -------------------------

type TxState =
  | 'idle'
  | 'preparing'
  | 'signing'
  | 'submitted'
  | 'waiting'
  | 'success'
  | 'failed'
  | 'timeout'
  | 'unknown';

type SorobanValue =
  | { readonly type: 'number'; readonly value: string }
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'address'; readonly value: string }
  | { readonly type: 'bool'; readonly value: boolean };

type SorobanValueType = SorobanValue['type'];

interface AccountSnapshot {
  readonly address: string;
  readonly funded: boolean;
  readonly balanceXlm: string;
  readonly sequence: string | null;
}

interface TxHandle {
  readonly hash: string | null;
  readonly state: TxState;
  onState(listener: (state: TxState) => void): () => void;
  readonly result: Promise<TxState>;
}

interface LedgerSnapshot {
  readonly sequence: number;
  readonly closedAt: string;
}

interface NetworkStatus {
  readonly reachable: boolean;
  readonly latencyMs: number | null;
}

interface PreviewResult {
  readonly feeStroops: string | null;
  readonly ok: boolean;
  readonly errorKey?: string;
}

interface DeployedContract {
  readonly contractId: string;
  readonly templateId: string;
  readonly wasmHash: string;
  readonly deployedAt: string;
}

interface SmokeService {
  readonly networkPassphrase: string;
  createWallet(): string;
  getAddress(): string;
  getAccount(): Promise<AccountSnapshot>;
  ensureAccount(): Promise<boolean>;
  fundWithFriendbot(): Promise<TxHandle>;
  getBalance(): Promise<string>;
  sendPayment(to: string, amountXlm: string): Promise<TxHandle>;
  getLedger(): Promise<LedgerSnapshot>;
  deployTemplate(
    templateId: string,
    wasmHash: string,
    wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle>;
  getDeployedContracts(): readonly DeployedContract[];
  invoke(contractId: string, fn: string, args: readonly SorobanValue[]): Promise<TxHandle>;
  preview(
    kind: 'payment' | 'deploy' | 'invoke',
    target: string,
    args: readonly SorobanValue[],
  ): Promise<PreviewResult>;
  networkStatus(): Promise<NetworkStatus>;
  dispose(): void;
}

interface LiveServiceModule {
  readonly createLiveStellarService: () => Promise<SmokeService>;
}

interface TxBusEvent {
  readonly type: 'tx';
  readonly detail?: { readonly hash?: string; readonly errorKey?: string };
}

interface EventsModule {
  readonly bus: {
    on(type: 'tx', listener: (event: TxBusEvent) => void): () => void;
  };
}

const txErrorKeys = new Map<string, string>();

// ---- Paths and constants ----------------------------------------------------

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(SCRIPT_DIR, '..');
const CONTRACTS_DIR = resolve(WEB_ROOT, 'public', 'contracts');
const MANIFEST_PATH = resolve(CONTRACTS_DIR, 'templates.json');

const DEFAULT_PAYMENT_XLM = '0.1';
const FUNDING_POLL_ATTEMPTS = 5;
const FUNDING_POLL_DELAY_MS = 2_000;
const WASM_HASH_PATTERN = /^[0-9a-f]{64}$/;
const BALANCE_PATTERN = /^\d+(?:\.\d+)?$/;

// ---- Reporting --------------------------------------------------------------

interface Summary {
  passed: number;
  failed: number;
  skipped: number;
}

function newSummary(): Summary {
  return { passed: 0, failed: 0, skipped: 0 };
}

function logPass(summary: Summary, label: string, detail: string): void {
  summary.passed += 1;
  console.info(`[PASS] ${label}: ${detail}`);
}

function logFail(summary: Summary, label: string, detail: string): void {
  summary.failed += 1;
  console.info(`[FAIL] ${label}: ${detail}`);
}

function logSkip(summary: Summary, label: string, detail: string): void {
  summary.skipped += 1;
  console.info(`[SKIP] ${label}: ${detail}`);
}

function logInfo(message: string): void {
  console.info(`[INFO] ${message}`);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    const json = JSON.stringify(error);
    return json ?? String(error);
  } catch {
    return String(error);
  }
}

async function attemptStep<T>(
  label: string,
  summary: Summary,
  work: () => Promise<T>,
): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    logFail(summary, label, describeError(error));
    return null;
  }
}

// ---- Transaction helpers ----------------------------------------------------

interface TxOutcome {
  readonly terminal: TxState;
  readonly hash: string | null;
  readonly states: readonly TxState[];
  readonly errorKey?: string;
}

async function awaitTx(handle: TxHandle): Promise<TxOutcome> {
  const states: TxState[] = [handle.state];
  const unsubscribe = handle.onState((state) => {
    if (states[states.length - 1] !== state) states.push(state);
  });
  try {
    const terminal = await handle.result;
    if (states[states.length - 1] !== terminal) states.push(terminal);
    const errorKey = handle.hash === null ? undefined : txErrorKeys.get(handle.hash);
    return {
      terminal,
      hash: handle.hash,
      states,
      ...(errorKey !== undefined ? { errorKey } : {}),
    };
  } finally {
    unsubscribe();
  }
}

function formatOutcome(outcome: TxOutcome): string {
  const errorKey = outcome.errorKey === undefined ? '' : ` errorKey=${outcome.errorKey}`;
  return `state=${outcome.terminal} hash=${outcome.hash ?? 'n/a'} states=${outcome.states.join('->')}${errorKey}`;
}

// ---- Manifest types and parsing --------------------------------------------

interface ManifestFunction {
  readonly name: string;
  readonly args: readonly SorobanValue[] | null;
}

interface InvokeHint {
  readonly fn: string;
  readonly args: readonly SorobanValue[];
}

interface ManifestTemplate {
  readonly id: string;
  readonly wasmHash: string;
  readonly wasmBase64: string;
  readonly initArgs: readonly SorobanValue[];
  readonly functions: readonly ManifestFunction[];
  readonly invokeHint: InvokeHint | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSorobanValueType(value: unknown): value is SorobanValueType {
  return value === 'number' || value === 'string' || value === 'address' || value === 'bool';
}

function isFileNotFound(error: unknown): boolean {
  return isRecord(error) && error['code'] === 'ENOENT';
}

function readString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

function parseTypedValue(type: SorobanValueType, raw: unknown, context: string): SorobanValue {
  switch (type) {
    case 'number':
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        return { type, value: String(raw) };
      }
      if (typeof raw === 'bigint') return { type, value: raw.toString() };
      if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
        return { type, value: raw.trim() };
      }
      throw new Error(`${context}: expected an integer number value`);
    case 'string':
      if (typeof raw === 'string') return { type, value: raw };
      throw new Error(`${context}: expected a string value`);
    case 'address':
      if (typeof raw === 'string' && raw.trim().length > 0) {
        return { type, value: raw.trim() };
      }
      throw new Error(`${context}: expected an address string`);
    case 'bool':
      if (typeof raw === 'boolean') return { type, value: raw };
      if (raw === 'true') return { type, value: true };
      if (raw === 'false') return { type, value: false };
      throw new Error(`${context}: expected a boolean value`);
  }
}

function defaultValue(type: SorobanValueType, name: string, walletAddress: string): SorobanValue {
  switch (type) {
    case 'address':
      return { type, value: walletAddress };
    case 'bool':
      return { type, value: false };
    case 'number':
      return { type, value: /step/i.test(name) ? '1' : '0' };
    case 'string':
      if (/message/i.test(name)) return { type, value: 'hello from smoke' };
      if (/question/i.test(name)) return { type, value: 'Smoke question?' };
      if (/option.*b|second/i.test(name)) return { type, value: 'Option B' };
      if (/option/i.test(name)) return { type, value: 'Option A' };
      if (/door/i.test(name)) return { type, value: 'smoke-door' };
      return { type, value: 'smoke' };
  }
}

function parseConfiguredArg(item: unknown, walletAddress: string, context: string): SorobanValue {
  if (isRecord(item)) {
    const rawType = item['type'];
    if (!isSorobanValueType(rawType)) {
      throw new Error(`${context}: object argument is missing a valid "type"`);
    }
    if ('value' in item) return parseTypedValue(rawType, item['value'], context);
    if ('default' in item) return parseTypedValue(rawType, item['default'], context);
    if ('example' in item) return parseTypedValue(rawType, item['example'], context);
    const fieldName = typeof item['name'] === 'string' ? item['name'] : '';
    return defaultValue(rawType, fieldName, walletAddress);
  }
  if (typeof item === 'string') return { type: 'string', value: item };
  if (typeof item === 'number' && Number.isFinite(item)) {
    return { type: 'number', value: String(item) };
  }
  if (typeof item === 'boolean') return { type: 'bool', value: item };
  throw new Error(`${context}: unsupported argument value`);
}

function parseArgList(
  raw: unknown,
  walletAddress: string,
  context: string,
): readonly SorobanValue[] | null {
  if (!Array.isArray(raw)) return null;
  return (raw as readonly unknown[]).map((item, index) =>
    parseConfiguredArg(item, walletAddress, `${context}[${index}]`),
  );
}

function parseSchemaArgs(
  raw: unknown,
  walletAddress: string,
  context: string,
): readonly SorobanValue[] | null {
  if (raw === undefined) return null;
  if (Array.isArray(raw)) return parseArgList(raw, walletAddress, context);
  if (!isRecord(raw)) throw new Error(`${context}: schema must be an array or object`);
  for (const key of ['fields', 'params', 'args', 'parameters', 'properties']) {
    const nested = raw[key];
    if (nested === undefined) continue;
    if (Array.isArray(nested)) {
      return parseArgList(nested, walletAddress, `${context}.${key}`);
    }
    if (isRecord(nested)) {
      return parseSchemaArgs(nested, walletAddress, `${context}.${key}`);
    }
  }
  // Map form: { owner: 'address', message: { type: 'string', default: 'hi' } }
  const entries: unknown[] = [];
  for (const [name, spec] of Object.entries(raw)) {
    if (isRecord(spec)) entries.push({ name, ...spec });
    else entries.push({ name, type: spec });
  }
  return entries.map((item, index) =>
    parseConfiguredArg(item, walletAddress, `${context}[${index}]`),
  );
}

function parseFunctions(
  raw: unknown,
  walletAddress: string,
  context: string,
): readonly ManifestFunction[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`${context}: functions must be an array`);
  const functions: ManifestFunction[] = [];
  for (const [index, entry] of (raw as readonly unknown[]).entries()) {
    if (typeof entry === 'string') {
      if (entry.trim().length === 0) throw new Error(`${context}[${index}]: empty function name`);
      functions.push({ name: entry.trim(), args: null });
      continue;
    }
    if (!isRecord(entry)) {
      throw new Error(`${context}[${index}]: function must be a string or object`);
    }
    const name = readString(entry, ['name', 'fn', 'function']);
    if (name === undefined || name.trim().length === 0) {
      throw new Error(`${context}[${index}]: function object is missing a name`);
    }
    let args = parseArgList(entry['args'], walletAddress, `${context}[${index}].args`);
    if (args === null) {
      args = parseSchemaArgs(
        entry['params'] ?? entry['schema'],
        walletAddress,
        `${context}[${index}].params`,
      );
    }
    functions.push({ name: name.trim(), args });
  }
  return functions;
}

function fallbackArgsForFunction(
  fn: string,
  walletAddress: string,
): readonly SorobanValue[] | null {
  switch (fn) {
    case 'increment':
    case 'reset':
    case 'open':
    case 'close':
    case 'get':
    case 'is_open':
    case 'get_message':
    case 'get_counts':
      return [];
    case 'set_message':
      return [{ type: 'string', value: 'hello from smoke' }];
    case 'vote':
      return [{ type: 'address', value: walletAddress }];
    default:
      return null;
  }
}

function parseInvokeHint(
  raw: unknown,
  walletAddress: string,
  context: string,
): InvokeHint | null {
  if (raw === undefined) return null;
  if (typeof raw === 'string') {
    if (raw.trim().length === 0) throw new Error(`${context}.invoke: empty function name`);
    return {
      fn: raw.trim(),
      args: fallbackArgsForFunction(raw.trim(), walletAddress) ?? [],
    };
  }
  if (!isRecord(raw)) throw new Error(`${context}.invoke: must be a string or object`);
  const fn = readString(raw, ['fn', 'function', 'name']);
  if (fn === undefined || fn.trim().length === 0) {
    throw new Error(`${context}.invoke: missing function name`);
  }
  const name = fn.trim();
  let args = parseArgList(raw['args'], walletAddress, `${context}.invoke.args`);
  if (args === null) {
    args = parseSchemaArgs(
      raw['params'] ?? raw['schema'],
      walletAddress,
      `${context}.invoke.params`,
    );
  }
  if (args === null) args = fallbackArgsForFunction(name, walletAddress) ?? [];
  return { fn: name, args };
}

async function resolveWasmSource(
  entry: Record<string, unknown>,
  templateId: string,
): Promise<{ readonly wasmBase64: string; readonly wasmHash: string }> {
  const inlineBase64 = readString(entry, ['wasmBase64', 'wasm_base64']);
  const explicitFile = readString(entry, ['wasmFile', 'wasm_file', 'wasmPath', 'wasm_path', 'file']);
  const genericWasm = typeof entry['wasm'] === 'string' ? entry['wasm'].trim() : undefined;

  let bytes: Uint8Array;
  let wasmBase64: string;

  if (inlineBase64 !== undefined && inlineBase64.trim().length > 0) {
    const decoded = Buffer.from(inlineBase64.replace(/\s+/g, ''), 'base64');
    if (decoded.length === 0) throw new Error(`template ${templateId}: wasmBase64 is empty`);
    bytes = new Uint8Array(decoded);
    wasmBase64 = decoded.toString('base64');
  } else {
    let reference: string;
    if (explicitFile !== undefined && explicitFile.trim().length > 0) {
      reference = explicitFile.trim();
    } else if (genericWasm !== undefined && genericWasm.length > 0) {
      const looksLikeBase64 =
        genericWasm.length >= 100 && /^[A-Za-z0-9+/=\s]+$/.test(genericWasm);
      if (looksLikeBase64) {
        const decoded = Buffer.from(genericWasm.replace(/\s+/g, ''), 'base64');
        if (decoded.length === 0) throw new Error(`template ${templateId}: wasm is empty`);
        bytes = new Uint8Array(decoded);
        wasmBase64 = decoded.toString('base64');
        const computedHash = createHash('sha256').update(bytes).digest('hex');
        return verifyWasmHash(entry, templateId, computedHash, wasmBase64);
      }
      reference = genericWasm;
    } else {
      reference = `${templateId}.wasm`;
    }

    if (isAbsolute(reference)) {
      throw new Error(`template ${templateId}: wasm path must be relative to ${CONTRACTS_DIR}`);
    }
    const wasmPath = resolve(CONTRACTS_DIR, reference);
    const relativePath = relative(CONTRACTS_DIR, wasmPath);
    if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
      throw new Error(`template ${templateId}: wasm path escapes the contracts directory`);
    }
    const buffer = await readFile(wasmPath);
    if (buffer.length === 0) throw new Error(`template ${templateId}: wasm file is empty`);
    bytes = new Uint8Array(buffer);
    wasmBase64 = buffer.toString('base64');
  }

  const computedHash = createHash('sha256').update(bytes).digest('hex');
  return verifyWasmHash(entry, templateId, computedHash, wasmBase64);
}

function verifyWasmHash(
  entry: Record<string, unknown>,
  templateId: string,
  computedHash: string,
  wasmBase64: string,
): { readonly wasmBase64: string; readonly wasmHash: string } {
  const declared = readString(entry, ['wasmHash', 'wasm_hash', 'hash']);
  if (declared === undefined) return { wasmBase64, wasmHash: computedHash };
  const normalized = declared.trim().toLowerCase();
  if (!WASM_HASH_PATTERN.test(normalized)) {
    throw new Error(`template ${templateId}: wasmHash must be 64 hex characters`);
  }
  if (normalized !== computedHash) {
    throw new Error(
      `template ${templateId}: manifest wasmHash ${normalized} does not match wasm sha256 ${computedHash}`,
    );
  }
  return { wasmBase64, wasmHash: normalized };
}

async function loadManifestTemplates(
  walletAddress: string,
): Promise<readonly ManifestTemplate[] | null> {
  let rawText: string;
  try {
    rawText = await readFile(MANIFEST_PATH, 'utf8');
  } catch (error) {
    if (isFileNotFound(error)) return null;
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`templates.json is not valid JSON: ${describeError(error)}`);
  }

  let entries: readonly unknown[];
  if (Array.isArray(parsed)) {
    entries = parsed as readonly unknown[];
  } else if (isRecord(parsed) && Array.isArray(parsed['templates'])) {
    entries = parsed['templates'] as readonly unknown[];
  } else {
    throw new Error('templates.json must be an array or an object with a "templates" array');
  }

  const templates: ManifestTemplate[] = [];
  for (const [index, entry] of entries.entries()) {
    if (!isRecord(entry)) throw new Error(`templates[${index}] must be an object`);
    const idValue = readString(entry, ['id', 'templateId', 'template_id']);
    if (idValue === undefined || idValue.trim().length === 0) {
      throw new Error(`templates[${index}] is missing a string id`);
    }
    const id = idValue.trim();
    const context = `template ${id}`;
    const wasm = await resolveWasmSource(entry, id);

    let initArgs = parseArgList(
      entry['initArgs'] ??
        entry['init_args'] ??
        entry['constructorArgs'] ??
        entry['constructor_args'] ??
        entry['deployArgs'] ??
        entry['deploy_args'],
      walletAddress,
      `${context}.initArgs`,
    );
    if (initArgs === null) {
      initArgs = parseSchemaArgs(entry['schema'] ?? entry['params'], walletAddress, `${context}.schema`);
    }

    const functions = parseFunctions(entry['functions'], walletAddress, `${context}.functions`);
    const invokeHint = parseInvokeHint(
      entry['invoke'] ?? entry['smokeInvoke'] ?? entry['smoke_invoke'],
      walletAddress,
      context,
    );

    templates.push({
      id,
      wasmHash: wasm.wasmHash,
      wasmBase64: wasm.wasmBase64,
      initArgs: initArgs ?? [],
      functions,
      invokeHint,
    });
  }
  return templates;
}

const PREFERRED_INVOKE_FUNCTIONS: readonly string[] = [
  'increment',
  'open',
  'set_message',
  'vote',
];

function selectInvokeTarget(
  template: ManifestTemplate,
  walletAddress: string,
): InvokeHint | null {
  if (template.invokeHint !== null) return template.invokeHint;
  const candidates = template.functions.filter(
    (fn) => fn.name !== 'init' && fn.name !== '__constructor',
  );
  let chosen: ManifestFunction | undefined;
  for (const preferred of PREFERRED_INVOKE_FUNCTIONS) {
    chosen = candidates.find((fn) => fn.name === preferred);
    if (chosen !== undefined) break;
  }
  if (chosen === undefined) chosen = candidates[0];
  if (chosen === undefined) return null;
  const args = chosen.args ?? fallbackArgsForFunction(chosen.name, walletAddress) ?? [];
  return { fn: chosen.name, args };
}

// ---- Smoke steps ------------------------------------------------------------

async function runAccountStep(service: SmokeService, summary: Summary): Promise<boolean> {
  const address = service.getAddress();
  const result = await attemptStep<boolean>('account', summary, async (): Promise<boolean> => {
    const before = await service.getAccount();
    const ensure = await service.ensureAccount();
    if (before.funded !== ensure) {
      throw new Error(
        `getAccount().funded=${String(before.funded)} disagrees with ensureAccount()=${String(ensure)}`,
      );
    }
    if (ensure) {
      logPass(
        summary,
        'account',
        `address=${address} funded=true balance=${before.balanceXlm} XLM sequence=${before.sequence ?? 'n/a'} (already funded)`,
      );
      return true;
    }

    logInfo(`account ${address} is unfunded; requesting Friendbot...`);
    const handle = await service.fundWithFriendbot();
    const outcome = await awaitTx(handle);
    if (outcome.terminal !== 'success') {
      throw new Error(`friendbot funding failed (${formatOutcome(outcome)})`);
    }
    logPass(summary, 'friendbot', `funded ${address} (${formatOutcome(outcome)})`);

    let visible = false;
    for (let attempt = 1; attempt <= FUNDING_POLL_ATTEMPTS; attempt += 1) {
      visible = await service.ensureAccount();
      if (visible) break;
      if (attempt < FUNDING_POLL_ATTEMPTS) await delay(FUNDING_POLL_DELAY_MS);
    }
    if (!visible) {
      throw new Error(
        `account ${address} still unfunded after Friendbot and ${FUNDING_POLL_ATTEMPTS} polls`,
      );
    }
    const after = await service.getAccount();
    logPass(
      summary,
      'account',
      `address=${after.address} funded=true balance=${after.balanceXlm} XLM sequence=${after.sequence ?? 'n/a'}`,
    );
    return true;
  });
  return result === true;
}

async function runBalanceStep(service: SmokeService, summary: Summary): Promise<void> {
  await attemptStep('balance', summary, async (): Promise<void> => {
    const balance = await service.getBalance();
    if (!BALANCE_PATTERN.test(balance.trim())) {
      throw new Error(`unexpected balance string "${balance}"`);
    }
    logPass(summary, 'balance', `${balance} XLM`);
  });
}

async function runLedgerStep(service: SmokeService, summary: Summary): Promise<void> {
  await attemptStep('ledger', summary, async (): Promise<void> => {
    const ledger = await service.getLedger();
    if (!Number.isInteger(ledger.sequence) || ledger.sequence <= 0) {
      throw new Error(`invalid ledger sequence ${String(ledger.sequence)}`);
    }
    if (Number.isNaN(Date.parse(ledger.closedAt))) {
      throw new Error(`invalid ledger closedAt "${ledger.closedAt}"`);
    }
    logPass(summary, 'ledger', `sequence=${ledger.sequence} closedAt=${ledger.closedAt}`);
  });
}

async function runNetworkStep(service: SmokeService, summary: Summary): Promise<void> {
  await attemptStep('networkStatus', summary, async (): Promise<void> => {
    const status = await service.networkStatus();
    if (!status.reachable) {
      const latency = status.latencyMs === null ? 'null' : `${status.latencyMs}ms`;
      throw new Error(`reachable=false latencyMs=${latency}`);
    }
    const latency = status.latencyMs === null ? 'n/a' : `${status.latencyMs}ms`;
    logPass(summary, 'networkStatus', `reachable=true latencyMs=${latency}`);
  });
}

async function runPaymentStep(
  service: SmokeService,
  sourceAddress: string,
  summary: Summary,
): Promise<void> {
  const envAmount = process.env['STELLAR_SMOKE_PAYMENT_XLM']?.trim();
  const amountXlm = envAmount !== undefined && envAmount.length > 0 ? envAmount : DEFAULT_PAYMENT_XLM;
  const configuredDestination = process.env['STELLAR_SMOKE_DESTINATION']?.trim();
  const selfPayment =
    configuredDestination === undefined || configuredDestination.length === 0;
  const destination = selfPayment ? sourceAddress : configuredDestination;

  if (selfPayment) {
    logInfo(
      'STELLAR_SMOKE_DESTINATION is not set; using self-payment because classic payments require an existing destination account.',
    );
  }

  await attemptStep('payment', summary, async (): Promise<void> => {
    const preview = await service.preview('payment', destination, [
      { type: 'string', value: amountXlm },
    ]);
    if (!preview.ok) {
      throw new Error(`preview failed errorKey=${preview.errorKey ?? 'unknown'}`);
    }
    logPass(summary, 'payment preview', `ok=true feeStroops=${preview.feeStroops ?? 'n/a'}`);

    const handle = await service.sendPayment(destination, amountXlm);
    const outcome = await awaitTx(handle);
    const detail = `from=${sourceAddress} to=${destination} amount=${amountXlm} XLM ${formatOutcome(outcome)}`;
    if (outcome.terminal !== 'success') throw new Error(detail);
    logPass(summary, 'payment', detail);
  });
}

async function runContractSteps(
  service: SmokeService,
  walletAddress: string,
  summary: Summary,
): Promise<void> {
  let templates: readonly ManifestTemplate[] | null;
  try {
    templates = await loadManifestTemplates(walletAddress);
  } catch (error) {
    logFail(summary, 'contracts manifest', describeError(error));
    return;
  }
  if (templates === null) {
    logSkip(
      summary,
      'deploy/invoke',
      `${MANIFEST_PATH} not found (WP04 contract templates pending); skipped`,
    );
    return;
  }
  if (templates.length === 0) {
    logFail(summary, 'contracts manifest', `${MANIFEST_PATH} contains no templates`);
    return;
  }

  const deployed: Array<{ readonly template: ManifestTemplate; readonly contractId: string }> = [];
  for (const template of templates) {
    const contractId = await attemptStep<string>(
      `deploy ${template.id}`,
      summary,
      async (): Promise<string> => {
        const handle = await service.deployTemplate(
          template.id,
          template.wasmHash,
          template.wasmBase64,
          template.initArgs,
        );
        const outcome = await awaitTx(handle);
        if (outcome.terminal !== 'success') {
          throw new Error(`deploy failed (${formatOutcome(outcome)})`);
        }
        const records = service.getDeployedContracts();
        const record = [...records].reverse().find((item) => item.templateId === template.id);
        if (record === undefined) {
          throw new Error('deploy succeeded but getDeployedContracts() has no matching record');
        }
        logPass(
          summary,
          `deploy ${template.id}`,
          `contractId=${record.contractId} wasmHash=${record.wasmHash} ${formatOutcome(outcome)}`,
        );
        return record.contractId;
      },
    );
    if (contractId !== null) deployed.push({ template, contractId });
  }

  for (const { template, contractId } of deployed) {
    const target = selectInvokeTarget(template, walletAddress);
    if (target === null) {
      logSkip(summary, `invoke ${template.id}`, 'no invokable function found in manifest');
      continue;
    }
    await attemptStep(
      `invoke ${template.id}.${target.fn}`,
      summary,
      async (): Promise<void> => {
        const handle = await service.invoke(contractId, target.fn, target.args);
        const outcome = await awaitTx(handle);
        const detail = `contractId=${contractId} fn=${target.fn} ${formatOutcome(outcome)}`;
        if (outcome.terminal !== 'success') throw new Error(detail);
        logPass(summary, `invoke ${template.id}.${target.fn}`, detail);
      },
    );
  }
}

// ---- Entry point ------------------------------------------------------------

async function runSmoke(): Promise<number> {
  const summary = newSummary();
  let server: ViteDevServer | null = null;
  let service: SmokeService | null = null;
  let unsubscribeTx: (() => void) | null = null;

  try {
    server = await createServer({
      root: WEB_ROOT,
      appType: 'custom',
      logLevel: 'error',
      server: { middlewareMode: true },
    });
    const eventsModule = (await server.ssrLoadModule('/src/core/events.ts')) as unknown as EventsModule;
    unsubscribeTx = eventsModule.bus.on('tx', (event) => {
      const hash = event.detail?.hash;
      const errorKey = event.detail?.errorKey;
      if (hash !== undefined && hash.length > 0 && errorKey !== undefined) {
        txErrorKeys.set(hash, errorKey);
      }
    });
    const liveModule = (await server.ssrLoadModule(
      '/src/stellar/liveService.ts',
    )) as unknown as LiveServiceModule;
    service = await liveModule.createLiveStellarService();
    logPass(summary, 'service', `networkPassphrase="${service.networkPassphrase}"`);

    const address = service.createWallet();
    logPass(summary, 'wallet', address);

    const funded = await runAccountStep(service, summary);
    if (funded) {
      await runBalanceStep(service, summary);
    } else {
      logSkip(summary, 'balance', 'account is not funded');
    }

    await runLedgerStep(service, summary);
    await runNetworkStep(service, summary);

    if (funded) {
      await runPaymentStep(service, address, summary);
    } else {
      logSkip(summary, 'payment', 'account is not funded');
    }

    await runContractSteps(service, address, summary);
  } catch (error) {
    logFail(summary, 'smoke run', describeError(error));
  } finally {
    if (unsubscribeTx !== null) unsubscribeTx();
    if (service !== null) {
      try {
        service.dispose();
      } catch (error) {
        logFail(summary, 'dispose', describeError(error));
      }
    }
    if (server !== null) {
      try {
        await server.close();
      } catch (error) {
        logFail(summary, 'vite close', describeError(error));
      }
    }
  }

  console.info(
    `Smoke summary: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped`,
  );
  return summary.failed > 0 ? 1 : 0;
}

function printUsage(): void {
  console.info(
    [
      'Stellar testnet live smoke test (opt-in; never runs in CI).',
      '',
      'Usage:',
      '  STELLAR_LIVE_SMOKE=1 node apps/web/scripts/smoke-testnet.ts',
      '  STELLAR_LIVE_SMOKE=1 node apps/web/scripts/smoke-testnet.ts --live',
      '',
      'Without STELLAR_LIVE_SMOKE=1 or --live, this prints usage and exits 0 without network calls.',
      '',
      'Optional environment:',
      '  STELLAR_SMOKE_DESTINATION=G...   funded testnet account for the payment check',
      '  STELLAR_SMOKE_PAYMENT_XLM=0.1    payment amount in XLM',
      '',
      'Checks when enabled: wallet create, account/friendbot funding, balance, getLedger,',
      'networkStatus, payment (self-payment by default), and deploy + invoke for each',
      'template in apps/web/public/contracts/templates.json when that manifest exists.',
    ].join('\n'),
  );
}

const liveEnabled =
  process.env['STELLAR_LIVE_SMOKE'] === '1' || process.argv.includes('--live');

if (!liveEnabled) {
  printUsage();
} else {
  const exitCode = await runSmoke();
  process.exitCode = exitCode;
}
