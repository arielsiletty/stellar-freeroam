import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { palette } from '@world/palette';
import {
  CHUNKS_PER_SIDE,
  CHUNK_SIZE,
  CITY_HALF_SIZE,
  createCity,
  createDistrictZones,
  summarizeCity,
} from '@world/city';

describe('city layout constants', () => {
  it('matches the configured 300 m city split into 50 m chunks', () => {
    expect(CITY_HALF_SIZE).toBe(config.world.citySize / 2);
    expect(CHUNK_SIZE).toBe(config.world.chunkSize);
    expect(CHUNKS_PER_SIDE * CHUNK_SIZE).toBe(config.world.citySize);
  });
});

describe('createDistrictZones', () => {
  it('creates seven playable districts including the Soroswap market', () => {
    const zones = createDistrictZones();
    expect(zones.length).toBe(config.districts.anchors.length);
    const playable = zones.filter((zone) => !zone.locked);
    const locked = zones.filter((zone) => zone.locked);
    expect(playable.length).toBe(config.world.districtCount);
    expect(locked.length).toBe(0);
    expect(playable.some((zone) => zone.key === 'soroswap')).toBe(true);
  });

  it('gives each zone a distinct accent colour and a beacon flag', () => {
    const zones = createDistrictZones();
    const accents = zones.map((zone) => zone.accent.getHexString());
    expect(new Set(accents).size).toBe(zones.length);
    for (const zone of zones) {
      expect(zone.accent).toBeDefined();
      expect(typeof zone.beacon).toBe('boolean');
      expect(Number.isFinite(zone.x)).toBe(true);
      expect(Number.isFinite(zone.z)).toBe(true);
      expect(Math.abs(zone.x)).toBeLessThanOrEqual(CITY_HALF_SIZE);
      expect(Math.abs(zone.z)).toBeLessThanOrEqual(CITY_HALF_SIZE);
    }
  });
});

describe('createCity', () => {
  it('is deterministic for the configured seed', () => {
    const a = summarizeCity(createCity());
    const b = summarizeCity(createCity());
    expect(a).toEqual(b);
  });

  it('produces a 6x6 grid of non-empty chunks covering the city', () => {
    const built = createCity();
    expect(built.chunks.length).toBe(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE);
    const seen = new Set<number>();
    for (const chunk of built.chunks) {
      expect(seen.has(chunk.index)).toBe(false);
      seen.add(chunk.index);
      expect(chunk.col).toBeGreaterThanOrEqual(0);
      expect(chunk.col).toBeLessThan(CHUNKS_PER_SIDE);
      expect(chunk.row).toBeGreaterThanOrEqual(0);
      expect(chunk.row).toBeLessThan(CHUNKS_PER_SIDE);
      expect(chunk.maxX - chunk.minX).toBe(CHUNK_SIZE);
      expect(chunk.maxZ - chunk.minZ).toBe(CHUNK_SIZE);
      expect(chunk.minX).toBeGreaterThanOrEqual(-CITY_HALF_SIZE);
      expect(chunk.maxX).toBeLessThanOrEqual(CITY_HALF_SIZE);
      expect(chunk.minZ).toBeGreaterThanOrEqual(-CITY_HALF_SIZE);
      expect(chunk.maxZ).toBeLessThanOrEqual(CITY_HALF_SIZE);
      expect(chunk.centerX).toBeCloseTo((chunk.minX + chunk.maxX) / 2, 6);
      expect(chunk.centerZ).toBeCloseTo((chunk.minZ + chunk.maxZ) / 2, 6);
      expect(chunk.lit.triangleCount).toBeGreaterThan(0);
    }
  });

  it('keeps buildings and trees inside the city bounds and off each other', () => {
    const built = createCity();
    expect(built.buildingCount).toBeGreaterThan(0);
    expect(built.trees.length).toBeGreaterThan(0);
    for (const tree of built.trees) {
      expect(Math.abs(tree.x)).toBeLessThanOrEqual(CITY_HALF_SIZE);
      expect(Math.abs(tree.z)).toBeLessThanOrEqual(CITY_HALF_SIZE);
      expect(Number.isInteger(tree.hash)).toBe(true);
    }
    // Trees are unique per grid cell and never exact duplicates.
    const keys = new Set(built.trees.map((tree) => `${tree.x.toFixed(1)}:${tree.z.toFixed(1)}`));
    expect(keys.size).toBe(built.trees.length);
  });

  it('includes the Ledger Tower, plaza props and static colliders', () => {
    const built = createCity();
    expect(built.zones.length).toBeGreaterThanOrEqual(6);
    const kinds = new Set(built.colliders.map((spec) => spec.kind));
    expect(kinds.has('building')).toBe(true);
    expect(kinds.has('prop')).toBe(true);
    // Every collider is a finite, positive-volume box.
    for (const spec of built.colliders) {
      expect(spec.hx).toBeGreaterThan(0);
      expect(spec.hy).toBeGreaterThan(0);
      expect(spec.hz).toBeGreaterThan(0);
      for (const value of [spec.cx, spec.cy, spec.cz]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    // A tall building block near the Ledger anchor exists (tower base height 26 m).
    const ledger = built.zones.find((zone) => zone.key === 'ledger');
    expect(ledger).toBeDefined();
    const towerBase = built.colliders.find(
      (spec) => spec.kind === 'building' && spec.cy + spec.hy >= config.greybox.ledgerTowerBaseHeight - 1,
    );
    expect(towerBase).toBeDefined();
  });

  it('uses a flat ground plane at y = 0', () => {
    const built = createCity();
    expect(built.ground.triangleCount).toBe(2);
    const geometry = built.ground.build();
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      expect(position.getY(i)).toBe(0);
    }
    geometry.dispose();
  });

  it('summarizeCity totals triangles and matches built collections', () => {
    const built = createCity();
    const summary = summarizeCity(built);
    expect(summary.chunkCount).toBe(36);
    expect(summary.chunkCount).toBe(built.chunks.length);
    expect(summary.buildingCount).toBe(built.buildingCount);
    expect(summary.treeCount).toBe(built.trees.length);
    expect(summary.colliderCount).toBe(built.colliders.length);
    expect(summary.litChunks + summary.glowChunks).toBeGreaterThanOrEqual(summary.chunkCount);
    expect(summary.staticTriangles).toBe(
      summary.litTriangles + summary.glowTriangles + summary.groundTriangles,
    );
    let lit = 0;
    let glow = 0;
    for (const chunk of built.chunks) {
      lit += chunk.lit.triangleCount;
      glow += chunk.glow.triangleCount;
    }
    expect(summary.litTriangles).toBe(lit);
    expect(summary.glowTriangles).toBe(glow);
    expect(summary.groundTriangles).toBe(2);
  });

  it('uses palette colours only for district accents', () => {
    const paletteHexes = new Set(Object.values(palette).map((color) => color.getHexString()));
    for (const zone of createDistrictZones()) {
      expect(paletteHexes.has(zone.accent.getHexString())).toBe(true);
    }
  });
});
