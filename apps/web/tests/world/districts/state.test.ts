import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { EventBus } from '@core/events';
import { contractBuildingAppearance } from '@world/buildings';
import {
  DistrictWorldState,
  formatShortAddress,
  type DeployedContractState,
} from '@world/districts/state';
import { CITY_LAYOUT } from '@world/layout';
import { LedgerTowerState, towerColors } from '@world/tower';

const ADDRESS = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567890ABCDEFGHIJKLMNOPQ';

function createState(): {
  bus: EventBus;
  state: DistrictWorldState;
  deployed: DeployedContractState[];
} {
  const bus = new EventBus();
  const deployed: DeployedContractState[] = [];
  const state = new DistrictWorldState({
    bus,
    plots: CITY_LAYOUT.contractPlots,
    onContractDeployed: (entry) => deployed.push(entry),
  });
  return { bus, state, deployed };
}

describe('formatShortAddress', () => {
  it('keeps 4 characters at each end with an ellipsis', () => {
    expect(formatShortAddress(ADDRESS)).toBe('GABC…NOPQ');
    expect(formatShortAddress(ADDRESS, 4)).toBe('GABC…NOPQ');
    expect(formatShortAddress('GABC…NOPQ', 6)).toBe('GABC…NOPQ');
  });

  it('returns a placeholder for empty values and long-form fallback for short input', () => {
    expect(formatShortAddress(null)).toBe('—');
    expect(formatShortAddress(undefined)).toBe('—');
    expect(formatShortAddress('')).toBe('—');
    expect(formatShortAddress('GABC1234')).toBe('GABC1234');
    expect(formatShortAddress(ADDRESS, 0)).toBe(ADDRESS);
  });
});

