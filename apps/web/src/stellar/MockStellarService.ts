/**
 * Deterministic in-memory implementation of StellarService.
 *
 * Used for offline play, UI/test work, CI, and demos. It shares the conformance
 * suite with the live service (ADR-0010). Latency and failures are injectable.
 */

import { config } from '@core/config';
import { bus as defaultBus, type EventBus, type TxDetail, type TxState } from '@core/events';
import { StellarError, errorKeyOf } from './errors';
import { normalizePositiveAmount, stroopsToXlm, xlmToStroops } from './money';
import { testnetEndpoints } from './StellarService';
import type {
  AccountSnapshot,
  ContractCallResult,
  DeployedContract,
  LedgerSnapshot,
  NetworkStatus,
  PreviewResult,
  SorobanValue,
  StellarService,
  TxHandle,
  TxStatusResult,
} from './StellarService';

export type MockFailureKind =
  | 'unfunded'
  | 'insufficient-balance'
  | 'destination-missing'
  | 'sequence-mismatch'
  | 'simulation-failed'
  | 'unreachable'
  | 'timeout';

export interface MockOptions {
  /** Simulated base latency in milliseconds. Defaults to config.mock.latencyMs. */
  readonly latencyMs?: number;
  /** Latency jitter in milliseconds. Defaults to config.mock.jitterMs. */
  readonly jitterMs?: number;
  /** Ledger close interval in seconds. Defaults to config.mock.ledgerIntervalSeconds. */
  readonly ledgerIntervalSeconds?: number;
  /** Starting balance for a newly funded account, in XLM. Defaults to 10000. */
  readonly startingBalanceXlm?: string;
  /** Injectable random source for deterministic tests. */
  readonly random?: () => number;
  /** Injectable timer source, used by ledger ticks. */
  readonly setTimer?: (fn: () => void, ms: number) => number;
  readonly clearTimer?: (id: number) => void;
  /** Disable the ledger timer entirely (tests drive `tickLedger` manually). */
  readonly manualLedger?: boolean;
  /** Injectable event bus; defaults to the process-wide bus. */
  readonly bus?: EventBus;
}

class MutableTxHandle implements TxHandle {
  hash: string | null = null;
  state: TxState = 'idle';
  readonly kind: 'fund' | 'payment' | 'deploy' | 'invoke';
  ledger: number | undefined;
  feeStroops: string | undefined;
  errorKey: string | undefined;
  private readonly listeners = new Set<(state: TxState) => void>();
  private resolveResult: ((state: TxState) => void) | null = null;
  private finalized = false;
  private readonly onUpdate: ((handle: MutableTxHandle) => void) | undefined;
  readonly result: Promise<TxState>;

