/**
 * Curated CC0 low-poly medieval models baked from Avramania's collection (see
 * `apps/web/scripts/bake-assets.ts`).
 *
 * The baked JSON stores compact indexed triangles with one palette index per
 * triangle. This module converts palette indices back to the shared linear
 * palette colours and appends the triangles to chunk geometry builders so the
 * whole city keeps rendering with the same three base materials and no extra
 * draw calls. Build time only; never called from the frame loop.
 */
import { BufferGeometry, type Color } from 'three';
import { GeometryBuilder } from '@core/geometryBuilder';
import { palette, type PaletteKey } from '@world/palette';
import bakedJson from './city-models.json';

export interface BakedModel {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly triangles: number;
  /** Flat xyz triples in file units, centred on X/Z with the base at y = 0. */
  readonly vertices: readonly number[];
  readonly indices: readonly number[];
  /** One palette index per triangle. */
  readonly colors: readonly number[];
}

interface BakedModelFile {
  readonly version: number;
  readonly models: Readonly<Record<string, BakedModel>>;
}

const BAKED = bakedJson as unknown as BakedModelFile;

/**
 * Palette key order shared with `scripts/bake-assets.ts`. The baked JSON stores
 * indices into this list, so the order must not change without re-baking.
 */
export const MODEL_PALETTE_KEYS = [
  'ground',
  'road',
  'plazaTile',
  'buildingCream',
  'buildingSand',
  'buildingClay',
  'buildingSlate',
  'buildingMist',
  'buildingPlum',
  'roofDark',
  'roofWarm',
  'trunk',
  'leaf',
  'metal',
  'wood',
  'lampGlow',
  'player',
  'accentWallet',
  'accentFriendbot',
  'accentLedger',
  'accentPost',
  'accentWorkshop',
  'accentObservatory',
  'accentSoroswap',
] as const satisfies readonly PaletteKey[];

const PALETTE_COLORS: readonly Color[] = MODEL_PALETTE_KEYS.map((key) => palette[key]);

/** Every model baked into `city-models.json`. */
export const MODEL_KEYS = Object.keys(BAKED.models);

/** Raw baked model lookup; throws for unknown keys so mistakes fail loudly. */
export function getModel(key: string): BakedModel {
  const model = BAKED.models[key];
  if (!model) throw new Error(`Unknown baked model: ${key}`);
  return model;
}

/** True when a baked model exists for the key. */
export function hasModel(key: string): boolean {
  return BAKED.models[key] !== undefined;
}

/** Total baked triangles across every catalog model (used by asset tests). */
export function totalBakedTriangles(): number {
  let total = 0;
  for (const key of MODEL_KEYS) {
    const model = BAKED.models[key];
    if (model) total += model.triangles;
  }
  return total;
}

export interface ModelPlacement {
  readonly x: number;
  readonly z: number;
  /** Base elevation in metres. Defaults to 0. */
  readonly y?: number;
  /** Rotation around Y in radians. Defaults to 0. */
  readonly rotY?: number;
  /** Uniform scale from file units to metres. Defaults to 1. */
  readonly scale?: number;
}

export interface ModelFootprint {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly scale: number;
}

function colorsForModel(model: BakedModel): readonly Color[] {
  const colors = new Array<Color>(model.colors.length);
  for (let i = 0; i < model.colors.length; i += 1) {
    const index = model.colors[i] ?? 0;
    const color = PALETTE_COLORS[index];
    if (!color) throw new Error(`Baked model palette index out of range: ${index}`);
    colors[i] = color;
  }
  return colors;
}

/**
 * Append a baked model to a geometry builder and return its scaled footprint
 * (width along local X, depth along local Z, height along Y).
 */
export function appendModel(
  builder: GeometryBuilder,
  key: string,
  placement: ModelPlacement,
): ModelFootprint {
  const model = getModel(key);
  const scale = placement.scale ?? 1;
  builder.addIndexedTriangles(
    model.vertices,
    model.indices,
    colorsForModel(model),
    placement.x,
    placement.y ?? 0,
    placement.z,
    scale,
    placement.rotY ?? 0,
  );
  const width = model.width * scale;
  const depth = model.depth * scale;
  return {
    width,
    depth,
    height: model.height * scale,
    halfWidth: width * 0.5,
    halfDepth: depth * 0.5,
    scale,
  };
}

/** Build a standalone flat-shaded geometry for instanced or dynamic use. */
export function buildBakedGeometry(key: string): BufferGeometry {
  const builder = new GeometryBuilder();
  appendModel(builder, key, { x: 0, z: 0 });
  const geometry = builder.build();
  // Keep colors as a compact BufferAttribute; callers may tint via instanceColor.
  geometry.getAttribute('color').needsUpdate = true;
  return geometry;
}

/** Deterministic variant pick from a bake model list. */
export function pickModel(keys: readonly string[], hash: number): string {
  const index = hash % keys.length;
  return keys[index] ?? keys[0] ?? 'village-house-thatch-a';
}
