/**
 * Live testnet implementation of `StellarService`.
 *
 * Everything here is asynchronous and never touches the frame loop. The SDK is
 * loaded lazily by the factory so importing this module (or constructing the
 * app shell) does not pull `@stellar/stellar-sdk` into the initial bundle.
 *
 * Outgoing transactions follow the pipeline in `txPipeline.ts`: prepare, sign
 * through the `Signer` boundary, submit once, then poll. Signed bytes are never
 * automatically resent; an ambiguous outcome resolves to `unknown` with the
 * hash preserved.
 */
import { config } from '@core/config';
import { EventBus, bus as defaultBus, type TxState } from '@core/events';
import { liveEndpoints, type LiveStellarOptions, type StellarRpc, type StellarSdk } from './config';
import {
  ERROR_KEY_BY_CODE,
  StellarError,
  classifyError,
  errorKeyOf,
  isNotFoundError,
} from './errors';
import { LedgerWatcher } from './ledgerWatcher';
import {
  decimalToStroops,
  normalizePositiveAmount,
  stroopsToDecimal,
  xlmToStroops,
} from './money';
import { loadStellarSdk } from './sdk';
import { LocalSigner } from './signer';
import {
  testnetEndpoints,
  type AccountSnapshot,
  type ContractCallResult,
  type DeployedContract,
  type LedgerSnapshot,
  type NetworkStatus,
  type PreviewOptions,
  type PreviewResult,
  type SorobanValue,
  type StellarEndpoints,
  type StellarService,
  type SwapQuote,
  type TxHandle,
  type TxStatusResult,
} from './StellarService';
import {
  bytesToHex,
  executeTransaction,
  pipelineTiming,
  requestWithRetry,
  RequestLimiter,
  TxHandleImpl,
  type PipelineContext,
  type TxPipelineTiming,
} from './txPipeline';
import { LocalWallet, type WalletStorage } from './wallet';

/** Versioned browser key for contracts deployed by this wallet. */
export const CONTRACTS_STORAGE_KEY = 'stellar-freeroam.contracts.v1';

type ScVal = import('@stellar/stellar-sdk').xdr.ScVal;
type XdrOperation = ReturnType<StellarSdk['Operation']['uploadContractWasm']>;

const FXAA_NOT_FOUND = /not found|could not obtain|does not exist|missing value|\b404\b/i;

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function defaultStorage(): WalletStorage | null {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {
    // Access to localStorage can throw in hardened/private browser modes.
  }
  return null;
}

function defaultRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

