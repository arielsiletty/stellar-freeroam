// Points of interest placed across the natural landscape outside the Stellar
// city. Positions live in world coordinates; heights are resolved on demand.

import { config } from '@core/config';
import {
  BRIDGE_X,
  COLOSSUS,
  DOOR,
  FOREST,
  GROVE,
  LAKE_CENTER,
  OVERLOOK,
  RUINS,
  SHRINE,
  WAYSTONE,
  bridgeZ,
  heightAt,
} from './terrain';

export interface Poi {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly x: number;
  readonly z: number;
  y: number;
}

function makePoi(id: string, title: string, text: string, x: number, z: number): Poi {
  return { id, title, text, x, z, y: 0 };
}

export const POIS: readonly Poi[] = [
  makePoi(
    'meadow-stone',
    'The Waystone',
    'A single mossy monolith, older than any road. Someone carved a spiral here long ago, and the grass has never grown against it.',
    WAYSTONE.x,
    WAYSTONE.z,
  ),
  makePoi(
    'old-bridge',
    'The Old Bridge',
    'Timber gone silver with age, arched over the river’s slow argument with the stones. Whoever built it trusted the water to stay.',
    BRIDGE_X,
    bridgeZ(),
  ),
  makePoi(
    'forest-heart',
    'Heart of the Forest',
    'One tree the others lean away from, crowned in pale light. The birds go quiet here, out of respect or fear — it is hard to say.',
    FOREST.x,
    FOREST.z,
  ),
  makePoi(
    'mystic-grove',
    'The Glimmer Grove',
    'Mushrooms tall as fenceposts, glowing the colour of shallow sea. At night the fireflies gather as if summoned to council.',
    GROVE.x,
    GROVE.z,
  ),
  makePoi(
    'lake-shrine',
    'Lakeside Shrine',
    'A stone gate facing the water, and a lantern someone still lights. Across the lake, a thin waterfall writes itself down the cliff.',
    SHRINE.x,
    SHRINE.z,
  ),
  makePoi(
    'overlook',
    'The Overlook',
    'From the cairn you can see the whole glen: the river’s silver thread, the lake, the ruin on its hill. The wind up here has travelled far.',
    OVERLOOK.x,
    OVERLOOK.z,
  ),
  makePoi(
    'ruins',
    'The Sunken Ring',
    'Seven pillars, three still standing. Whatever was worshipped here asked for a view, not a roof. The moss keeps the old warmth in.',
    RUINS.x,
    RUINS.z,
  ),
  makePoi(
    'hollow-door',
    'The Hollow Door',
    'A doorway with no house, no wall, no road. Walk around it and it holds an evening that isn’t yours. Nothing has ever come through. Probably.',
    DOOR.x,
    DOOR.z,
  ),
  makePoi(
    'colossus',
    'The Sleeping Colossus',
    'The hill breathes. Slowly — four seasons to an exhale, the shepherds used to say. Its open hand still holds a small warm light, in case it wakes in the dark.',
    COLOSSUS.x - 22,
    COLOSSUS.z + 6,
  ),
];

export function groundPois(): void {
  for (const poi of POIS) {
    poi.y = heightAt(poi.x, poi.z);
  }
}

export function poiById(id: string): Poi {
  const found = POIS.find((poi) => poi.id === id);
  if (!found) throw new Error(`Missing point of interest: ${id}`);
  return found;
}

/** Positions of the lake/deer/creature anchors derived from the landscape config. */
export { LAKE_CENTER };
export const LAKE_ANCHOR = LAKE_CENTER;
export const LANDSCAPE_CONFIG = config.landscape;
