import { config, type AdaptiveResolutionConfig, type FallbackConfig } from '@core/config';

/** Tolerance for floating-point comparisons on accumulated seconds. */
const EPSILON = 1e-6;

export interface AdaptiveResolutionOptions {
  readonly adaptive?: AdaptiveResolutionConfig;
  readonly fallback?: FallbackConfig;
  /** Upper bound for a single frame sample in seconds. Defaults to `config.budgets.maxDeltaSeconds`. */
  readonly maxDeltaSeconds?: number;
  /** Initial pixel-ratio multiplier in (0, 1]. Defaults to 1. */
  readonly initialScale?: number;
  /** Called once when the state machine locks into the 30 FPS fallback cadence. */
  readonly onFallback?: (reason: string) => void;
}

/**
 * Adaptive pixel-ratio state machine (WP01 T01.5 + T01.6).
 *
 * Frame samples are grouped into windows of `adaptive.windowSeconds`. When the
 * window mean exceeds `adaptive.slowFrameMs`, the scale drops by `adaptive.step`
 * (never below `adaptive.minPixelRatio`) after `adaptive.degradeDelay` of slow
 * windows. When the mean falls below `adaptive.fastFrameMs`, the scale recovers
 * by one step after `adaptive.recoverDelay` of fast windows. Means inside the
 * dead-band reset both timers (hysteresis). If the mean stays slow at the floor
 * for `fallback.triggerDelay`, the machine locks into the 30 FPS cadence and
 * reports `onFallback` so the caller can emit `performance-mode`.
 *
 * Pure logic: no DOM, no timers, deterministic for a given sample sequence.
 */
export class AdaptiveResolution {
  private readonly adaptive: AdaptiveResolutionConfig;
  private readonly fallback: FallbackConfig;
  private readonly maxDeltaSeconds: number;
  private readonly onFallback: ((reason: string) => void) | undefined;

  private currentScale: number;
  private windowSeconds = 0;
  private windowMs = 0;
  private windowCount = 0;
  private slowSeconds = 0;
  private fastSeconds = 0;
  private lastMeanMs = 0;
  private locked = false;
  private lockEnabled = true;

  constructor(options: AdaptiveResolutionOptions = {}) {
    this.adaptive = options.adaptive ?? config.adaptive;
    this.fallback = options.fallback ?? config.fallback;
    this.maxDeltaSeconds = options.maxDeltaSeconds ?? config.budgets.maxDeltaSeconds;
    this.onFallback = options.onFallback;
    const initial = options.initialScale ?? 1;
    this.currentScale = Math.min(1, Math.max(this.adaptive.minPixelRatio, initial));
  }

  /** Current pixel-ratio multiplier, always within [minPixelRatio, 1]. */
  get scale(): number {
    return this.currentScale;
  }

  /** True once the fallback cadence is locked in. */
  get isLocked30(): boolean {
    return this.locked;
  }

  /** Render every Nth frame in 30 FPS mode; 1 otherwise. */
  get cadenceDivisor(): number {
    return this.locked ? this.fallback.frameDivisor : 1;
  }

  /** Mean frame time of the last closed window in milliseconds (0 before the first). */
  get meanFrameMs(): number {
    return this.lastMeanMs;
  }

  /**
   * Feed one rendered frame duration in seconds. Returns true when the sample
   * closed a window and the state was re-evaluated.
   */
  sample(frameSeconds: number): boolean {
    const dt =
      frameSeconds > 0 ? Math.min(frameSeconds, this.maxDeltaSeconds) : 0;
    this.windowSeconds += dt;
    this.windowMs += dt * 1000;
    this.windowCount += 1;
    if (this.windowSeconds + EPSILON < this.adaptive.windowSeconds) return false;
    this.evaluateWindow(this.windowSeconds);
    return true;
  }

  /** Enable or disable automatic 30 FPS fallback locking (Settings 60/30). */
  setLockEnabled(enabled: boolean): void {
    this.lockEnabled = enabled;
    if (!enabled && this.locked) {
      this.locked = false;
      this.slowSeconds = 0;
    }
  }

  /** True when automatic 30 FPS fallback locking is enabled. */
  get fallbackEnabled(): boolean {
    return this.lockEnabled;
  }

  /** Force the 30 FPS fallback cadence (Settings 30 or manual override). */
  forceLock(): void {
    this.locked = true;
    this.currentScale = this.adaptive.minPixelRatio;
    this.slowSeconds = 0;
    this.fastSeconds = 0;
  }

  /** Release the 30 FPS lock and clear slow timers. */
  unlock(): void {
    this.locked = false;
    this.slowSeconds = 0;
    this.fastSeconds = 0;
  }

  /** Force a pixel-ratio multiplier (e.g. on quality-tier change). Does not unlock. */
  setScale(scale: number): void {
    this.currentScale = Math.min(1, Math.max(this.adaptive.minPixelRatio, scale));
  }

  /** Reset to the initial state, clearing the 30 FPS lock and all timers. */
  reset(scale = 1): void {
    this.currentScale = Math.min(1, Math.max(this.adaptive.minPixelRatio, scale));
    this.windowSeconds = 0;
    this.windowMs = 0;
    this.windowCount = 0;
    this.slowSeconds = 0;
    this.fastSeconds = 0;
    this.lastMeanMs = 0;
    this.locked = false;
  }

  private evaluateWindow(elapsed: number): void {
    const mean = this.windowCount > 0 ? this.windowMs / this.windowCount : 0;
    this.windowSeconds = 0;
    this.windowMs = 0;
    this.windowCount = 0;
    this.lastMeanMs = mean;
    if (this.locked) return;

    if (mean > this.adaptive.slowFrameMs) {
      this.fastSeconds = 0;
      this.slowSeconds += elapsed;
      if (this.currentScale > this.adaptive.minPixelRatio + EPSILON) {
        if (this.slowSeconds + EPSILON >= this.adaptive.degradeDelay) {
          this.currentScale = Math.max(
            this.adaptive.minPixelRatio,
            this.currentScale - this.adaptive.step,
          );
          this.slowSeconds = 0;
        }
      } else if (
        this.lockEnabled &&
        this.slowSeconds + EPSILON >= this.fallback.triggerDelay
      ) {
        this.currentScale = this.adaptive.minPixelRatio;
        this.locked = true;
        this.slowSeconds = 0;
        this.onFallback?.('sustained-slow-frame');
      }
    } else if (mean < this.adaptive.fastFrameMs) {
      this.slowSeconds = 0;
      this.fastSeconds += elapsed;
      if (
        this.currentScale < 1 - EPSILON &&
        this.fastSeconds + EPSILON >= this.adaptive.recoverDelay
      ) {
        this.currentScale = Math.min(1, this.currentScale + this.adaptive.step);
        this.fastSeconds = 0;
      }
    } else {
      // Dead-band: neither slow nor fast enough; reset both timers.
      this.slowSeconds = 0;
      this.fastSeconds = 0;
    }
  }
}
