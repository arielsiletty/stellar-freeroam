import { describe, expect, it } from 'vitest';
import { config, qualityProfiles } from '@core/config';
import {
  FrameStatsProbe,
  computeDrawingBufferSize,
  computePixelRatio,
} from '@world/renderer';
import { interpolate, resolveQualityTier } from '@world/scene';

describe('computePixelRatio', () => {
  it('clamps devicePixelRatio to config.render.maxPixelRatio', () => {
    expect(computePixelRatio(4, 1, 1)).toBe(config.render.maxPixelRatio);
    expect(computePixelRatio(1.5, 1, 1)).toBe(1.5);
  });

  it('falls back to 1 for invalid device pixel ratios', () => {
    expect(computePixelRatio(0, 1, 1)).toBe(1);
    expect(computePixelRatio(Number.NaN, 1, 1)).toBe(1);
    expect(computePixelRatio(-2, 1, 1)).toBe(1);
  });

  it('multiplies by tier scale and adaptive scale', () => {
    expect(computePixelRatio(1, qualityProfiles.high.pixelRatio, 1)).toBeCloseTo(1.5, 6);
    expect(computePixelRatio(2, 1, 0.75)).toBeCloseTo(1.5, 6);
    expect(computePixelRatio(1, 1, 0.75)).toBeCloseTo(0.75, 6);
  });

  it('never lets adaptive scale push below minPixelRatio or above 1', () => {
    expect(computePixelRatio(1, 1, 0.1)).toBeCloseTo(config.adaptive.minPixelRatio, 6);
    expect(computePixelRatio(1, 1, 5)).toBe(1);
  });
});

describe('computeDrawingBufferSize', () => {
  it('floors CSS size times pixel ratio', () => {
    expect(computeDrawingBufferSize(1920, 1080, 1)).toEqual({ width: 1920, height: 1080 });
    expect(computeDrawingBufferSize(1000.7, 500.2, 1.5)).toEqual({ width: 1501, height: 750 });
  });

  it('never produces a zero-sized buffer', () => {
    expect(computeDrawingBufferSize(0, 0, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe('FrameStatsProbe', () => {
  it('returns zeros before any sample', () => {
    const probe = new FrameStatsProbe(10);
    expect(probe.snapshot()).toEqual({
      sampleCount: 0,
      frameP50Ms: 0,
      frameP95Ms: 0,
      frameMeanMs: 0,
      frameMaxMs: 0,
    });
  });

  it('ignores non-positive and non-finite samples', () => {
    const probe = new FrameStatsProbe(10);
    probe.sample(0);
    probe.sample(-0.01);
    probe.sample(Number.NaN);
    probe.sample(Number.POSITIVE_INFINITY);
    expect(probe.sampleCount).toBe(0);
  });

  it('reports accurate percentiles and mean', () => {
    const probe = new FrameStatsProbe(100);
    for (let i = 1; i <= 100; i += 1) probe.sample(i / 1000);
    const stats = probe.snapshot();
    expect(stats.sampleCount).toBe(100);
    expect(stats.frameP50Ms).toBeCloseTo(50, 5);
    expect(stats.frameP95Ms).toBeCloseTo(95, 5);
    expect(stats.frameMaxMs).toBeCloseTo(100, 5);
    expect(stats.frameMeanMs).toBeCloseTo(50.5, 5);
  });

  it('keeps only the last `capacity` samples (ring buffer)', () => {
    const probe = new FrameStatsProbe(4);
    for (const seconds of [0.1, 0.2, 0.01, 0.02, 0.03, 0.04]) probe.sample(seconds);
    expect(probe.sampleCount).toBe(4);
    const stats = probe.snapshot();
    // Window now holds 10, 20, 30, 40 ms.
    expect(stats.frameP50Ms).toBeCloseTo(20, 5);
    expect(stats.frameMaxMs).toBeCloseTo(40, 5);
    expect(stats.frameMeanMs).toBeCloseTo(25, 5);
  });

  it('reset() clears all samples', () => {
    const probe = new FrameStatsProbe(4);
    probe.sample(0.016);
    probe.reset();
    expect(probe.sampleCount).toBe(0);
    expect(probe.snapshot().frameMaxMs).toBe(0);
  });

  it('defaults to config.stats.frameSamples capacity', () => {
    const probe = new FrameStatsProbe();
    for (let i = 0; i < config.stats.frameSamples + 25; i += 1) probe.sample(0.016);
    expect(probe.sampleCount).toBe(config.stats.frameSamples);
  });
});

describe('interpolate', () => {
  it('returns the exact endpoints at alpha 0 and 1', () => {
    expect(interpolate(2, 6, 0)).toBe(2);
    expect(interpolate(2, 6, 1)).toBe(6);
  });

  it('linearly interpolates between fixed-step states', () => {
    expect(interpolate(2, 6, 0.5)).toBe(4);
    expect(interpolate(-1, 1, 0.25)).toBeCloseTo(-0.5, 6);
  });

  it('clamps alpha outside [0, 1] so renders never overshoot', () => {
    expect(interpolate(2, 6, -0.5)).toBe(2);
    expect(interpolate(2, 6, 1.5)).toBe(6);
  });
});

describe('resolveQualityTier', () => {
  it('maps auto to medium and passes explicit tiers through', () => {
    expect(resolveQualityTier('auto')).toBe('medium');
    expect(resolveQualityTier('low')).toBe('low');
    expect(resolveQualityTier('medium')).toBe('medium');
    expect(resolveQualityTier('high')).toBe('high');
  });
});
