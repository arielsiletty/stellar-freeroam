import { describe, expect, it } from 'vitest';
import { config, type DistrictKey } from '@core/config';
import { palette } from '@world/palette';
import {
  CITY_LAYOUT,
  DISTRICT_MAP_DATA,
  createCityLayout,
  createDistrictMapData,
  mapPointPercent,
} from '@world/layout';
import {
  DISTRICT_KEYS,
  DISTRICT_REGISTRY,
  createDistrictRegistry,
  districtCount,
  getDistrictDefinition,
} from '@world/districts/registry';
import en from '../../../public/content/en.json';
import id from '../../../public/content/id.json';

const EN = en as Readonly<Record<string, string>>;
const ID = id as Readonly<Record<string, string>>;
const CITY_HALF = config.world.citySize / 2;

describe('district registry (T07.1, T07.13)', () => {
  it('registers seven playable districts including the Soroswap market', () => {
    expect(DISTRICT_REGISTRY.length).toBe(7);
    expect(districtCount()).toBe(7);
    expect(DISTRICT_KEYS).toEqual([
      'friendbot',
      'ledger',
      'wallet',
      'post',
      'workshop',
      'observatory',
      'soroswap',
    ]);
    const playable = DISTRICT_REGISTRY.filter((district) => !district.locked);
    const locked = DISTRICT_REGISTRY.filter((district) => district.locked);
    expect(playable.length).toBe(config.world.districtCount);
    expect(locked.length).toBe(0);
    expect(playable.some((district) => district.key === 'soroswap')).toBe(true);
  });

  it('gives every district unique accent, icon and glyph (non-colour-only)', () => {
    const accents = DISTRICT_REGISTRY.map((district) => district.accent.getHexString());
    const icons = DISTRICT_REGISTRY.map((district) => district.icon);
    const glyphs = DISTRICT_REGISTRY.map((district) => district.glyph);
    expect(new Set(accents).size).toBe(7);
    expect(new Set(icons).size).toBe(7);
    expect(new Set(glyphs).size).toBe(7);
    const paletteHexes = new Set(Object.values(palette).map((color) => color.getHexString()));
    for (const accent of accents) expect(paletteHexes.has(accent)).toBe(true);
    for (const district of DISTRICT_REGISTRY) {
      expect(district.glyph.length).toBeGreaterThan(0);
      expect(district.roleKey).toBe(`district.${district.key}.role`);
      expect(district.nameKey).toBe(`district.${district.key}.name`);
      expect(district.descriptionKey).toBe(`district.${district.key}.description`);
    }
  });

  it('backs every district name, role and description with both locales', () => {
    for (const district of DISTRICT_REGISTRY) {
      for (const key of [district.nameKey, district.roleKey, district.descriptionKey]) {
        expect(EN[key], `missing en ${key}`).toBeTruthy();
        expect(ID[key], `missing id ${key}`).toBeTruthy();
      }
    }
    for (const key of ['wallet', 'friendbot', 'ledger', 'post', 'workshop', 'observatory', 'soroswap'] as DistrictKey[]) {
      expect(getDistrictDefinition(key).nameKey).toBe(`district.${key}.name`);
    }
  });

  it('is deterministic and anchored at the configured positions', () => {
    const built = createDistrictRegistry();
    expect(built.map((district) => district.key)).toEqual(
      DISTRICT_REGISTRY.map((district) => district.key),
    );
    for (const anchor of config.districts.anchors) {
      const district = getDistrictDefinition(anchor.key);
      expect(district.x).toBe(anchor.x);
      expect(district.z).toBe(anchor.z);
      expect(district.beacon).toBe(anchor.beacon);
      expect(Math.abs(district.x)).toBeLessThanOrEqual(CITY_HALF);
      expect(Math.abs(district.z)).toBeLessThanOrEqual(CITY_HALF);
    }
  });
});

