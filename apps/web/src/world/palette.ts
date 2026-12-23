import { Color } from 'three';

/**
 * Flat low-poly palette for the medieval fantasy city.
 *
 * 17 base colours + 7 district accents = 24 colours. Base hues are tuned to the official Avramania CC0 palette swatches so baked
 * medieval geometry keeps its timber, plaster, thatch, stone and foliage colours.
 * Every colour is stored as a linear-space `THREE.Color`; `new Color(hex)`
 * converts from sRGB because Three's colour management is enabled. Geometry
 * carries vertex colours from this palette so the whole city renders with the
 * three shared base materials and no textures.
 */
function color(hex: number): Color {
  return new Color(hex);
}

export const palette = {
  // Ground and hard surfaces.
  ground: color(0x5f7a4a),
  road: color(0x6a6257),
  plazaTile: color(0x9a8f7c),
  // Building bodies.
  buildingCream: color(0xd9d2c4),
  buildingSand: color(0xb99a63),
  buildingClay: color(0xa8794e),
  buildingSlate: color(0x7b7268),
  buildingMist: color(0xc2c0ba),
  buildingPlum: color(0x6b4a62),
  // Roofs and props.
  roofDark: color(0x4a3524),
  roofWarm: color(0xa8402e),
  trunk: color(0x5b3a22),
  leaf: color(0x56893f),
  metal: color(0x8f959a),
  wood: color(0x8c6440),
  lampGlow: color(0xffd36b),
  player: color(0x6fb7e8),
  // District accents (one per district zone).
  accentWallet: color(0x3fa89a),
  accentFriendbot: color(0x4aa8d8),
  accentLedger: color(0xe8c23a),
  accentPost: color(0xc44a45),
  accentWorkshop: color(0xd2762a),
  accentObservatory: color(0x8a5fd6),
  accentSoroswap: color(0xc85a8f),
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

/** Number of district accent colours in the palette. */
export const DISTRICT_ACCENT_COUNT = 7;
