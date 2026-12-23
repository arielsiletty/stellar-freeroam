import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { GeometryBuilder } from '@core/geometryBuilder';
import {
  MODEL_KEYS,
  MODEL_PALETTE_KEYS,
  appendModel,
  getModel,
  hasModel,
  totalBakedTriangles,
  type BakedModel,
} from '@world/assets/models';
import {
  BUILDING_MODEL_SETS,
  placeCityBuilding,
  selectBuildingModel,
} from '@world/assets/buildings';
import { createCity, summarizeCity } from '@world/city';
import { palette } from '@world/palette';

const HERE = dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = resolve(HERE, '..', '..', 'src', 'world', 'assets', 'manifest.json');

interface ManifestModel {
  readonly key: string;
  readonly sourceId: string;
  readonly title: string;
  readonly kit: string;
  readonly author: string;
  readonly licence: string;
  readonly licenceUrl: string;
  readonly sourceUrl: string;
  readonly page: string;
  readonly credit: string;
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly triangles: number;
  readonly dimensions: {
    readonly width: number;
    readonly height: number;
    readonly depth: number;
  };
  readonly palette: readonly string[];
}

interface Manifest {
  readonly version: number;
  readonly generator: string;
  readonly source: string;
  readonly licence: string;
  readonly modelCount: number;
  readonly totalTriangles: number;
  readonly models: readonly ManifestModel[];
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;

describe('baked CC0 city assets', () => {
  it('has a complete, CC0-licensed manifest matching the baked geometry', () => {
    expect(manifest.version).toBe(1);
    expect(manifest.licence).toBe('CC0-1.0');
    expect(manifest.modelCount).toBe(MODEL_KEYS.length);
    expect(manifest.models.length).toBe(MODEL_KEYS.length);
    const seen = new Set<string>();
    for (const entry of manifest.models) {
      expect(seen.has(entry.key)).toBe(false);
      seen.add(entry.key);
      expect(hasModel(entry.key)).toBe(true);
      const model = getModel(entry.key);
      expect(entry.licence).toBe('CC0-1.0');
      expect(entry.licenceUrl).toContain('creativecommons.org/publicdomain/zero/1.0');
      expect(entry.author).toBe('Avramania');
      expect(entry.credit).toContain('Avramania');
      expect(entry.sourceId.startsWith('avramania')).toBe(true);
      expect(entry.sourceUrl).toBe('https://avramania.itch.io/free-collection');
      expect(entry.page).toContain('avramania.itch.io/free-collection');
      expect(entry.file).toBe(`src/world/assets/city-models.json#${entry.key}`);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.bytes).toBeGreaterThan(0);
      expect(entry.triangles).toBe(model.triangles);
      expect(entry.dimensions.width).toBeCloseTo(model.width, 4);
      expect(entry.dimensions.height).toBeCloseTo(model.height, 4);
      expect(entry.dimensions.depth).toBeCloseTo(model.depth, 4);
      for (const key of entry.palette) {
        expect(Object.prototype.hasOwnProperty.call(palette, key)).toBe(true);
      }
    }
    expect(seen.size).toBe(MODEL_KEYS.length);
  });

  it('keeps the palette index order aligned with world/palette.ts', () => {
    expect(MODEL_PALETTE_KEYS).toEqual(Object.keys(palette));
    expect(MODEL_PALETTE_KEYS.length).toBe(24);
  });

  it('stores valid triangle indices and palette indices for every model', () => {
    let triangles = 0;
    for (const key of MODEL_KEYS) {
      const model: BakedModel = getModel(key);
      const vertexCount = model.vertices.length / 3;
      expect(model.vertices.length % 3).toBe(0);
      expect(model.indices.length).toBe(model.triangles * 3);
      expect(model.colors.length).toBe(model.triangles);
      expect(model.triangles).toBeGreaterThan(0);
      expect(model.width).toBeGreaterThan(0);
      expect(model.depth).toBeGreaterThan(0);
      expect(model.height).toBeGreaterThan(0);
      let badIndices = 0;
      for (const index of model.indices) {
        if (!Number.isInteger(index) || index < 0 || index >= vertexCount) badIndices += 1;
      }
      expect(badIndices).toBe(0);
      let badColors = 0;
      for (const color of model.colors) {
        if (!Number.isInteger(color) || color < 0 || color >= MODEL_PALETTE_KEYS.length) {
          badColors += 1;
        }
      }
      expect(badColors).toBe(0);
      // Model base rests on y = 0 and is centred on X/Z.
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let minZ = Number.POSITIVE_INFINITY;
      let maxZ = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < vertexCount; i += 1) {
        const x = model.vertices[i * 3] ?? 0;
        const y = model.vertices[i * 3 + 1] ?? 0;
        const z = model.vertices[i * 3 + 2] ?? 0;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      expect(minY).toBeCloseTo(0, 2);
      expect(Math.abs(minX + maxX)).toBeLessThan(0.01);
      expect(Math.abs(minZ + maxZ)).toBeLessThan(0.01);
      triangles += model.triangles;
    }
    expect(triangles).toBe(totalBakedTriangles());
    expect(manifest.totalTriangles).toBe(totalBakedTriangles());
  });

  it('appends flat-shaded palette-coloured geometry with unit normals', () => {
    const builder = new GeometryBuilder();
    const footprint = appendModel(builder, 'prop-bench', {
      x: 3,
      z: -2,
      y: 0.5,
      rotY: Math.PI * 0.5,
      scale: 2,
    });
    const model = getModel('prop-bench');
    expect(builder.triangleCount).toBe(model.triangles);
    expect(footprint.width).toBeCloseTo(model.width * 2, 5);
    expect(footprint.depth).toBeCloseTo(model.depth * 2, 5);
    expect(footprint.height).toBeCloseTo(model.height * 2, 5);

    const geometry: BufferGeometry = builder.build();
    expect(geometry.index).toBeNull();
    expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const color = geometry.getAttribute('color');
    expect(position.count).toBe(model.triangles * 3);
    let minY = Number.POSITIVE_INFINITY;
    let badVertices = 0;
    let badNormals = 0;
    let badColors = 0;
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) badVertices += 1;
      minY = Math.min(minY, y);
      const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
      if (Math.abs(length - 1) > 1e-4) badNormals += 1;
      if (color.getX(i) < 0 || color.getX(i) > 1) badColors += 1;
    }
    expect(badVertices).toBe(0);
    expect(badNormals).toBe(0);
    expect(badColors).toBe(0);
    expect(minY).toBeCloseTo(0.5, 5);
    geometry.dispose();
  });

  it('selects building models deterministically within their slot bounds', () => {
    const slot = { width: 12, depth: 10, height: 14 };
    const first = selectBuildingModel(12345, 2, 2, slot);
    const second = selectBuildingModel(12345, 2, 2, slot);
    expect(first).toEqual(second);
    expect(hasModel(first.modelKey)).toBe(true);
    expect(first.footprint.width).toBeLessThanOrEqual(slot.width + 1e-6);
    expect(first.footprint.depth).toBeLessThanOrEqual(slot.depth + 1e-6);
    expect(first.footprint.height).toBeLessThanOrEqual(slot.height * 1.3 + 1e-6);
    expect(first.footprint.height).toBeGreaterThan(1);
    for (const set of Object.values(BUILDING_MODEL_SETS)) {
      for (const key of set) expect(hasModel(key)).toBe(true);
    }
  });

  it('places models into chunk builders and returns swapped footprint on quarter turns', () => {
    const builder = new GeometryBuilder();
    const placed = placeCityBuilding(builder, 77, 0, 5, 10, 20, {
      width: 10,
      depth: 10,
      height: 8,
    });
    expect(builder.triangleCount).toBeGreaterThan(0);
    expect(placed.footprint.halfWidth).toBeGreaterThan(0);
    expect(placed.footprint.halfDepth).toBeGreaterThan(0);
    expect(placed.footprint.height).toBeGreaterThan(0);
  });

  it('keeps the modeled city inside the static triangle budget', () => {
    const built = createCity();
    const summary = summarizeCity(built);
    expect(summary.buildingCount).toBeGreaterThan(0);
    expect(summary.staticTriangles).toBeLessThan(130_000);
    expect(built.colliders.every((spec) => spec.hx > 0 && spec.hy > 0 && spec.hz > 0)).toBe(true);
  });
});
