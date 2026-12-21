/**
 * Verify the contract template manifest and artifacts.
 *
 * Run from the repository root after `stellar contract build --out-dir ...`:
 *   node apps/web/scripts/verify-contracts.ts
 *
 * This script validates the manifest shape, checks that each declared WASM
 * SHA-256 and byte size matches the committed artifact, ensures only relative
 * artifact paths are used, and keeps the public read-only source previews in
 * sync with the Rust contract sources.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..', '..', '..');
const PUBLIC_CONTRACTS_DIR = resolve(REPO_ROOT, 'apps', 'web', 'public', 'contracts');
const MANIFEST_PATH = resolve(PUBLIC_CONTRACTS_DIR, 'templates.json');
const RUST_CONTRACTS_DIR = resolve(REPO_ROOT, 'contracts');

const EXPECTED_TEMPLATE_IDS = ['counter', 'lock-door', 'message-board', 'ballot'] as const;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const WASM_HASH_PATTERN = /^[0-9a-f]{64}$/;
const INTEGER_PATTERN = /^-?\d+$/;
const FIELD_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const LEARNING_CARD_PATTERN = /^lm\.[a-z0-9-]+$/;
const FIELD_TYPES = new Set(['address', 'number', 'string', 'bool']);
const AUTH_MODES = new Set(['none', 'owner', 'voter']);
const RETURN_TYPES = new Set(['number', 'string', 'bool', 'vote_counts']);
const SAFE_PATH_SEGMENTS = /^[A-Za-z0-9._/-]+$/;

type JsonObject = Record<string, unknown>;

function fail(message: string): never {
  throw new Error(message);
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireObject(value: unknown, context: string): JsonObject {
  if (!isRecord(value)) fail(`${context}: expected an object`);
  return value;
}

function requireString(record: JsonObject, key: string, context: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`${context}.${key}: expected a non-empty string`);
  }
  return value;
}

function requireBoolean(record: JsonObject, key: string, context: string): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') fail(`${context}.${key}: expected a boolean`);
  return value;
}

function requireInteger(record: JsonObject, key: string, context: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`${context}.${key}: expected a non-negative integer`);
  }
  return value;
}

function requireIntegerString(value: unknown, context: string): bigint {
  if (typeof value !== 'string' || !INTEGER_PATTERN.test(value)) {
    fail(`${context}: expected a base-10 integer string`);
  }
  return BigInt(value);
}

function resolveInside(baseDir: string, relativePath: string, context: string): string {
  if (relativePath.trim().length === 0) fail(`${context}: path is empty`);
  if (!SAFE_PATH_SEGMENTS.test(relativePath)) {
    fail(`${context}: path contains unsupported characters`);
  }
  if (isAbsolute(relativePath)) fail(`${context}: path must be relative`);
  const resolved = resolve(baseDir, relativePath);
  const relativeToBase = relative(baseDir, resolved);
  if (relativeToBase.startsWith('..') || isAbsolute(relativeToBase)) {
    fail(`${context}: path escapes ${baseDir}`);
  }
  return resolved;
}

function validateDefaultValue(
  type: string,
  rawDefault: unknown,
  context: string,
  constraints?: { readonly min?: bigint; readonly max?: bigint; readonly minLength?: number; readonly maxLength?: number },
): void {
  switch (type) {
    case 'number': {
      const value = requireIntegerString(rawDefault, `${context}.default`);
      if (constraints?.min !== undefined && value < constraints.min) {
        fail(`${context}.default: value ${value.toString()} is below min`);
      }
      if (constraints?.max !== undefined && value > constraints.max) {
        fail(`${context}.default: value ${value.toString()} is above max`);
      }
      return;
    }
    case 'string': {
      if (typeof rawDefault !== 'string') fail(`${context}.default: expected a string`);
      const byteLength = Buffer.byteLength(rawDefault, 'utf8');
      if (constraints?.minLength !== undefined && byteLength < constraints.minLength) {
        fail(`${context}.default: byte length ${byteLength} is below minLength`);
      }
      if (constraints?.maxLength !== undefined && byteLength > constraints.maxLength) {
        fail(`${context}.default: byte length ${byteLength} is above maxLength`);
      }
      return;
    }
    case 'bool':
      if (typeof rawDefault !== 'boolean') fail(`${context}.default: expected a boolean`);
      return;
    case 'address':
      if (typeof rawDefault !== 'string' || rawDefault.trim().length === 0) {
        fail(`${context}.default: expected an address string`);
      }
      return;
    default:
      fail(`${context}: unsupported type "${type}"`);
  }
}

function validateField(raw: unknown, context: string): void {
  const field = requireObject(raw, context);
  const name = requireString(field, 'name', context);
  if (!FIELD_NAME_PATTERN.test(name)) fail(`${context}.name: invalid identifier "${name}"`);
  const type = requireString(field, 'type', context);
  if (!FIELD_TYPES.has(type)) fail(`${context}.type: unsupported field type "${type}"`);
  const labelKey = requireString(field, 'labelKey', context);
  if (!labelKey.startsWith('workshop.')) {
    fail(`${context}.labelKey: expected a "workshop." content key`);
  }
  requireBoolean(field, 'required', context);

  let constraints:
    | {
        readonly min?: bigint;
        readonly max?: bigint;
        readonly minLength?: number;
        readonly maxLength?: number;
      }
    | undefined;

  if (type === 'number') {
    const min = requireIntegerString(field['min'], `${context}.min`);
    const max = requireIntegerString(field['max'], `${context}.max`);
    if (min > max) fail(`${context}: min must not exceed max`);
    constraints = { min, max };
  } else if (type === 'string') {
    const minLength = requireInteger(field, 'minLength', context);
    const maxLength = requireInteger(field, 'maxLength', context);
    if (minLength > maxLength) fail(`${context}: minLength must not exceed maxLength`);
    const lengthUnit = requireString(field, 'lengthUnit', context);
    if (lengthUnit !== 'utf8-bytes') {
      fail(`${context}.lengthUnit: expected "utf8-bytes" to match Rust String::len`);
    }
    constraints = { minLength, maxLength };
  } else if (type === 'address') {
    const format = requireString(field, 'format', context);
    if (format !== 'stellar-address') fail(`${context}.format: expected "stellar-address"`);
    const defaultSource = field['defaultSource'];
    if (defaultSource !== undefined && defaultSource !== 'wallet') {
      fail(`${context}.defaultSource: expected "wallet"`);
    }
    if (defaultSource === 'wallet' && 'default' in field) {
      fail(`${context}: address field cannot combine defaultSource "wallet" with a static default`);
    }
  }

  const hasDefault = 'default' in field;
  const hasWalletSource = type === 'address' && field['defaultSource'] === 'wallet';
  if (hasDefault) {
    validateDefaultValue(type, field['default'], context, constraints);
  } else if (!hasWalletSource) {
    fail(`${context}: missing default or defaultSource "wallet"`);
  }
}

function validateFunction(raw: unknown, context: string): { readonly name: string; readonly argTypes: readonly string[] } {
  const fn = requireObject(raw, context);
  const name = requireString(fn, 'name', context);
  if (!FIELD_NAME_PATTERN.test(name)) fail(`${context}.name: invalid function identifier "${name}"`);
  requireString(fn, 'labelKey', context);
  const mutates = requireBoolean(fn, 'mutates', context);
  const auth = requireString(fn, 'auth', context);
  if (!AUTH_MODES.has(auth)) fail(`${context}.auth: unsupported auth mode "${auth}"`);
  if (mutates && auth === 'none') {
    fail(`${context}: mutating function must require authorization`);
  }
  if (!mutates && auth !== 'none') {
    fail(`${context}: read-only function must use auth "none"`);
  }
  const returns = requireString(fn, 'returns', context);
  if (!RETURN_TYPES.has(returns)) fail(`${context}.returns: unsupported return type "${returns}"`);
  const rawArgs = fn['args'];
  if (!Array.isArray(rawArgs)) fail(`${context}.args: expected an array`);
  const argTypes: string[] = [];
  for (const [index, arg] of (rawArgs as readonly unknown[]).entries()) {
    validateField(arg, `${context}.args[${index}]`);
    argTypes.push((arg as JsonObject)['type'] as string);
  }
  return { name, argTypes };
}

async function verifyTemplate(raw: unknown, index: number, seenIds: Set<string>, seenModels: Set<string>): Promise<string> {
  const context = `templates[${index}]`;
  const template = requireObject(raw, context);
  const id = requireString(template, 'id', context);
  if (seenIds.has(id)) fail(`${context}.id: duplicate template id "${id}"`);
  seenIds.add(id);

  requireString(template, 'name', context);
  requireString(template, 'nameKey', context);
  requireString(template, 'descriptionKey', context);
  const version = requireString(template, 'version', context);
  if (!SEMVER_PATTERN.test(version)) fail(`${context}.version: expected semver, got "${version}"`);

  const wasmFile = requireString(template, 'wasmFile', context);
  const wasmPath = resolveInside(PUBLIC_CONTRACTS_DIR, wasmFile, `${context}.wasmFile`);
  const wasmHash = requireString(template, 'wasmHash', context);
  if (!WASM_HASH_PATTERN.test(wasmHash)) {
    fail(`${context}.wasmHash: expected 64 lowercase hex characters`);
  }
  const wasmSize = requireInteger(template, 'wasmSize', context);
  if (wasmSize === 0) fail(`${context}.wasmSize: must be greater than zero`);

  const wasmBytes = await readFile(wasmPath);
  if (wasmBytes.length !== wasmSize) {
    fail(`${context}.wasmSize: manifest says ${wasmSize} bytes, artifact has ${wasmBytes.length}`);
  }
  const actualHash = createHash('sha256').update(wasmBytes).digest('hex');
  if (actualHash !== wasmHash) {
    fail(`${context}.wasmHash: manifest says ${wasmHash}, artifact sha256 is ${actualHash}`);
  }

  const sourceFile = requireString(template, 'sourceFile', context);
  const sourcePath = resolveInside(PUBLIC_CONTRACTS_DIR, sourceFile, `${context}.sourceFile`);
  const publicSource = await readFile(sourcePath, 'utf8');
  const rustSourcePath = resolve(RUST_CONTRACTS_DIR, id, 'src', 'lib.rs');
  const rustSource = await readFile(rustSourcePath, 'utf8');
  if (publicSource !== rustSource) {
    fail(`${context}.sourceFile: public source preview differs from contracts/${id}/src/lib.rs`);
  }
  if (!publicSource.includes('#![no_std]')) {
    fail(`${context}.sourceFile: source must use #![no_std]`);
  }
  if (/\bunsafe\b/.test(publicSource)) {
    fail(`${context}.sourceFile: source must not contain unsafe code`);
  }

  const schema = requireObject(template['schema'], `${context}.schema`);
  const fields = schema['fields'];
  if (!Array.isArray(fields) || fields.length === 0) {
    fail(`${context}.schema.fields: expected a non-empty array`);
  }
  for (const [fieldIndex, field] of (fields as readonly unknown[]).entries()) {
    validateField(field, `${context}.schema.fields[${fieldIndex}]`);
  }

  const rawFunctions = template['functions'];
  if (!Array.isArray(rawFunctions) || rawFunctions.length === 0) {
    fail(`${context}.functions: expected a non-empty array`);
  }
  const functions = new Map<string, readonly string[]>();
  for (const [fnIndex, rawFn] of (rawFunctions as readonly unknown[]).entries()) {
    const fn = validateFunction(rawFn, `${context}.functions[${fnIndex}]`);
    if (functions.has(fn.name)) fail(`${context}.functions: duplicate function "${fn.name}"`);
    functions.set(fn.name, fn.argTypes);
  }

  const invoke = requireObject(template['invoke'], `${context}.invoke`);
  const invokeFn = requireString(invoke, 'fn', `${context}.invoke`);
  const expectedArgTypes = functions.get(invokeFn);
  if (expectedArgTypes === undefined) {
    fail(`${context}.invoke.fn: "${invokeFn}" is not declared in functions`);
  }
  const invokeArgs = invoke['args'];
  if (!Array.isArray(invokeArgs)) fail(`${context}.invoke.args: expected an array`);
  const invokeArgList = invokeArgs as readonly unknown[];
  if (invokeArgList.length !== expectedArgTypes.length) {
    fail(
      `${context}.invoke.args: expected ${expectedArgTypes.length} argument(s) for ${invokeFn}, got ${invokeArgList.length}`,
    );
  }
  for (const [argIndex, rawArg] of invokeArgList.entries()) {
    const argContext = `${context}.invoke.args[${argIndex}]`;
    const arg = requireObject(rawArg, argContext);
    const type = requireString(arg, 'type', argContext);
    if (type !== expectedArgTypes[argIndex]) {
      fail(`${argContext}.type: expected "${expectedArgTypes[argIndex]}", got "${type}"`);
    }
    if (type === 'address') {
      const defaultSource = arg['defaultSource'];
      if (defaultSource !== 'wallet') {
        fail(`${argContext}.defaultSource: expected "wallet"`);
      }
      if ('default' in arg) fail(`${argContext}: wallet-derived address cannot have a static default`);
    } else {
      if (!('default' in arg)) fail(`${argContext}: missing default`);
      validateDefaultValue(type, arg['default'], argContext);
    }
  }

  const buildingModel = requireString(template, 'buildingModel', context);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(buildingModel)) {
    fail(`${context}.buildingModel: expected a kebab-case model id`);
  }
  if (seenModels.has(buildingModel)) {
    fail(`${context}.buildingModel: duplicate model id "${buildingModel}"`);
  }
  seenModels.add(buildingModel);

  const learningCardId = requireString(template, 'learningCardId', context);
  if (!LEARNING_CARD_PATTERN.test(learningCardId)) {
    fail(`${context}.learningCardId: expected an "lm.*" id`);
  }
  const invokeLearningCardId = requireString(template, 'invokeLearningCardId', context);
  if (!LEARNING_CARD_PATTERN.test(invokeLearningCardId)) {
    fail(`${context}.invokeLearningCardId: expected an "lm.*" id`);
  }

  console.info(
    `[ok] ${id} v${version}: ${wasmFile} ${wasmSize} bytes sha256=${wasmHash} (${functions.size} functions)`,
  );
  return id;
}

async function main(): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  } catch (error) {
    fail(`Unable to read ${MANIFEST_PATH}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const manifest = requireObject(parsed, 'templates.json');
  if (manifest['schemaVersion'] !== 1) {
    fail('templates.json.schemaVersion: expected 1');
  }
  if (manifest['network'] !== 'testnet') {
    fail('templates.json.network: expected "testnet"');
  }
  const rawTemplates = manifest['templates'];
  if (!Array.isArray(rawTemplates)) fail('templates.json.templates: expected an array');

  const seenIds = new Set<string>();
  const seenModels = new Set<string>();
  const ids: string[] = [];
  for (const [index, rawTemplate] of (rawTemplates as readonly unknown[]).entries()) {
    ids.push(await verifyTemplate(rawTemplate, index, seenIds, seenModels));
  }
  const expected = new Set<string>(EXPECTED_TEMPLATE_IDS);
  for (const id of ids) expected.delete(id);
  if (expected.size > 0) {
    fail(`templates.json: missing required templates: ${[...expected].join(', ')}`);
  }
  if (ids.length !== EXPECTED_TEMPLATE_IDS.length) {
    fail(`templates.json: expected ${EXPECTED_TEMPLATE_IDS.length} templates, got ${ids.length}`);
  }
  console.info(`Contract artifacts verified: ${ids.length} templates match templates.json.`);
}

main().catch((error: unknown) => {
  console.error(`Contract verification failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
