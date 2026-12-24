import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { AdaptiveResolution } from '@world/adaptiveResolution';

const ADAPTIVE = {
  ...config.adaptive,
  windowSeconds: 1,
  slowFrameMs: 20,
  fastFrameMs: 17,
  step: 0.25,
  minPixelRatio: 0.75,
  degradeDelay: 2,
  recoverDelay: 3,
} as const;

const FALLBACK = { triggerDelay: 3, frameDivisor: 2 } as const;

/** Feed frames until one window closes; returns how many samples it took. */
function feedWindow(machine: AdaptiveResolution, frameSeconds: number): number {
  for (let i = 1; i <= 10_000; i += 1) {
    if (machine.sample(frameSeconds)) return i;
  }
  throw new Error('adaptive window never closed');
}

function createMachine(onFallback?: (reason: string) => void): AdaptiveResolution {
  return new AdaptiveResolution({
    adaptive: ADAPTIVE,
    fallback: FALLBACK,
    ...(onFallback ? { onFallback } : {}),
  });
}

describe('AdaptiveResolution (T01.5 + T01.6)', () => {
  it('starts at the full pixel ratio and does not lock', () => {
    const machine = createMachine();
    expect(machine.scale).toBe(1);
    expect(machine.isLocked30).toBe(false);
    expect(machine.cadenceDivisor).toBe(1);
    expect(machine.meanFrameMs).toBe(0);
  });

  it('honours initialScale and clamps it into [minPixelRatio, 1]', () => {
    expect(new AdaptiveResolution({ adaptive: ADAPTIVE, fallback: FALLBACK, initialScale: 0.1 }).scale).toBe(0.75);
    expect(new AdaptiveResolution({ adaptive: ADAPTIVE, fallback: FALLBACK, initialScale: 4 }).scale).toBe(1);
    expect(new AdaptiveResolution({ adaptive: ADAPTIVE, fallback: FALLBACK, initialScale: 0.9 }).scale).toBe(0.9);
  });

  it('degrades by one step after sustained slow frames (> 20 ms for 2 s)', () => {
    const machine = createMachine();
    feedWindow(machine, 0.025); // slow 1 s -> below degradeDelay
    expect(machine.scale).toBe(1);
    expect(machine.meanFrameMs).toBeCloseTo(25, 3);

    feedWindow(machine, 0.025); // slow 2 s -> degrade to 0.75
    expect(machine.scale).toBe(0.75);

    feedWindow(machine, 0.025); // already at floor, fallback needs 3 s
    expect(machine.scale).toBe(0.75);
    expect(machine.isLocked30).toBe(false);
  });

  it('never drops below minPixelRatio', () => {
    const machine = createMachine();
    for (let i = 0; i < 6; i += 1) feedWindow(machine, 0.03);
    expect(machine.scale).toBe(ADAPTIVE.minPixelRatio);
  });

  it('resets the slow timer when a fast or dead-band window interrupts', () => {
    const machine = createMachine();
    feedWindow(machine, 0.025); // slow 1 s
    feedWindow(machine, 0.015); // fast resets slow timer
    feedWindow(machine, 0.025); // slow 1 s again
    expect(machine.scale).toBe(1);
    feedWindow(machine, 0.025); // slow 2 s -> now degrades
    expect(machine.scale).toBe(0.75);
  });

  it('recovers by one step after a sustained fast window run (< 17 ms for 3 s)', () => {
    const machine = createMachine();
    feedWindow(machine, 0.025);
    feedWindow(machine, 0.025);
    expect(machine.scale).toBe(0.75);

    feedWindow(machine, 0.015);
    feedWindow(machine, 0.015);
    expect(machine.scale).toBe(0.75); // 2 s fast < recoverDelay
    feedWindow(machine, 0.015);
    expect(machine.scale).toBe(1); // 3 s fast -> recover
  });

  it('treats 17-20 ms frames as a dead-band that resets both timers', () => {
    const machine = createMachine();
    feedWindow(machine, 0.025);
    feedWindow(machine, 0.025);
    expect(machine.scale).toBe(0.75);

    feedWindow(machine, 0.015);
    feedWindow(machine, 0.015); // fast 2 s
    feedWindow(machine, 0.0185); // dead-band -> resets fast timer
    feedWindow(machine, 0.015);
    feedWindow(machine, 0.015);
    expect(machine.scale).toBe(0.75); // only 2 s of fast since the reset
    feedWindow(machine, 0.015);
    expect(machine.scale).toBe(1);
  });

  it('locks the 30 FPS cadence after > 20 ms frames for 3 s at the floor', () => {
    const reasons: string[] = [];
    const machine = createMachine((reason) => reasons.push(reason));

    // Two slow windows bring the scale from 1 to 0.75 (2 s).
    feedWindow(machine, 0.025);
    feedWindow(machine, 0.025);
    expect(machine.scale).toBe(0.75);
    expect(machine.isLocked30).toBe(false);

    // Slow at the floor: needs fallback.triggerDelay seconds.
    feedWindow(machine, 0.03);
    feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(false);
    expect(machine.cadenceDivisor).toBe(1);

    feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(true);
    expect(machine.cadenceDivisor).toBe(FALLBACK.frameDivisor);
    expect(reasons).toEqual(['sustained-slow-frame']);

    // Stays locked and does not re-fire on later slow windows.
    feedWindow(machine, 0.03);
    feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(true);
    expect(reasons).toHaveLength(1);
  });

  it('does not recover from the 30 FPS lock on fast frames', () => {
    const machine = createMachine();
    for (let i = 0; i < 5; i += 1) feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(true);
    for (let i = 0; i < 6; i += 1) feedWindow(machine, 0.01);
    expect(machine.isLocked30).toBe(true);
    expect(machine.scale).toBe(ADAPTIVE.minPixelRatio);
  });

  it('clamps oversized frame samples to maxDeltaSeconds', () => {
    const machine = new AdaptiveResolution({
      adaptive: ADAPTIVE,
      fallback: FALLBACK,
      maxDeltaSeconds: 0.1,
    });
    let closed = false;
    for (let i = 0; i < 9; i += 1) {
      expect(machine.sample(5)).toBe(false); // 5 s clamped to 0.1 s
    }
    for (let i = 0; i < 2; i += 1) {
      closed = machine.sample(5);
      if (closed) break;
    }
    expect(closed).toBe(true);
    // 11 samples at 100 ms each would be 100 ms mean if unclamped; clamped stays at 100 ms
    // because each sample is 0.1 s max, never the 5 s input.
    expect(machine.meanFrameMs).toBeLessThanOrEqual(0.1 * 1000 + 1e-6);
    expect(machine.meanFrameMs).toBeGreaterThan(50);
  });

  it('setScale clamps and reset clears the lock and timers', () => {
    const machine = createMachine();
    for (let i = 0; i < 5; i += 1) feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(true);

    machine.setScale(0.5);
    expect(machine.scale).toBe(ADAPTIVE.minPixelRatio);
    expect(machine.isLocked30).toBe(true);

    machine.reset();
    expect(machine.isLocked30).toBe(false);
    expect(machine.scale).toBe(1);
    expect(machine.cadenceDivisor).toBe(1);
    expect(machine.meanFrameMs).toBe(0);

    machine.setScale(2);
    expect(machine.scale).toBe(1);
  });

  it('disables automatic fallback locking when Settings selects 60 FPS', () => {
    const reasons: string[] = [];
    const machine = createMachine((reason) => reasons.push(reason));
    machine.setLockEnabled(false);
    expect(machine.fallbackEnabled).toBe(false);
    for (let i = 0; i < 8; i += 1) feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(false);
    expect(machine.cadenceDivisor).toBe(1);
    expect(reasons).toEqual([]);
    expect(machine.scale).toBe(ADAPTIVE.minPixelRatio);

    machine.setLockEnabled(true);
    expect(machine.fallbackEnabled).toBe(true);
    for (let i = 0; i < 8; i += 1) feedWindow(machine, 0.03);
    expect(machine.isLocked30).toBe(true);
    expect(reasons).toEqual(['sustained-slow-frame']);
  });

  it('forces and releases the 30 FPS cadence for Settings 30/Auto', () => {
    const machine = createMachine();
    machine.forceLock();
    expect(machine.isLocked30).toBe(true);
    expect(machine.cadenceDivisor).toBe(FALLBACK.frameDivisor);
    expect(machine.scale).toBe(ADAPTIVE.minPixelRatio);

    machine.unlock();
    expect(machine.isLocked30).toBe(false);
    expect(machine.cadenceDivisor).toBe(1);

    machine.setLockEnabled(false);
    machine.forceLock();
    machine.setLockEnabled(false);
    expect(machine.isLocked30).toBe(false);
  });

  it('returns true only when a window closes', () => {
    const machine = new AdaptiveResolution({
      adaptive: config.adaptive,
      fallback: config.fallback,
    });
    expect(machine.sample(1 / 60)).toBe(false);
    let closed = false;
    for (let i = 0; i < 200; i += 1) {
      closed = machine.sample(1 / 60);
      if (closed) break;
    }
    expect(closed).toBe(true);
  });
});