  constructor(
    kind: 'fund' | 'payment' | 'deploy' | 'invoke',
    private readonly bus: EventBus,
    onUpdate?: (handle: MutableTxHandle) => void,
  ) {
    this.kind = kind;
    this.onUpdate = onUpdate;
    this.result = new Promise<TxState>((resolve) => {
      this.resolveResult = resolve;
    });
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

  setLedger(ledger: number): void {
    this.ledger = ledger;
  }

  setFee(feeStroops: string): void {
    this.feeStroops = feeStroops;
  }

  cancel(): void {
    if (this.finalized) return;
    // Cancellation only applies before signing/submission. Once bytes may have
    // reached the network the outcome is resolved by lookup, never resent.
    if (this.state !== 'idle' && this.state !== 'preparing' && this.state !== 'signing') return;
    this.setState('failed', new StellarError('tx-cancelled', 'Transaction cancelled').errorKey);
  }

  setState(state: TxState, errorKey?: string): void {
    if (this.finalized) return;
    this.state = state;
    if (errorKey !== undefined) this.errorKey = errorKey;
    this.onUpdate?.(this);
    for (const listener of [...this.listeners]) listener(state);
    const detail: TxDetail = {
      hash: this.hash ?? '',
      kind: this.kind,
      ...(this.ledger !== undefined ? { ledger: this.ledger } : {}),
      ...(this.feeStroops !== undefined ? { feeStroops: this.feeStroops } : {}),
      ...(this.errorKey !== undefined ? { errorKey: this.errorKey } : {}),
    };
    const hasDetail =
      this.hash !== null ||
      this.ledger !== undefined ||
      this.feeStroops !== undefined ||
      this.errorKey !== undefined;
    this.bus.emit({
      type: 'tx',
      kind: this.kind,
      state,
      ...(hasDetail ? { detail } : {}),
    });
    if (state === 'success' || state === 'failed' || state === 'timeout' || state === 'unknown') {
      this.finalized = true;
      const resolve = this.resolveResult;
      this.resolveResult = null;
      resolve?.(state);
    }
  }
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const HEX = '0123456789abcdef';

/** Deterministic pseudo-address/hash generator, seeded per service instance. */
class DeterministicGenerator {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  next(): number {
    // xorshift32
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }

  address(): string {
    let out = 'G';
    for (let i = 0; i < 55; i += 1) {
      out += BASE32[this.next() % BASE32.length] ?? 'A';
    }
    return out;
  }

  hash(): string {
    let out = '';
    for (let i = 0; i < 64; i += 1) {
      out += HEX[this.next() % HEX.length] ?? '0';
    }
    return out;
  }

  contractId(): string {
    let out = 'C';
    for (let i = 0; i < 55; i += 1) {
      out += BASE32[this.next() % BASE32.length] ?? 'A';
    }
    return out;
  }
}

export class MockStellarService implements StellarService {
  readonly networkPassphrase = testnetEndpoints.networkPassphrase;

  private readonly latencyMs: number;
  private readonly jitterMs: number;
  private readonly ledgerIntervalSeconds: number;
  private readonly startingBalance: bigint;
  private readonly random: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => number;
  private readonly clearTimer: (id: number) => void;
  private readonly manualLedger: boolean;
  private readonly bus: EventBus;

  private readonly generator: DeterministicGenerator;
  private address: string | null = null;
  private secret: string | null = null;
  private funded = false;
  private balanceStroops = 0n;
  private sequence = 0n;
  private ledgerSequence = 1000;
  private ledgerTimer: number | null = null;
  private readonly ledgerListeners = new Set<(ledger: LedgerSnapshot) => void>();
  private readonly contracts = new Map<string, DeployedContract>();
  private readonly contractState = new Map<string, SorobanValue>();
  private readonly failures: MockFailureKind[] = [];
  private readonly statuses = new Map<string, TxStatusResult>();
  private reachable = true;
  private pendingTimers = new Set<number>();
  private nextTimerId = 1;

  constructor(options: MockOptions = {}) {
    this.latencyMs = options.latencyMs ?? config.mock.latencyMs;
    this.jitterMs = options.jitterMs ?? config.mock.jitterMs;
    this.ledgerIntervalSeconds =
      options.ledgerIntervalSeconds ?? config.mock.ledgerIntervalSeconds;
    this.startingBalance = xlmToStroops(
      options.startingBalanceXlm ?? config.network.friendbotAmountXlm,
    );
    this.random = options.random ?? Math.random;
    this.manualLedger = options.manualLedger ?? false;
    this.bus = options.bus ?? defaultBus;
    this.setTimer =
      options.setTimer ??
      ((fn, ms) => {
        const id = this.nextTimerId++;
        this.pendingTimers.add(id);
        return Number(setTimeout(fn, ms));
      });
    this.clearTimer =
      options.clearTimer ??
      ((id) => {
        this.pendingTimers.delete(id);
        clearTimeout(id);
      });
    this.generator = new DeterministicGenerator(0x51e11a2);
    if (!this.manualLedger) this.scheduleLedgerTick();
  }

  // ---- test hooks -------------------------------------------------------

  /** Queue a failure for the next matching operation. */
  failNext(kind: MockFailureKind): void {
    this.failures.push(kind);
  }

  /** Force a network-reachable state (offline simulation). */
  setReachable(reachable: boolean): void {
    this.reachable = reachable;
  }

  /** Manually advance the simulated ledger. */
  tickLedger(): LedgerSnapshot {
    this.ledgerSequence += 1;
    const snapshot: LedgerSnapshot = {
      sequence: this.ledgerSequence,
      closedAt: new Date().toISOString(),
    };
    this.bus.emit({ type: 'ledger', sequence: snapshot.sequence, closedAt: snapshot.closedAt });
    for (const listener of [...this.ledgerListeners]) {
      try {
        listener(snapshot);
      } catch {
        // A watcher failure must not stop other watchers or the ledger clock.
      }
    }
    return snapshot;
  }

  /** Stop all timers. */
  dispose(): void {
    this.stopLedgerTimer();
    for (const id of this.pendingTimers) clearTimeout(id);
    this.pendingTimers.clear();
  }

  /** Discard the local wallet and all mock chain state (delete-all-data). */
  clearLocalData(): void {
    this.address = null;
    this.secret = null;
    this.funded = false;
    this.balanceStroops = 0n;
    this.sequence = 0n;
    this.contracts.clear();
    this.contractState.clear();
    this.statuses.clear();
    this.failures.length = 0;
  }

  // ---- wallet -----------------------------------------------------------

  hasWallet(): boolean {
    return this.address !== null;
  }

  getAddress(): string {
    if (!this.address) {
      this.createWallet();
    }
    return this.address as string;
  }

  getSecret(): string {
    if (!this.secret) {
      this.createWallet();
    }
    return this.secret as string;
  }

  createWallet(): string {
    if (this.address) return this.address;
    const address = this.generator.address();
    this.address = address;
    this.secret = address.replace(/^G/, 'S');
    return address;
  }

  // ---- accounts ---------------------------------------------------------

  async getAccount(): Promise<AccountSnapshot> {
    await this.delay();
    this.throwIfUnreachable();
    if (!this.address) {
      return { address: '', funded: false, balanceXlm: '0', sequence: null };
    }
    return {
      address: this.address,
      funded: this.funded,
      balanceXlm: stroopsToXlm(this.balanceStroops),
      sequence: this.funded ? this.sequence.toString() : null,
    };
  }

  async ensureAccount(): Promise<boolean> {
    const account = await this.getAccount();
    return account.funded;
  }

  async fundWithFriendbot(): Promise<TxHandle> {
    const handle = new MutableTxHandle('fund', this.bus, (handle) => this.recordStatus(handle));
    void this.runTx(
      handle,
      async () => {
        if (this.takeFailure('unfunded')) {
          throw new StellarError('unfunded');
        }
        this.throwIfUnreachable();
        if (!this.address) this.createWallet();
        this.funded = true;
        this.balanceStroops += this.startingBalance;
        this.sequence = 1n;
      },
      () => {
        if (!this.address) return;
        this.bus.emit({ type: 'wallet', address: this.address, funded: true });
        this.bus.emit({ type: 'balance', xlm: stroopsToXlm(this.balanceStroops) });
      },
    );
    return handle;
  }

  async getBalance(): Promise<string> {
    await this.delay();
    this.throwIfUnreachable();
    return stroopsToXlm(this.balanceStroops);
  }

  async sendPayment(to: string, amountXlm: string): Promise<TxHandle> {
    const handle = new MutableTxHandle('payment', this.bus, (handle) => this.recordStatus(handle));
    void this.runTx(handle, async () => {
      if (!this.funded) throw new StellarError('unfunded');
      let amount: bigint;
      try {
        amount = xlmToStroops(normalizePositiveAmount(amountXlm));
      } catch {
        throw new StellarError('tx-rejected', 'Invalid XLM amount', { retryable: false });
      }
      if (this.takeFailure('insufficient-balance') || amount > this.balanceStroops) {
        throw new StellarError('insufficient-balance');
      }
      if (this.takeFailure('destination-missing') || !/^G[A-Z2-7]{55}$/.test(to)) {
        throw new StellarError('destination-missing');
      }
      this.balanceStroops -= amount;
      this.sequence += 1n;
    }, () => {
      this.bus.emit({ type: 'balance', xlm: stroopsToXlm(this.balanceStroops) });
    });
    return handle;
  }

  // ---- ledger -----------------------------------------------------------

  async getLedger(): Promise<LedgerSnapshot> {
    await this.delay();
    this.throwIfUnreachable();
    return {
      sequence: this.ledgerSequence,
      closedAt: new Date().toISOString(),
    };
  }

  watchLedger(listener: (ledger: LedgerSnapshot) => void): () => void {
    this.ledgerListeners.add(listener);
    if (!this.manualLedger && this.ledgerTimer === null) {
      this.scheduleLedgerTick();
    }
    return () => {
      this.ledgerListeners.delete(listener);
    };
  }

  // ---- contracts --------------------------------------------------------

  async deployTemplate(
    templateId: string,
    wasmHash: string,
    _wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle> {
    const handle = new MutableTxHandle('deploy', this.bus, (handle) => this.recordStatus(handle));
    let deployed: DeployedContract | null = null;
    void this.runTx(
      handle,
      async () => {
        if (!this.funded) throw new StellarError('unfunded');
        this.throwIfUnreachable();
        if (this.takeFailure('simulation-failed')) {
          throw new StellarError('simulation-failed');
        }
        const contractId = this.generator.contractId();
        deployed = {
          contractId,
          templateId,
          wasmHash,
          deployedAt: new Date().toISOString(),
        };
        this.contracts.set(contractId, deployed);
        const initial = args[0];
        this.contractState.set(`${contractId}:value`, initial ?? { type: 'number', value: '0' });
        this.sequence += 1n;
        handle.hash = this.generator.hash();
      },
      () => {
        if (deployed) {
          this.bus.emit({
            type: 'contract-deployed',
            contractId: deployed.contractId,
            templateId: deployed.templateId,
          });
        }
      },
    );
    return handle;
  }

  /** Contracts deployed by this wallet, in deployment order. */
  getDeployedContracts(): readonly DeployedContract[] {
    return [...this.contracts.values()];
  }

  async invoke(
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle> {
    const handle = new MutableTxHandle('invoke', this.bus, (handle) => this.recordStatus(handle));
    void this.runTx(handle, async () => {
      if (!this.funded) throw new StellarError('unfunded');
      this.throwIfUnreachable();
      const deployed = this.contracts.get(contractId);
      if (!deployed) throw new StellarError('contract-not-found');
      if (this.takeFailure('simulation-failed')) {
        throw new StellarError('simulation-failed');
      }
      this.applyMockInvocation(contractId, deployed.templateId, fn, args);
      this.sequence += 1n;
      handle.hash = this.generator.hash();
    });
    return handle;
  }

  async preview(
    _kind: 'payment' | 'deploy' | 'invoke',
    _target: string,
    _args: readonly SorobanValue[],
  ): Promise<PreviewResult> {
    await this.delay();
    if (!this.reachable) {
      return { feeStroops: null, ok: false, errorKey: 'errors.network.offline' };
    }
    if (this.takeFailure('simulation-failed')) {
      return { feeStroops: null, ok: false, errorKey: 'errors.simulation.failed' };
    }
    return { feeStroops: config.network.baseFeeStroops, ok: true };
  }

  async readContract(
    contractId: string,
    fn: string,
    _args?: readonly SorobanValue[],
  ): Promise<ContractCallResult> {
    await this.delay();
    if (!this.reachable) {
      return { ok: false, errorKey: 'errors.network.offline' };
    }
    const deployed = this.contracts.get(contractId);
    if (!deployed) {
      return { ok: false, errorKey: 'errors.contract.not-found' };
    }
    const stored = this.contractState.get(`${contractId}:value`);
    const value: SorobanValue =
      stored ?? { type: 'number', value: fn === 'get' ? '0' : '' };
    return { ok: true, value };
  }

  async networkStatus(): Promise<NetworkStatus> {
    if (!this.reachable) return { reachable: false, latencyMs: null };
    return { reachable: true, latencyMs: this.latencyMs };
  }

  async checkTransaction(hash: string): Promise<TxStatusResult | undefined> {
    await this.delay();
    const status = this.statuses.get(hash);
    if (!status) return undefined;
    return { ...status };
  }

  // ---- internals --------------------------------------------------------

  private applyMockInvocation(
    contractId: string,
    templateId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): void {
    const key = `${contractId}:value`;
    const current = this.contractState.get(key);
    const first = args[0];

    if (templateId === 'counter') {
      const step = fn === 'increment' ? Number((first?.value ?? '1').toString()) : 0;
      const base = current?.type === 'number' ? Number(current.value) : 0;
      if (fn === 'increment') {
        this.contractState.set(key, { type: 'number', value: String(base + (Number.isFinite(step) ? step : 1)) });
      } else if (fn === 'reset') {
        this.contractState.set(key, { type: 'number', value: '0' });
      }
      return;
    }
    if (templateId === 'lock-door') {
      if (fn === 'open' || fn === 'close') {
        this.contractState.set(key, { type: 'bool', value: fn === 'open' });
      }
      return;
    }
    if (templateId === 'message-board') {
      if (fn === 'set_message' && first) {
        this.contractState.set(key, { type: 'string', value: String(first.value).slice(0, 64) });
      }
      return;
    }
    if (templateId === 'ballot') {
      if (fn === 'vote' && first) {
        const option = String(first.value);
        const countsKey = `${contractId}:counts`;
        const counts = this.contractState.get(countsKey);
        const map = new Map<string, number>();
        if (counts?.type === 'string') {
          for (const part of counts.value.split(',')) {
            const [name, count] = part.split('=');
            if (name) map.set(name, Number(count ?? '0'));
          }
        }
        map.set(option, (map.get(option) ?? 0) + 1);
        const serialized = [...map.entries()].map(([k, v]) => `${k}=${v}`).join(',');
        this.contractState.set(countsKey, { type: 'string', value: serialized });
      }
      return;
    }
  }

  private async runTx(
    handle: MutableTxHandle,
    body: () => Promise<void>,
    onSuccess?: () => void,
  ): Promise<void> {
    try {
      handle.setState('preparing');
      await this.delay();
      handle.setState('signing');
      await this.delay();
      if (this.takeFailure('sequence-mismatch')) {
        throw new StellarError('sequence-mismatch');
      }
      if (this.takeFailure('timeout')) {
        handle.hash = this.generator.hash();
        handle.setState('submitted');
        handle.setState('waiting');
        await this.delay();
        handle.setLedger(this.ledgerSequence);
        handle.setFee(config.network.baseFeeStroops);
        handle.setState('unknown', 'errors.network.timeout');
        return;
      }
      if (this.takeFailure('unreachable')) {
        throw new StellarError('unreachable');
      }
      await body();
      if (handle.hash === null) handle.hash = this.generator.hash();
      handle.setState('submitted');
      handle.setState('waiting');
      await this.delay();
      handle.setLedger(this.ledgerSequence);
      handle.setFee(config.network.baseFeeStroops);
      handle.setState('success');
      onSuccess?.();
    } catch (error) {
      const key = error instanceof StellarError ? error.errorKey : errorKeyOf(error);
      handle.setState('failed', key);
    }
  }

  private recordStatus(handle: MutableTxHandle): void {
    if (handle.hash === null) return;
    this.statuses.set(handle.hash, {
      state: handle.state,
      ...(handle.ledger !== undefined ? { ledger: handle.ledger } : {}),
      ...(handle.feeStroops !== undefined ? { feeStroops: handle.feeStroops } : {}),
      ...(handle.errorKey !== undefined ? { errorKey: handle.errorKey } : {}),
    });
  }

  private takeFailure(kind: MockFailureKind): boolean {
    const index = this.failures.indexOf(kind);
    if (index === -1) return false;
    this.failures.splice(index, 1);
    return true;
  }

  private throwIfUnreachable(): void {
    if (!this.reachable) throw new StellarError('offline');
  }

  private delay(): Promise<void> {
    const jitter = (this.random() * 2 - 1) * this.jitterMs;
    const ms = Math.max(0, this.latencyMs + jitter);
    if (ms === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const id = this.nextTimerId++;
      this.pendingTimers.add(id);
      setTimeout(() => {
        this.pendingTimers.delete(id);
        resolve();
      }, ms);
    });
  }

  private scheduleLedgerTick(): void {
    if (this.manualLedger) return;
    this.ledgerTimer = this.setTimer(() => {
      this.ledgerTimer = null;
      this.tickLedger();
      this.scheduleLedgerTick();
    }, this.ledgerIntervalSeconds * 1000);
  }

  private stopLedgerTimer(): void {
    if (this.ledgerTimer !== null) {
      this.clearTimer(this.ledgerTimer);
      this.ledgerTimer = null;
    }
  }
}
