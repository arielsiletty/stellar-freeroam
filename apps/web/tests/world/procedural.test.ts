import { Color, Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { getModel } from '@world/assets/models';
import { palette } from '@world/palette';
import { GeometryBuilder } from '@world/procedural/geometryBuilder';
import {
  bench,
  boxBuilding,
  buildTreeGeometry,
  buildingAppearanceFromHash,
  createCapsuleGeometry,
  districtTile,
  fence,
  fillInstanceTintColors,
  groundPlane,
  lamp,
  roadStrip,
  tower,
  writeTreeInstance,
} from '@world/procedural/primitives';

describe('GeometryBuilder', () => {
  it('starts empty and counts triangles as positions / 9', () => {
    const builder = new GeometryBuilder();
    expect(builder.isEmpty).toBe(true);
    expect(builder.triangleCount).toBe(0);
    builder.addBox(0, 1, 0, 2, 2, 2, palette.buildingCream);
    expect(builder.isEmpty).toBe(false);
    // 6 faces * 2 triangles.
    expect(builder.triangleCount).toBe(12);
  });

  it('builds non-indexed geometry with only position/normal/color (no uv, no textures)', () => {
    const builder = new GeometryBuilder();
    builder.addBox(1, 2, 3, 2, 4, 6, palette.buildingSand);
    const geometry = builder.build();
    expect(geometry.index).toBeNull();
    expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const color = geometry.getAttribute('color');
    expect(position.count).toBe(36);
    expect(normal.count).toBe(36);
    expect(color.count).toBe(36);
    expect(geometry.boundingSphere).not.toBeNull();
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(0);
    geometry.dispose();
  });

  it('writes unit face normals and the requested vertex colour', () => {
    const builder = new GeometryBuilder();
    const colour = palette.buildingClay;
    builder.addBox(0, 0, 0, 1, 1, 1, colour);
    const geometry = builder.build();
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i += 1) {
      const x = normal.getX(i);
      const y = normal.getY(i);
      const z = normal.getZ(i);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      // Axis-aligned box faces: exactly one component is ±1.
      expect(Math.max(Math.abs(x), Math.abs(y), Math.abs(z))).toBeCloseTo(1, 5);
    }
    const color = geometry.getAttribute('color');
    expect(color.getX(0)).toBeCloseTo(colour.r, 5);
    expect(color.getY(0)).toBeCloseTo(colour.g, 5);
    expect(color.getZ(0)).toBeCloseTo(colour.b, 5);
    geometry.dispose();
  });

  it('counts cylinder, cone, cap and ground-rect triangles', () => {
    const builder = new GeometryBuilder();
    builder.addCylinder(0, 0, 0, 1, 1, 2, 6, palette.metal); // 6 quads + top cap
    expect(builder.triangleCount).toBe(6 * 2 + 6);
    builder.addCylinder(0, 0, 0, 1, 0, 2, 5, palette.leaf, false); // cone
    expect(builder.triangleCount).toBe(6 * 2 + 6 + 5);
    builder.addCylinder(0, 0, 0, 1, 1, 2, 4, palette.metal, false, true); // bottom cap only
    expect(builder.triangleCount).toBe(6 * 2 + 6 + 5 + 4 * 2 + 4);
    builder.addGroundRect(0, 0, 0, 10, 10, palette.ground);
    expect(builder.triangleCount).toBe(6 * 2 + 6 + 5 + 4 * 2 + 4 + 2);
  });
});

