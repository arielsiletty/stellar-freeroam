import { describe, expect, it } from 'vitest';
import { config, qualityProfiles } from '@core/config';
import {
  activeProfile,
  clampedPixelRatio,
  qualityTierSummary,
  resolveQualityTier,
  tierChanged,
} from '@core/quality';

describe('quality settings helpers', () => {
  it('maps auto to medium and preserves explicit tiers', () => {
    expect(resolveQualityTier('auto')).toBe('medium');
    expect(resolveQualityTier('low')).toBe('low');
    expect(resolveQualityTier('medium')).toBe('medium');
    expect(resolveQualityTier('high')).toBe('high');
    expect(tierChanged('auto', 'medium')).toBe(false);
    expect(tierChanged('auto', 'high')).toBe(true);
    expect(tierChanged(null, 'medium')).toBe(false);
  });

  it('derives the active profile with pixel-ratio and shadow overrides', () => {
    const medium = qualityProfiles.medium;
    expect(activeProfile('medium', { shadows: true, pixelRatio: 'auto' })).toEqual(medium);
    expect(activeProfile('low', { shadows: true, pixelRatio: 'auto' }).shadowsEnabled).toBe(false);
    expect(activeProfile('high', { shadows: false, pixelRatio: 'auto' }).shadowsEnabled).toBe(false);
    expect(activeProfile('medium', { shadows: true, pixelRatio: '2' }).pixelRatio).toBe(2);
    expect(activeProfile('medium', { shadows: true, pixelRatio: 'bogus' as never }).pixelRatio).toBe(
      medium.pixelRatio,
    );
  });

  it('clamps explicit pixel ratios to the configured maximum', () => {
    expect(clampedPixelRatio('auto', 'medium')).toBe(qualityProfiles.medium.pixelRatio);
    expect(clampedPixelRatio('4' as never, 'medium')).toBe(config.render.maxPixelRatio);
    expect(clampedPixelRatio('0.5' as never, 'medium')).toBe(0.5);
    expect(clampedPixelRatio('nope' as never, 'high')).toBe(qualityProfiles.high.pixelRatio);
  });

  it('reports tier budgets for diagnostics with downward tier ordering', () => {
    expect(qualityTierSummary('low')).toContain('low:0.75x');
    expect(qualityTierSummary('medium')).toContain('medium:1x');
    expect(qualityTierSummary('high')).toContain('high:1.5x');
    expect(qualityProfiles.low.shadowMapSize).toBeLessThan(
      qualityProfiles.high.shadowMapSize + 1,
    );
    expect(qualityProfiles.low.drawDistance).toBeLessThan(qualityProfiles.medium.drawDistance);
    expect(qualityProfiles.medium.drawDistance).toBeLessThan(qualityProfiles.high.drawDistance);
    expect(qualityProfiles.low.particleBudget).toBeLessThan(qualityProfiles.medium.particleBudget);
    expect(qualityProfiles.medium.particleBudget).toBeLessThan(
      qualityProfiles.high.particleBudget,
    );
    expect(qualityProfiles.low.msaa).toBe(false);
    expect(qualityProfiles.medium.msaa).toBe(true);
    expect(qualityProfiles.low.shadowsEnabled).toBe(false);
    expect(qualityProfiles.medium.shadowsEnabled).toBe(true);
  });

  it('configures safety, loading and audio limits from the PRD', () => {
    expect(config.safety.maxFlashesPerSecond).toBeLessThanOrEqual(3);
    expect(config.safety.minPulseIntervalSeconds).toBeGreaterThanOrEqual(
      1 / config.safety.maxFlashesPerSecond,
    );
    expect(config.safety.maxFireworksPerTx).toBeLessThanOrEqual(1);
    expect(config.loading.targetMs).toBe(5000);
    expect(config.loading.contentFileCount).toBe(7);
    expect(config.loading.cachedNoticeMs).toBeGreaterThan(0);
    expect(config.audio.maxAssetBytes).toBe(3 * 1024 * 1024);
  });
});
