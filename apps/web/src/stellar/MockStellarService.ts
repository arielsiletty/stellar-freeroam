/**
 * Deterministic in-memory implementation of StellarService.
 *
 * Used for offline play, UI/test work, CI, and demos. It shares the conformance
 * suite with the live service (ADR-0010). Latency and failures are injectable.
 */

import { config } from '@core/config';
import { bus as defaultBus, type EventBus, type TxDetail, type TxState } from '@core/events';
import { StellarError, ERROR_KEY_BY_CODE, errorKeyOf } from './errors';
import {
  decimalToStroops,
  normalizePositiveAmount,
  stroopsToDecimal,
  stroopsToXlm,
  xlmToStroops,
} from './money';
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
  SwapQuote,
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
  readonly kind: 'fund' | 'payment' | 'deploy' | 'invoke' | 'swap';
  ledger: number | undefined;
  feeStroops: string | undefined;
  errorKey: string | undefined;
  private readonly listeners = new Set<(state: TxState) => void>();
  private resolveResult: ((state: TxState) => void) | null = null;
  private finalized = false;
  private readonly onUpdate: ((handle: MutableTxHandle) => void) | undefined;
  readonly result: Promise<TxState>;

  constructor(
    kind: 'fund' | 'payment' | 'deploy' | 'invoke' | 'swap',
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

function crc16XModem(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) crc = ((crc << 1) ^ 0x1021) & 0xffff;
      else crc = (crc << 1) & 0xffff;
    }
  }
  return crc & 0xffff;
}

/**
 * Encode 32 bytes as a Stellar StrKey (`G…` account or `C…` contract).
 * The mock wallet stays scannable/validatable by the workshop's checksum check.
 */
function encodeStrKey(version: number, payload: Uint8Array): string {
  const bytes = new Uint8Array(35);
  bytes[0] = version;
  bytes.set(payload, 1);
  const checksum = crc16XModem(bytes.subarray(0, 33));
  bytes[33] = checksum & 0xff;
  bytes[34] = (checksum >> 8) & 0xff;
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(buffer >> bits) & 31] ?? 'A';
    }
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 31] ?? 'A';
  return out;
}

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

  private keyBytes(): Uint8Array {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = this.next() & 0xff;
    return bytes;
  }

  address(): string {
    return encodeStrKey(6 << 3, this.keyBytes());
  }

  hash(): string {
    let out = '';
    for (let i = 0; i < 64; i += 1) {
      out += HEX[this.next() % HEX.length] ?? '0';
    }
    return out;
  }

  contractId(): string {
    return encodeStrKey(2 << 3, this.keyBytes());
  }
}

const ZERO_QUOTE: Omit<SwapQuote, 'errorKey'> = {
  ok: false,
  amountIn: '0',
  amountOut: '0',
  minAmountOut: '0',
  amountInStroops: '0',
  amountOutStroops: '0',
  feeStroops: null,
};

function failedQuote(errorKey: string): SwapQuote {
  return { ...ZERO_QUOTE, ok: false, errorKey };
}

export class MockStellarService implements StellarService {
  readonly networkPassphrase = testnetEndpoints.networkPassphrase;

  private latencyMs: number;
  private jitterMs: number;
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
  private usdcStroops = 0n;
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

  /** Override simulated RPC latency for slow-network tests. */
  setLatency(latencyMs: number, jitterMs = 0): void {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) this.latencyMs = latencyMs;
    if (Number.isFinite(jitterMs) && jitterMs >= 0) this.jitterMs = jitterMs;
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
    this.usdcStroops = 0n;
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

  // ---- Soroswap --------------------------------------------------------

  async quoteSwap(amountXlm: string): Promise<SwapQuote> {
    await this.delay();
    if (!this.reachable) {
      return failedQuote('errors.network.offline');
    }
    if (!this.funded) {
      return failedQuote(ERROR_KEY_BY_CODE.unfunded);
    }
    if (this.takeFailure('simulation-failed')) {
      return failedQuote(ERROR_KEY_BY_CODE['swap-failed']);
    }
    const quote = this.buildMockQuote(amountXlm);
    if (!quote.ok) return quote;
    if (BigInt(quote.amountInStroops) > this.balanceStroops) {
      return failedQuote(ERROR_KEY_BY_CODE['insufficient-balance']);
    }
    return quote;
  }

  async swap(amountXlm: string): Promise<TxHandle> {
    const handle = new MutableTxHandle('swap', this.bus, (next) => this.recordStatus(next));
    void this.runTx(
      handle,
      async () => {
        if (!this.funded) throw new StellarError('unfunded');
        this.throwIfUnreachable();
        const quote = this.buildMockQuote(amountXlm);
        if (!quote.ok) {
          throw new StellarError(
            quote.errorKey === ERROR_KEY_BY_CODE['swap-amount'] ? 'swap-amount' : 'swap-failed',
          );
        }
        const inStroops = BigInt(quote.amountInStroops);
        if (this.takeFailure('insufficient-balance') || inStroops > this.balanceStroops) {
          throw new StellarError('insufficient-balance');
        }
        if (this.takeFailure('simulation-failed')) {
          throw new StellarError('swap-failed');
        }
        this.balanceStroops -= inStroops;
        this.usdcStroops += BigInt(quote.amountOutStroops);
        this.sequence += 1n;
      },
      () => {
        this.bus.emit({ type: 'balance', xlm: stroopsToXlm(this.balanceStroops) });
      },
    );
    return handle;
  }

