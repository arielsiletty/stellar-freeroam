import type {
  TemplateDefinition,
  TemplateField,
  TemplateFunction,
  TemplateManifest,
  WasmBundle,
  WorkshopFetcher,
  WorkshopFetcherResponse,
} from './types';
import { withBasePath } from '@core/baseUrl';
import { WorkshopError } from './types';

export const DEFAULT_CONTRACTS_BASE_URL = withBasePath('/contracts');

const HEX = '0123456789abcdef';
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const WASM_HASH_PATTERN = /^[0-9a-f]{64}$/;

/** Error thrown while parsing the template manifest. */
export class TemplateManifestError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(`templates.json ${path}: ${message}`);
    this.name = 'TemplateManifestError';
    this.path = path;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new TemplateManifestError(path, message);
}

function assertRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) fail(path, 'expected an object');
  return value;
}

function assertKnownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) fail(`${path}.${key}`, 'unknown field');
  }
}

function requireString(record: Record<string, unknown>, key: string, path: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${path}.${key}`, 'expected a non-empty string');
  }
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') fail(`${path}.${key}`, 'expected a string');
  return value;
}

function requireBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') fail(`${path}.${key}`, 'expected a boolean');
  return value;
}

function requireInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  minimum = 0,
): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum) {
    fail(`${path}.${key}`, `expected an integer >= ${minimum}`);
  }
  return value;
}

function optionalInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  minimum = 0,
): number | undefined {
  if (record[key] === undefined) return undefined;
  return requireInteger(record, key, path, minimum);
}

const FIELD_TYPES: readonly string[] = ['address', 'number', 'string', 'bool'];
const FIELD_KEYS = [
  'name',
  'type',
  'labelKey',
  'required',
  'defaultSource',
  'format',
  'default',
  'min',
  'max',
  'minLength',
  'maxLength',
  'lengthUnit',
] as const;
const NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const TEMPLATE_ID_PATTERN = /^[a-z][a-z0-9_-]*$/;
const DECIMAL_INTEGER_PATTERN = /^-?\d+$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const BUILDING_MODELS: readonly string[] = [
  'counter-tower',
  'lock-door-gate',
  'message-board',
  'ballot-tubes',
];
const AUTH_VALUES: readonly string[] = ['owner', 'voter', 'none'];
const EXPECTED_RETURN_PATTERN = /^[a-z][a-z0-9_]*$/;

function parseField(raw: unknown, path: string): TemplateField {
  const record = assertRecord(raw, path);
  assertKnownKeys(record, FIELD_KEYS, path);
  const name = requireString(record, 'name', path);
  if (!NAME_PATTERN.test(name)) fail(`${path}.name`, 'expected snake_case identifier');
  const type = requireString(record, 'type', path);
  if (!FIELD_TYPES.includes(type)) fail(`${path}.type`, `unsupported type ${type}`);
  const labelKey = requireString(record, 'labelKey', path);
  const required = requireBoolean(record, 'required', path);

  const defaultSource = optionalString(record, 'defaultSource', path);
  if (defaultSource !== undefined && defaultSource !== 'wallet') {
    fail(`${path}.defaultSource`, 'only "wallet" is supported');
  }
  if (defaultSource === 'wallet' && type !== 'address') {
    fail(`${path}.defaultSource`, 'wallet defaults require an address field');
  }

  const format = optionalString(record, 'format', path);
  if (format !== undefined && format !== 'stellar-address') {
    fail(`${path}.format`, 'only "stellar-address" is supported');
  }
  if (format !== undefined && type !== 'address') {
    fail(`${path}.format`, 'format is only valid for address fields');
  }

  const rawDefault = record['default'];
  let defaultValue: string | boolean | undefined;
  if (rawDefault !== undefined) {
    if (type === 'bool') {
      if (typeof rawDefault !== 'boolean') fail(`${path}.default`, 'expected a boolean default');
      defaultValue = rawDefault;
    } else if (typeof rawDefault === 'string') {
      defaultValue = rawDefault;
    } else {
      fail(`${path}.default`, 'expected a string default');
    }
  }

  const result: {
    name: string;
    type: TemplateField['type'];
    labelKey?: string;
    required: boolean;
    defaultSource?: 'wallet';
    format?: 'stellar-address';
    default?: string | boolean;
    min?: string;
    max?: string;
    minLength?: number;
    maxLength?: number;
    lengthUnit?: 'utf8-bytes';
  } = {
    name,
    type: type as TemplateField['type'],
    required,
    ...(defaultSource !== undefined ? { defaultSource: 'wallet' } : {}),
    ...(format !== undefined ? { format: 'stellar-address' } : {}),
    ...(defaultValue !== undefined ? { default: defaultValue } : {}),
  };
  if (labelKey !== undefined) result.labelKey = labelKey;

  if (result.type === 'number') {
    const min = optionalString(record, 'min', path);
    const max = optionalString(record, 'max', path);
    if (min !== undefined && !DECIMAL_INTEGER_PATTERN.test(min)) {
      fail(`${path}.min`, 'expected a decimal integer string');
    }
    if (max !== undefined && !DECIMAL_INTEGER_PATTERN.test(max)) {
      fail(`${path}.max`, 'expected a decimal integer string');
    }
    if (min !== undefined && max !== undefined && BigInt(min) > BigInt(max)) {
      fail(`${path}.min`, 'min must not exceed max');
    }
    if (defaultValue !== undefined) {
      if (typeof defaultValue !== 'string' || !DECIMAL_INTEGER_PATTERN.test(defaultValue)) {
        fail(`${path}.default`, 'number defaults must be decimal integer strings');
      }
      if (min !== undefined && BigInt(defaultValue) < BigInt(min)) {
        fail(`${path}.default`, 'default is below min');
      }
      if (max !== undefined && BigInt(defaultValue) > BigInt(max)) {
        fail(`${path}.default`, 'default is above max');
      }
    }
    const disallowed = ['minLength', 'maxLength', 'lengthUnit'].filter(
      (key) => record[key] !== undefined,
    );
    if (disallowed.length > 0) fail(`${path}.${disallowed[0] ?? ''}`, 'not valid for numbers');
    if (min !== undefined) result.min = min;
    if (max !== undefined) result.max = max;
  } else if (result.type === 'string') {
    const minLength = optionalInteger(record, 'minLength', path);
    const maxLength = optionalInteger(record, 'maxLength', path);
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) {
      fail(`${path}.minLength`, 'minLength must not exceed maxLength');
    }
    const lengthUnit = optionalString(record, 'lengthUnit', path);
    if (lengthUnit !== undefined && lengthUnit !== 'utf8-bytes') {
      fail(`${path}.lengthUnit`, 'only "utf8-bytes" is supported');
    }
    if (
      typeof defaultValue === 'string' &&
      maxLength !== undefined &&
      new TextEncoder().encode(defaultValue).length > maxLength
    ) {
      fail(`${path}.default`, 'default exceeds maxLength bytes');
    }
    const disallowed = ['min', 'max'].filter((key) => record[key] !== undefined);
    if (disallowed.length > 0) fail(`${path}.${disallowed[0] ?? ''}`, 'not valid for strings');
    if (minLength !== undefined) result.minLength = minLength;
    if (maxLength !== undefined) result.maxLength = maxLength;
    if (lengthUnit !== undefined) result.lengthUnit = 'utf8-bytes';
  } else if (result.type === 'address') {
    const disallowed = ['min', 'max', 'minLength', 'maxLength', 'lengthUnit'].filter(
      (key) => record[key] !== undefined,
    );
    if (disallowed.length > 0) fail(`${path}.${disallowed[0] ?? ''}`, 'not valid for addresses');
  } else {
    const disallowed = ['min', 'max', 'minLength', 'maxLength', 'lengthUnit'].filter(
      (key) => record[key] !== undefined,
    );
    if (disallowed.length > 0) fail(`${path}.${disallowed[0] ?? ''}`, 'not valid for booleans');
  }

  if (result.labelKey === undefined) {
    fail(`${path}.labelKey`, 'expected a label key');
  }
  const requiredLabel = result.labelKey;
  return {
    name: result.name,
    type: result.type,
    labelKey: requiredLabel,
    required: result.required,
    ...(result.defaultSource !== undefined ? { defaultSource: result.defaultSource } : {}),
    ...(result.format !== undefined ? { format: result.format } : {}),
    ...(result.default !== undefined ? { default: result.default } : {}),
    ...(result.min !== undefined ? { min: result.min } : {}),
    ...(result.max !== undefined ? { max: result.max } : {}),
    ...(result.minLength !== undefined ? { minLength: result.minLength } : {}),
    ...(result.maxLength !== undefined ? { maxLength: result.maxLength } : {}),
    ...(result.lengthUnit !== undefined ? { lengthUnit: result.lengthUnit } : {}),
  };
}

function ensureUniqueNames(fields: readonly TemplateField[], path: string): void {
  const seen = new Set<string>();
  for (const field of fields) {
    if (seen.has(field.name)) fail(`${path}.${field.name}`, 'duplicate field name');
    seen.add(field.name);
  }
}

function parseFunction(raw: unknown, path: string): TemplateFunction {
  const record = assertRecord(raw, path);
  assertKnownKeys(
    record,
    ['name', 'labelKey', 'mutates', 'auth', 'args', 'returns'],
    path,
  );
  const name = requireString(record, 'name', path);
  if (!NAME_PATTERN.test(name)) fail(`${path}.name`, 'expected snake_case identifier');
  const labelKey = requireString(record, 'labelKey', path);
  const mutates = requireBoolean(record, 'mutates', path);
  const auth = requireString(record, 'auth', path);
  if (!AUTH_VALUES.includes(auth)) fail(`${path}.auth`, `unsupported auth ${auth}`);
  if (mutates && auth === 'none') fail(`${path}.auth`, 'mutating functions require auth');
  if (!mutates && auth !== 'none') fail(`${path}.auth`, 'read-only functions must use auth "none"');
  const returns = requireString(record, 'returns', path);
  if (!EXPECTED_RETURN_PATTERN.test(returns)) fail(`${path}.returns`, 'unsupported return type');
  const rawArgs = record['args'];
  if (!Array.isArray(rawArgs)) fail(`${path}.args`, 'expected an array');
  const args = rawArgs.map((entry, index) => parseField(entry, `${path}.args[${index}]`));
  ensureUniqueNames(args, `${path}.args`);
  return {
    name,
    labelKey,
    mutates,
    auth: auth as TemplateFunction['auth'],
    args,
    returns,
  };
}

function parseInvoke(
  raw: unknown,
  path: string,
  functions: readonly TemplateFunction[],
): { readonly fn: string; readonly args: readonly TemplateField[] } {
  const record = assertRecord(raw, path);
  assertKnownKeys(record, ['fn', 'args'], path);
  const fnName = requireString(record, 'fn', path);
  const fn = functions.find((entry) => entry.name === fnName);
  if (!fn) fail(`${path}.fn`, `unknown function ${fnName}`);
  assertRecord(raw, path);
  const rawArgs = record['args'];
  if (!Array.isArray(rawArgs)) fail(`${path}.args`, 'expected an array');
  const args: TemplateField[] = [];
  for (let index = 0; index < rawArgs.length; index++) {
    const argPath = `${path}.args[${index}]`;
    const rawArg = assertRecord(rawArgs[index], argPath);
    assertKnownKeys(rawArg, ['name', 'type', 'defaultSource', 'default'], argPath);
    const name = requireString(rawArg, 'name', argPath);
    const fnArg = fn.args.find((entry) => entry.name === name);
    if (!fnArg) fail(`${argPath}.name`, `argument ${name} is not declared on ${fnName}`);
    const type = requireString(rawArg, 'type', argPath);
    if (type !== fnArg.type) {
      fail(`${argPath}.type`, `argument ${name} type does not match function ${fnName}`);
    }
    const defaultSource = optionalString(rawArg, 'defaultSource', argPath);
    if (defaultSource !== undefined) {
      if (defaultSource !== 'wallet') fail(`${argPath}.defaultSource`, 'only "wallet" is supported');
      if (type !== 'address') fail(`${argPath}.defaultSource`, 'wallet defaults require an address');
    }
    const rawDefault = rawArg['default'];
    let override: string | boolean | undefined;
    if (rawDefault !== undefined) {
      if (type === 'bool') {
        if (typeof rawDefault !== 'boolean') fail(`${argPath}.default`, 'expected boolean');
        override = rawDefault;
      } else {
        if (typeof rawDefault !== 'string') fail(`${argPath}.default`, 'expected string');
        if (type === 'number' && !DECIMAL_INTEGER_PATTERN.test(rawDefault)) {
          fail(`${argPath}.default`, 'number defaults must be integer strings');
        }
        override = rawDefault;
      }
    }
    args.push({
      ...fnArg,
      ...(defaultSource !== undefined ? { defaultSource: 'wallet' as const } : {}),
      ...(override !== undefined ? { default: override } : {}),
    });
  }
  for (const fnArg of fn.args) {
    if (!args.some((entry) => entry.name === fnArg.name)) {
      fail(`${path}.args`, `missing argument ${fnArg.name} for ${fnName}`);
    }
  }
  return { fn: fnName, args };
}

function parseTemplate(raw: unknown, path: string): TemplateDefinition {
  const record = assertRecord(raw, path);
  assertKnownKeys(
    record,
    [
      'id',
      'name',
      'nameKey',
      'descriptionKey',
      'version',
      'wasmFile',
      'wasmHash',
      'wasmSize',
      'sourceFile',
      'schema',
      'functions',
      'invoke',
      'buildingModel',
      'learningCardId',
      'invokeLearningCardId',
    ],
    path,
  );
  const id = requireString(record, 'id', path);
  if (!TEMPLATE_ID_PATTERN.test(id)) fail(`${path}.id`, 'expected kebab or snake identifier');
  const name = requireString(record, 'name', path);
  const nameKey = requireString(record, 'nameKey', path);
  const descriptionKey = requireString(record, 'descriptionKey', path);
  const version = requireString(record, 'version', path);
  if (!SEMVER_PATTERN.test(version)) fail(`${path}.version`, 'expected semver x.y.z');
  const wasmFile = requireString(record, 'wasmFile', path);
  if (!/^[a-z0-9_]+\.wasm$/.test(wasmFile)) fail(`${path}.wasmFile`, 'expected a local .wasm file');
  const wasmHash = requireString(record, 'wasmHash', path);
  if (!WASM_HASH_PATTERN.test(wasmHash)) {
    fail(`${path}.wasmHash`, 'expected 64 lowercase hex characters');
  }
  const wasmSize = requireInteger(record, 'wasmSize', path, 1);
  const sourceFile = requireString(record, 'sourceFile', path);
  if (
    sourceFile.startsWith('/') ||
    sourceFile.includes('..') ||
    !sourceFile.endsWith('.rs') ||
    !sourceFile.startsWith('sources/')
  ) {
    fail(`${path}.sourceFile`, 'expected a safe source path under sources/');
  }
  const schemaRecord = assertRecord(record['schema'], `${path}.schema`);
  assertKnownKeys(schemaRecord, ['fields'], `${path}.schema`);
  const rawFields = schemaRecord['fields'];
  if (!Array.isArray(rawFields) || rawFields.length === 0) {
    fail(`${path}.schema.fields`, 'expected a non-empty array');
  }
  const fields = rawFields.map((entry, index) =>
    parseField(entry, `${path}.schema.fields[${index}]`),
  );
  ensureUniqueNames(fields, `${path}.schema.fields`);

  const rawFunctions = record['functions'];
  if (!Array.isArray(rawFunctions) || rawFunctions.length === 0) {
    fail(`${path}.functions`, 'expected a non-empty array');
  }
  const functions = rawFunctions.map((entry, index) =>
    parseFunction(entry, `${path}.functions[${index}]`),
  );
  const seenFunctions = new Set<string>();
  for (const fn of functions) {
    if (seenFunctions.has(fn.name)) fail(`${path}.functions`, `duplicate function ${fn.name}`);
    seenFunctions.add(fn.name);
  }
  const invoke = parseInvoke(record['invoke'], `${path}.invoke`, functions);
  const buildingModel = requireString(record, 'buildingModel', path);
  if (!BUILDING_MODELS.includes(buildingModel)) {
    fail(`${path}.buildingModel`, `unsupported model ${buildingModel}`);
  }
  const learningCardId = requireString(record, 'learningCardId', path);
  const invokeLearningCardId = requireString(record, 'invokeLearningCardId', path);

  return {
    id,
    name,
    nameKey,
    descriptionKey,
    version,
    wasmFile,
    wasmHash,
    wasmSize,
    sourceFile,
    schema: { fields },
    functions,
    invoke,
    buildingModel: buildingModel as TemplateDefinition['buildingModel'],
    learningCardId,
    invokeLearningCardId,
  };
}

/** Parse and strictly validate `public/contracts/templates.json`. */
export function parseTemplateManifest(raw: unknown): TemplateManifest {
  const record = assertRecord(raw, '$');
  assertKnownKeys(record, ['schemaVersion', 'network', 'templates'], '$');
  const schemaVersion = record['schemaVersion'];
  if (schemaVersion !== 1) fail('$.schemaVersion', 'expected schemaVersion 1');
  const network = record['network'];
  if (network !== 'testnet') fail('$.network', 'only the testnet manifest is supported');
  const rawTemplates = record['templates'];
  if (!Array.isArray(rawTemplates) || rawTemplates.length === 0) {
    fail('$.templates', 'expected a non-empty array');
  }
  const templates = rawTemplates.map((entry, index) =>
    parseTemplate(entry, `$.templates[${index}]`),
  );
  const ids = new Set<string>();
  const models = new Set<string>();
  for (const template of templates) {
    if (ids.has(template.id)) fail('$.templates', `duplicate template id ${template.id}`);
    ids.add(template.id);
    if (models.has(template.buildingModel)) {
      fail('$.templates', `duplicate building model ${template.buildingModel}`);
    }
    models.add(template.buildingModel);
  }
  return { schemaVersion: 1, network: 'testnet', templates };
}

export function getTemplate(
  manifest: TemplateManifest,
  templateId: string,
): TemplateDefinition | undefined {
  return manifest.templates.find((template) => template.id === templateId);
}

export async function fetchTemplateManifest(
  baseUrl = DEFAULT_CONTRACTS_BASE_URL,
  fetcher: WorkshopFetcher = defaultFetcher,
): Promise<TemplateManifest> {
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  let response: WorkshopFetcherResponse;
  try {
    response = await fetcher(`${base}/templates.json`);
  } catch (error: unknown) {
    throw new WorkshopError(
      'errors.workshop.manifest',
      `Unable to fetch template manifest: ${String(error)}`,
    );
  }
  if (!response.ok) {
    throw new WorkshopError('errors.workshop.manifest', 'Template manifest is unavailable');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await response.text()) as unknown;
  } catch (error: unknown) {
    throw new TemplateManifestError('$', `invalid JSON: ${String(error)}`);
  }
  return parseTemplateManifest(raw);
}

/** Encode bytes to base64 without relying on Buffer or btoa availability. */
export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64_ALPHABET[first >> 2] ?? '';
    output += BASE64_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)] ?? '';
    output +=
      second === undefined
        ? '='
        : (BASE64_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)] ?? '');
    output += third === undefined ? '=' : BASE64_ALPHABET[third & 0x3f] ?? '';
  }
  return output;
}

export function bytesToHex(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index++) {
    const value = bytes[index] ?? 0;
    output += `${HEX[value >> 4] ?? '0'}${HEX[value & 0x0f] ?? '0'}`;
  }
  return output;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new WorkshopError('errors.workshop.wasm-load', 'Web Crypto is unavailable');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export interface LoadWasmOptions {
  readonly baseUrl?: string;
  readonly fetcher?: WorkshopFetcher;
  readonly digest?: (bytes: Uint8Array) => Promise<string>;
}

/**
 * Fetch a template's WASM, verify byte size and SHA-256 against the manifest,
 * and return base64 for `deployTemplate`. Any mismatch blocks deployment.
 */
export async function loadVerifiedTemplateWasm(
  template: TemplateDefinition,
  options: LoadWasmOptions = {},
): Promise<WasmBundle> {
  const base = (options.baseUrl ?? DEFAULT_CONTRACTS_BASE_URL).replace(/\/$/, '');
  const fetcher = options.fetcher ?? defaultFetcher;
  let response: WorkshopFetcherResponse;
  try {
    response = await fetcher(`${base}/${template.wasmFile}`);
  } catch (error: unknown) {
    throw new WorkshopError(
      'errors.workshop.wasm-load',
      `Unable to fetch ${template.wasmFile}: ${String(error)}`,
    );
  }
  if (!response.ok) {
    throw new WorkshopError(
      'errors.workshop.wasm-load',
      `Template wasm ${template.wasmFile} is unavailable`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== template.wasmSize) {
    throw new WorkshopError(
      'errors.workshop.wasm-size',
      `WASM size mismatch: expected ${template.wasmSize}, got ${bytes.byteLength}`,
    );
  }
  const hash = await (options.digest ?? sha256Hex)(bytes);
  if (hash.toLowerCase() !== template.wasmHash) {
    throw new WorkshopError(
      'errors.workshop.wasm-hash',
      `WASM hash mismatch for ${template.id}: expected ${template.wasmHash}, got ${hash}`,
    );
  }
  return { bytes, base64: bytesToBase64(bytes), hash };
}

export async function fetchTemplateSource(
  template: TemplateDefinition,
  options: { readonly baseUrl?: string; readonly fetcher?: WorkshopFetcher } = {},
): Promise<string> {
  const base = (options.baseUrl ?? DEFAULT_CONTRACTS_BASE_URL).replace(/\/$/, '');
  const fetcher = options.fetcher ?? defaultFetcher;
  let response: WorkshopFetcherResponse;
  try {
    response = await fetcher(`${base}/${template.sourceFile}`);
  } catch (error: unknown) {
    throw new WorkshopError(
      'errors.workshop.source',
      `Unable to fetch ${template.sourceFile}: ${String(error)}`,
    );
  }
  if (!response.ok) {
    throw new WorkshopError(
      'errors.workshop.source',
      `Source preview ${template.sourceFile} is unavailable`,
    );
  }
  return await response.text();
}

function defaultFetcher(input: string): Promise<WorkshopFetcherResponse> {
  if (typeof fetch !== 'function') {
    return Promise.reject(new Error('fetch is unavailable'));
  }
  return fetch(input).then((response) => ({
    ok: response.ok,
    status: response.status,
    arrayBuffer: () => response.arrayBuffer(),
    text: () => response.text(),
  }));
}
