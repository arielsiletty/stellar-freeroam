/**
 * Typed Stellar failures and their mapping to content message keys.
 *
 * Modules never surface raw SDK strings to players. Every classified failure
 * carries an i18n key from the table below.
 */
export type StellarErrorCode =
  | 'unfunded'
  | 'insufficient-balance'
  | 'destination-missing'
  | 'sequence-mismatch'
  | 'simulation-failed'
  | 'unreachable'
  | 'offline'
  | 'rate-limit'
  | 'timeout'
  | 'server'
  | 'tx-failed'
  | 'tx-rejected'
  | 'tx-cancelled'
  | 'contract-not-found'
  | 'deploy-failed'
  | 'swap-amount'
  | 'swap-failed'
  | 'already-funded'
  | 'fund-failed'
  | 'wallet-invalid'
  | 'wallet-missing'
  | 'wallet-storage'
  | 'sdk-load-failed';

export const ERROR_KEY_BY_CODE: Readonly<Record<StellarErrorCode, string>> = {
  unfunded: 'errors.account.unfunded',
  'insufficient-balance': 'errors.payment.insufficient',
  'destination-missing': 'errors.payment.destination',
  'sequence-mismatch': 'errors.tx.sequence',
  'simulation-failed': 'errors.simulation.failed',
  unreachable: 'errors.network.unreachable',
  offline: 'errors.network.offline',
  'rate-limit': 'errors.network.rate-limit',
  timeout: 'errors.network.timeout',
  server: 'errors.network.server',
  'tx-failed': 'errors.tx.failed',
  'tx-rejected': 'errors.tx.rejected',
  'tx-cancelled': 'errors.tx.cancelled',
  'contract-not-found': 'errors.contract.not-found',
  'deploy-failed': 'errors.deploy.failed',
  'swap-amount': 'errors.swap.amount',
  'swap-failed': 'errors.swap.failed',
  'already-funded': 'errors.fund.already-funded',
  'fund-failed': 'errors.fund.failed',
  'wallet-invalid': 'errors.wallet.invalid',
  'wallet-missing': 'errors.wallet.missing',
  'wallet-storage': 'errors.wallet.storage',
  'sdk-load-failed': 'errors.sdk.load',
};

export class StellarError extends Error {
  readonly code: StellarErrorCode;
  readonly errorKey: string;
  readonly retryable: boolean;

  constructor(code: StellarErrorCode, message?: string, options?: { cause?: unknown; retryable?: boolean }) {
    super(message ?? code, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'StellarError';
    this.code = code;
    this.errorKey = ERROR_KEY_BY_CODE[code];
    this.retryable = options?.retryable ?? (code === 'unreachable' || code === 'offline' || code === 'rate-limit' || code === 'timeout' || code === 'server');
  }
}

export function errorKeyOf(error: unknown, fallback: StellarErrorCode = 'unreachable'): string {
  if (error instanceof StellarError) return error.errorKey;
  return ERROR_KEY_BY_CODE[fallback];
}

/** Detect a 404 / missing-ledger-entry failure from RPC, Horizon, or fetch. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error === 'string') return /not found|could not obtain|does not exist|missing value|404/i.test(error);
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  const directCode = record['code'];
  const directStatus = record['status'];
  const response = record['response'];
  const responseStatus =
    typeof response === 'object' && response !== null
      ? (response as Record<string, unknown>)['status']
      : undefined;
  if (directCode === 404 || directStatus === 404 || responseStatus === 404) return true;
  return /not found|could not obtain|does not exist|missing value|\b404\b/i.test(textOf(error));
}

export interface ClassifyContext {
  /** Stage that produced the failure, used to pick account/payment keys. */
  readonly stage?: 'account' | 'payment' | 'simulation' | 'submit' | 'contract' | 'generic';
}

function nameOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const name = (error as Record<string, unknown>)['name'];
  return typeof name === 'string' ? name.toLowerCase() : '';
}

function textOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const message = record['message'];
    const code = record['code'];
    const response = record['response'];
    const responseStatus = typeof response === 'object' && response !== null ? (response as Record<string, unknown>)['status'] : undefined;
    const topStatus = record['status'];
    const name = record['name'];
    const status = typeof responseStatus === 'number' ? responseStatus : typeof topStatus === 'number' ? topStatus : undefined;
    const parts = [
      typeof message === 'string' ? message : '',
      typeof code === 'string' || typeof code === 'number' ? String(code) : '',
      typeof name === 'string' ? name : '',
      typeof status === 'number' ? String(status) : '',
    ];
    return parts.join(' ');
  }
  return '';
}

/** Map a raw SDK, RPC, Horizon, or network failure to a typed error. */
export function classifyError(error: unknown, context: ClassifyContext = {}): StellarError {
  if (error instanceof StellarError) return error;
  const text = textOf(error).toLowerCase();
  const stage = context.stage ?? 'generic';
  const has = (...needles: string[]): boolean => needles.some((needle) => text.includes(needle));
  const name = nameOf(error);

  // Explicit cancellation is raised as `StellarError('tx-cancelled')` and is
  // returned above. A bare AbortError/TimeoutError reaching this point is a
  // request-level deadline from a fetch/RPC client, not a player cancellation.
  if (name === 'timeouterror' || name === 'aborterror') {
    return new StellarError('timeout', text, { cause: error, retryable: true });
  }
  if (has('cancel')) {
    return new StellarError('tx-cancelled', text, { cause: error, retryable: false });
  }
  if (has('timeout', 'timed out', 'etimedout', 'abort')) {
    return new StellarError('timeout', text, { cause: error, retryable: true });
  }
  if (has('offline') || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return new StellarError('offline', text, { cause: error, retryable: true });
  }
  if (has('insufficient', 'unfunded', 'underfunded', 'op_underfunded', 'balance is not sufficient', 'tx_insufficient_balance')) {
    return new StellarError('insufficient-balance', text, { cause: error, retryable: false });
  }
  if (has('destination', 'op_no_destination', 'no destination')) {
    return new StellarError('destination-missing', text, { cause: error, retryable: false });
  }
  if (has('bad seq', 'badseq', 'tx_bad_seq', 'sequence')) {
    return new StellarError('sequence-mismatch', text, { cause: error, retryable: false });
  }
  if (has('rate limit', 'rate_limit', 'too many requests', '429')) {
    return new StellarError('rate-limit', text, { cause: error, retryable: true });
  }
  if (has('simulation', 'simulate', 'hosterror', 'invokehostfunction')) {
    return new StellarError('simulation-failed', text, { cause: error, retryable: false });
  }
  if (has('failed to fetch', 'networkerror', 'econnrefused', 'enotfound', 'econnreset', 'unreachable', 'fetch failed', 'load failed')) {
    return new StellarError('unreachable', text, { cause: error, retryable: true });
  }
  if (has('not found', 'notfound', 'does not exist', 'missing', '404') || (stage === 'account' && has('account'))) {
    if (stage === 'account') return new StellarError('unfunded', text, { cause: error, retryable: false });
    if (stage === 'contract') return new StellarError('contract-not-found', text, { cause: error, retryable: false });
    return new StellarError('destination-missing', text, { cause: error, retryable: false });
  }
  if (has(' 500', ' 502', ' 503', ' 504', 'internal error', 'server error', 'bad gateway', 'service unavailable')) {
    return new StellarError('server', text, { cause: error, retryable: true });
  }
  if (stage === 'account') return new StellarError('unfunded', text, { cause: error, retryable: false });
  if (stage === 'payment') return new StellarError('tx-rejected', text, { cause: error, retryable: false });
  if (stage === 'simulation') return new StellarError('simulation-failed', text, { cause: error, retryable: false });
  if (stage === 'contract') return new StellarError('contract-not-found', text, { cause: error, retryable: false });
  return new StellarError('unreachable', text, { cause: error, retryable: true });
}