function decodeBase64(input: string): Uint8Array {
  const cleaned = input.replace(/\s+/g, '');
  if (cleaned.length === 0) {
    throw new StellarError('deploy-failed', 'Contract WASM is empty', { retryable: false });
  }
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch (error) {
    throw new StellarError('deploy-failed', 'Contract WASM is not valid base64', {
      cause: error,
      retryable: false,
    });
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new StellarError('deploy-failed', 'WASM hash must be 64 hex characters', { retryable: false });
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function contractIdFor(sdk: StellarSdk, source: string, salt: Uint8Array, passphrase: string): string {
  const networkId = sdk.hash(passphrase);
  const preimage = sdk.xdr.HashIdPreimage.envelopeTypeContractId(
    new sdk.xdr.HashIdPreimageContractId({
      networkId,
      contractIdPreimage: sdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new sdk.xdr.ContractIdPreimageFromAddress({
          address: sdk.Address.fromString(source).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return sdk.StrKey.encodeContract(sdk.hash(preimage.toXdr()));
}

/**
 * Encode a contract argument. Numbers use i128, matching the template
 * contracts' integer convention (recorded in ADR-0016).
 */
function toScVal(sdk: StellarSdk, value: SorobanValue): ScVal {
  switch (value.type) {
    case 'number': {
      if (!/^-?\d+$/.test(value.value.trim())) {
        throw new RangeError(`Invalid contract number: ${value.value}`);
      }
      return sdk.nativeToScVal(BigInt(value.value.trim()), { type: 'i128' });
    }
    case 'string':
      return sdk.nativeToScVal(value.value, { type: 'string' });
    case 'address':
      return sdk.Address.fromString(value.value).toScVal();
    case 'bool':
      return sdk.nativeToScVal(value.value, { type: 'bool' });
  }
}

function scValToResult(sdk: StellarSdk, val: ScVal): SorobanValue | undefined {
  if (val.type === 'scvAddress') {
    return { type: 'address', value: sdk.Address.fromScVal(val).toString() };
  }
  if (val.type === 'scvBool') {
    const native: unknown = sdk.scValToNative(val);
    return typeof native === 'boolean' ? { type: 'bool', value: native } : undefined;
  }
  if (val.type === 'scvString' || val.type === 'scvSymbol') {
    const native: unknown = sdk.scValToNative(val);
    return typeof native === 'string' ? { type: 'string', value: native } : undefined;
  }
  const native: unknown = sdk.scValToNative(val);
  if (typeof native === 'bigint') return { type: 'number', value: native.toString() };
  if (typeof native === 'number' && Number.isFinite(native)) {
    return { type: 'number', value: String(native) };
  }
  if (typeof native === 'boolean') return { type: 'bool', value: native };
  if (typeof native === 'string') return { type: 'string', value: native };
  return undefined;
}

function serializeArgs(args: readonly SorobanValue[]): string {
  return args.map((arg) => `${arg.type}:${arg.value}`).join('|');
}

function failedSwapQuote(errorKey: string): SwapQuote {
  return {
    ok: false,
    amountIn: '0',
    amountOut: '0',
    minAmountOut: '0',
    amountInStroops: '0',
    amountOutStroops: '0',
    feeStroops: null,
    errorKey,
  };
}

/** Encode the Soroswap swap path: native XLM SAC → testnet USDC SAC. */
function swapPathScVal(sdk: StellarSdk): ScVal {
  const s = config.soroswap;
  return sdk.xdr.ScVal.scvVec([
    sdk.Address.fromString(s.xlmSacContractId).toScVal(),
    sdk.Address.fromString(s.usdcSacContractId).toScVal(),
  ]);
}

/** Decode the router's `Vec<i128>` amounts result into bigint values. */
function parseRouterAmounts(sdk: StellarSdk, retval: ScVal): bigint[] | null {
  if (retval.type !== 'scvVec' || !Array.isArray(retval.value)) return null;
  const out: bigint[] = [];
  for (const item of retval.value) {
    try {
      out.push(sdk.scValToBigInt(item));
    } catch {
      return null;
    }
  }
  return out;
}

function parseDeployedContracts(raw: string | null): DeployedContract[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return [];
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1 || !Array.isArray(record.contracts)) return [];
    const out: DeployedContract[] = [];
    for (const item of record.contracts) {
      if (typeof item !== 'object' || item === null) continue;
      const row = item as Record<string, unknown>;
      if (
        typeof row.contractId === 'string' &&
        typeof row.templateId === 'string' &&
        typeof row.wasmHash === 'string' &&
        typeof row.deployedAt === 'string'
      ) {
        out.push({
          contractId: row.contractId,
          templateId: row.templateId,
          wasmHash: row.wasmHash,
          deployedAt: row.deployedAt,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export class LiveStellarService implements StellarService {
  readonly networkPassphrase: string;

  private readonly sdk: StellarSdk;
  private readonly rpc: StellarRpc;
  private readonly endpoints: StellarEndpoints;
  private readonly bus: EventBus;
  private readonly storage: WalletStorage | null;
  private readonly fetchImpl: typeof fetch;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly randomBytes: (length: number) => Uint8Array;
  private readonly timing: TxPipelineTiming;
  private readonly limiter: RequestLimiter;
  private readonly wallet: LocalWallet;
  private readonly ledgerWatcher: LedgerWatcher;
  private readonly context: PipelineContext;
  private readonly silentBus = new EventBus();
  /**
   * Serializes transactions that spend this wallet's sequence number. Without
   * it, a background TTL extension can race the next deploy/invoke on the same
   * source account and one transaction silently never lands.
   */
  private txQueue: Promise<void> = Promise.resolve();

  private readonly deployed: DeployedContract[];
  private readonly readCache = new Map<string, ContractCallResult>();
  private readCacheGeneration = 0;
  private cacheLedger: number | null = null;

  private constructor(deps: {
    readonly sdk: StellarSdk;
    readonly rpc: StellarRpc;
    readonly endpoints: StellarEndpoints;
    readonly bus: EventBus;
    readonly storage: WalletStorage | null;
    readonly fetchImpl: typeof fetch;
    readonly random: () => number;
    readonly now: () => number;
    readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
    readonly randomBytes: (length: number) => Uint8Array;
  }) {
    this.sdk = deps.sdk;
    this.rpc = deps.rpc;
    this.endpoints = deps.endpoints;
    this.networkPassphrase = deps.endpoints.networkPassphrase;
    this.bus = deps.bus;
    this.storage = deps.storage;
    this.fetchImpl = deps.fetchImpl;
    this.random = deps.random;
    this.now = deps.now;
    this.sleep = deps.sleep;
    this.randomBytes = deps.randomBytes;
    this.timing = pipelineTiming();
    this.limiter = new RequestLimiter(config.network.maxConcurrentRequests);
    this.wallet = new LocalWallet(this.sdk, this.storage);
    this.context = {
      sdk: this.sdk,
      rpc: this.rpc,
      signer: new LocalSigner(this.wallet, this.sdk),
      networkPassphrase: this.networkPassphrase,
      bus: this.bus,
      timing: this.timing,
      sleep: this.sleep,
      now: this.now,
      random: this.random,
      limiter: this.limiter,
    };
    this.ledgerWatcher = new LedgerWatcher({
      sdk: this.sdk,
      rpc: this.rpc,
      bus: this.bus,
      timing: this.timing,
      ledgerPollMs: config.network.ledgerPollSeconds * 1000,
      sleep: this.sleep,
      now: this.now,
      random: this.random,
      limiter: this.limiter,
    });
    this.deployed = this.loadDeployed();
  }

  /** Load the SDK lazily and construct the live testnet service. */
  static async create(options: LiveStellarOptions = {}): Promise<LiveStellarService> {
    let sdk: StellarSdk;
    try {
      sdk = await (options.sdkLoader ?? loadStellarSdk)();
    } catch (error) {
      throw new StellarError('sdk-load-failed', 'Unable to load the Stellar SDK', {
        cause: error,
        retryable: false,
      });
    }
    const endpoints = options.endpoints ?? liveEndpoints ?? testnetEndpoints;
    const rpc =
      options.rpc ??
      new sdk.rpc.Server(endpoints.rpcUrl, {
        allowHttp: endpoints.rpcUrl.startsWith('http://'),
        timeout: config.network.sdkTimeoutMs,
      });
    const storage = options.storage === undefined ? defaultStorage() : options.storage;
    return new LiveStellarService({
      sdk,
      rpc,
      endpoints,
      bus: options.bus ?? defaultBus,
      storage,
      fetchImpl: options.fetch ?? globalThis.fetch.bind(globalThis),
      random: options.random ?? Math.random,
      now: options.now ?? Date.now,
      sleep: options.sleep ?? defaultSleep,
      randomBytes: options.randomBytes ?? defaultRandomBytes,
    });
  }

  /** Stop background polling. The service is not reused after disposal. */
  dispose(): void {
    this.ledgerWatcher.dispose();
  }

  /** Remove the local wallet, deployed contracts and cached reads (delete-all-data). */
  clearLocalData(): void {
    this.wallet.clear();
    this.deployed.length = 0;
    this.readCache.clear();
    this.readCacheGeneration += 1;
    this.cacheLedger = null;
    if (!this.storage) return;
    try {
      this.storage.removeItem?.(CONTRACTS_STORAGE_KEY);
    } catch {
      // Storage may be blocked; the in-memory state is still discarded.
    }
  }

  // ---- wallet -----------------------------------------------------------

  hasWallet(): boolean {
    return this.wallet.hasWallet();
  }

  createWallet(): string {
    return this.wallet.createWallet();
  }

  getAddress(): string {
    return this.wallet.getAddress();
  }

  getSecret(): string {
    return this.wallet.getSecret();
  }

  // ---- accounts ---------------------------------------------------------

  async getAccount(): Promise<AccountSnapshot> {
    if (!this.wallet.hasWallet()) {
      return { address: '', funded: false, balanceXlm: '0', sequence: null };
    }
    const address = this.wallet.getAddress();
    const base = this.endpoints.horizonUrl.replace(/\/+$/, '');
    const url = `${base}/accounts/${encodeURIComponent(address)}`;
    let result: { readonly notFound: true } | { readonly notFound: false; readonly text: string };
    try {
      result = await requestWithRetry(this.context, async () => {
        const response = await this.fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
        if (response.status === 404) return { notFound: true as const };
        const body = await response.text().catch(() => '');
        if (!response.ok) throw this.httpError(response.status, body, 'account');
        return { notFound: false as const, text: body };
      });
    } catch (error) {
      throw error instanceof StellarError ? error : classifyError(error, { stage: 'account' });
    }
    if (result.notFound) {
      return { address, funded: false, balanceXlm: '0', sequence: null };
    }
    const body = parseJsonObject(result.text);
    if (!body || typeof body.sequence !== 'string') {
      throw new StellarError('unreachable', 'Malformed account response', { retryable: true });
    }
    let balanceXlm = '0';
    const balances = body.balances;
    if (Array.isArray(balances)) {
      for (const item of balances) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as Record<string, unknown>;
        if (row.asset_type === 'native' && typeof row.balance === 'string') {
          balanceXlm = row.balance;
          break;
        }
      }
    }
    return { address, funded: true, balanceXlm, sequence: body.sequence };
  }

  async ensureAccount(): Promise<boolean> {
    return (await this.getAccount()).funded;
  }

  async fundWithFriendbot(): Promise<TxHandle> {
    const handle = new TxHandleImpl('fund', this.bus, 'generic');
    void this.runFund(handle);
    return handle;
  }

  async getBalance(): Promise<string> {
    if (!this.wallet.hasWallet()) return '0';
    return (await this.getAccount()).balanceXlm;
  }

  async sendPayment(to: string, amountXlm: string): Promise<TxHandle> {
    const handle = new TxHandleImpl('payment', this.bus, 'payment');
    void this.enqueueTransaction(() => this.runPayment(handle, to, amountXlm));
    return handle;
  }

  // ---- Soroswap --------------------------------------------------------

  async quoteSwap(amountXlm: string): Promise<SwapQuote> {
    try {
      const amount = this.validateSwapAmount(amountXlm);
      if (!this.wallet.hasWallet()) {
        return failedSwapQuote(ERROR_KEY_BY_CODE.unfunded);
      }
      const source = this.wallet.getAddress();
      const account = await this.fetchSourceAccount(source);
      const amountInStroops = xlmToStroops(amount);
      const quoted = await this.simulateSwapQuote(account, amountInStroops);
      if (!quoted.ok) return failedSwapQuote(quoted.errorKey);
      const s = config.soroswap;
      const minOutStroops =
        (quoted.amountOutStroops * BigInt(10_000 - s.slippageBps)) / 10_000n;
      return {
        ok: true,
        amountIn: amount,
        amountOut: stroopsToDecimal(quoted.amountOutStroops, s.usdcDecimals),
        minAmountOut: stroopsToDecimal(minOutStroops, s.usdcDecimals),
        amountInStroops: amountInStroops.toString(),
        amountOutStroops: quoted.amountOutStroops.toString(),
        feeStroops: quoted.feeStroops,
      };
    } catch (error) {
      const classified =
        error instanceof StellarError ? error : classifyError(error);
      return failedSwapQuote(classified.errorKey);
    }
  }

  async swap(amountXlm: string): Promise<TxHandle> {
    const handle = new TxHandleImpl('swap', this.bus, 'simulation');
    void this.enqueueTransaction(() => this.runSwap(handle, amountXlm));
    return handle;
  }

  // ---- ledger -----------------------------------------------------------

  async getLedger(): Promise<LedgerSnapshot> {
    try {
      const snapshot = await this.ledgerWatcher.getLedger();
      this.syncCacheLedger(snapshot.sequence);
      return snapshot;
    } catch (error) {
      throw error instanceof StellarError ? error : classifyError(error);
    }
  }

  watchLedger(listener: (ledger: LedgerSnapshot) => void): () => void {
    return this.ledgerWatcher.watch((ledger) => {
      this.syncCacheLedger(ledger.sequence);
      listener(ledger);
    });
  }

  async networkStatus(): Promise<NetworkStatus> {
    const start = this.now();
    try {
      await this.limiter.run(() => this.rpc.getLatestLedger());
      return { reachable: true, latencyMs: Math.max(0, Math.round(this.now() - start)) };
    } catch {
      return { reachable: false, latencyMs: null };
    }
  }

  async checkTransaction(hash: string): Promise<TxStatusResult | undefined> {
    try {
      const response = await requestWithRetry(this.context, () => this.rpc.getTransaction(hash));
      if (response.status === this.sdk.rpc.Api.GetTransactionStatus.SUCCESS) {
        return {
          state: 'success',
          ledger: response.ledger,
          feeStroops: this.timing.baseFeeStroops,
        };
      }
      if (response.status === this.sdk.rpc.Api.GetTransactionStatus.FAILED) {
        return {
          state: 'failed',
          errorKey: ERROR_KEY_BY_CODE['tx-failed'],
        };
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  // ---- contracts --------------------------------------------------------

  async deployTemplate(
    templateId: string,
    wasmHash: string,
    wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle> {
    const handle = new TxHandleImpl('deploy', this.bus, 'contract');
    void this.enqueueTransaction(() => this.runDeploy(handle, templateId, wasmHash, wasmBase64, args));
    return handle;
  }

  getDeployedContracts(): readonly DeployedContract[] {
    return [...this.deployed];
  }

  async invoke(
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle> {
    const handle = new TxHandleImpl('invoke', this.bus, 'simulation');
    void this.enqueueTransaction(() => this.runInvoke(handle, contractId, fn, args));
    return handle;
  }

  async preview(
    kind: 'payment' | 'deploy' | 'invoke',
    target: string,
    args: readonly SorobanValue[],
    options?: PreviewOptions,
  ): Promise<PreviewResult> {
    try {
      if (kind === 'payment') return await this.previewPayment(target, args);
      if (kind === 'invoke') return await this.previewInvoke(target, args);
      return await this.previewDeploy(args, options);
    } catch (error) {
      const classified = error instanceof StellarError ? error : classifyError(error);
      return { feeStroops: null, ok: false, errorKey: classified.errorKey };
    }
  }

  async readContract(
    contractId: string,
    fn: string,
    args: readonly SorobanValue[] = [],
  ): Promise<ContractCallResult> {
    if (!this.sdk.StrKey.isValidContract(contractId)) {
      return { ok: false, errorKey: ERROR_KEY_BY_CODE['contract-not-found'] };
    }
    let scArgs: ScVal[];
    try {
      scArgs = args.map((arg) => toScVal(this.sdk, arg));
    } catch {
      return { ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    const ctx = this.context;
    try {
      const ledger = await this.currentLedger(ctx);
      this.syncCacheLedger(ledger);
      const key = `${contractId}:${fn}:${serializeArgs(args)}`;
      const cached = this.readCache.get(key);
      if (cached) {
        this.readCache.delete(key);
        this.readCache.set(key, cached);
        return cached;
      }
      const generation = this.readCacheGeneration;
      if (!this.wallet.hasWallet()) {
        return { ok: false, errorKey: ERROR_KEY_BY_CODE.unfunded };
      }
      const source = this.wallet.getAddress();
      const account = await this.fetchSourceAccount(source);
      const operation = this.sdk.Operation.invokeContractFunction({
        contract: contractId,
        function: fn,
        args: scArgs,
      });
      const builder = new this.sdk.TransactionBuilder(account, {
        fee: this.timing.baseFeeStroops,
        networkPassphrase: this.networkPassphrase,
      });
      builder.setTimeout(this.timing.txTimeBoundsSeconds);
      builder.addOperation(operation);
      const simulation = await requestWithRetry(ctx, () =>
        this.rpc.simulateTransaction(builder.build()),
      );
      let result: ContractCallResult;
      if (this.sdk.rpc.Api.isSimulationError(simulation)) {
        result = {
          ok: false,
          errorKey: FXAA_NOT_FOUND.test(simulation.error)
            ? ERROR_KEY_BY_CODE['contract-not-found']
            : ERROR_KEY_BY_CODE['simulation-failed'],
        };
      } else if (this.sdk.rpc.Api.isSimulationSuccess(simulation)) {
        const retval = simulation.result?.retval;
        const value = retval ? scValToResult(this.sdk, retval) : undefined;
        result = value === undefined ? { ok: true } : { ok: true, value };
      } else {
        result = { ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
      }
      // A read started before an invocation may resolve after the cache was
      // cleared; never let that stale snapshot repopulate the cache.
      if (result.ok && this.readCacheGeneration === generation) {
        this.cacheResult(key, result);
      }
      return result;
    } catch (error) {
      const classified =
        error instanceof StellarError ? error : classifyError(error, { stage: 'contract' });
      return { ok: false, errorKey: classified.errorKey };
    }
  }

  // ---- internals: transactions -----------------------------------------

  private async runFund(handle: TxHandleImpl): Promise<void> {
    try {
      handle.transition('preparing');
      handle.transition('signing');
      if (handle.cancelled) throw new StellarError('tx-cancelled', 'Transaction cancelled', { retryable: false });
      const address = this.wallet.getAddress();
      let url: string;
      try {
        const parsed = new URL(this.endpoints.friendbotUrl);
        parsed.searchParams.set('addr', address);
        url = parsed.toString();
      } catch (error) {
        throw new StellarError('fund-failed', 'Invalid Friendbot URL', {
          cause: error,
          retryable: false,
        });
      }
      const response = await this.fetchWithTimeout(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (handle.cancelled) throw new StellarError('tx-cancelled', 'Transaction cancelled', { retryable: false });
      const text = await response.text().catch(() => '');
      if (!response.ok) throw this.friendbotError(response.status, text);
      const body = parseJsonObject(text);
      if (body) {
        if (typeof body.hash === 'string') handle.setHash(body.hash);
        if (typeof body.ledger === 'number') handle.setLedger(body.ledger);
      }
      handle.transition('submitted');
      handle.transition('waiting');
      handle.transition('success');
      this.bus.emit({ type: 'wallet', address, funded: true });
      void this.refreshBalance();
    } catch (error) {
      handle.fail(error);
    }
  }

  private async runPayment(handle: TxHandleImpl, to: string, amountXlm: string): Promise<void> {
    try {
      const source = this.wallet.getAddress();
      if (!this.sdk.StrKey.isValidEd25519PublicKey(to)) {
        throw new StellarError('destination-missing', 'Invalid destination address', {
          retryable: false,
        });
      }
      let amount: string;
      try {
        amount = normalizePositiveAmount(amountXlm);
      } catch (error) {
        throw new StellarError('tx-rejected', 'Invalid XLM amount', {
          cause: error,
          retryable: false,
        });
      }
      const operation = this.sdk.Operation.payment({
        destination: to,
        asset: this.sdk.Asset.native(),
        amount,
      });
      const state = await executeTransaction(
        this.context,
        handle,
        { source, operations: [operation], simulate: false, stage: 'payment' },
        true,
      );
      if (state === 'success') void this.refreshBalance();
    } catch (error) {
      handle.fail(error);
    }
  }

  private async runSwap(handle: TxHandleImpl, amountXlm: string): Promise<void> {
    try {
      const source = this.wallet.getAddress();
      const amount = this.validateSwapAmount(amountXlm);
      if (handle.cancelled) {
        throw new StellarError('tx-cancelled', 'Transaction cancelled', { retryable: false });
      }
      const quote = await this.quoteSwap(amount);
      if (handle.cancelled) {
        throw new StellarError('tx-cancelled', 'Transaction cancelled', { retryable: false });
      }
      if (!quote.ok) {
        throw new StellarError(
          quote.errorKey === ERROR_KEY_BY_CODE['swap-amount'] ? 'swap-amount' : 'swap-failed',
          'Swap quote failed',
          { retryable: false },
        );
      }
      const s = config.soroswap;
      const amountInStroops = xlmToStroops(quote.amountIn);
      const minOutStroops = decimalToStroops(quote.minAmountOut, s.usdcDecimals);
      const deadline = BigInt(Math.floor(this.now() / 1000) + s.deadlineSeconds);
      const operation = this.sdk.Operation.invokeContractFunction({
        contract: s.routerContractId,
        function: s.swapFunction,
        args: [
          this.sdk.nativeToScVal(amountInStroops, { type: 'i128' }),
          this.sdk.nativeToScVal(minOutStroops, { type: 'i128' }),
          swapPathScVal(this.sdk),
          this.sdk.Address.fromString(source).toScVal(),
          this.sdk.nativeToScVal(deadline, { type: 'u64' }),
        ],
      });
      this.clearReadCache();
      const state = await executeTransaction(
        this.context,
        handle,
        { source, operations: [operation], simulate: true, stage: 'simulation' },
        true,
      );
      if (state === 'success') this.clearReadCache();
    } catch (error) {
      handle.fail(error);
    }
  }

  private async runInvoke(
    handle: TxHandleImpl,
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): Promise<void> {
    try {
      const source = this.wallet.getAddress();
      if (!this.sdk.StrKey.isValidContract(contractId)) {
        throw new StellarError('contract-not-found', 'Invalid contract ID', { retryable: false });
      }
      if (fn.trim().length === 0) {
        throw new StellarError('tx-rejected', 'Function name is empty', { retryable: false });
      }
      let scArgs: ScVal[];
      try {
        scArgs = args.map((arg) => toScVal(this.sdk, arg));
      } catch (error) {
        throw new StellarError('tx-rejected', 'Invalid contract argument', {
          cause: error,
          retryable: false,
        });
      }
      const operation = this.sdk.Operation.invokeContractFunction({
        contract: contractId,
        function: fn,
        args: scArgs,
      });
      // Invalidate before submitting: the success event is emitted inside
      // executeTransaction, and subscribers read the new value immediately.
      this.clearReadCache();
      const state = await executeTransaction(
        this.context,
        handle,
        { source, operations: [operation], simulate: true, stage: 'simulation' },
        true,
      );
      if (state === 'success') this.clearReadCache();
    } catch (error) {
      handle.fail(error);
    }
  }

  private async runDeploy(
    handle: TxHandleImpl,
    templateId: string,
    wasmHash: string,
    wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<void> {
    try {
      const source = this.wallet.getAddress();
      const wasm = decodeBase64(wasmBase64);
      const normalizedHash = wasmHash.toLowerCase();
      const wasmHashBytes = hexToBytes(normalizedHash);
      if (bytesToHex(this.sdk.hash(wasm)) !== normalizedHash) {
        throw new StellarError('deploy-failed', 'WASM hash does not match contents', {
          retryable: false,
        });
      }
      let scArgs: ScVal[];
      try {
        scArgs = args.map((arg) => toScVal(this.sdk, arg));
      } catch (error) {
        throw new StellarError('tx-rejected', 'Invalid deployment argument', {
          cause: error,
          retryable: false,
        });
      }

      const exists = await this.wasmExists(normalizedHash);
      if (!exists) {
        const uploadOperation = this.sdk.Operation.uploadContractWasm({ wasm });
        const uploadState = await executeTransaction(
          this.context,
          handle,
          { source, operations: [uploadOperation], simulate: true, stage: 'contract' },
          false,
        );
        if (uploadState !== 'success') return;
      }

      const salt = this.randomBytes(config.network.deploySaltBytes);
      const contractId = contractIdFor(this.sdk, source, salt, this.networkPassphrase);
      const useConstructor =
        scArgs.length === 0 || (await this.constructorSimulates(source, wasmHashBytes, salt, scArgs));

      let state: TxState;
      if (useConstructor) {
        const createOperation = this.sdk.Operation.createCustomContract({
          address: this.sdk.Address.fromString(source),
          wasmHash: wasmHashBytes,
          salt,
          ...(scArgs.length > 0 ? { constructorArgs: scArgs } : {}),
        });
        state = await executeTransaction(
          this.context,
          handle,
          { source, operations: [createOperation], simulate: true, stage: 'contract' },
          false,
        );
      } else {
        const createOperation = this.sdk.Operation.createCustomContract({
          address: this.sdk.Address.fromString(source),
          wasmHash: wasmHashBytes,
          salt,
        });
        state = await executeTransaction(
          this.context,
          handle,
          { source, operations: [createOperation], simulate: true, stage: 'contract' },
          false,
        );
        if (state === 'success') {
          const initOperation = this.sdk.Operation.invokeContractFunction({
            contract: contractId,
            function: 'init',
            args: scArgs,
          });
          state = await executeTransaction(
            this.context,
            handle,
            { source, operations: [initOperation], simulate: true, stage: 'contract' },
            false,
          );
        }
      }
      if (state !== 'success') return;

      const deployed: DeployedContract = {
        contractId,
        templateId,
        wasmHash: normalizedHash,
        deployedAt: new Date(this.now()).toISOString(),
      };
      this.deployed.push(deployed);
      this.persistDeployed();
      this.clearReadCache();
      handle.transition('success');
      this.bus.emit({ type: 'contract-deployed', contractId, templateId });
      void this.enqueueTransaction(() => this.extendTtl(contractId));
    } catch (error) {
      handle.fail(error);
    }
  }

  // ---- internals: simulation and helpers --------------------------------

  private validateSwapAmount(amountXlm: string): string {
    let amount: string;
    try {
      amount = normalizePositiveAmount(amountXlm);
    } catch (error) {
      throw new StellarError('swap-amount', 'Invalid swap amount', {
        cause: error,
        retryable: false,
      });
    }
    const s = config.soroswap;
    const inStroops = xlmToStroops(amount);
    if (inStroops < xlmToStroops(s.minAmountXlm) || inStroops > xlmToStroops(s.maxAmountXlm)) {
      throw new StellarError('swap-amount', 'Swap amount outside allowed range', {
        retryable: false,
      });
    }
    return amount;
  }

  private async simulateSwapQuote(
    account: Awaited<ReturnType<StellarRpc['getAccount']>>,
    amountInStroops: bigint,
  ): Promise<{ readonly ok: true; readonly amountOutStroops: bigint; readonly feeStroops: string } | { readonly ok: false; readonly errorKey: string }> {
    const s = config.soroswap;
    const operation = this.sdk.Operation.invokeContractFunction({
      contract: s.routerContractId,
      function: s.quoteFunction,
      args: [
        this.sdk.nativeToScVal(amountInStroops, { type: 'i128' }),
        swapPathScVal(this.sdk),
      ],
    });
    const builder = new this.sdk.TransactionBuilder(account, {
      fee: this.timing.baseFeeStroops,
      networkPassphrase: this.networkPassphrase,
    });
    builder.setTimeout(this.timing.txTimeBoundsSeconds);
    builder.addOperation(operation);
    const simulation = await requestWithRetry(this.context, () =>
      this.rpc.simulateTransaction(builder.build()),
    );
    if (this.sdk.rpc.Api.isSimulationError(simulation)) {
      return {
        ok: false,
        errorKey: FXAA_NOT_FOUND.test(simulation.error)
          ? ERROR_KEY_BY_CODE['contract-not-found']
          : ERROR_KEY_BY_CODE['swap-failed'],
      };
    }
    if (!this.sdk.rpc.Api.isSimulationSuccess(simulation)) {
      return { ok: false, errorKey: ERROR_KEY_BY_CODE['swap-failed'] };
    }
    const retval = simulation.result?.retval;
    const amounts = retval ? parseRouterAmounts(this.sdk, retval) : null;
    const amountOutStroops = amounts && amounts.length >= 2 ? amounts[amounts.length - 1] : undefined;
    if (amountOutStroops === undefined || amountOutStroops <= 0n) {
      return { ok: false, errorKey: ERROR_KEY_BY_CODE['swap-failed'] };
    }
    let feeStroops = this.timing.baseFeeStroops;
    try {
      feeStroops = (BigInt(simulation.minResourceFee || '0') + BigInt(feeStroops)).toString();
    } catch {
      // Keep the classic base fee estimate when the node returns malformed data.
    }
    return { ok: true, amountOutStroops, feeStroops };
  }

  private enqueueTransaction<T>(task: () => Promise<T>): Promise<T> {
    const next = this.txQueue.then(task, task);
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async constructorSimulates(
    source: string,
    wasmHashBytes: Uint8Array,
    salt: Uint8Array,
    constructorArgs: ScVal[],
  ): Promise<boolean> {
    try {
      const account = await requestWithRetry(this.context, () =>
        this.rpc.getAccount(source),
      );
      const operation = this.sdk.Operation.createCustomContract({
        address: this.sdk.Address.fromString(source),
        wasmHash: wasmHashBytes,
        salt,
        constructorArgs,
      });
      const builder = new this.sdk.TransactionBuilder(account, {
        fee: this.timing.baseFeeStroops,
        networkPassphrase: this.networkPassphrase,
      });
      builder.setTimeout(this.timing.txTimeBoundsSeconds);
      builder.addOperation(operation);
      const simulation = await requestWithRetry(this.context, () =>
        this.rpc.simulateTransaction(builder.build()),
      );
      return this.sdk.rpc.Api.isSimulationSuccess(simulation);
    } catch {
      return false;
    }
  }

  private async wasmExists(wasmHashHex: string): Promise<boolean> {
    try {
      await requestWithRetry(this.context, () =>
        this.rpc.getContractWasmByHash(wasmHashHex, 'hex'),
      );
      return true;
    } catch (error) {
      if (isNotFoundError(error)) return false;
      const classified = error instanceof StellarError ? error : classifyError(error);
      if (classified.retryable) throw classified;
      return false;
    }
  }

  private async extendTtl(contractId: string): Promise<void> {
    try {
      const instance = await requestWithRetry(this.context, () =>
        this.rpc.getContractInstance(contractId),
      );
      if (instance.executable.type !== 'contractExecutableWasm') return;
      const wasmHash = instance.executable.wasmHash.toBytes();
      const instanceKey = new this.sdk.Contract(contractId).getFootprint();
      const codeKey = this.sdk.xdr.LedgerKey.contractCode(
        new this.sdk.xdr.LedgerKeyContractCode({ hash: wasmHash }),
      );
      const sorobanData = new this.sdk.SorobanDataBuilder()
        .setFootprint([instanceKey, codeKey], [])
        .build();
      const operation = this.sdk.Operation.extendFootprintTtl({
        extendTo: config.network.contractTtlLedgers,
      });
      const handle = new TxHandleImpl('deploy', this.silentBus, 'contract');
      await executeTransaction(
        this.context,
        handle,
        {
          source: this.wallet.getAddress(),
          operations: [operation],
          simulate: true,
          stage: 'contract',
          sorobanData,
        },
        true,
      );
    } catch {
      // TTL extension is maintenance; failure must not invalidate a deploy.
    }
  }

  private async previewPayment(
    target: string,
    args: readonly SorobanValue[],
  ): Promise<PreviewResult> {
    const account = await this.getAccount();
    if (!account.funded) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE.unfunded };
    }
    if (!this.sdk.StrKey.isValidEd25519PublicKey(target)) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['destination-missing'] };
    }
    const rawArg = args[0];
    const rawAmount = rawArg?.type === 'string' ? rawArg.value : '';
    let amount: string;
    try {
      amount = normalizePositiveAmount(rawAmount);
    } catch {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['tx-rejected'] };
    }
    let balanceStroops: bigint;
    try {
      balanceStroops = xlmToStroops(account.balanceXlm);
    } catch {
      balanceStroops = 0n;
    }
    if (xlmToStroops(amount) > balanceStroops) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['insufficient-balance'] };
    }
    return { feeStroops: this.timing.baseFeeStroops, ok: true };
  }

  /**
   * Simulate the deploy fee. Verifies the WASM hash when the workshop provides
   * the bundle, simulates an upload when the hash is not on-chain yet, and
   * otherwise simulates the same create/constructor-or-init path as runDeploy.
   */
  private async previewDeploy(
    args: readonly SorobanValue[],
    options: PreviewOptions | undefined,
  ): Promise<PreviewResult> {
    const account = await this.getAccount();
    if (!account.funded) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE.unfunded };
    }
    if (options?.wasmHash === undefined || options.wasmBase64 === undefined) {
      return { feeStroops: this.timing.baseFeeStroops, ok: true };
    }
    const normalizedHash = options.wasmHash.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(normalizedHash)) {
      return { feeStroops: null, ok: false, errorKey: 'errors.workshop.wasm-hash' };
    }
    let wasm: Uint8Array;
    try {
      wasm = decodeBase64(options.wasmBase64);
    } catch {
      return { feeStroops: null, ok: false, errorKey: 'errors.workshop.wasm-hash' };
    }
    if (bytesToHex(this.sdk.hash(wasm)) !== normalizedHash) {
      return { feeStroops: null, ok: false, errorKey: 'errors.workshop.wasm-hash' };
    }
    let scArgs: ScVal[];
    try {
      scArgs = args.map((arg) => toScVal(this.sdk, arg));
    } catch {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    if (!this.wallet.hasWallet()) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE.unfunded };
    }
    const source = this.wallet.getAddress();
    const rpcAccount = await this.fetchSourceAccount(source);
    const wasmHashBytes = hexToBytes(normalizedHash);
    const exists = await this.wasmExists(normalizedHash);
    if (!exists) {
      const upload = await this.previewOperationFee(
        rpcAccount,
        this.sdk.Operation.uploadContractWasm({ wasm }),
      );
      if (!upload.ok) return { feeStroops: null, ok: false, errorKey: upload.errorKey };
      return { feeStroops: upload.feeStroops, ok: true };
    }
    const salt = this.randomBytes(config.network.deploySaltBytes);
    const address = this.sdk.Address.fromString(source);
    if (scArgs.length > 0) {
      const constructorFee = await this.previewOperationFee(
        rpcAccount,
        this.sdk.Operation.createCustomContract({
          address,
          wasmHash: wasmHashBytes,
          salt,
          constructorArgs: scArgs,
        }),
      );
      if (constructorFee.ok) return { feeStroops: constructorFee.feeStroops, ok: true };
      const createFee = await this.previewOperationFee(
        rpcAccount,
        this.sdk.Operation.createCustomContract({
          address,
          wasmHash: wasmHashBytes,
          salt,
        }),
      );
      if (!createFee.ok) {
        return { feeStroops: null, ok: false, errorKey: constructorFee.errorKey };
      }
      const contractId = contractIdFor(this.sdk, source, salt, this.networkPassphrase);
      const initFee = await this.previewOperationFee(
        rpcAccount,
        this.sdk.Operation.invokeContractFunction({
          contract: contractId,
          function: 'init',
          args: scArgs,
        }),
      );
      if (!initFee.ok) return { feeStroops: null, ok: false, errorKey: initFee.errorKey };
      return {
        feeStroops: (BigInt(createFee.feeStroops) + BigInt(initFee.feeStroops)).toString(),
        ok: true,
      };
    }
    const createFee = await this.previewOperationFee(
      rpcAccount,
      this.sdk.Operation.createCustomContract({
        address,
        wasmHash: wasmHashBytes,
        salt,
      }),
    );
    if (!createFee.ok) return { feeStroops: null, ok: false, errorKey: createFee.errorKey };
    return { feeStroops: createFee.feeStroops, ok: true };
  }

  /** Simulate one operation and return base + resource fee when it succeeds. */
  private async previewOperationFee(
    account: Awaited<ReturnType<StellarRpc['getAccount']>>,
    operation: XdrOperation,
  ): Promise<
    | { readonly ok: true; readonly feeStroops: string }
    | { readonly ok: false; readonly errorKey: string }
  > {
    const builder = new this.sdk.TransactionBuilder(account, {
      fee: this.timing.baseFeeStroops,
      networkPassphrase: this.networkPassphrase,
    });
    builder.setTimeout(this.timing.txTimeBoundsSeconds);
    builder.addOperation(operation);
    const simulation = await requestWithRetry(this.context, () =>
      this.rpc.simulateTransaction(builder.build()),
    );
    if (this.sdk.rpc.Api.isSimulationError(simulation)) {
      return {
        ok: false,
        errorKey: FXAA_NOT_FOUND.test(simulation.error)
          ? ERROR_KEY_BY_CODE['contract-not-found']
          : ERROR_KEY_BY_CODE['simulation-failed'],
      };
    }
    if (!this.sdk.rpc.Api.isSimulationSuccess(simulation)) {
      return { ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    let fee = this.timing.baseFeeStroops;
    try {
      fee = (BigInt(simulation.minResourceFee || '0') + BigInt(fee)).toString();
    } catch {
      // Keep the classic base fee estimate when the node returns malformed data.
    }
    return { ok: true, feeStroops: fee };
  }

  private async previewInvoke(
    target: string,
    args: readonly SorobanValue[],
  ): Promise<PreviewResult> {
    if (!this.sdk.StrKey.isValidContract(target)) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['contract-not-found'] };
    }
    const fnArg = args[0];
    if (!fnArg || fnArg.type !== 'string' || fnArg.value.trim().length === 0) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    let scArgs: ScVal[];
    try {
      scArgs = args.slice(1).map((arg) => toScVal(this.sdk, arg));
    } catch {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    if (!this.wallet.hasWallet()) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE.unfunded };
    }
    const source = this.wallet.getAddress();
    const account = await this.fetchSourceAccount(source);
    const operation = this.sdk.Operation.invokeContractFunction({
      contract: target,
      function: fnArg.value,
      args: scArgs,
    });
    const builder = new this.sdk.TransactionBuilder(account, {
      fee: this.timing.baseFeeStroops,
      networkPassphrase: this.networkPassphrase,
    });
    builder.setTimeout(this.timing.txTimeBoundsSeconds);
    builder.addOperation(operation);
    const simulation = await requestWithRetry(this.context, () =>
      this.rpc.simulateTransaction(builder.build()),
    );
    if (this.sdk.rpc.Api.isSimulationError(simulation)) {
      return {
        feeStroops: null,
        ok: false,
        errorKey: FXAA_NOT_FOUND.test(simulation.error)
          ? ERROR_KEY_BY_CODE['contract-not-found']
          : ERROR_KEY_BY_CODE['simulation-failed'],
      };
    }
    if (!this.sdk.rpc.Api.isSimulationSuccess(simulation)) {
      return { feeStroops: null, ok: false, errorKey: ERROR_KEY_BY_CODE['simulation-failed'] };
    }
    let fee = this.timing.baseFeeStroops;
    try {
      fee = (BigInt(simulation.minResourceFee || '0') + BigInt(fee)).toString();
    } catch {
      // Keep the classic base fee estimate when the node returns malformed data.
    }
    return { feeStroops: fee, ok: true };
  }

  private async fetchSourceAccount(source: string): Promise<Awaited<ReturnType<StellarRpc['getAccount']>>> {
    try {
      return await requestWithRetry(this.context, () => this.rpc.getAccount(source));
    } catch (error) {
      if (isNotFoundError(error) || (error instanceof StellarError && error.code === 'unfunded')) {
        throw new StellarError('unfunded', 'Source account is not funded', {
          cause: error,
          retryable: false,
        });
      }
      throw error;
    }
  }

  private async currentLedger(ctx: PipelineContext): Promise<number> {
    const snapshot = this.ledgerWatcher.snapshot;
    if (snapshot) return snapshot.sequence;
    const latest = await requestWithRetry(ctx, () => this.rpc.getLatestLedger());
    return latest.sequence;
  }

  private syncCacheLedger(ledger: number): void {
    if (this.cacheLedger === ledger) return;
    this.cacheLedger = ledger;
    this.readCache.clear();
    this.readCacheGeneration += 1;
  }

  private clearReadCache(): void {
    this.readCache.clear();
    this.readCacheGeneration += 1;
  }

  private cacheResult(key: string, result: ContractCallResult): void {
    const limit = config.network.readCacheMaxEntries;
    if (this.readCache.size >= limit) {
      const oldest = this.readCache.keys().next().value;
      if (oldest !== undefined) this.readCache.delete(oldest);
    }
    this.readCache.set(key, result);
  }

  private async refreshBalance(): Promise<void> {
    try {
      const account = await this.getAccount();
      if (account.address.length > 0) {
        this.bus.emit({ type: 'balance', xlm: account.balanceXlm });
      }
    } catch {
      // Balance refresh is best-effort; the transaction result is authoritative.
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.network.httpTimeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new StellarError('timeout', 'Request timed out', { cause: error, retryable: true });
      }
      throw classifyError(error);
    } finally {
      clearTimeout(timer);
    }
  }

  private httpError(status: number, body: string, stage: 'account' | 'generic'): StellarError {
    if (status === 429) {
      return new StellarError('rate-limit', body || 'Rate limited', { retryable: true });
    }
    if (status >= 500) {
      return new StellarError('server', body || `Server error ${status}`, { retryable: true });
    }
    if (status === 404) {
      return new StellarError(
        stage === 'account' ? 'unfunded' : 'unreachable',
        body || 'Not found',
        { retryable: false },
      );
    }
    return new StellarError('unreachable', body || `HTTP ${status}`, { retryable: false });
  }

  private friendbotError(status: number, body: string): StellarError {
    const lower = body.toLowerCase();
    if (status === 429 || lower.includes('rate limit') || lower.includes('too many')) {
      return new StellarError('rate-limit', body || 'Rate limited', { retryable: true });
    }
    if (
      status === 400 &&
      (lower.includes('already') ||
        lower.includes('exists') ||
        lower.includes('create_account_already_exists'))
    ) {
      return new StellarError('already-funded', body || 'Account already funded', {
        retryable: false,
      });
    }
    if (lower.includes('timeout')) {
      return new StellarError('timeout', body || 'Friendbot timed out', { retryable: true });
    }
    if (status >= 500) {
      return new StellarError('server', body || 'Friendbot server error', { retryable: true });
    }
    return new StellarError('fund-failed', body || `Friendbot failed (${status})`, {
      retryable: false,
    });
  }

  private loadDeployed(): DeployedContract[] {
    if (!this.storage) return [];
    try {
      return parseDeployedContracts(this.storage.getItem(CONTRACTS_STORAGE_KEY));
    } catch {
      return [];
    }
  }

  private persistDeployed(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        CONTRACTS_STORAGE_KEY,
        JSON.stringify({ version: 1, contracts: this.deployed }),
      );
    } catch {
      // Keep the in-memory deployment record if storage is unavailable.
    }
  }
}

/** Convenience factory mirroring the class helper. */
export function createLiveStellarService(
  options: LiveStellarOptions = {},
): Promise<LiveStellarService> {
  return LiveStellarService.create(options);
}

/** Map an unknown error to its content key (wrapper kept for consumers). */
export function messageKeyFor(error: unknown): string {
  return errorKeyOf(error);
}