describe('buildingAppearanceFromHash', () => {
  it('is deterministic for the same hash and distance', () => {
    const a = buildingAppearanceFromHash(12345, 10);
    const b = buildingAppearanceFromHash(12345, 10);
    expect(a.height).toBe(b.height);
    expect(a.width).toBe(b.width);
    expect(a.depth).toBe(b.depth);
    expect(a.bodyColor.getHexString()).toBe(b.bodyColor.getHexString());
    expect(a.roofColor.getHexString()).toBe(b.roofColor.getHexString());
  });

  it('keeps dimensions inside the configured greybox limits', () => {
    const g = config.greybox;
    for (let i = 0; i < 100; i += 1) {
      const appearance = buildingAppearanceFromHash(i * 7919 + 13, i);
      expect(appearance.width).toBeGreaterThanOrEqual(g.minBuildingWidth);
      expect(appearance.width).toBeLessThan(g.maxBuildingWidth);
      expect(appearance.depth).toBeGreaterThanOrEqual(g.minBuildingDepth);
      expect(appearance.depth).toBeLessThan(g.maxBuildingDepth);
      expect(appearance.height).toBeGreaterThanOrEqual(g.minBuildingHeight);
      expect(appearance.height).toBeLessThanOrEqual(g.maxBuildingHeight);
    }
  });

  it('skews heights shorter toward the city edge', () => {
    let centreSum = 0;
    let edgeSum = 0;
    for (let i = 0; i < 120; i += 1) {
      const hash = i * 2654435761;
      centreSum += buildingAppearanceFromHash(hash, 0).height;
      edgeSum += buildingAppearanceFromHash(hash, config.world.citySize / 2).height;
    }
    expect(edgeSum).toBeLessThan(centreSum);
  });
});

describe('procedural builders', () => {
  it('boxBuilding, tower, bench, lamp, fence, districtTile, roadStrip and groundPlane add triangles', () => {
    const cases: Array<{ name: string; run: (lit: GeometryBuilder, glow: GeometryBuilder) => void; expectGlow?: boolean }> = [
      { name: 'bench', run: (lit, glow) => bench(lit, glow, { x: 0, z: 0 }) },
      { name: 'lamp', run: (lit, glow) => lamp(lit, glow, { x: 0, z: 0 }), expectGlow: true },
      { name: 'fence', run: (lit, glow) => fence(lit, glow, { x: 0, z: 0 }) },
      {
        name: 'districtTile',
        run: (lit, glow) => districtTile(lit, glow, { x: 0, z: 0, accentColor: palette.accentLedger, beacon: true }),
        expectGlow: true,
      },
      { name: 'roadStrip', run: (lit) => roadStrip(lit, { x: 0, z: 0, length: 50, alongZ: true }) },
      { name: 'groundPlane', run: (lit) => groundPlane(lit, { size: 300 }) },
    ];

    for (const testCase of cases) {
      const lit = new GeometryBuilder();
      const glow = new GeometryBuilder();
      testCase.run(lit, glow);
      expect(lit.triangleCount, testCase.name).toBeGreaterThan(0);
      if (testCase.expectGlow) {
        expect(glow.triangleCount, testCase.name).toBeGreaterThan(0);
      } else {
        expect(glow.triangleCount, testCase.name).toBe(0);
      }
    }
  });

  it('boxBuilding is deterministic and includes roof/unit geometry', () => {
    const g = config.greybox;
    const build = (lit: GeometryBuilder, glow: GeometryBuilder): void => {
      const appearance = buildingAppearanceFromHash(42, 20);
      boxBuilding(lit, glow, { x: 5, z: -7, ...appearance });
    };
    const litA = new GeometryBuilder();
    const glowA = new GeometryBuilder();
    const litB = new GeometryBuilder();
    const glowB = new GeometryBuilder();
    build(litA, glowA);
    build(litB, glowB);
    expect(litA.triangleCount).toBe(litB.triangleCount);
    expect(glowA.triangleCount).toBe(glowB.triangleCount);
    // Body + roof at least: 2 boxes = 24 triangles.
    expect(litA.triangleCount).toBeGreaterThanOrEqual(24);
    const appearance = buildingAppearanceFromHash(42, 20);
    expect(appearance.width).toBeLessThanOrEqual(g.maxBuildingWidth);
  });

  it('tower adds a tiered silhouette with a glow cap', () => {
    const lit = new GeometryBuilder();
    const glow = new GeometryBuilder();
    const g = config.greybox;
    tower(lit, glow, {
      x: g.ledgerOffsetX,
      z: g.ledgerOffsetZ,
      baseWidth: g.ledgerTowerBaseWidth,
      baseDepth: g.ledgerTowerBaseDepth,
      baseHeight: g.ledgerTowerBaseHeight,
      midWidth: g.ledgerTowerMidWidth,
      midHeight: g.ledgerTowerMidHeight,
      spireWidth: g.ledgerTowerSpireWidth,
      spireHeight: g.ledgerTowerSpireHeight,
      capWidth: g.ledgerTowerCapWidth,
      capHeight: g.ledgerTowerCapHeight,
      bodyColor: palette.buildingSlate,
      midColor: palette.buildingMist,
      spireColor: palette.buildingCream,
      accentColor: palette.accentLedger,
    });
    // Base, mid and spire boxes: 3 boxes = 36 lit triangles.
    expect(lit.triangleCount).toBeGreaterThanOrEqual(36);
    expect(glow.triangleCount).toBeGreaterThan(0);
  });
});

