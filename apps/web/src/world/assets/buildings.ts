/**
 * Deterministic selection and placement of the baked Avramania village models
 * for procedural town slots. Keeps the seeded layout intact while swapping the
 * greybox boxes for authored medieval houses.
 */
import type { GeometryBuilder } from '@core/geometryBuilder';
import { appendModel, getModel, pickModel, type ModelFootprint } from './models';

/** Model key sets grouped by town-ring character. */
export const BUILDING_MODEL_SETS = {
  timberTown: ['village-house-timber-a', 'village-house-timber-b'],
  timber: ['village-house-timber-a', 'village-house-timber-b', 'village-house-thatch-a'],
  thatch: ['village-house-thatch-a', 'village-house-thatch-b'],
  outskirts: ['village-hut-a', 'village-hut-b'],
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
 * Choose a medieval building model for a procedural slot from the chunk ring
 * and the slot's hash/height. Central chunks receive timber townhouses, the
 * middle ring mixes thatch and timber cottages, and the outskirts use smaller
 * huts to stay inside the visible-triangle budget.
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
    if (slot.height >= 10 && h1 % 3 === 0) {
      modelKey = pickModel(BUILDING_MODEL_SETS.timber, h2);
    } else {
      modelKey = modelAt(BUILDING_MODEL_SETS.timberTown, h2 % 2, 'village-house-timber-a');
    }
  } else if (ring <= 1.6) {
    if (h1 % 3 === 0) {
      modelKey = pickModel(BUILDING_MODEL_SETS.timber, noise);
    } else if (h1 % 3 === 1) {
      modelKey = pickModel(BUILDING_MODEL_SETS.thatch, h2);
    } else {
      modelKey = pickModel(BUILDING_MODEL_SETS.outskirts, noise);
    }
  } else if (h1 % 5 === 0) {
    modelKey = pickModel(BUILDING_MODEL_SETS.thatch, noise);
  } else {
    modelKey = pickModel(BUILDING_MODEL_SETS.outskirts, noise);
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
