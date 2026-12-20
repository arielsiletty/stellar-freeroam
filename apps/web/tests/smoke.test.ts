import { describe, expect, it } from 'vitest';
import { bus } from '@core/events';
import { FIXED_STEP_SECONDS } from '@core/config';

describe('wp00 smoke', () => {
  it('imports core modules and exposes a global event bus', () => {
    expect(typeof bus.on).toBe('function');
    expect(typeof bus.emit).toBe('function');
  });

  it('uses a fixed 1/60 s timestep', () => {
    expect(FIXED_STEP_SECONDS).toBeCloseTo(1 / 60, 10);
  });
});
