import {
  config,
  qualityProfiles,
  type QualityProfile,
  type QualityTier,
} from './config';
import type {
  GraphicsSettings,
  PixelRatioSetting,
  QualityTierSetting,
} from './store';

/**
 * Resolve a persisted graphics-quality setting into a concrete tier.
 * `auto` maps to the Medium reference profile.
 */
export function resolveQualityTier(setting: QualityTierSetting): QualityTier {
  return setting === 'auto' ? 'medium' : setting;
}

/** Profile values for a tier, including the live shadow toggle override. */
export function activeProfile(
  tier: QualityTier,
  settings: Pick<GraphicsSettings, 'shadows' | 'pixelRatio'>,
): QualityProfile {
  const base = qualityProfiles[tier];
  const pixelRatio =
    settings.pixelRatio === 'auto'
      ? base.pixelRatio
      : Number(settings.pixelRatio);
  return {
    pixelRatio: Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : base.pixelRatio,
    shadowMapSize: base.shadowMapSize,
    shadowsEnabled: settings.shadows && base.shadowsEnabled,
    drawDistance: base.drawDistance,
    particleBudget: base.particleBudget,
    msaa: base.msaa,
  };
}

/** True when the resolved tier differs between two settings snapshots. */
export function tierChanged(
  previous: QualityTierSetting | null,
  next: QualityTierSetting,
): boolean {
  return resolveQualityTier(previous ?? next) !== resolveQualityTier(next);
}

/** Summary used by perf diagnostics and tests. */
export function qualityTierSummary(tier: QualityTier): string {
  const p = qualityProfiles[tier];
  return `${tier}:${p.pixelRatio}x:${p.shadowMapSize}px:${p.drawDistance}m:${p.particleBudget}p`;
}

/** Maximum pixel ratio after clamping overrides to the configured budget. */
export function clampedPixelRatio(setting: PixelRatioSetting, tier: QualityTier): number {
  const base = qualityProfiles[tier].pixelRatio;
  if (setting === 'auto') return base;
  const value = Number(setting);
  if (!Number.isFinite(value) || value <= 0) return base;
  return Math.min(value, config.render.maxPixelRatio);
}
