import { config, type DistrictKey } from '@core/config';
import { districtAccents, type PaletteColor } from '@world/palette';

/** Non-colour district pictograms shared by world labels and map data. */
export type DistrictIconId =
  | 'home'
  | 'fountain'
  | 'tower'
  | 'mail'
  | 'hammer'
  | 'telescope'
  | 'gate';

export interface DistrictDefinition {
  readonly key: DistrictKey;
  readonly nameKey: string;
  readonly roleKey: string;
  readonly descriptionKey: string;
  readonly icon: DistrictIconId;
  readonly glyph: string;
  readonly accent: PaletteColor;
  readonly x: number;
  readonly z: number;
  readonly beacon: boolean;
  readonly locked: boolean;
}

const DISTRICT_ICON: Readonly<Record<DistrictKey, DistrictIconId>> = {
  wallet: 'home',
  friendbot: 'fountain',
  ledger: 'tower',
  post: 'mail',
  workshop: 'hammer',
  observatory: 'telescope',
  soroswap: 'gate',
};

const DISTRICT_GLYPH: Readonly<Record<DistrictKey, string>> = {
  wallet: '⌂',
  friendbot: '✣',
  ledger: '▲',
  post: '✉',
  workshop: '⚒',
  observatory: '◎',
  soroswap: '⊘',
};

/**
 * Build the district registry from `config.districts.anchors`.
 *
 * Every district carries a bilingual content-key prefix, a unique accent colour
 * and a shape/glyph icon so meaning never depends on colour alone.
 */
export function createDistrictRegistry(): readonly DistrictDefinition[] {
  return config.districts.anchors.map((anchor) => {
    const definition: DistrictDefinition = {
      key: anchor.key,
      nameKey: `district.${anchor.key}.name`,
      roleKey: `district.${anchor.key}.role`,
      descriptionKey: `district.${anchor.key}.description`,
      icon: DISTRICT_ICON[anchor.key],
      glyph: DISTRICT_GLYPH[anchor.key],
      accent: districtAccents[anchor.key],
      x: anchor.x,
      z: anchor.z,
      beacon: anchor.beacon,
      locked: anchor.locked,
    };
    return Object.freeze(definition);
  });
}

/** Canonical district registry in configured anchor order. */
export const DISTRICT_REGISTRY: readonly DistrictDefinition[] = Object.freeze(
  createDistrictRegistry(),
);

/** Look up one district definition by its key. */
export function getDistrictDefinition(key: DistrictKey): DistrictDefinition {
  const found = DISTRICT_REGISTRY.find((district) => district.key === key);
  if (!found) throw new Error(`Unknown district key: ${key}`);
  return found;
}

/** Ordered list of all district keys (including the Soroswap market). */
export const DISTRICT_KEYS: readonly DistrictKey[] = Object.freeze(
  DISTRICT_REGISTRY.map((district) => district.key),
);

/** Total number of districts in the registry. */
export function districtCount(): number {
  return DISTRICT_REGISTRY.length;
}
