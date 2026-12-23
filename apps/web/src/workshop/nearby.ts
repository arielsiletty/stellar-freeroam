import { config } from '@core/config';
import type { ContractCallResult, DeployedContract, SorobanValue } from '@stellar/StellarService';
import { liveValueArgs, liveValueFunction } from './templates';
import type { NearbyContractValue } from './types';

export interface NearbyContractCacheOptions {
  readonly read: (
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ) => Promise<ContractCallResult>;
  readonly getPosition: (contract: DeployedContract, index: number) => { readonly x: number; readonly z: number } | null;
  readonly radius?: number;
  readonly onChange?: (values: readonly NearbyContractValue[]) => void;
}

interface CacheEntry {
  readonly ledger: number;
  readonly value?: NearbyContractValue['value'];
  readonly errorKey?: string;
  readonly distance: number;
}

/**
 * Reads contracts within `config.ui.contractReadRadius` (30 m) at most once per
 * ledger per contract. Position updates are throttled by the caller; this class
 * only issues work for eligible contracts whose ledger cache is missing.
 */
export class NearbyContractCache {
  private readonly read: NearbyContractCacheOptions['read'];
  private readonly getPosition: NearbyContractCacheOptions['getPosition'];
  private readonly radius: number;
  private readonly onChange: ((values: readonly NearbyContractValue[]) => void) | undefined;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, number>();
  private contracts: readonly DeployedContract[] = [];
  private ledger = 0;
  private playerX = config.world.spawnX;
  private playerZ = config.world.spawnZ;
  private disposed = false;

  constructor(options: NearbyContractCacheOptions) {
    this.read = options.read;
    this.getPosition = options.getPosition;
    this.radius = options.radius ?? config.ui.contractReadRadius;
    this.onChange = options.onChange;
  }

  setLedger(sequence: number): void {
    if (!Number.isFinite(sequence) || sequence === this.ledger) return;
    this.ledger = sequence;
    this.entries.clear();
    this.inFlight.clear();
    this.evaluate(true);
  }

  setContracts(contracts: readonly DeployedContract[]): void {
    this.contracts = contracts.slice();
    this.pruneUnknown();
    this.evaluate(true);
  }

  setPlayerPosition(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const moved = Math.abs(x - this.playerX) > 0.0001 || Math.abs(z - this.playerZ) > 0.0001;
    if (!moved) return;
    this.playerX = x;
    this.playerZ = z;
    this.evaluate(false);
  }

  snapshot(): readonly NearbyContractValue[] {
    const result: NearbyContractValue[] = [];
    for (let index = 0; index < this.contracts.length; index += 1) {
      const contract = this.contracts[index];
      if (!contract) continue;
      const position = this.getPosition(contract, index);
      if (!position) continue;
      const distance = Math.hypot(position.x - this.playerX, position.z - this.playerZ);
      if (distance > this.radius) continue;
      const entry = this.entries.get(contract.contractId);
      if (!entry || entry.ledger !== this.ledger) continue;
      result.push({
        contractId: contract.contractId,
        templateId: contract.templateId,
        fn: liveValueFunction(contract.templateId),
        ...(entry.value !== undefined ? { value: entry.value } : {}),
        ...(entry.errorKey !== undefined ? { errorKey: entry.errorKey } : {}),
        distance,
      });
    }
    result.sort((a, b) => a.distance - b.distance);
    return result;
  }

  dispose(): void {
    this.disposed = true;
    this.entries.clear();
    this.inFlight.clear();
    this.contracts = [];
  }

  private pruneUnknown(): void {
    const ids = new Set(this.contracts.map((contract) => contract.contractId));
    for (const id of this.entries.keys()) {
      if (!ids.has(id)) this.entries.delete(id);
    }
  }

  private evaluate(forcePublish: boolean): void {
    if (this.disposed) return;
    let started = false;
    for (let index = 0; index < this.contracts.length; index += 1) {
      const contract = this.contracts[index];
      if (!contract) continue;
      const position = this.getPosition(contract, index);
      if (!position) continue;
      const distance = Math.hypot(position.x - this.playerX, position.z - this.playerZ);
      if (distance > this.radius) continue;
      const cached = this.entries.get(contract.contractId);
      if (cached && cached.ledger === this.ledger) {
        if (cached.distance !== distance) {
          this.entries.set(contract.contractId, { ...cached, distance });
        }
        continue;
      }
      if (this.inFlight.get(contract.contractId) === this.ledger) continue;
      this.inFlight.set(contract.contractId, this.ledger);
      started = true;
      const ledger = this.ledger;
      const fn = liveValueFunction(contract.templateId);
      const args: readonly SorobanValue[] = liveValueArgs(contract.templateId);
      void this.read(contract.contractId, fn, args)
        .then((result) => {
          if (this.disposed) return;
          if (this.inFlight.get(contract.contractId) === ledger) {
            this.inFlight.delete(contract.contractId);
          }
          if (ledger !== this.ledger) return;
          this.entries.set(contract.contractId, {
            ledger,
            distance,
            ...(result.ok && result.value !== undefined ? { value: result.value } : {}),
            ...(!result.ok ? { errorKey: result.errorKey ?? 'errors.simulation.failed' } : {}),
          });
          this.onChange?.(this.snapshot());
        })
        .catch(() => {
          if (this.disposed) return;
          if (this.inFlight.get(contract.contractId) === ledger) {
            this.inFlight.delete(contract.contractId);
          }
          if (ledger !== this.ledger) return;
          this.entries.set(contract.contractId, {
            ledger,
            distance,
            errorKey: 'errors.network.unreachable',
          });
          this.onChange?.(this.snapshot());
        });
    }
    if (forcePublish || started) this.onChange?.(this.snapshot());
  }
}
