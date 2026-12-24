import { describe, expect, it } from 'vitest';
import { config, qualityProfiles, type QualityTier } from '@core/config';
import { createCity, summarizeCity } from '@world/city';
import { palette } from '@world/palette';
import { buildTreeGeometry, createCapsuleGeometry } from '@world/procedural/primitives';
import { FrameStatsProbe } from '@world/renderer';
import { BASE_MATERIAL_COUNT, interpolate } from '@world/scene';

function countTriangles(geometry: { index: { count: number } | null; getAttribute(name: string): { count: number } }): number {
  const position = geometry.getAttribute('position');
  return (geometry.index ? geometry.index.count : position.count) / 3;
}

describe('world budgets (T01.15)', () => {
  const built = createCity();
  const summary = summarizeCity(built);
  const treeGeometry = buildTreeGeometry();
  const capsuleGeometry = createCapsuleGeometry();
  const treeTriangles = countTriangles(treeGeometry);
  const capsuleTriangles = countTriangles(capsuleGeometry);
  const totalTriangles = summary.staticTriangles + treeTriangles * summary.treeCount + capsuleTriangles;

  it('stays under the triangle budget including instanced trees and the capsule', () => {
    expect(summary.staticTriangles).toBeGreaterThan(0);
    expect(totalTriangles).toBeLessThanOrEqual(config.budgets.maxTriangles);
    treeGeometry.dispose();
    capsuleGeometry.dispose();
  });

  it('stays under the draw-call budget in the worst case (every chunk visible + shadow pass)', () => {
    const shadows = config.render.maxLights >= 1;
    const chunkMeshes = config.world.districtCount >= 0 ? built.chunks.length * 2 : 0;
    const singleMeshes = 4; // ground, trees, capsule, sky
    const shadowCasters = shadows ? built.chunks.length + 2 : 0; // lit chunks, trees, capsule
    const worstCaseDrawCalls = chunkMeshes + singleMeshes + shadowCasters;
    expect(built.chunks.length).toBe(36);
    expect(worstCaseDrawCalls).toBeLessThanOrEqual(config.budgets.maxDrawCalls);
  });

  it('uses at most eight unique materials (three base, four without FXAA)', () => {
    expect(BASE_MATERIAL_COUNT).toBeLessThanOrEqual(4);
    expect(BASE_MATERIAL_COUNT).toBeLessThanOrEqual(config.budgets.maxMaterials);
    expect(BASE_MATERIAL_COUNT + 1).toBeLessThanOrEqual(config.budgets.maxMaterials);
  });

  it('has a palette of about 24 colours with six district accents', () => {
    const keys = Object.keys(palette);
    expect(keys.length).toBeGreaterThanOrEqual(20);
    expect(keys.length).toBeLessThanOrEqual(28);
    expect(keys.length).toBe(24);
  });

  it('keeps budgets aligned with the quality profiles', () => {
    const tiers: QualityTier[] = ['low', 'medium', 'high'];
    for (const tier of tiers) {
      const profile = qualityProfiles[tier];
      expect(profile.pixelRatio).toBeGreaterThanOrEqual(config.adaptive.minPixelRatio);
      expect(profile.shadowMapSize).toBeGreaterThanOrEqual(config.render.lowShadowMapSize);
      expect(profile.shadowMapSize).toBeLessThanOrEqual(config.render.shadowMapSize);
      expect(profile.drawDistance).toBeLessThanOrEqual(config.render.farPlane);
    }
    expect(qualityProfiles.low.pixelRatio).toBe(config.adaptive.minPixelRatio);
    expect(config.budgets.fallbackFps).toBe(30);
    expect(config.budgets.targetFps).toBe(60);
    expect(config.budgets.frameBudgetMs).toBeLessThanOrEqual(16.6);
    expect(config.budgets.maxTriangles).toBeLessThanOrEqual(2_400_000);
    expect(config.budgets.maxDrawCalls).toBeLessThanOrEqual(400);
    expect(config.budgets.maxMaterials).toBeLessThanOrEqual(40);
    expect(config.fallback.triggerDelay).toBeGreaterThanOrEqual(3);
  });
});

describe('Interpolation (T01.2)', () => {
  it('linearly interpolates between previous and current state', () => {
    expect(interpolate(0, 10, 0)).toBe(0);
    expect(interpolate(0, 10, 0.25)).toBe(2.5);
    expect(interpolate(0, 10, 0.5)).toBe(5);
    expect(interpolate(0, 10, 1)).toBe(10);
    expect(interpolate(-4, 4, 0.5)).toBe(0);
  });

  it('clamps alpha to [0, 1] so late or early renders never overshoot', () => {
    expect(interpolate(0, 10, -0.5)).toBe(0);
    expect(interpolate(0, 10, 1.5)).toBe(10);
  });
});

describe('FrameStatsProbe (T01.14)', () => {
  it('returns zeroed stats when empty', () => {
    const probe = new FrameStatsProbe(8);
    expect(probe.snapshot()).toEqual({
      sampleCount: 0,
      frameP50Ms: 0,
      frameP95Ms: 0,
      frameMeanMs: 0,
      frameMaxMs: 0,
    });
  });

  it('computes p50, p95, mean and max in milliseconds', () => {
    const probe = new FrameStatsProbe(100);
    for (let ms = 1; ms <= 100; ms += 1) probe.sample(ms / 1000);
    const stats = probe.snapshot();
    expect(stats.sampleCount).toBe(100);
    expect(stats.frameP50Ms).toBeCloseTo(50, 6);
    expect(stats.frameP95Ms).toBeCloseTo(95, 6);
    expect(stats.frameMeanMs).toBeCloseTo(50.5, 6);
    expect(stats.frameMaxMs).toBeCloseTo(100, 6);
  });

  it('keeps only the most recent samples once full (ring buffer)', () => {
    const probe = new FrameStatsProbe(4);
    for (const ms of [100, 200, 10, 20, 30, 40]) probe.sample(ms / 1000);
    const stats = probe.snapshot();
    expect(stats.sampleCount).toBe(4);
    expect(stats.frameMaxMs).toBeCloseTo(40, 6);
    expect(stats.frameMeanMs).toBeCloseTo(25, 6);
    expect(stats.frameP50Ms).toBeCloseTo(20, 6);
  });

  it('ignores non-positive and non-finite frame times', () => {
    const probe = new FrameStatsProbe(4);
    probe.sample(0);
    probe.sample(-0.016);
    probe.sample(Number.NaN);
    probe.sample(Number.POSITIVE_INFINITY);
    expect(probe.sampleCount).toBe(0);
    probe.sample(0.016);
    expect(probe.sampleCount).toBe(1);
  });

  it('resets cleanly', () => {
    const probe = new FrameStatsProbe(4);
    probe.sample(0.02);
    probe.reset();
    expect(probe.sampleCount).toBe(0);
    expect(probe.snapshot().frameMaxMs).toBe(0);
  });
});