describe('trees and capsule', () => {
  it('buildTreeGeometry uses the baked low-poly tree with vertex colours only', () => {
    const geometry = buildTreeGeometry();
    const baked = getModel('nature-tree-default');
    expect(geometry.index).toBeNull();
    expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
    expect(geometry.getAttribute('position').count).toBe(baked.triangles * 3);
    expect(geometry.getAttribute('color').count).toBe(baked.triangles * 3);
    geometry.dispose();
  });

  it('writeTreeInstance writes into caller-owned outputs within limits', () => {
    const matrix = new Matrix4();
    const color = new Color();
    const g = config.greybox;
    for (let i = 0; i < 50; i += 1) {
      const hash = i * 2246822519;
      writeTreeInstance(hash, 10, 0, -20, matrix, color);
      const elements = matrix.elements;
      for (const value of elements) expect(Number.isFinite(value)).toBe(true);
      // Translation column.
      expect(elements[12]).toBe(10);
      expect(elements[13]).toBe(0);
      expect(elements[14]).toBe(-20);
      // Uniform scale on the Y diagonal.
      const scale = elements[5] ?? 0;
      expect(scale).toBeGreaterThanOrEqual(g.treeMinScale);
      expect(scale).toBeLessThan(g.treeMaxScale);
      // Tint stays in the configured range.
      expect(color.r).toBeGreaterThanOrEqual(g.treeTintMin);
      expect(color.r).toBeLessThan(g.treeTintMax);
      expect(color.g).toBe(color.r);
      expect(color.b).toBe(color.r);
    }
  });

  it('writeTreeInstance is deterministic and reuses the same output objects', () => {
    const matrix = new Matrix4();
    const color = new Color();
    writeTreeInstance(777, 1, 0, 2, matrix, color);
    const first = matrix.elements.slice();
    const firstR = color.r;
    writeTreeInstance(777, 1, 0, 2, matrix, color);
    expect(matrix.elements).toEqual(first);
    expect(color.r).toBe(firstR);
  });

  it('fillInstanceTintColors matches writeTreeInstance tints', () => {
    const hashes = [11, 222, 3333, 44444];
    const out = new Float32Array(hashes.length * 3);
    fillInstanceTintColors(hashes, out);
    const matrix = new Matrix4();
    const color = new Color();
    hashes.forEach((hash, index) => {
      writeTreeInstance(hash, 0, 0, 0, matrix, color);
      expect(out[index * 3]).toBeCloseTo(color.r, 6);
      expect(out[index * 3 + 1]).toBeCloseTo(color.g, 6);
      expect(out[index * 3 + 2]).toBeCloseTo(color.b, 6);
    });
  });

  it('createCapsuleGeometry carries player colour and a sane triangle count', () => {
    const geometry = createCapsuleGeometry();
    const position = geometry.getAttribute('position');
    const color = geometry.getAttribute('color');
    expect(position.count).toBeGreaterThan(0);
    expect(color.count).toBe(position.count);
    expect(color.getX(0)).toBeCloseTo(palette.player.r, 5);
    const triangles = (geometry.index ? geometry.index.count : position.count) / 3;
    expect(triangles).toBeGreaterThan(20);
    expect(triangles).toBeLessThan(2000);
    geometry.dispose();
  });
});
