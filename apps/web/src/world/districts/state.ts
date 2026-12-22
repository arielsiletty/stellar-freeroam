import { config } from '@core/config';
import {
  bus as defaultBus,
  type EventBus,
  type EventOf,
  type TxState,
} from '@core/events';
import {
  contractBuildingAppearance,
  type ContractBuildingAppearance,
} from '@world/buildings';
import type { ContractPlot } from '@world/layout';
import { LedgerTowerState } from '@world/tower';

const ELLIPSIS = '…';
const EMPTY_VALUE = '—';
const SHORT_ADDRESS_PADDING = 3;

const TERMINAL_TX_STATES: ReadonlySet<TxState> = new Set([
  'success',
  'failed',
  'timeout',
  'unknown',
]);

export interface DeployedContractState {
  readonly contractId: string;
  readonly templateId: string;
  readonly plotIndex: number;
  readonly plotX: number;
  readonly plotZ: number;
  readonly appearance: ContractBuildingAppearance;
}

export interface DistrictWorldStateOptions {
  readonly bus?: EventBus;
  readonly plots: readonly ContractPlot[];
  readonly onContractDeployed?: (entry: DeployedContractState) => void;
}

/**
 * Format a Stellar address (or contract ID) as `ABCD…WXYZ`. Pure string data;
 * no player-facing copy is embedded here.
 */
export function formatShortAddress(
  address: string | null | undefined,
  chars: number = config.districtWorld.shortAddressChars,
): string {
  if (address === null || address === undefined || address.length === 0) return EMPTY_VALUE;
  if (chars <= 0 || address.length <= chars * 2 + SHORT_ADDRESS_PADDING) return address;
  return `${address.slice(0, chars)}${ELLIPSIS}${address.slice(-chars)}`;
}

/**
 * World-visible state derived exclusively from testnet events. The world never
 * stores authoritative chain data: signs, tower pulses, fountain bursts and
 * contract buildings are projections of the event stream.
 *
 * Event handlers mutate scalar fields only; rendering reads them without
 * allocating. `revision` increments whenever visible text or geometry changes.
 */
export class DistrictWorldState {
  readonly ledger = new LedgerTowerState();
  readonly contracts: DeployedContractState[] = [];

  address: string | null = null;
  funded = false;
  balanceXlm = '0';
  feeStroops: string | null = config.network.baseFeeStroops;
  sequence: string | null = null;
  txCount = 0;
  lastTxHash: string | null = null;
  fountainBurstRemaining = 0;
  revision = 0;

  private readonly plots: readonly ContractPlot[];
  private readonly onContractDeployed: ((entry: DeployedContractState) => void) | null;
  private readonly unsubs: (() => void)[] = [];

  constructor(options: DistrictWorldStateOptions) {
    this.plots = options.plots;
    this.onContractDeployed = options.onContractDeployed ?? null;
    const bus = options.bus ?? defaultBus;
    this.unsubs.push(
      bus.on('wallet', (event) => this.setWallet(event.address, event.funded)),
      bus.on('balance', (event) => this.setBalance(event.xlm)),
      bus.on('ledger', (event) => this.setLedger(event.sequence)),
      bus.on('tx', (event) => this.handleTx(event)),
      bus.on('contract-deployed', (event) => this.handleContractDeployed(event)),
    );
  }

  get shortAddress(): string {
    return formatShortAddress(this.address);
  }

  get fountainBurstActive(): boolean {
    return this.fountainBurstRemaining > 0;
  }

  /** Elapsed fraction [0, 1] of the active fountain burst. */
  get fountainBurstProgress(): number {
    const duration = config.districtWorld.fountainBurstDuration;
    if (duration <= 0 || this.fountainBurstRemaining <= 0) return 1;
    const elapsed = duration - this.fountainBurstRemaining;
    return elapsed < 0 ? 0 : elapsed > duration ? 1 : elapsed / duration;
  }

  setWallet(address: string, funded: boolean): void {
    const nextAddress = address.length > 0 ? address : null;
    if (nextAddress === this.address && funded === this.funded) return;
    this.address = nextAddress;
    this.funded = funded;
    this.revision += 1;
  }

  setBalance(xlm: string): void {
    if (xlm === this.balanceXlm) return;
    this.balanceXlm = xlm;
    this.revision += 1;
  }

  setLedger(sequence: number): void {
    this.ledger.setLedger(sequence);
    this.revision += 1;
  }

  setOffline(offline: boolean): void {
    if (this.ledger.isOffline === offline) return;
    this.ledger.setOffline(offline);
    this.revision += 1;
  }

  /** Update the Fee Booth preview values (fee stroops and account sequence). */
  setFeeBooth(
    feeStroops?: string | null,
    sequence?: string | number | null,
  ): void {
    let changed = false;
    if (feeStroops !== undefined && feeStroops !== this.feeStroops) {
      this.feeStroops = feeStroops;
      changed = true;
    }
    if (sequence !== undefined) {
      const next = sequence === null ? null : String(sequence);
      if (next !== this.sequence) {
        this.sequence = next;
        changed = true;
      }
    }
    if (changed) this.revision += 1;
  }

  triggerFountainBurst(): void {
    this.fountainBurstRemaining = config.districtWorld.fountainBurstDuration;
    this.revision += 1;
  }

  tick(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.ledger.tick(dt);
    if (this.fountainBurstRemaining > 0) {
      this.fountainBurstRemaining = Math.max(0, this.fountainBurstRemaining - dt);
    }
  }

  dispose(): void {
    for (const unsubscribe of this.unsubs) unsubscribe();
    this.unsubs.length = 0;
  }

  private handleTx(event: EventOf<'tx'>): void {
    const detail = event.detail;
    if (detail?.feeStroops !== undefined && detail.feeStroops !== this.feeStroops) {
      this.feeStroops = detail.feeStroops;
      this.revision += 1;
    }
    if (TERMINAL_TX_STATES.has(event.state)) {
      this.txCount += 1;
      if (detail && detail.hash.length > 0) this.lastTxHash = detail.hash;
      this.revision += 1;
    }
    if (event.kind === 'fund' && event.state === 'success') {
      this.triggerFountainBurst();
    }
  }

  private handleContractDeployed(event: EventOf<'contract-deployed'>): void {
    if (this.plots.length === 0) return;
    if (this.contracts.some((entry) => entry.contractId === event.contractId)) return;
    const plotIndex = this.contracts.length % this.plots.length;
    const plot = this.plots[plotIndex];
    if (!plot) return;
    const entry: DeployedContractState = {
      contractId: event.contractId,
      templateId: event.templateId,
      plotIndex,
      plotX: plot.x,
      plotZ: plot.z,
      appearance: contractBuildingAppearance(event.contractId, event.templateId),
    };
    this.contracts.push(entry);
    this.revision += 1;
    this.onContractDeployed?.(entry);
  }
}
