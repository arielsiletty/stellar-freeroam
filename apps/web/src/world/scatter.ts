// Deterministic scatter placement for trees, rocks, grass, flowers and reeds.
// Uses the analytic terrain height and keeps clear of Stellar city buildings,
// roads, the spawn plaza and the landscape POIs.

import { config } from '@core/config';
import type { StaticBoxSpec } from './physics';
import {
  FOREST,
  GROVE,
  WATER_Y,
  WATERFALL,
  WORLD_RADIUS,
  heightAt,
  inCityFootprint,
  riverZ,
  slopeAt,
  trailDist,
} from './terrain';
import { LAKE_CENTER, POIS } from './landmarks';
import { mulberry32, smoothstep } from './noise';

const L = config.landscape;

export interface ScatterSpot {
  readonly x: number;
  readonly z: number;
  readonly h: number;
  readonly u: number;
  readonly v: number;
}

export interface ScatterSpots {
  readonly trees: readonly ScatterSpot[];
  readonly pines: readonly ScatterSpot[];
  readonly rocks: readonly ScatterSpot[];
  readonly grass: readonly ScatterSpot[];
  readonly flowers: readonly ScatterSpot[];
  readonly reeds: readonly ScatterSpot[];
  /** True when a small prop at (x, z) stays clear of city roads, plaza and props. */
  readonly clearOfCity: (x: number, z: number, clearance: number) => boolean;
}

const ROAD_SEAMS: readonly number[] = (() => {
  const chunks = Math.round(config.world.citySize / config.world.chunkSize);
  const half = config.world.citySize / 2;
  const seams: number[] = [];
  for (let seam = 1; seam < chunks - 1; seam += 1) {
    if (seam * 2 === chunks) continue;
    seams.push(-half + seam * config.world.chunkSize);
  }
  return seams;
})();

interface ObstacleCell {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

interface BoxObstacle {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly hx: number;
  readonly hy: number;
  readonly hz: number;
}

const OBSTACLE_CELL = 12;

class CityObstacleIndex {
  private readonly grid = new Map<string, ObstacleCell[]>();
  private readonly boxes: BoxObstacle[] = [];

  constructor(specs: readonly StaticBoxSpec[]) {
    for (const spec of specs) {
      const cell: ObstacleCell = {
        minX: spec.cx - spec.hx,
        maxX: spec.cx + spec.hx,
        minZ: spec.cz - spec.hz,
        maxZ: spec.cz + spec.hz,
      };
      this.boxes.push({ cx: spec.cx, cy: spec.cy, cz: spec.cz, hx: spec.hx, hy: spec.hy, hz: spec.hz });
      const c0x = Math.floor(cell.minX / OBSTACLE_CELL);
      const c1x = Math.floor(cell.maxX / OBSTACLE_CELL);
      const c0z = Math.floor(cell.minZ / OBSTACLE_CELL);
      const c1z = Math.floor(cell.maxZ / OBSTACLE_CELL);
      for (let cx = c0x; cx <= c1x; cx += 1) {
        for (let cz = c0z; cz <= c1z; cz += 1) {
          const key = `${cx},${cz}`;
          const bucket = this.grid.get(key);
          if (bucket) bucket.push(cell);
          else this.grid.set(key, [cell]);
        }
      }
    }
  }