describe('DistrictWorldState (T07.11)', () => {
  it('derives wallet, balance and fee booth signs from bus events', () => {
    const { bus, state } = createState();
    expect(state.address).toBeNull();
    expect(state.shortAddress).toBe('—');
    expect(state.feeStroops).toBe(config.network.baseFeeStroops);
    expect(state.sequence).toBeNull();

    bus.emit({ type: 'wallet', address: ADDRESS, funded: true });
    expect(state.address).toBe(ADDRESS);
    expect(state.funded).toBe(true);
    expect(state.shortAddress).toBe('GABC…NOPQ');

    const revisionBeforeBalance = state.revision;
    bus.emit({ type: 'balance', xlm: '1000.0000000' });
    expect(state.balanceXlm).toBe('1000.0000000');
    expect(state.revision).toBe(revisionBeforeBalance + 1);

    // Duplicate values do not bump the revision.
    bus.emit({ type: 'balance', xlm: '1000.0000000' });
    expect(state.revision).toBe(revisionBeforeBalance + 1);

    const revisionBeforeFee = state.revision;
    state.setFeeBooth('250', '42');
    expect(state.feeStroops).toBe('250');
    expect(state.sequence).toBe('42');
    expect(state.revision).toBe(revisionBeforeFee + 1);
    state.setFeeBooth('250', '42');
    expect(state.revision).toBe(revisionBeforeFee + 1);
    state.setFeeBooth(undefined, null);
    expect(state.feeStroops).toBe('250');
    expect(state.sequence).toBeNull();
    state.dispose();
  });

  it('pulses the tower for each new ledger sequence and ignores repeats', () => {
    const { bus, state } = createState();
    expect(state.ledger.sequence).toBe(0);
    expect(state.ledger.pulseActive).toBe(false);
    expect(state.ledger.pulseScale).toBe(1);

    bus.emit({ type: 'ledger', sequence: 42, closedAt: new Date().toISOString() });
    expect(state.ledger.sequence).toBe(42);
    expect(state.ledger.pulseActive).toBe(true);
    expect(state.ledger.pulseScale).toBeGreaterThan(1);

    const duration = config.districtWorld.towerPulseDuration;
    state.tick(duration);
    expect(state.ledger.pulseActive).toBe(false);
    expect(state.ledger.pulseScale).toBe(1);

    // Seeing the same ledger again must not restart the pulse.
    bus.emit({ type: 'ledger', sequence: 42, closedAt: new Date().toISOString() });
    expect(state.ledger.sequence).toBe(42);
    expect(state.ledger.pulseActive).toBe(false);

    bus.emit({ type: 'ledger', sequence: 43, closedAt: new Date().toISOString() });
    expect(state.ledger.sequence).toBe(43);
    expect(state.ledger.pulseActive).toBe(true);
    // Ticking half-way shrinks the halo scale but keeps it above 1.
    state.tick(duration / 2);
    expect(state.ledger.pulseScale).toBeGreaterThan(1);
    expect(state.ledger.pulseScale).toBeLessThan(config.districtWorld.towerPulseScale);
    state.dispose();
  });

  it('rate-limits tower pulses to at most one per cooldown window for photosensitivity', () => {
    const { bus, state } = createState();
    bus.emit({ type: 'ledger', sequence: 100, closedAt: new Date().toISOString() });
    expect(state.ledger.pulseActive).toBe(true);
    // Rapidly arriving new ledgers update the sequence but do not restart a flash.
    const scale = state.ledger.pulseScale;
    bus.emit({ type: 'ledger', sequence: 101, closedAt: new Date().toISOString() });
    expect(state.ledger.sequence).toBe(101);
    expect(state.ledger.pulseScale).toBe(scale);
    state.tick(config.districtWorld.towerPulseDuration);
    expect(state.ledger.pulseActive).toBe(false);
    bus.emit({ type: 'ledger', sequence: 102, closedAt: new Date().toISOString() });
    expect(state.ledger.pulseActive).toBe(true);
    expect(config.safety.minPulseIntervalSeconds).toBeGreaterThanOrEqual(
      1 / config.safety.maxFlashesPerSecond,
    );
    state.dispose();
  });

  it('triggers a timed fountain burst on a successful funding transaction', () => {
    const { bus, state } = createState();
    expect(state.fountainBurstActive).toBe(false);
    expect(state.fountainBurstProgress).toBe(1);

    bus.emit({
      type: 'tx',
      kind: 'fund',
      state: 'submitted',
      detail: { hash: 'abc', kind: 'fund', feeStroops: '100' },
    });
    expect(state.fountainBurstActive).toBe(false);
    expect(state.txCount).toBe(0);

    bus.emit({
      type: 'tx',
      kind: 'fund',
      state: 'success',
      detail: { hash: 'deadbeef', kind: 'fund', feeStroops: '150' },
    });
    expect(state.fountainBurstActive).toBe(true);
    expect(state.txCount).toBe(1);
    expect(state.lastTxHash).toBe('deadbeef');
    expect(state.feeStroops).toBe('150');
    expect(state.fountainBurstProgress).toBe(0);

    const duration = config.districtWorld.fountainBurstDuration;
    state.tick(duration / 2);
    expect(state.fountainBurstProgress).toBeCloseTo(0.5, 6);
    state.tick(duration);
    expect(state.fountainBurstActive).toBe(false);
    expect(state.fountainBurstProgress).toBe(1);

    // A terminal burst can only restart from a new transaction (one cue per tx).
    bus.emit({
      type: 'tx',
      kind: 'fund',
      state: 'success',
      detail: { hash: 'second', kind: 'fund', feeStroops: '150' },
    });
    expect(state.fountainBurstActive).toBe(true);
    expect(state.fountainBurstProgress).toBe(0);
    expect(config.safety.maxFireworksPerTx).toBe(1);
    state.dispose();
  });

  it('counts terminal transactions for the observatory history sign', () => {
    const { bus, state } = createState();
    const hash = 'cafebabe';
    bus.emit({ type: 'tx', kind: 'payment', state: 'failed', detail: { hash, kind: 'payment' } });
    bus.emit({ type: 'tx', kind: 'payment', state: 'waiting', detail: { hash, kind: 'payment' } });
    bus.emit({ type: 'tx', kind: 'payment', state: 'success', detail: { hash, kind: 'payment' } });
    expect(state.txCount).toBe(2);
    expect(state.lastTxHash).toBe(hash);
    state.dispose();
  });

  it('spawns deterministic contract buildings on successive plots', () => {
    const { bus, state, deployed } = createState();
    const plots = CITY_LAYOUT.contractPlots;
    expect(plots.length).toBe(config.districtWorld.parkColumns * config.districtWorld.parkRows);

    bus.emit({ type: 'contract-deployed', contractId: 'CAAAA1', templateId: 'counter' });
    bus.emit({ type: 'contract-deployed', contractId: 'CBBBB2', templateId: 'ballot' });
    expect(state.contracts.length).toBe(2);
    expect(deployed.length).toBe(2);

    const first = state.contracts[0];
    const second = state.contracts[1];
    expect(first?.plotIndex).toBe(0);
    expect(second?.plotIndex).toBe(1);
    expect(first?.plotX).toBe(plots[0]?.x);
    expect(second?.plotZ).toBe(plots[1]?.z);
    expect(first?.appearance).toEqual(contractBuildingAppearance('CAAAA1', 'counter'));
    expect(first?.appearance.model).toBe('counter-tower');
    expect(second?.appearance.model).toBe('ballot-tubes');

    // Duplicate deployment events are ignored.
    const revisionBefore = state.revision;
    bus.emit({ type: 'contract-deployed', contractId: 'CAAAA1', templateId: 'counter' });
    expect(state.contracts.length).toBe(2);
    expect(state.revision).toBe(revisionBefore);
    state.dispose();
  });

  it('toggles offline presentation and notifies no listeners after dispose', () => {
    const { bus, state } = createState();
    state.setOffline(true);
    expect(state.ledger.isOffline).toBe(true);
    state.setOffline(true);
    state.setOffline(false);
    expect(state.ledger.isOffline).toBe(false);

    const listener = vi.fn();
    bus.on('wallet', listener);
    state.dispose();
    bus.emit({ type: 'wallet', address: ADDRESS, funded: true });
    expect(state.address).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('LedgerTowerState and offline palette (T07.4)', () => {
  it('switches between configured online and grey offline colours', () => {
    const online = towerColors(false);
    const offline = towerColors(true);
    expect(online.accentColor).not.toBe(offline.accentColor);
    expect(online.spireColor).not.toBe(offline.spireColor);
    expect(offline.spireColor).toBe(towerColors(true).spireColor);
    expect(towerColors(false)).toBe(online);
  });

  it('ignores non-finite ledger values and non-positive ticks', () => {
    const tower = new LedgerTowerState();
    tower.setLedger(Number.NaN);
    expect(tower.sequence).toBe(0);
    expect(tower.pulseActive).toBe(false);
    tower.setLedger(10);
    expect(tower.pulseActive).toBe(true);
    tower.tick(0);
    tower.tick(-1);
    tower.tick(Number.NaN);
    expect(tower.pulseActive).toBe(true);
    tower.setLedger(-5);
    expect(tower.sequence).toBe(0);
    tower.triggerPulse();
    expect(tower.pulseActive).toBe(true);
  });
});
