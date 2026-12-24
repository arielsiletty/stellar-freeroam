import { config } from '@core/config';
import { palette, type PaletteColor } from './palette';

/** Colours used by the Ledger Tower for online and offline states. */
export interface TowerColors {
  readonly bodyColor: PaletteColor;
  readonly midColor: PaletteColor;
  readonly spireColor: PaletteColor;
  readonly accentColor: PaletteColor;
}

const ONLINE_TOWER_COLORS: TowerColors = Object.freeze({
  bodyColor: palette.buildingSlate,
  midColor: palette.buildingMist,
  spireColor: palette.buildingCream,
  accentColor: palette.accentLedger,
});

const OFFLINE_TOWER_COLORS: TowerColors = Object.freeze({
  bodyColor: palette.buildingSlate,
  midColor: palette.buildingMist,
  spireColor: palette.metal,
  accentColor: palette.metal,
});

/** Return the cached tower palette for the current online/offline state. */
export function towerColors(offline: boolean): TowerColors {
  return offline ? OFFLINE_TOWER_COLORS : ONLINE_TOWER_COLORS;
}

/**
 * Runtime state of the Ledger Tower: latest ledger sequence, one pulse per
 * new ledger, and the grey offline presentation.
 *
 * All update methods are allocation-free; callers tick once per fixed step.
 */
export class LedgerTowerState {
  private sequenceValue = 0;
  private offlineValue = false;
  private pulseRemaining = 0;
  private pulseTotal = 0;
  private pulseCooldown = 0;

  /** Latest ledger sequence shown on the tower body. */
  get sequence(): number {
    return this.sequenceValue;
  }

  /** True while the tower is shown in grey offline mode. */
  get isOffline(): boolean {
    return this.offlineValue;
  }

  /** True while a pulse is playing. */
  get pulseActive(): boolean {
    return this.pulseRemaining > 0;
  }

  /** Remaining pulse time in seconds. */
  get pulseRemainingSeconds(): number {
    return this.pulseRemaining;
  }

  /** Current halo/glow scale; 1 when idle. */
  get pulseScale(): number {
    if (this.pulseRemaining <= 0 || this.pulseTotal <= 0) return 1;
    const normalized = this.pulseRemaining / this.pulseTotal;
    return 1 + (config.districtWorld.towerPulseScale - 1) * normalized;
  }

  /** Current palette for the online/offline state. */
  get colors(): TowerColors {
    return towerColors(this.offlineValue);
  }

  /** Toggle grey offline presentation. */
  setOffline(offline: boolean): void {
    this.offlineValue = offline;
  }

  /** Record a ledger close. Repeating the same sequence does not re-pulse. */
  setLedger(sequence: number): void {
    if (!Number.isFinite(sequence)) return;
    const next = Math.max(0, Math.trunc(sequence));
    if (next === this.sequenceValue && this.pulseTotal > 0) {
      // Same ledger seen twice: keep the sequence but do not spawn a second pulse.
      return;
    }
    this.sequenceValue = next;
    this.triggerPulse();
  }

  /**
   * Force one pulse (for example a local transaction cue). Pulses are rate
   * limited by `config.safety.minPulseIntervalSeconds` so rapid ledgers never
   * exceed the photosensitivity flash ceiling.
   */
  triggerPulse(): void {
    if (this.pulseCooldown > 0) return;
    const duration = config.districtWorld.towerPulseDuration;
    this.pulseTotal = duration;
    this.pulseRemaining = duration;
    this.pulseCooldown = config.safety.minPulseIntervalSeconds;
  }

  /** Advance the pulse timer by one fixed step (seconds). */
  tick(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.pulseCooldown > 0) {
      this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);
    }
    if (this.pulseRemaining <= 0) return;
    this.pulseRemaining = Math.max(0, this.pulseRemaining - dt);
  }
}

export { LedgerTowerState as TowerPulseState };
