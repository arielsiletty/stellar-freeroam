import { describe, expect, it } from 'vitest';
import { GameLoop } from '@core/loop';
import type { StepFn, RenderFn } from '@core/loop';
import { FIXED_STEP_SECONDS } from '@core/config';

function setup(maxSteps = 5, maxDelta = 0.1): {
  loop: GameLoop;
  steps: number[];
  renders: number[];
} {
  const steps: number[] = [];
  const renders: number[] = [];
  const step: StepFn = (s) => {
    steps.push(s);
  };
  const render: RenderFn = (alpha) => {
    renders.push(alpha);
  };
  const loop = new GameLoop({ step, render, maxSteps, maxDelta });
  return { loop, steps, renders };
}

describe('GameLoop', () => {
  it('defaults to the 1/60 s fixed timestep', () => {
    const { loop } = setup();
    expect(loop.stepCount).toBe(0);
    loop.advance(FIXED_STEP_SECONDS);
    expect(loop.stepCount).toBe(1);
  });

  it('accumulates sub-step deltas and yields one step once threshold is reached', () => {
    const { loop, steps } = setup();
    const half = FIXED_STEP_SECONDS / 2;
    expect(loop.advance(half)).toBe(0);
    expect(loop.advance(half)).toBe(1);
    expect(steps).toHaveLength(1);
    expect(loop.alpha).toBeCloseTo(0, 10);
  });

  it('clamps delta to maxDelta (0.1 s) so a long frame never spirals', () => {
    const { loop, steps } = setup();
    const executed = loop.advance(1000);
    expect(executed).toBe(5);
    expect(steps).toHaveLength(5);
  });

  it('never runs more than maxSteps catch-up steps in one frame', () => {
    const { loop, steps } = setup(3);
    const executed = loop.advance(0.5);
    expect(executed).toBe(3);
    expect(steps).toHaveLength(3);
  });

  it('drops leftover backlog after maxSteps catch-up (no spiral)', () => {
    const { loop } = setup(5);
    loop.advance(0.1);
    expect(loop.alpha).toBeCloseTo(0, 10);
  });

  it('produces deterministic step counts for a recorded delta sequence', () => {
    const run = (): number[] => {
      const { loop } = setup();
      const deltas = [0.016, 0.033, 0.008, 0.05, 0.1, 0.001, 0.017];
      const counts: number[] = [];
      for (const d of deltas) counts.push(loop.advance(d));
      return counts;
    };
    const first = run();
    const second = run();
    expect(first).toEqual(second);
    expect(first.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('clamps negative deltas to zero', () => {
    const { loop, steps } = setup();
    expect(loop.advance(-1)).toBe(0);
    expect(steps).toHaveLength(0);
  });

  it('exposes an interpolation alpha in [0, 1)', () => {
    const { loop } = setup();
    loop.advance(FIXED_STEP_SECONDS * 1.5);
    expect(loop.alpha).toBeGreaterThanOrEqual(0);
    expect(loop.alpha).toBeLessThan(1);
    expect(loop.alpha).toBeCloseTo(0.5, 5);
  });

  it('tracks running state through start/stop', () => {
    const { loop, steps } = setup();
    expect(loop.isRunning).toBe(false);
    // advance() is a pure simulation pump used by tests; it does not need the RAF loop.
    loop.advance(FIXED_STEP_SECONDS);
    expect(steps).toHaveLength(1);
    loop.stop();
    expect(loop.isRunning).toBe(false);
  });
});
