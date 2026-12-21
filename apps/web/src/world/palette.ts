import { Color } from 'three';

/**
 * Flat low-poly palette for Kota Pertama (WP01 T01.7).
 *
 * 17 base colours + 7 district accents = 24 colours. Every colour is stored as a
 * linear-space `THREE.Color`; `new Color(hex)` converts from sRGB because Three's
 * colour management is enabled. Geometry carries vertex colours from this palette
 * so the whole city renders with a single shared material and no textures.
 */
function color(hex: number): Color {
  return new Color(hex);
}

export const palette = {
  // Ground and hard surfaces.
  ground: color(0x5d6a4a),
  road: color(0x3a3d46),
  plazaTile: color(0x7d7466),
  // Building bodies.
  buildingCream: color(0xd9c7a8),
  buildingSand: color(0xc9a886),
  buildingClay: color(0xb07a5e),
  buildingSlate: color(0x6e7f96),
  buildingMist: color(0x9aa7b5),
  buildingPlum: color(0x7a5c78),
  // Roofs and props.
  roofDark: color(0x4a4e5c),
  roofWarm: color(0x8a5a44),
  trunk: color(0x5a4332),
  leaf: color(0x5f8f4f),
  metal: color(0x8b939c),
  wood: color(0x9a6b3f),
  lampGlow: color(0xffe9b0),
  player: color(0x6fb7e8),
  // District accents (one per district zone plus the locked Soroswap gate).
  accentWallet: color(0x3fb7a0),
  accentFriendbot: color(0x3b9eff),
  accentLedger: color(0xf2c14e),
  accentPost: color(0xe0605a),
  accentWorkshop: color(0xf08a2e),
  accentObservatory: color(0x8d6fe0),
  accentSoroswap: color(0xd94f9a),
} as const;

export type PaletteKey = keyof typeof palette;
export type PaletteColor = (typeof palette)[PaletteKey];

/** Ordered building body colours used with `variantIndex(hash, length)`. */
export const buildingColors: readonly PaletteColor[] = [
  palette.buildingCream,
  palette.buildingSand,
  palette.buildingClay,
  palette.buildingSlate,
  palette.buildingMist,
  palette.buildingPlum,
];

/** Ordered roof colours. */
export const roofColors: readonly PaletteColor[] = [palette.roofDark, palette.roofWarm];

/** Ordered ground-level colours for props (benches, fence posts). */
export const propColors: readonly PaletteColor[] = [palette.wood, palette.metal];

export type DistrictAccentKey =
  | 'wallet'
  | 'friendbot'
  | 'ledger'
  | 'post'
  | 'workshop'
  | 'observatory'
  | 'soroswap';

/** Accent colour per district zone. */
export const districtAccents: Readonly<Record<DistrictAccentKey, PaletteColor>> = {
  wallet: palette.accentWallet,
  friendbot: palette.accentFriendbot,
  ledger: palette.accentLedger,
  post: palette.accentPost,
  workshop: palette.accentWorkshop,
  observatory: palette.accentObservatory,
  soroswap: palette.accentSoroswap,
};

/** Number of distinct colours in the palette (expected ≈ 24 per PRD). */
export const PALETTE_SIZE = Object.keys(palette).length;

/** Number of playable district accents (excludes the locked gate accent). */
export const DISTRICT_ACCENT_COUNT = 6;
