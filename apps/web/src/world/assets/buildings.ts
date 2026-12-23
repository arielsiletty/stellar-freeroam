/**
 * Deterministic selection and placement of the baked Kenney building models for
 * procedural city slots. Keeps the city's seeded layout intact while swapping
 * the greybox boxes for authored low-poly buildings.
 */
import type { GeometryBuilder } from '@core/geometryBuilder';
import { appendModel, getModel, pickModel, type ModelFootprint } from './models';

/** Model key sets grouped by district character. */
export const BUILDING_MODEL_SETS = {
  commercial: [
    'commercial-building-a',
    'commercial-building-b',
    'commercial-building-c',
    'commercial-building-d',
    'commercial-building-e',
    'commercial-building-f',
    'commercial-building-g',
    'commercial-building-h',
    'commercial-building-i',
  ],
  skyscraper: [
    'commercial-skyscraper-a',
    'commercial-skyscraper-b',
    'commercial-skyscraper-c',
    'commercial-skyscraper-d',
  ],
  commercialLow: [
    'commercial-low-a',
    'commercial-low-b',
    'commercial-low-c',
    'commercial-low-d',
    'commercial-low-e',
    'commercial-low-f',
    'commercial-low-h',
    'commercial-low-wide-a',
    'commercial-low-wide-b',
  ],
  suburban: [
    'suburban-house-g',
    'suburban-house-h',
    'suburban-house-i',
    'suburban-house-j',
    'suburban-house-k',
    'suburban-house-p',
    'suburban-house-q',
  ],
  industrial: [
    'industrial-building-h',
    'industrial-building-i',
    'industrial-building-j',
    'industrial-building-k',
    'industrial-building-o',
    'industrial-building-s',
  ],
} as const;

/** Maximum height overshoot relative to the procedural slot target. */
const HEIGHT_SLACK = 1.3;
/** Centre coordinates of the 6x6 chunk grid (0..5). */
const GRID_CENTER = 2.5;
/** Maximum quarter-turn rotations for building models. */
const QUARTER_TURNS = 4;

export interface CityBuildingSlot {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export interface SelectedBuildingModel {
  readonly modelKey: string;
  readonly scale: number;
  readonly rotY: number;
  readonly footprint: ModelFootprint;
}

function modelAt(keys: readonly string[], index: number, fallback: string): string {
  return keys[index] ?? keys[0] ?? fallback;
}

function footprintFor(
  width: number,
  depth: number,
  height: number,
  scale: number,
): ModelFootprint {
  return {
    width: width * scale,
    depth: depth * scale,
    height: height * scale,
    halfWidth: width * scale * 0.5,
    halfDepth: depth * scale * 0.5,
    scale,
  };
}

/**
 * Choose a building model for a procedural slot from the chunk ring and the
 * slot's hash/height. Central chunks get detailed commercial blocks and
 * skyscrapers, the middle ring mixes commercial, residential and industrial
 * buildings, and the outskirts stay low-density.
 */
export function selectBuildingModel(
  hash: number,
  col: number,
  row: number,
  slot: CityBuildingSlot,
): SelectedBuildingModel {
  const h1 = hash >>> 0;
  const h2 = Math.imul(h1 ^ 0x9e3779b1, 0x85ebca6b) >>> 0;
  const noise = Math.imul(h1 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const ring = Math.max(Math.abs(col - GRID_CENTER), Math.abs(row - GRID_CENTER));
  let modelKey: string;

  if (ring <= 0.75) {
    if (slot.height >= 11 && h1 % 3 !== 0) {
      const index = slot.height >= 17 ? 2 + (h2 % 2) : h2 % 3;
      modelKey = modelAt(BUILDING_MODEL_SETS.skyscraper, index, 'commercial-skyscraper-a');
    } else if (h2 % 7 === 0) {
      modelKey = 'commercial-building-i';
    } else {
      modelKey = pickModel(BUILDING_MODEL_SETS.commercial.slice(0, 8), h2);
    }
  } else if (ring <= 1.6) {
    if (slot.height >= 15) {
      modelKey =
        h1 % 2 === 0
          ? modelAt(BUILDING_MODEL_SETS.skyscraper, h2 % 3, 'commercial-skyscraper-a')
          : modelAt(BUILDING_MODEL_SETS.commercial, 5 + (h2 % 2), 'commercial-building-f');
    } else if (h1 % 5 === 0) {
      modelKey = pickModel(BUILDING_MODEL_SETS.commercialLow, h2);
    } else if (h1 % 5 === 1) {
      modelKey = pickModel(BUILDING_MODEL_SETS.industrial, h2);
    } else if (h1 % 2 === 0) {
      modelKey = pickModel(BUILDING_MODEL_SETS.commercial.slice(0, 6), h2);
    } else {
      modelKey = pickModel(BUILDING_MODEL_SETS.suburban, h2);
    }
  } else if (h1 % 6 === 0 && slot.height >= 10) {
    modelKey = pickModel(BUILDING_MODEL_SETS.commercialLow, noise);
  } else if (h1 % 4 === 0) {
    modelKey = pickModel(BUILDING_MODEL_SETS.industrial, noise);
  } else {
    modelKey = pickModel(BUILDING_MODEL_SETS.suburban, noise);
  }

  const model = getModel(modelKey);
  const footprintFit = Math.min(slot.width / model.width, slot.depth / model.depth);
  const heightFit = (slot.height * HEIGHT_SLACK) / model.height;
  const scale = Math.max(0.01, Math.min(footprintFit, heightFit));
  const rotY = (noise % QUARTER_TURNS) * (Math.PI * 0.5);
  return {
    modelKey,
    scale,
    rotY,
    footprint: footprintFor(model.width, model.depth, model.height, scale),
  };
}

export interface PlacedBuilding {
  readonly footprint: ModelFootprint;
  readonly rotY: number;
  readonly modelKey: string;
}

/**
 * Append the selected building model to a chunk builder and return the actual
 * footprint for collider registration. Quarter-turn rotations swap width and
 * depth so the axis-aligned collider still matches the rendered hull.
 */
export function placeCityBuilding(
  builder: GeometryBuilder,
  hash: number,
  col: number,
  row: number,
  x: number,
  z: number,
  slot: CityBuildingSlot,
): PlacedBuilding {
  const selected = selectBuildingModel(hash, col, row, slot);
  const appended = appendModel(builder, selected.modelKey, {
    x,
    z,
    rotY: selected.rotY,
    scale: selected.scale,
  });
  const quarterTurn = Math.round(selected.rotY / (Math.PI * 0.5)) % 2 !== 0;
  const footprint = quarterTurn
    ? {
        width: appended.depth,
        depth: appended.width,
        height: appended.height,
        halfWidth: appended.halfDepth,
        halfDepth: appended.halfWidth,
        scale: appended.scale,
      }
    : appended;
  return { footprint, rotY: selected.rotY, modelKey: selected.modelKey };
}