  private buildMockQuote(amountXlm: string): SwapQuote {
    const s = config.soroswap;
    let normalized: string;
    let inStroops: bigint;
    try {
      normalized = normalizePositiveAmount(amountXlm);
      inStroops = xlmToStroops(normalized);
    } catch {
      return failedQuote(ERROR_KEY_BY_CODE['swap-amount']);
    }
    const minIn = xlmToStroops(s.minAmountXlm);
    const maxIn = xlmToStroops(s.maxAmountXlm);
    if (inStroops < minIn || inStroops > maxIn) {
      return failedQuote(ERROR_KEY_BY_CODE['swap-amount']);
    }
    const rateStroops = decimalToStroops(s.mockUsdcPerXlm, s.usdcDecimals);
    const scale = 10n ** BigInt(s.usdcDecimals);
    const outStroops = (inStroops * rateStroops) / scale;
    const minOutStroops = (outStroops * BigInt(10_000 - s.slippageBps)) / 10_000n;
    return {
      ok: true,
      amountIn: normalized,
      amountOut: stroopsToDecimal(outStroops, s.usdcDecimals),
      minAmountOut: stroopsToDecimal(minOutStroops, s.usdcDecimals),
      amountInStroops: inStroops.toString(),
      amountOutStroops: outStroops.toString(),
      feeStroops: config.network.baseFeeStroops,
    };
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
        this.seedContractState(contractId, templateId, args);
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
    args?: readonly SorobanValue[],
  ): Promise<ContractCallResult> {
    await this.delay();
    if (!this.reachable) {
      return { ok: false, errorKey: 'errors.network.offline' };
    }
    const deployed = this.contracts.get(contractId);
    if (!deployed) {
      return { ok: false, errorKey: 'errors.contract.not-found' };
    }
    const value = this.readMockValue(contractId, deployed.templateId, fn, args ?? []);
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

  private seedContractState(
    contractId: string,
    templateId: string,
    args: readonly SorobanValue[],
  ): void {
    const set = (suffix: string, value: SorobanValue): void => {
      this.contractState.set(`${contractId}:${suffix}`, value);
    };
    if (templateId === 'counter') {
      const initial = args[1];
      set('value', initial?.type === 'number' ? initial : { type: 'number', value: '0' });
      const step = args[2];
      set('step', step?.type === 'number' ? step : { type: 'number', value: '1' });
      return;
    }
    if (templateId === 'lock-door') {
      set('value', { type: 'bool', value: false });
      const name = args[1];
      set('door_name', name?.type === 'string' ? name : { type: 'string', value: '' });
      return;
    }
    if (templateId === 'message-board') {
      const message = args[1];
      set('value', message?.type === 'string' ? message : { type: 'string', value: '' });
      return;
    }
    if (templateId === 'ballot') {
      const question = args[0];
      set('question', question?.type === 'string' ? question : { type: 'string', value: '' });
      const optionA = args[1];
      set('option_a', optionA?.type === 'string' ? optionA : { type: 'string', value: '' });
      const optionB = args[2];
      set('option_b', optionB?.type === 'string' ? optionB : { type: 'string', value: '' });
      set('counts', { type: 'string', value: '1=0,2=0' });
      return;
    }
    set('value', args[0] ?? { type: 'number', value: '0' });
  }

  private readMockValue(
    contractId: string,
    templateId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): SorobanValue {
    const get = (suffix: string): SorobanValue | undefined =>
      this.contractState.get(`${contractId}:${suffix}`);
    if (templateId === 'lock-door') {
      if (fn === 'get_door_name') {
        return get('door_name') ?? { type: 'string', value: '' };
      }
      return get('value') ?? { type: 'bool', value: false };
    }
    if (templateId === 'message-board') {
      return get('value') ?? { type: 'string', value: '' };
    }
    if (templateId === 'ballot') {
      if (fn === 'get_question') return get('question') ?? { type: 'string', value: '' };
      if (fn === 'get_option_a') return get('option_a') ?? { type: 'string', value: '' };
      if (fn === 'get_option_b') return get('option_b') ?? { type: 'string', value: '' };
      const option = String(args[0]?.value ?? '1');
      const counts = get('counts');
      if (counts?.type === 'string') {
        for (const part of counts.value.split(',')) {
          const [name, count] = part.split('=');
          if (name === option) return { type: 'number', value: count ?? '0' };
        }
      }
      return { type: 'number', value: '0' };
    }
    if (templateId === 'counter') {
      return get('value') ?? { type: 'number', value: '0' };
    }
    return get('value') ?? { type: 'number', value: fn === 'get' ? '0' : '0' };
  }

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
      const storedStep = this.contractState.get(`${contractId}:step`);
      const stepValue =
        first?.type === 'number'
          ? Number(first.value)
          : storedStep?.type === 'number'
            ? Number(storedStep.value)
            : 1;
      const base = current?.type === 'number' ? Number(current.value) : 0;
      if (fn === 'increment') {
        this.contractState.set(key, {
          type: 'number',
          value: String(base + (Number.isFinite(stepValue) ? stepValue : 1)),
        });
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
      if (fn === 'vote' && args[1]) {
        const option = String(args[1].value);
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
