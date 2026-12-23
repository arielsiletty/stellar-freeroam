/**
 * Transaction pipeline: fetch source sequence, build, simulate/assemble when
 * required, sign through the Signer boundary, submit, then poll status until
 * terminal. All work is async and never blocks the frame loop. Once a signed
 * transaction may have reached the network it is never automatically resent;
 * a timeout ends in `unknown` with the submitted hash preserved (ADR-0016).
 */
import { config } from '@core/config';
import type { EventBus, TxDetail, TxKind, TxState } from '@core/events';
import type { StellarRpc, StellarSdk } from './config';
import { classifyError, StellarError, type StellarErrorCode } from './errors';
import type { Signer } from './signer';
import type { TxHandle } from './StellarService';

type SdkOperation = ReturnType<StellarSdk['Operation']['payment']>;
type SdkSorobanData = import('@stellar/stellar-sdk').xdr.SorobanTransactionData;
type AuthEntry = import('@stellar/stellar-sdk').xdr.SorobanAuthorizationEntry;
type ErrorStage = 'account' | 'payment' | 'simulation' | 'submit' | 'contract' | 'generic';

/** Extract simulation authorization entries from either parsed or fake responses. */
function simulationAuthEntries(simulation: unknown): AuthEntry[] {
  if (typeof simulation !== 'object' || simulation === null) return [];
  const result = (simulation as Record<string, unknown>)['result'];
  if (typeof result !== 'object' || result === null) return [];
  const auth = (result as Record<string, unknown>)['auth'];
  return Array.isArray(auth) ? (auth as AuthEntry[]) : [];
}

/** True when an auth entry requires an address-credential signature for `address`. */
function isEntryForAddress(sdk: StellarSdk, entry: AuthEntry, address: string): boolean {
  const credentials = entry.credentials;
  if (credentials.type === 'sorobanCredentialsSourceAccount') return false;
  try {
    let scAddress: import('@stellar/stellar-sdk').xdr.ScAddress | undefined;
    if (credentials.type === 'sorobanCredentialsAddressWithDelegates') {
      scAddress = credentials.value.addressCredentials.address;
    } else if (credentials.type === 'sorobanCredentialsAddress' || credentials.type === 'sorobanCredentialsAddressV2') {
      scAddress = credentials.value.address;
    }
    if (!scAddress) return false;
    return sdk.Address.fromScAddress(scAddress).toString() === address;
  } catch {
    return false;
  }
}

export interface TxPipelineTiming {
  readonly txPollMs: number;
  readonly txTimeoutMs: number;
  readonly txTimeBoundsSeconds: number;
  readonly backoffBaseMs: number;
  readonly backoffMaxMs: number;
  readonly backoffJitterRatio: number;
  readonly maxRetries: number;
  readonly sdkTimeoutMs: number;
  readonly baseFeeStroops: string;
}

export interface PipelineContext {
  readonly sdk: StellarSdk;
  readonly rpc: StellarRpc;
  readonly signer: Signer;
  readonly networkPassphrase: string;
  readonly bus: EventBus;
  readonly timing: TxPipelineTiming;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now: () => number;
  readonly random: () => number;
  readonly limiter: RequestLimiter;
}

export interface TransactionRequest {
  readonly source: string;
  readonly operations: readonly SdkOperation[];
  /** Simulate and assemble Soroban footprint/resource fees before signing. */
  readonly simulate: boolean;
  readonly stage: ErrorStage;
  /** Pre-populated Soroban footprint for operations such as extendFootprintTtl. */
  readonly sorobanData?: SdkSorobanData;
}

const TERMINAL_STATES: ReadonlySet<TxState> = new Set(['success', 'failed', 'timeout', 'unknown']);

export interface CancellableTxHandle extends TxHandle {
  /** Abort before submission when the player leaves the interaction. */
  cancel(): void;
}

class TxHandleImpl implements CancellableTxHandle {
  hash: string | null = null;
  state: TxState = 'idle';
  private errorKey: string | undefined;
  private ledger: number | undefined;
  private feeStroops: string | undefined;
  private readonly listeners = new Set<(state: TxState) => void>();
  private resolveResult: ((state: TxState) => void) | null = null;
  readonly result: Promise<TxState>;
  private readonly controller = new AbortController();
  private finalized = false;
  submittedOrSent = false;