describe('city layout (T07.2–T07.8)', () => {
  it('places every landmark inside city bounds and off the spawn point', () => {
    const layout = CITY_LAYOUT;
    expect(layout.citySize).toBe(config.world.citySize);
    expect(layout.spawn).toEqual({ x: config.world.spawnX, z: config.world.spawnZ });
    const points = [
      { x: layout.fountain.x, z: layout.fountain.z },
      { x: layout.wallet.houseX, z: layout.wallet.houseZ },
      { x: layout.wallet.signX, z: layout.wallet.signZ },
      { x: layout.post.officeX, z: layout.post.officeZ },
      { x: layout.post.feeBoothX, z: layout.post.feeBoothZ },
      { x: layout.workshop.workshopX, z: layout.workshop.workshopZ },
      { x: layout.observatory.x, z: layout.observatory.z },
      { x: layout.soroswap.x, z: layout.soroswap.z },
    ];
    for (const point of points) {
      expect(Math.abs(point.x)).toBeLessThan(CITY_HALF);
      expect(Math.abs(point.z)).toBeLessThan(CITY_HALF);
    }
    // The fountain sits in the spawn plaza, north of the player spawn.
    expect(Math.hypot(layout.fountain.x - layout.spawn.x, layout.fountain.z - layout.spawn.z)).toBeLessThan(
      config.greybox.plazaClearHalf,
    );
    expect(layout.fountain.interact.z).toBeGreaterThan(layout.fountain.z);
  });

  it('defines six contract park plots and three starter guide markers', () => {
    const expectedPlots = config.districtWorld.parkColumns * config.districtWorld.parkRows;
    expect(CITY_LAYOUT.contractPlots.length).toBe(expectedPlots);
    expect(CITY_LAYOUT.contractPlots.length).toBe(6);
    const plotKeys = new Set(CITY_LAYOUT.contractPlots.map((plot) => `${plot.x}:${plot.z}`));
    expect(plotKeys.size).toBe(expectedPlots);
    CITY_LAYOUT.contractPlots.forEach((plot, index) => {
      expect(plot.index).toBe(index);
      expect(plot.size).toBeGreaterThan(0);
    });
    expect(CITY_LAYOUT.markers.length).toBe(3);
    CITY_LAYOUT.markers.forEach((marker, index) => {
      expect(marker.id).toBe(`marker-${index + 1}`);
      expect(marker.index).toBe(index);
    });
  });

  it('has label anchors for every district and every live sign', () => {
    expect(CITY_LAYOUT.districtLabels.length).toBe(DISTRICT_REGISTRY.length);
    for (const district of DISTRICT_REGISTRY) {
      const label = CITY_LAYOUT.districtLabels.find((entry) => entry.key === district.key);
      expect(label, `missing label for ${district.key}`).toBeDefined();
      expect(label?.y).toBeGreaterThan(0);
    }
    expect(CITY_LAYOUT.wallet.signLabel.y).toBeGreaterThan(0);
    expect(CITY_LAYOUT.ledger.sign.y).toBeGreaterThan(0);
    expect(CITY_LAYOUT.post.feeBoothSign.y).toBeGreaterThan(0);
    expect(CITY_LAYOUT.soroswap.boardLabel.y).toBeGreaterThan(0);
  });

  it('is re-created deterministically', () => {
    expect(createCityLayout()).toEqual(CITY_LAYOUT);
  });
});

describe('map data derived from layout (T07.14)', () => {
  it('projects world points to 0–100 percentages with north at the top', () => {
    expect(mapPointPercent(0, 0, 300)).toEqual({ x: 50, z: 50 });
    expect(mapPointPercent(-150, -150, 300)).toEqual({ x: 0, z: 0 });
    expect(mapPointPercent(150, 150, 300)).toEqual({ x: 100, z: 100 });
    // Out-of-bounds points clamp.
    expect(mapPointPercent(999, -999, 300)).toEqual({ x: 100, z: 0 });
  });

  it('includes every district, icon, accent, lock state and marker', () => {
    const data = DISTRICT_MAP_DATA;
    expect(data.citySize).toBe(config.world.citySize);
    expect(data.spawnLeftPercent).toBe(50);
    expect(data.spawnTopPercent).toBe(50);
    expect(data.districts.length).toBe(7);
    expect(data.markers.length).toBe(3);
    expect(data.contractPlots.length).toBe(6);
    for (const marker of data.districts) {
      expect(marker.leftPercent).toBeGreaterThanOrEqual(0);
      expect(marker.leftPercent).toBeLessThanOrEqual(100);
      expect(marker.topPercent).toBeGreaterThanOrEqual(0);
      expect(marker.topPercent).toBeLessThanOrEqual(100);
      expect(marker.icon).toBeTruthy();
      expect(marker.glyph).toBeTruthy();
      expect(marker.nameKey).toBe(`district.${marker.key}.name`);
      expect(marker.accent).toMatch(/^#[0-9a-f]{6}$/);
    }
    const locked = data.districts.filter((marker) => marker.locked);
    expect(locked.length).toBe(0);
    const soroswapMarker = data.districts.find((marker) => marker.key === 'soroswap');
    expect(soroswapMarker?.topPercent).toBeGreaterThan(50);
  });

  it('is derived from an injected layout', () => {
    const custom = createCityLayout();
    const derived = createDistrictMapData(custom);
    expect(derived.districts.length).toBe(custom.districts.length);
    expect(derived.spawn).toEqual(custom.spawn);
    expect(derived.districts.map((entry) => entry.key)).toEqual(
      custom.districts.map((entry) => entry.key),
    );
  });
});
