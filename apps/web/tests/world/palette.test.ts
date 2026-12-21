import { describe, expect, it } from 'vitest';
import {
  DISTRICT_ACCENT_COUNT,
  PALETTE_SIZE,
  buildingColors,
  districtAccents,
  palette,
  propColors,
  roofColors,
} from '@world/palette';
import { config } from '@core/config';

const PLAYABLE_DISTRICTS = [
  'wallet',
  'friendbot',
  'ledger',
  'post',
  'workshop',
  'observatory',
] as const;

describe('palette', () => {
  it('holds roughly 24 colours (T01.7 target 20–28)', () => {
    expect(PALETTE_SIZE).toBeGreaterThanOrEqual(20);
    expect(PALETTE_SIZE).toBeLessThanOrEqual(28);
  });

  it('gives every entry a valid finite colour', () => {
    for (const [key, color] of Object.entries(palette)) {
      expect(Number.isFinite(color.r), key).toBe(true);
      expect(Number.isFinite(color.g), key).toBe(true);
      expect(Number.isFinite(color.b), key).toBe(true);
      expect(color.r, key).toBeGreaterThanOrEqual(0);
      expect(color.r, key).toBeLessThanOrEqual(1);
    }
  });

  it('provides one distinct accent colour per playable district', () => {
    expect(DISTRICT_ACCENT_COUNT).toBe(PLAYABLE_DISTRICTS.length);
    const hexes = PLAYABLE_DISTRICTS.map((key) => districtAccents[key].getHexString());
    expect(new Set(hexes).size).toBe(PLAYABLE_DISTRICTS.length);
    // The locked Soroswap gate has its own accent too.
    expect(hexes).not.toContain(districtAccents.soroswap.getHexString());
  });

  it('keeps building/roof/prop colour pools inside the palette', () => {
    const paletteHexes = new Set(Object.values(palette).map((c) => c.getHexString()));
    for (const color of [...buildingColors, ...roofColors, ...propColors]) {
      expect(paletteHexes.has(color.getHexString())).toBe(true);
    }
    expect(buildingColors.length).toBeGreaterThanOrEqual(4);
    expect(roofColors.length).toBeGreaterThanOrEqual(2);
  });

  it('matches the configured district anchor keys', () => {
    const keys = config.districts.anchors.map((anchor) => anchor.key);
    for (const key of keys) {
      expect(districtAccents[key]).toBeDefined();
    }
    expect(keys).toContain('soroswap');
  });
});
