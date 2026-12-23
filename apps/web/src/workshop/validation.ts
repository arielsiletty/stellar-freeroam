import type { FormValidation, SorobanValue, TemplateField } from './types';

const DECIMAL_INTEGER = /^-?\d+$/;
const encoder = new TextEncoder();

/** Number of UTF-8 bytes used by a string (contract string limits are byte-based). */
export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Value(char: string): number {
  return BASE32_ALPHABET.indexOf(char);
}

function decodeBase32(input: string): Uint8Array | null {
  if (input.length === 0) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < input.length; i += 1) {
    const value = base32Value(input[i] ?? '');
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return null;
  return new Uint8Array(bytes);
}

function crc16XModem(bytes: Uint8Array, length: number): number {
  let crc = 0;
  for (let i = 0; i < length; i += 1) {
    crc ^= (bytes[i] ?? 0) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) crc = ((crc << 1) ^ 0x1021) & 0xffff;
      else crc = (crc << 1) & 0xffff;
    }
  }
  return crc & 0xffff;
}

const ACCOUNT_VERSION = 6 << 3;
const CONTRACT_VERSION = 2 << 3;

/**
 * Validate a Stellar StrKey account (`G...`) or contract (`C...`) address
 * without importing the SDK: base32 payload, version byte and CRC16-XModem.
 */
export function isValidStellarAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!/^[GC][A-Z2-7]{55}$/.test(trimmed)) return false;
  const decoded = decodeBase32(trimmed);
  if (!decoded || decoded.length !== 35) return false;
  const version = decoded[0];
  if (version !== ACCOUNT_VERSION && version !== CONTRACT_VERSION) return false;
  if (version === ACCOUNT_VERSION && trimmed[0] !== 'G') return false;
  if (version === CONTRACT_VERSION && trimmed[0] !== 'C') return false;
  const checksum = crc16XModem(decoded, 33);
  const low = decoded[33] ?? 0;
  const high = decoded[34] ?? 0;
  return low === (checksum & 0xff) && high === ((checksum >> 8) & 0xff);
}

export type FieldValueParse =
  | { readonly ok: true; readonly value: SorobanValue; readonly normalized: string }
  | { readonly ok: false; readonly errorKey: string };

function fail(errorKey: string): FieldValueParse {
  return { ok: false, errorKey };
}

/** Parse and validate one typed field value against its manifest constraints. */
export function parseFieldValue(field: TemplateField, raw: string): FieldValueParse {
  const value = field.type === 'string' ? raw : raw.trim();

  if (field.type === 'bool') {
    if (value.length === 0) {
      if (!field.required) return fail('errors.workshop.required');
      return fail('errors.workshop.required');
    }
    if (value !== 'true' && value !== 'false') return fail('errors.workshop.bool');
    return {
      ok: true,
      value: { type: 'bool', value: value === 'true' },
      normalized: value,
    };
  }

  const empty = value.length === 0;
  if (empty) {
    if (field.type === 'string' && field.minLength === 0) {
      return { ok: true, value: { type: 'string', value: '' }, normalized: '' };
    }
    if (field.required || field.type === 'number' || field.type === 'address') {
      return fail('errors.workshop.required');
    }
    return fail('errors.workshop.required');
  }

  switch (field.type) {
    case 'address': {
      if (field.format !== undefined && field.format !== 'stellar-address') {
        return fail('errors.workshop.address');
      }
      if (!isValidStellarAddress(value)) return fail('errors.workshop.address');
      return {
        ok: true,
        value: { type: 'address', value },
        normalized: value,
      };
    }
    case 'number': {
      if (!DECIMAL_INTEGER.test(value)) return fail('errors.workshop.number');
      let numeric: bigint;
      try {
        numeric = BigInt(value);
      } catch {
        return fail('errors.workshop.number');
      }
      if (field.min !== undefined && numeric < BigInt(field.min)) {
        return fail('errors.workshop.range');
      }
      if (field.max !== undefined && numeric > BigInt(field.max)) {
        return fail('errors.workshop.range');
      }
      const normalized = numeric.toString();
      return {
        ok: true,
        value: { type: 'number', value: normalized },
        normalized,
      };
    }
    case 'string': {
      const bytes = utf8ByteLength(value);
      if (field.minLength !== undefined && bytes < field.minLength) {
        return fail('errors.workshop.length');
      }
      if (field.maxLength !== undefined && bytes > field.maxLength) {
        return fail('errors.workshop.length');
      }
      return {
        ok: true,
        value: { type: 'string', value },
        normalized: value,
      };
    }
  }
}

/** Validate a whole field set and return encoded Soroban arguments when valid. */
export function validateFields(
  fields: readonly TemplateField[],
  values: Readonly<Record<string, string>>,
): FormValidation {
  const errors: Record<string, string> = {};
  const normalized: Record<string, string> = {};
  const args: SorobanValue[] = [];
  for (const field of fields) {
    const parsed = parseFieldValue(field, values[field.name] ?? '');
    if (parsed.ok) {
      args.push(parsed.value);
      normalized[field.name] = parsed.normalized;
    } else {
      errors[field.name] = parsed.errorKey;
    }
  }
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: normalized,
    args: args.length === fields.length ? args : [],
  };
}

/** Inline validation for a single field. */
export function validateSingleField(
  field: TemplateField,
  raw: string,
): { readonly ok: boolean; readonly errorKey?: string } {
  const parsed = parseFieldValue(field, raw);
  return parsed.ok ? { ok: true } : { ok: false, errorKey: parsed.errorKey };
}

/** Human-readable constraint hint for a field (pure numbers, no localisation). */
export function fieldConstraintHint(field: TemplateField): string | null {
  switch (field.type) {
    case 'number': {
      if (field.min !== undefined && field.max !== undefined) return `${field.min}..${field.max}`;
      if (field.min !== undefined) return `>= ${field.min}`;
      if (field.max !== undefined) return `<= ${field.max}`;
      return null;
    }
    case 'string': {
      const min = field.minLength ?? 0;
      if (field.maxLength !== undefined) return `${min}..${field.maxLength} bytes`;
      return field.minLength !== undefined ? `>= ${min} bytes` : null;
    }
    case 'address':
      return field.defaultSource === 'wallet' ? 'wallet' : null;
    case 'bool':
      return null;
  }
}
