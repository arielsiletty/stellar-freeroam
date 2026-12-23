import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ERROR_KEY_BY_CODE,
  StellarError,
  classifyError,
  errorKeyOf,
  isNotFoundError,
  type StellarErrorCode,
} from '@stellar/errors';

/**
 * Exhaustive compile-time list of every code. `satisfies Record<StellarErrorCode, true>`
 * fails typecheck when a code is missing from or added to the union.
 */
const ALL_CODES = {
  unfunded: true,
  'insufficient-balance': true,
  'destination-missing': true,
  'sequence-mismatch': true,
  'simulation-failed': true,
  unreachable: true,
  offline: true,
  'rate-limit': true,
  timeout: true,
  server: true,
  'tx-failed': true,
  'tx-rejected': true,
  'tx-cancelled': true,
  'contract-not-found': true,
  'deploy-failed': true,
  'swap-amount': true,
  'swap-failed': true,
  'already-funded': true,
  'fund-failed': true,
  'wallet-invalid': true,
  'wallet-missing': true,
  'wallet-storage': true,
  'sdk-load-failed': true,
} satisfies Record<StellarErrorCode, true>;

const CODES = Object.keys(ALL_CODES) as StellarErrorCode[];

const NETWORK_CODES: readonly StellarErrorCode[] = ['unreachable', 'offline', 'rate-limit', 'timeout', 'server'];

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe('ERROR_KEY_BY_CODE', () => {
  it('maps every StellarErrorCode to an errors.* content key', () => {
    const entries = Object.entries(ERROR_KEY_BY_CODE);
    expect(entries).toHaveLength(CODES.length);
    for (const code of CODES) {
      const key = ERROR_KEY_BY_CODE[code];
      expect(key).toMatch(/^errors\./);
      expect(key.length).toBeGreaterThan('errors.'.length);
      expect(Object.prototype.hasOwnProperty.call(ALL_CODES, code)).toBe(true);
    }
  });

  it('uses a unique key for every code', () => {
    const keys = Object.values(ERROR_KEY_BY_CODE);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('StellarError', () => {
  it.each(CODES)('exposes the content key and code for %s', (code) => {
    const error = new StellarError(code);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('StellarError');
    expect(error.code).toBe(code);
    expect(error.errorKey).toBe(ERROR_KEY_BY_CODE[code]);
    expect(error.errorKey).toMatch(/^errors\./);
    expect(error.message).toBe(code);
  });

  it('defaults to retryable for network codes', () => {
    for (const code of NETWORK_CODES) {
      expect(new StellarError(code).retryable).toBe(true);
    }
  });

  it('defaults to non-retryable for business codes', () => {
    const businessCodes = CODES.filter((code) => !NETWORK_CODES.includes(code));
    expect(businessCodes.length).toBeGreaterThan(0);
    for (const code of businessCodes) {
      expect(new StellarError(code).retryable).toBe(false);
    }
  });

  it('honors an explicit retryable override', () => {
    expect(new StellarError('timeout', 'custom', { retryable: false }).retryable).toBe(false);
    expect(new StellarError('tx-failed', 'custom', { retryable: true }).retryable).toBe(true);
  });

  it('keeps the message and the underlying cause', () => {
    const cause = new Error('root cause');
    const error = new StellarError('tx-failed', 'Payment failed', { cause });
    expect(error.message).toBe('Payment failed');
    expect(error.cause).toBe(cause);
  });
});

describe('errorKeyOf', () => {
  it('returns the error key of a StellarError', () => {
    expect(errorKeyOf(new StellarError('insufficient-balance'))).toBe('errors.payment.insufficient');
    expect(errorKeyOf(new StellarError('unfunded'))).toBe('errors.account.unfunded');
  });

  it('falls back to the default key for non-Stellar errors', () => {
    expect(errorKeyOf(new Error('boom'))).toBe(ERROR_KEY_BY_CODE.unreachable);
    expect(errorKeyOf('boom')).toBe(ERROR_KEY_BY_CODE.unreachable);
    expect(errorKeyOf(null)).toBe(ERROR_KEY_BY_CODE.unreachable);
    expect(errorKeyOf(undefined)).toBe(ERROR_KEY_BY_CODE.unreachable);
  });

  it('uses an explicit fallback code for non-Stellar errors', () => {
    expect(errorKeyOf(new Error('boom'), 'tx-failed')).toBe('errors.tx.failed');
    expect(errorKeyOf('boom', 'wallet-invalid')).toBe('errors.wallet.invalid');
  });
});

describe('classifyError', () => {
  it('returns an existing StellarError unchanged', () => {
    const original = new StellarError('rate-limit', 'slow down');
    expect(classifyError(original)).toBe(original);
    expect(classifyError(original, { stage: 'submit' })).toBe(original);
  });

  it('classifies TimeoutError by error name', () => {
    const error = classifyError(namedError('TimeoutError', 'signal deadline'));
    expect(error.code).toBe('timeout');
    expect(error.retryable).toBe(true);
  });

  it('classifies AbortError by error name as a request timeout', () => {
    const error = classifyError(namedError('AbortError', 'The operation was aborted'));
    expect(error.code).toBe('timeout');
    expect(error.retryable).toBe(true);
  });

  it('classifies timeout text', () => {
    expect(classifyError(new Error('Request timed out')).code).toBe('timeout');
    expect(classifyError(new Error('connect ETIMEDOUT')).code).toBe('timeout');
  });

  it('classifies explicit cancellation', () => {
    const raw = new Error('User cancelled the transaction');
    const error = classifyError(raw);
    expect(error.code).toBe('tx-cancelled');
    expect(error.retryable).toBe(false);
    expect(error.cause).toBe(raw);
  });

  it('classifies offline text', () => {
    const error = classifyError(new Error('Device is offline'));
    expect(error.code).toBe('offline');
    expect(error.retryable).toBe(true);
  });

  it('classifies insufficient balance and underfunded failures', () => {
    expect(classifyError(new Error('insufficient balance')).code).toBe('insufficient-balance');
    expect(classifyError(new Error('op_underfunded')).code).toBe('insufficient-balance');
    expect(classifyError('tx_insufficient_balance').code).toBe('insufficient-balance');
  });

  it('classifies missing destination failures', () => {
    expect(classifyError(new Error('op_no_destination')).code).toBe('destination-missing');
    expect(classifyError(new Error('destination account is invalid')).code).toBe('destination-missing');
  });

  it('classifies sequence mismatch failures', () => {
    expect(classifyError(new Error('tx_bad_seq')).code).toBe('sequence-mismatch');
    expect(classifyError(new Error('badseq')).code).toBe('sequence-mismatch');
    expect(classifyError(new Error('bad seq number')).code).toBe('sequence-mismatch');
  });

  it('classifies rate limit failures', () => {
    const error = classifyError(new Error('429 Too Many Requests'));
    expect(error.code).toBe('rate-limit');
    expect(error.retryable).toBe(true);
  });

  it('classifies simulation and host errors', () => {
    expect(classifyError(new Error('HostError: trapped')).code).toBe('simulation-failed');
    expect(classifyError(new Error('simulation failed')).code).toBe('simulation-failed');
    expect(classifyError(new Error('InvokeHostFunction failed')).code).toBe('simulation-failed');
  });

  it('classifies 404 not-found errors by stage', () => {
    const raw = new Error('account not found');
    const account = classifyError(raw, { stage: 'account' });
    expect(account.code).toBe('unfunded');
    expect(account.retryable).toBe(false);
    expect(classifyError(raw, { stage: 'contract' }).code).toBe('contract-not-found');
    expect(classifyError(raw, { stage: 'payment' }).code).toBe('destination-missing');
    expect(classifyError(raw).code).toBe('destination-missing');
  });

  it('classifies not-found object codes and statuses', () => {
    expect(classifyError({ code: 404, message: 'missing' }).code).toBe('destination-missing');
    expect(classifyError({ status: 404, message: 'no such entry' }).code).toBe('destination-missing');
    expect(classifyError({ response: { status: 404 }, message: 'gone' }).code).toBe('destination-missing');
  });

  it('classifies network fetch failures as unreachable', () => {
    for (const message of [
      'Failed to fetch',
      'TypeError: fetch failed',
      'connect ECONNREFUSED 127.0.0.1:8000',
      'socket hang up: ECONNRESET',
      'NetworkError when attempting to fetch resource',
      'getaddrinfo ENOTFOUND soroban-testnet.stellar.org',
    ]) {
      const error = classifyError(new Error(message));
      expect(error.code).toBe('unreachable');
      expect(error.retryable).toBe(true);
    }
  });

  it('classifies 5xx server failures', () => {
    for (const message of ['request failed with 503', 'HTTP 500', '502 bad gateway', 'service unavailable']) {
      const error = classifyError(new Error(message));
      expect(error.code).toBe('server');
      expect(error.retryable).toBe(true);
    }
  });

  it('classifies object status 5xx failures', () => {
    const error = classifyError({ response: { status: 503 }, message: 'upstream problem' });
    expect(error.code).toBe('server');
    expect(error.retryable).toBe(true);
  });

  it('falls back by stage for unrecognized failures', () => {
    const raw = new Error('unexpected weird condition');
    expect(classifyError(raw, { stage: 'account' }).code).toBe('unfunded');
    expect(classifyError(raw, { stage: 'payment' }).code).toBe('tx-rejected');
    expect(classifyError(raw, { stage: 'simulation' }).code).toBe('simulation-failed');
    expect(classifyError(raw, { stage: 'contract' }).code).toBe('contract-not-found');
    expect(classifyError(raw, { stage: 'submit' }).code).toBe('unreachable');
    expect(classifyError(raw, { stage: 'generic' }).code).toBe('unreachable');
  });

  it('falls back to a retryable unreachable error for generic failures', () => {
    const raw = new Error('unexpected weird condition');
    const error = classifyError(raw);
    expect(error.code).toBe('unreachable');
    expect(error.retryable).toBe(true);
    expect(error.cause).toBe(raw);
    expect(error.errorKey).toBe(ERROR_KEY_BY_CODE.unreachable);
  });

  it('classifies string failures', () => {
    expect(classifyError('op_no_destination').code).toBe('destination-missing');
    expect(classifyError('Failed to fetch').code).toBe('unreachable');
  });

  it('classifies non-Error primitives as generic unreachable', () => {
    expect(classifyError(42).code).toBe('unreachable');
    expect(classifyError(undefined).code).toBe('unreachable');
    expect(classifyError(null).code).toBe('unreachable');
  });
});

describe('isNotFoundError', () => {
  it('detects not-found strings', () => {
    expect(isNotFoundError('Account not found')).toBe(true);
    expect(isNotFoundError('could not obtain ledger entry')).toBe(true);
    expect(isNotFoundError('entry does not exist')).toBe(true);
    expect(isNotFoundError('missing value')).toBe(true);
    expect(isNotFoundError('HTTP 404')).toBe(true);
  });

  it('detects codes, statuses and nested response statuses', () => {
    expect(isNotFoundError({ code: 404 })).toBe(true);
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(isNotFoundError({ response: { status: 404 } })).toBe(true);
  });

  it('detects not-found messages on error objects', () => {
    expect(isNotFoundError(new Error('account not found'))).toBe(true);
    expect(isNotFoundError(new Error('missing value for key'))).toBe(true);
    expect(isNotFoundError(new Error('404'))).toBe(true);
  });

  it('returns false for other failures and primitives', () => {
    expect(isNotFoundError('all good')).toBe(false);
    expect(isNotFoundError(new Error('boom'))).toBe(false);
    expect(isNotFoundError({ code: 500 })).toBe(false);
    expect(isNotFoundError({ status: 500 })).toBe(false);
    expect(isNotFoundError({ response: { status: 500 } })).toBe(false);
    expect(isNotFoundError(null)).toBe(false);
    expect(isNotFoundError(undefined)).toBe(false);
    expect(isNotFoundError(42)).toBe(false);
  });
});

/** Candidate locations for the player-facing error content, relative to the test cwd. */
const errorsJsonPath = [
  resolve(process.cwd(), 'public/content/errors.json'),
  resolve(process.cwd(), 'apps/web/public/content/errors.json'),
  resolve(process.cwd(), '../public/content/errors.json'),
].find((candidate) => existsSync(candidate));

function lookupDottedKey(root: unknown, dottedKey: string): unknown {
  let current: unknown = root;
  for (const part of dottedKey.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function lookupErrorKey(root: unknown, locale: 'id' | 'en', dottedKey: string): unknown {
  if (typeof root !== 'object' || root === null) return undefined;
  const record = root as Record<string, unknown>;
  const container = record['errors'];
  if (typeof container === 'object' && container !== null) {
    const localeMap = (container as Record<string, unknown>)[locale];
    if (typeof localeMap === 'object' && localeMap !== null) {
      const localized = lookupDottedKey(localeMap, dottedKey);
      if (typeof localized === 'string') return localized;
    }
  }
  const topLevel = lookupDottedKey(root, dottedKey);
  return typeof topLevel === 'string' ? topLevel : undefined;
}

describe.skipIf(errorsJsonPath === undefined)('errors.json content keys', () => {
  it('defines a non-empty message for every error key in both locales', () => {
    if (errorsJsonPath === undefined) throw new Error('Expected errors.json to exist');
    const parsed: unknown = JSON.parse(readFileSync(errorsJsonPath, 'utf8'));
    for (const locale of ['id', 'en'] as const) {
      for (const key of Object.values(ERROR_KEY_BY_CODE)) {
        const value = lookupErrorKey(parsed, locale, key);
        expect(typeof value, `missing ${locale} content key ${key}`).toBe('string');
        if (typeof value === 'string') {
          expect(value.trim().length, `empty ${locale} content key ${key}`).toBeGreaterThan(0);
        }
      }
    }
  });
});