  /** True when a circle of `clearance` at (x, z) hits a city collider. */
  blocked(x: number, z: number, clearance: number): boolean {
    const cx = Math.floor(x / OBSTACLE_CELL);
    const cz = Math.floor(z / OBSTACLE_CELL);
    const bucket = this.grid.get(`${cx},${cz}`);
    if (!bucket) return false;
    for (let i = 0; i < bucket.length; i += 1) {
      const cell = bucket[i];
      if (!cell) continue;
      if (
        x + clearance > cell.minX &&
        x - clearance < cell.maxX &&
        z + clearance > cell.minZ &&
        z - clearance < cell.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  /** Lowest building/prop height near a point, used by debug rules if needed. */
  get count(): number {
    return this.boxes.length;
  }
}

function nearRoad(x: number, z: number): boolean {
  const half = config.world.citySize / 2;
  if (Math.abs(x) > half + 2 || Math.abs(z) > half + 2) return false;
  const w = L.roadClearHalfWidth;
  for (let i = 0; i < ROAD_SEAMS.length; i += 1) {
    const seam = ROAD_SEAMS[i];
    if (seam === undefined) continue;
    if (Math.abs(x - seam) < w) return true;
    if (Math.abs(z - seam) < w) return true;
  }
  return false;
}

function onWaterfallCliff(x: number, z: number): boolean {
  return (
    x > WATERFALL.x - 23 &&
    x < WATERFALL.x + 6 &&
    Math.abs(z - WATERFALL.z) < 18
  );
}

function nearPoi(x: number, z: number, dist: number): boolean {
  for (let i = 0; i < POIS.length; i += 1) {
    const p = POIS[i];
    if (!p) continue;
    if (Math.hypot(x - p.x, z - p.z) < dist) return true;
  }
  return false;
}

function scatter(
  count: number,
  salt: number,
  test: (r: ScatterSpot) => boolean,
  maxTriesMultiplier = 30,
): ScatterSpot[] {
  const rand = mulberry32(Math.imul(salt, 0x9e3779b9) + 1);
  const out: ScatterSpot[] = [];
  let tries = 0;
  const limit = count * maxTriesMultiplier;
  while (out.length < count && tries < limit) {
    tries += 1;
    const x = (rand() - 0.5) * 2 * (WORLD_RADIUS + 20);
    const z = (rand() - 0.5) * 2 * (WORLD_RADIUS + 20);
    const h = heightAt(x, z);
    const r: ScatterSpot = { x, z, h, u: rand(), v: rand() };
    if (test(r)) out.push(r);
  }
  return out;
}

export interface ScatterOptions {
  readonly cityColliders: readonly StaticBoxSpec[];
  readonly high: boolean;
}

export function buildScatter(options: ScatterOptions): ScatterSpots {
  const high = options.high;
  const obstacles = new CityObstacleIndex(options.cityColliders);
  const clearOfCity = (x: number, z: number, clearance: number): boolean => {
    if (!inCityFootprint(x, z, L.cityScatterMargin)) return true;
    if (Math.hypot(x, z) < L.plazaClearRadius) return false;
    if (nearRoad(x, z)) return false;
    return !obstacles.blocked(x, z, clearance);
  };

  const trees = scatter(high ? L.treeCount[0] : L.treeCount[1], 11, (r) => {
    if (r.h < WATER_Y + 1.6 || r.h > 46) return false;
    if (!clearOfCity(r.x, r.z, 1.4)) return false;
    if (slopeAt(r.x, r.z) > 0.85) return false;
    if (trailDist(r.x, r.z) < 7) return false;
    if (nearPoi(r.x, r.z, 14)) return false;
    if (onWaterfallCliff(r.x, r.z)) return false;
    if (Math.hypot(r.x, r.z) < 55) return false;
    const df = Math.hypot(r.x - FOREST.x, r.z - FOREST.z);
    const forestW = smoothstep(FOREST.r + 60, FOREST.r - 80, df);
    return r.u < 0.06 + forestW * 0.9;
  });

  const pines = scatter(high ? L.pineCount[0] : L.pineCount[1], 31, (r) => {
    if (r.h < 16 || r.h > 58) return false;
    if (!clearOfCity(r.x, r.z, 1.2)) return false;
    if (slopeAt(r.x, r.z) > 1.1) return false;
    if (trailDist(r.x, r.z) < 7 || nearPoi(r.x, r.z, 14)) return false;
    if (onWaterfallCliff(r.x, r.z)) return false;
    return r.u < 0.75;
  });

  const rocks = scatter(high ? L.rockCount[0] : L.rockCount[1], 51, (r) => {
    if (r.h < WATER_Y - 2) return false;
    if (!clearOfCity(r.x, r.z, 0.8)) return false;
    if (trailDist(r.x, r.z) < 5 || nearPoi(r.x, r.z, 12)) return false;
    if (onWaterfallCliff(r.x, r.z)) return false;
    const nearRiver = Math.abs(r.z - riverZ(r.x)) < 30;
    return r.u < (nearRiver ? 0.5 : 0.14) + smoothstep(24, 44, r.h) * 0.5;
  });

  const grass = scatter(high ? L.grassCount[0] : L.grassCount[1], 71, (r) => {
    if (r.h < WATER_Y + 0.8 || r.h > 34) return false;
    if (!clearOfCity(r.x, r.z, 0.25)) return false;
    if (slopeAt(r.x, r.z) > 0.7) return false;
    const td = trailDist(r.x, r.z);
    if (td < 2.2 || onWaterfallCliff(r.x, r.z)) return false;
    const meadowW = smoothstep(210, 70, Math.hypot(r.x, r.z));
    const trailW = smoothstep(30, 6, td);
    return r.u < 0.34 + meadowW * 0.55 + trailW * 0.3;
  }, 14);

  const flowers = scatter(high ? L.flowerCount[0] : L.flowerCount[1], 91, (r) => {
    if (r.h < WATER_Y + 1 || slopeAt(r.x, r.z) > 0.5) return false;
    if (!clearOfCity(r.x, r.z, 0.3)) return false;
    if (trailDist(r.x, r.z) < 2.5 || onWaterfallCliff(r.x, r.z)) return false;
    const ds = Math.hypot(r.x, r.z);
    const dg = Math.hypot(r.x - GROVE.x, r.z - GROVE.z);
    return r.u < smoothstep(200, 60, ds) * 0.9 + smoothstep(70, 20, dg) * 0.8 + 0.03;
  });

  const reeds = scatter(high ? L.reedCount[0] : L.reedCount[1], 111, (r) => {
    if (r.h < WATER_Y - 0.6 || r.h > WATER_Y + 1.3) return false;
    const dl = Math.hypot(r.x - LAKE_CENTER.x, r.z - LAKE_CENTER.z);
    return dl < LAKE_CENTER.r + 55 && r.u < 0.85;
  });

  return { trees, pines, rocks, grass, flowers, reeds, clearOfCity };
}