  constructor(
    readonly kind: TxKind,
    private readonly bus: EventBus,
    private readonly stage: ErrorStage,
  ) {
    this.result = new Promise<TxState>((resolve) => {
      this.resolveResult = resolve;
    });
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get cancelled(): boolean {
    return this.controller.signal.aborted;
  }

  cancel(): void {
    if (this.hash !== null || this.finalized) return;
    this.controller.abort();
  }

  /** Clear per-transaction fields before a multi-step handle starts its next transaction. */
  resetForNextTransaction(): void {
    this.hash = null;
    this.errorKey = undefined;
    this.ledger = undefined;
    this.feeStroops = undefined;
    this.submittedOrSent = false;
  }

  onState(listener: (state: TxState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setHash(hash: string): void {
    this.hash = hash;
  }

  setFee(fee: string): void {
    this.feeStroops = fee;
  }

  setLedger(ledger: number): void {
    this.ledger = ledger;
  }

  setErrorKey(errorKey: string): void {
    this.errorKey = errorKey;
  }

  transition(state: TxState, errorKey?: string): void {
    if (this.finalized) return;
    this.state = state;
    if (errorKey !== undefined) this.errorKey = errorKey;
    for (const listener of [...this.listeners]) listener(state);
    this.emitEvent(state);
    if (TERMINAL_STATES.has(state)) this.finalize();
  }

  fail(error: unknown): void {
    if (this.finalized) return;
    const stellarError =
      error instanceof StellarError
        ? error
        : classifyError(error, { stage: this.stage });
    if (stellarError.code === 'tx-cancelled') {
      this.transition('failed', stellarError.errorKey);
      return;
    }
    if (this.hash !== null && stellarError.retryable && this.submittedOrSent) {
      // The signed transaction may have reached the network: preserve the hash
      // and never resend; the outcome is unknown.
      this.transition('unknown', stellarError.errorKey);
      return;
    }
    this.transition('failed', stellarError.errorKey);
  }

  private emitEvent(state: TxState): void {
    const detail: TxDetail = {
      hash: this.hash ?? '',
      kind: this.kind,
      ...(this.ledger !== undefined ? { ledger: this.ledger } : {}),
      ...(this.feeStroops !== undefined ? { feeStroops: this.feeStroops } : {}),
      ...(this.errorKey !== undefined ? { errorKey: this.errorKey } : {}),
    };
    const hasDetail = this.hash !== null || this.ledger !== undefined || this.feeStroops !== undefined || this.errorKey !== undefined;
    this.bus.emit({ type: 'tx', kind: this.kind, state, ...(hasDetail ? { detail } : {}) });
  }

  private finalize(): void {
    if (this.finalized) return;
    this.finalized = true;
    const resolve = this.resolveResult;
    this.resolveResult = null;
    resolve?.(this.state);
  }
}

/** Bounded request queue: at most `max` RPC calls in flight. */
export class RequestLimiter {
  private active = 0;
  private readonly queue: Array<{
    readonly run: () => void;
    readonly reject: (error: unknown) => void;
    readonly signal?: AbortSignal;
    readonly onAbort?: () => void;
  }> = [];

  constructor(private readonly max: number) {
    if (max < 1) throw new RangeError('RequestLimiter max must be at least 1');
  }

  get inFlight(): number {
    return this.active;
  }

  get pending(): number {
    return this.queue.length;
  }

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
    }
    return new Promise<T>((resolve, reject) => {
      const start = (): void => {
        this.active += 1;
        let pending: Promise<T>;
        try {
          pending = task();
        } catch (error) {
          this.release();
          reject(error);
          return;
        }
        void pending.then(
          (value) => {
            this.release();
            resolve(value);
          },
          (error: unknown) => {
            this.release();
            reject(error);
          },
        );
      };
      if (this.active < this.max) {
        start();
        return;
      }
      const entry: {
        run: () => void;
        reject: (error: unknown) => void;
        signal?: AbortSignal;
        onAbort?: () => void;
      } = { run: start, reject };
      if (signal) {
        const onAbort = (): void => {
          const index = this.queue.indexOf(entry);
          if (index >= 0) this.queue.splice(index, 1);
          reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
        };
        entry.signal = signal;
        entry.onAbort = onAbort;
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.queue.push(entry);
    });
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (!next) return;
    if (next.signal && next.onAbort) next.signal.removeEventListener('abort', next.onAbort);
    next.run();
  }
}

/** Exponential backoff with bounded random jitter in [-ratio, +ratio]. */
export function computeBackoff(
  attempt: number,
  random: () => number,
  baseMs: number,
  maxMs: number,
  jitterRatio: number,
): number {
  const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  const jitter = (random() * 2 - 1) * jitterRatio * raw;
  return Math.max(0, Math.min(maxMs, Math.round(raw + jitter)));
}

/** Run a read-only RPC call through the limiter with transient retries. */
export async function requestWithRetry<T>(
  ctx: Pick<PipelineContext, 'limiter' | 'timing' | 'random' | 'sleep'>,
  task: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  let attempt = 0;
  for (;;) {
    if (signal?.aborted) {
      throw new StellarError('tx-cancelled', 'Request cancelled', { retryable: false });
    }
    try {
      return await ctx.limiter.run(task, signal);
    } catch (error) {
      if (signal?.aborted) {
        throw new StellarError('tx-cancelled', 'Request cancelled', { retryable: false });
      }
      const classified = error instanceof StellarError ? error : classifyError(error);
      if (!classified.retryable || attempt >= ctx.timing.maxRetries) throw classified;
      const delay = computeBackoff(
        attempt,
        ctx.random,
        ctx.timing.backoffBaseMs,
        ctx.timing.backoffMaxMs,
        ctx.timing.backoffJitterRatio,
      );
      attempt += 1;
      await ctx.sleep(delay, signal);
    }
  }
}

/**
 * Execute a transaction for an existing handle. When `finalizeOnSuccess` is
 * false the caller (multi-step deploy) continues with another transaction on
 * the same handle; failures always finalize.
 */
export async function executeTransaction(
  ctx: PipelineContext,
  handle: TxHandleImpl,
  request: TransactionRequest,
  finalizeOnSuccess: boolean,
): Promise<TxState> {
  try {
    // A stale account sequence is rejected by the network before inclusion
    // (txBadSeq on send). That is a definitive rejection, not an ambiguous
    // submitted transaction, so the pipeline may rebuild from a fresh account
    // sequence and try again. Any other failure follows the ambiguity policy.
    for (let sequenceAttempt = 0; ; sequenceAttempt += 1) {
      handle.resetForNextTransaction();
      handle.transition('preparing');
      assertNotCancelled(handle);

      const account = await requestWithRetry(
        ctx,
        () => ctx.rpc.getAccount(request.source),
        handle.signal,
      ).catch((error: unknown) => {
        throw mapAccountError(error);
      });
      assertNotCancelled(handle);

      const builder = new ctx.sdk.TransactionBuilder(account, {
        fee: ctx.timing.baseFeeStroops,
        networkPassphrase: ctx.networkPassphrase,
      });
      builder.setTimeout(ctx.timing.txTimeBoundsSeconds);
      for (const operation of request.operations) builder.addOperation(operation);
      if (request.sorobanData !== undefined) builder.setSorobanData(request.sorobanData);
      let transaction = builder.build();
      assertNotCancelled(handle);

      if (request.simulate) {
        const simulation = await requestWithRetry(
          ctx,
          () => ctx.rpc.simulateTransaction(transaction),
          handle.signal,
        ).catch((error: unknown) => {
          throw classifyError(error, { stage: 'simulation' });
        });
        assertNotCancelled(handle);
        if (ctx.sdk.rpc.Api.isSimulationError(simulation)) {
          throw new StellarError('simulation-failed', simulation.error, { retryable: false });
        }
        if (ctx.sdk.rpc.Api.isSimulationRestore(simulation)) {
          throw new StellarError('simulation-failed', 'Contract footprint restore required', { retryable: false });
        }
        if (!ctx.sdk.rpc.Api.isSimulationSuccess(simulation)) {
          throw new StellarError('simulation-failed', 'Simulation did not succeed', { retryable: false });
        }
        const authEntries = simulationAuthEntries(simulation);
        const assembled = ctx.sdk.rpc.assembleTransaction(transaction, simulation);
        const signable = authEntries.some((entry) => isEntryForAddress(ctx.sdk, entry, request.source));
        if (signable) {
          const signer = ctx.signer.signAuthEntry;
          if (!signer) {
            throw new StellarError('simulation-failed', 'Signer cannot sign authorization entries', {
              retryable: false,
            });
          }
          const latest = await requestWithRetry(
            ctx,
            () => ctx.rpc.getLatestLedger(),
            handle.signal,
          );
          assertNotCancelled(handle);
          const validUntil = latest.sequence + config.network.authEntryValidLedgers;
          const signedAuth: AuthEntry[] = [];
          for (const entry of authEntries) {
            if (!isEntryForAddress(ctx.sdk, entry, request.source)) {
              signedAuth.push(entry);
              continue;
            }
            const signed = await ctx.sdk.authorizeEntry(
              entry,
              async (_preimage: unknown, payload: Uint8Array) => signer.call(ctx.signer, payload),
              validUntil,
              ctx.networkPassphrase,
              request.source,
            );
            signedAuth.push(signed);
          }
          const operation = transaction.operations[0];
          if (transaction.operations.length === 1 && operation?.type === 'invokeHostFunction') {
            // assembleTransaction preserves explicit auth, so rebuilding with
            // signed entries replaces the unsigned simulation auth (ADR-0018).
            assembled.clearOperations();
            assembled.addOperation(
              ctx.sdk.Operation.invokeHostFunction({
                ...(operation.source !== undefined ? { source: operation.source } : {}),
                func: operation.func,
                auth: signedAuth,
              }),
            );
          }
        }
        transaction = assembled.build();
      }

      handle.transition('signing');
      assertNotCancelled(handle);
      const unsignedXdr = transaction.toXDR();
      const signedXdr = await ctx.signer.signTransaction(unsignedXdr, ctx.networkPassphrase);
      const signed = ctx.sdk.TransactionBuilder.fromXDR(signedXdr, ctx.networkPassphrase);
      if ('innerTransaction' in signed) {
        throw new StellarError('tx-rejected', 'Fee-bump transactions are not supported', { retryable: false });
      }
      const hash = bytesToHex(signed.hash());
      handle.setHash(hash);
      handle.setFee(signed.fee);
      assertNotCancelled(handle);

      handle.transition('submitted');
      handle.submittedOrSent = true;
      let sendResponse: Awaited<ReturnType<PipelineContext['rpc']['sendTransaction']>>;
      try {
        // A transport failure after handing bytes to the network is ambiguous:
        // submit once, never automatically resend a signed transaction.
        sendResponse = await ctx.limiter.run(() => ctx.rpc.sendTransaction(signed), handle.signal);
      } catch (error) {
        // Submission outcome is ambiguous for network-level failures; never resend.
        const classified = error instanceof StellarError ? error : classifyError(error, { stage: 'submit' });
        if (classified.retryable) {
          handle.transition('unknown', classified.errorKey);
          return 'unknown';
        }
        throw classified;
      }

      handle.transition('waiting');
      let sendAttempt = 0;
      while (sendResponse.status === 'TRY_AGAIN_LATER' && sendAttempt < ctx.timing.maxRetries) {
        // The node asked us to retry later; resubmit the same signed bytes only.
        const delay = computeBackoff(
          sendAttempt,
          ctx.random,
          ctx.timing.backoffBaseMs,
          ctx.timing.backoffMaxMs,
          ctx.timing.backoffJitterRatio,
        );
        sendAttempt += 1;
        await ctx.sleep(delay);
        try {
          sendResponse = await ctx.limiter.run(() => ctx.rpc.sendTransaction(signed), handle.signal);
        } catch (error) {
          const classified = error instanceof StellarError ? error : classifyError(error, { stage: 'submit' });
          if (classified.retryable) {
            handle.transition('unknown', classified.errorKey);
            return 'unknown';
          }
          throw classified;
        }
      }
      if (sendResponse.status === 'TRY_AGAIN_LATER') {
        handle.transition('unknown', 'errors.network.timeout');
        return 'unknown';
      }
      if (sendResponse.status === 'ERROR') {
        const failure = mapSendFailure(sendResponse.errorResult, request.stage, ctx.sdk);
        if (failure.code === 'sequence-mismatch' && sequenceAttempt < ctx.timing.maxRetries) {
          const delay = computeBackoff(
            sequenceAttempt,
            ctx.random,
            ctx.timing.backoffBaseMs,
            ctx.timing.backoffMaxMs,
            ctx.timing.backoffJitterRatio,
          );
          await ctx.sleep(delay, handle.signal);
          assertNotCancelled(handle);
          continue;
        }
        throw failure;
      }
      // PENDING and DUPLICATE mean the network knows about this transaction; poll.
      const outcome = await pollTransaction(ctx, handle, hash, request.stage);
      if (outcome === 'success') {
        if (finalizeOnSuccess) handle.transition('success');
        return 'success';
      }
      if (outcome === 'failed') {
        // pollTransaction already recorded the error key when known.
        handle.transition('failed');
        return 'failed';
      }
      handle.transition('unknown');
      return 'unknown';
    }
  } catch (error) {
    if (error instanceof StellarError && error.code === 'unfunded' && handle.state === 'preparing') {
      handle.fail(error);
      return handle.state;
    }
    handle.fail(error);
    return handle.state;
  }
}

function assertNotCancelled(handle: TxHandleImpl): void {
  if (handle.cancelled) {
    throw new StellarError('tx-cancelled', 'Transaction cancelled', { retryable: false });
  }
}

function mapAccountError(error: unknown): StellarError {
  const classified = error instanceof StellarError ? error : classifyError(error, { stage: 'account' });
  const message = `${error instanceof Error ? error.message : String(error)}`.toLowerCase();
  if (message.includes('not found') || message.includes('does not exist') || classified.code === 'unfunded') {
    return new StellarError('unfunded', 'Source account is not funded', { cause: error, retryable: false });
  }
  return classified;
}

function mapSendFailure(errorResult: unknown, stage: ErrorStage, sdk: StellarSdk): StellarError {
  const arm = decodeTransactionResult(errorResult, sdk);
  if (!arm) return rejectedFailure('tx-failed', 'Transaction failed');
  return mapTransactionResult(arm, stage);
}

interface XdrArm {
  readonly type: string;
  readonly fields: Record<string, unknown>;
}

function xdrArm(value: unknown): XdrArm | null {
  if (typeof value !== 'object' || value === null) return null;
  const fields = value as Record<string, unknown>;
  const type = fields['type'];
  if (typeof type !== 'string') return null;
  return { type, fields };
}

function armField(arm: XdrArm, name: string): XdrArm | null {
  return xdrArm(arm.fields[name]);
}

function rejectedFailure(code: StellarErrorCode, message: string): StellarError {
  return new StellarError(code, message, { retryable: false });
}

function decodeTransactionResult(errorResult: unknown, sdk: StellarSdk): XdrArm | null {
  const direct = xdrArm(errorResult);
  if (direct) {
    const nested = armField(direct, 'result');
    if (nested) return nested;
  }
  let encoded: string | null = null;
  if (typeof errorResult === 'string') {
    encoded = errorResult;
  } else if (typeof errorResult === 'object' && errorResult !== null) {
    const toXdr = (errorResult as Record<string, unknown>)['toXDR'];
    if (typeof toXdr === 'function') {
      try {
        const out = (toXdr as (format: string) => unknown).call(errorResult, 'base64');
        if (typeof out === 'string') encoded = out;
      } catch {
        encoded = null;
      }
    }
  }
  if (encoded === null) return null;
  try {
    const decoded = sdk.xdr.TransactionResult.fromXDR(encoded, 'base64');
    return xdrArm((decoded as unknown as Record<string, unknown>)['result']);
  } catch {
    return null;
  }
}

function mapTransactionResult(arm: XdrArm, stage: ErrorStage): StellarError {
  switch (arm.type) {
    case 'txSuccess':
      return rejectedFailure('tx-failed', 'Transaction result reported success');
    case 'txFailed':
      return mapOperationResults(arm.fields['results'], stage);
    case 'txFeeBumpInnerSuccess':
    case 'txFeeBumpInnerFailed': {
      const pair = xdrArm(arm.fields['innerResultPair']);
      const inner = pair ? armField(pair, 'result') : null;
      return inner ? mapTransactionResult(inner, stage) : rejectedFailure('tx-failed', 'Fee-bump transaction failed');
    }
    case 'txBadSeq':
    case 'txBadMinSeqAgeOrGap':
      return rejectedFailure('sequence-mismatch', 'Transaction sequence number is stale');
    case 'txNoAccount':
      return rejectedFailure('unfunded', 'Source account is not funded');
    case 'txInsufficientBalance':
      return rejectedFailure('insufficient-balance', 'Source account balance is too low');
    case 'txTooLate':
      return rejectedFailure('timeout', 'Transaction time bounds expired');
    case 'txTooEarly':
      return rejectedFailure('tx-rejected', 'Transaction time bounds are not active yet');
    case 'txMissingOperation':
    case 'txBadAuth':
    case 'txBadAuthExtra':
    case 'txInsufficientFee':
    case 'txBadSponsorship':
    case 'txMalformed':
    case 'txSorobanInvalid':
    case 'txNotSupported':
    case 'txFrozenKeyAccessed':
      return rejectedFailure('tx-rejected', 'Transaction was rejected by the network');
    default:
      return rejectedFailure('tx-failed', `Transaction failed (${arm.type})`);
  }
}

function mapOperationResults(value: unknown, stage: ErrorStage): StellarError {
  if (!Array.isArray(value)) return rejectedFailure('tx-failed', 'Transaction failed');
  for (const item of value) {
    const arm = xdrArm(item);
    if (!arm) continue;
    const mapped = mapOperationResult(arm, stage);
    if (mapped) return mapped;
  }
  return rejectedFailure('tx-failed', 'Transaction failed');
}

function mapOperationResult(arm: XdrArm, stage: ErrorStage): StellarError | null {
  switch (arm.type) {
    case 'opInner':
      return mapOperationTr(arm.fields['tr'], stage);
    case 'opNoAccount':
      return rejectedFailure('unfunded', 'Operation source account is not funded');
    case 'opBadAuth':
    case 'opNotSupported':
    case 'opTooManySubentries':
    case 'opExceededWorkLimit':
    case 'opTooManySponsoring':
      return rejectedFailure('tx-rejected', 'Operation was rejected by the network');
    default:
      return null;
  }
}

function mapOperationTr(value: unknown, stage: ErrorStage): StellarError | null {
  const arm = xdrArm(value);
  if (!arm) return null;
  switch (arm.type) {
    case 'payment':
      return mapPaymentResult(arm.fields['paymentResult']);
    case 'invokeHostFunction':
      return mapInvokeResult(arm.fields['invokeHostFunctionResult'], stage);
    case 'extendFootprintTtl':
      return mapExtendTtlResult(arm.fields['extendFootprintTtlResult'], stage);
    case 'createContract':
      return mapContractResult(arm.fields['createContractResult'], 'createContract', stage);
    case 'uploadContractWasm':
      return mapContractResult(arm.fields['uploadContractWasmResult'], 'uploadContractWasm', stage);
    default:
      return null;
  }
}

function mapPaymentResult(value: unknown): StellarError | null {
  const arm = xdrArm(value);
  if (!arm) return null;
  switch (arm.type) {
    case 'paymentSuccess':
      return null;
    case 'paymentUnderfunded':
      return rejectedFailure('insufficient-balance', 'Payment amount exceeds the available balance');
    case 'paymentNoDestination':
      return rejectedFailure('destination-missing', 'Destination account does not exist');
    default:
      return rejectedFailure('tx-rejected', 'Payment was rejected by the network');
  }
}

function mapInvokeResult(value: unknown, stage: ErrorStage): StellarError | null {
  const arm = xdrArm(value);
  if (!arm) return null;
  switch (arm.type) {
    case 'invokeHostFunctionSuccess':
      return null;
    case 'invokeHostFunctionMalformed':
      return rejectedFailure('tx-rejected', 'Contract invocation was malformed');
    default:
      return rejectedFailure(
        stage === 'contract' ? 'deploy-failed' : 'simulation-failed',
        'Contract execution failed',
      );
  }
}

function mapExtendTtlResult(value: unknown, stage: ErrorStage): StellarError | null {
  const arm = xdrArm(value);
  if (!arm) return null;
  if (arm.type === 'extendFootprintTtlSuccess') return null;
  return rejectedFailure(
    stage === 'contract' ? 'deploy-failed' : 'simulation-failed',
    'Contract TTL extension failed',
  );
}

function mapContractResult(value: unknown, prefix: string, stage: ErrorStage): StellarError | null {
  const arm = xdrArm(value);
  if (!arm) return null;
  if (arm.type === `${prefix}Success`) return null;
  if (arm.type === `${prefix}Malformed`) {
    return rejectedFailure('tx-rejected', 'Contract operation was malformed');
  }
  return rejectedFailure(stage === 'contract' ? 'deploy-failed' : 'tx-failed', 'Contract operation failed');
}

async function pollTransaction(
  ctx: PipelineContext,
  handle: TxHandleImpl,
  hash: string,
  stage: ErrorStage,
): Promise<'success' | 'failed' | 'unknown'> {
  const deadline = ctx.now() + ctx.timing.txTimeoutMs;
  for (;;) {
    if (ctx.now() >= deadline) {
      handle.transition('unknown', 'errors.network.timeout');
      return 'unknown';
    }
    // Cancellation does not abort polling once signed bytes may be on the
    // network; resolve to success/failed or to unknown at the deadline.
    await ctx.sleep(ctx.timing.txPollMs);
    let response: Awaited<ReturnType<PipelineContext['rpc']['getTransaction']>>;
    try {
      response = await requestWithRetry(ctx, () => ctx.rpc.getTransaction(hash));
    } catch (error) {
      const classified = error instanceof StellarError ? error : classifyError(error);
      if (!classified.retryable) {
        handle.setErrorKey(classified.errorKey);
        handle.transition('unknown', classified.errorKey);
        return 'unknown';
      }
      if (ctx.now() >= deadline) {
        handle.transition('unknown', 'errors.network.timeout');
        return 'unknown';
      }
      continue;
    }
    if (response.status === ctx.sdk.rpc.Api.GetTransactionStatus.SUCCESS) {
      handle.setLedger(response.ledger);
      return 'success';
    }
    if (response.status === ctx.sdk.rpc.Api.GetTransactionStatus.FAILED) {
      const failed = mapSendFailure(response.resultXdr, stage, ctx.sdk);
      handle.setErrorKey(failed.errorKey);
      return 'failed';
    }
    if (ctx.now() >= deadline) {
      handle.transition('unknown', 'errors.network.timeout');
      return 'unknown';
    }
  }
}

export { TxHandleImpl };

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export { bytesToHex };
export type { ErrorStage };

/** Build the timing block from core config values in one place. */
export function pipelineTiming(): TxPipelineTiming {
  return {
    txPollMs: config.network.txPollSeconds * 1000,
    txTimeoutMs: config.network.txTimeoutSeconds * 1000,
    txTimeBoundsSeconds: config.network.txTimeBoundsSeconds,
    backoffBaseMs: config.network.backoffBaseMs,
    backoffMaxMs: config.network.backoffMaxMs,
    backoffJitterRatio: config.network.backoffJitterRatio,
    maxRetries: config.network.maxRetries,
    sdkTimeoutMs: config.network.sdkTimeoutMs,
    baseFeeStroops: config.network.baseFeeStroops,
  };
}
