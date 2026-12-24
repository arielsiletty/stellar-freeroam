// Analytic world height function shared by the terrain mesh, vegetation
// scatter, player ground physics and ambient creatures. Coordinates keep the
// Stellar city centred on the origin; the natural landscape is evaluated in
// reference coordinates (z shifted by `config.landscape.refZOffset`) and the
// city footprint is smoothly flattened to y = 0 so every Stellar building and
// collider stays valid.

import { BufferAttribute, BufferGeometry, Color, PlaneGeometry } from 'three';
import { config } from '@core/config';
import { clamp, fbm, lerp, ridged, smoothstep, snoise } from './noise';

const L = config.landscape;

export const WORLD_SIZE = L.worldSize;
export const WORLD_RADIUS = L.worldRadius;
export const WATER_Y = L.waterY;
export const REF_Z_OFFSET = L.refZOffset;

/** Landmark anchors in world coordinates (north is -Z). */
export const SPAWN = { x: config.world.spawnX, z: config.world.spawnZ } as const;
export const LAKE_CENTER = L.lake;
export const PEAK = L.peak;
export const OVERLOOK = L.overlook;
export const FOREST = L.forest;
export const GROVE = L.grove;
export const RUINS = L.ruins;
export const DOOR = L.door;
export const COLOSSUS = L.colossus;
export const BRIDGE_X = L.bridgeX;
export const WATERFALL = L.waterfall;
export const WAYSTONE = L.waystone;
export const SHRINE = L.shrine;

function refZ(z: number): number {
  return z + REF_Z_OFFSET;
}

/** River centreline in world z for a world x. */
export function riverZ(x: number): number {
  return -40 + 70 * Math.sin(x * 0.0052) + 18 * Math.sin(x * 0.013 + 2.1) - REF_Z_OFFSET;
}

export function bridgeZ(): number {
  return riverZ(BRIDGE_X);
}

const SPAWN_REF_Z = REF_Z_OFFSET;
const BZ = riverZ(BRIDGE_X) + REF_Z_OFFSET;
const GROVE_REF_Z = GROVE.z + REF_Z_OFFSET;
const OVERLOOK_REF_Z = OVERLOOK.z + REF_Z_OFFSET;
const DOOR_REF_Z = DOOR.z + REF_Z_OFFSET;
const COLOSSUS_REF_Z = COLOSSUS.z + REF_Z_OFFSET;

type Trail = readonly (readonly [number, number])[];

/** Waypoint polylines in reference coordinates, matching the landscape landmarks. */
const TRAILS: readonly Trail[] = [
  // spawn -> bridge -> forest heart -> grove
  [
    [0, 210],
    [-18, 150],
    [-40, 90],
    [-32, BZ + 26],
    [BRIDGE_X, BZ],
    [-34, BZ - 26],
    [-80, -60],
    [-150, -90],
    [-215, -95],
    [-275, -160],
    [GROVE.x, GROVE_REF_Z],
  ],
  // bridge -> mountain overlook
  [
    [BRIDGE_X, BZ - 26],
    [-45, -140],
    [-20, -200],
    [-60, -260],
    [OVERLOOK.x, OVERLOOK_REF_Z],
  ],
  // spawn -> lake shrine
  [
    [0, 210],
    [60, 170],
    [130, 120],
    [180, 80],
    [SHRINE.x, SHRINE.z + REF_Z_OFFSET],
  ],
  // spawn -> ruins
  [[0, 210], [70, 235], [140, 250], [RUINS.x, RUINS.z + REF_Z_OFFSET]],
  // shrine trail -> the Hollow Door
  [[130, 120], [105, 100], [DOOR.x + 3, DOOR_REF_Z + 4]],
  // meadow trail -> the Sleeping Colossus
  [[-18, 150], [-70, 152], [COLOSSUS.x + 12, COLOSSUS_REF_Z]],
];

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const denom = abx * abx + abz * abz;
  const t = denom > 0 ? clamp(((px - ax) * abx + (pz - az) * abz) / denom, 0, 1) : 0;
  const dx = px - (ax + abx * t);
  const dz = pz - (az + abz * t);
  return Math.sqrt(dx * dx + dz * dz);
}

/** Distance to the nearest trail in world coordinates. */
export function trailDist(x: number, z: number): number {
  const zr = refZ(z);
  let d = Infinity;
  for (let p = 0; p < TRAILS.length; p += 1) {
    const path = TRAILS[p];
    if (!path) continue;
    for (let i = 0; i < path.length - 1; i += 1) {
      const a = path[i];
      const b = path[i + 1];
      if (!a || !b) continue;
      d = Math.min(d, segDist(x, zr, a[0], a[1], b[0], b[1]));
    }
  }
  return d;
}

const LAKE_REF_X = LAKE_CENTER.x;
const LAKE_REF_Z = LAKE_CENTER.z + REF_Z_OFFSET;
const PEAK_REF_X = PEAK.x;
const PEAK_REF_Z = PEAK.z + REF_Z_OFFSET;
const RUINS_REF_X = RUINS.x;
const RUINS_REF_Z = RUINS.z + REF_Z_OFFSET;
const DOOR_REF_X = DOOR.x;
const FOREST_REF_X = FOREST.x;
const FOREST_REF_Z = FOREST.z + REF_Z_OFFSET;

/** Natural terrain height in world coordinates without the city flattening. */
export function naturalHeightAt(x: number, z: number): number {
  const zr = refZ(z);
  let h = 5 + fbm(x * 0.004, zr * 0.004, 4) * 9 + fbm(x * 0.018, zr * 0.018, 2) * 1.4;

  const d = Math.sqrt(x * x + zr * zr);
  const ring = smoothstep(360, 500, d);
  h += ring * (26 + ridged(x * 0.006 + 40, zr * 0.006 + 40, 4) * 55);

  const dpx = x - PEAK_REF_X;
  const dpz = zr - PEAK_REF_Z;
  const dp = Math.sqrt(dpx * dpx + dpz * dpz);
  const peakT = Math.max(0, 1 - dp / 300);
  h += Math.pow(peakT, 1.7) * 105 * (0.72 + 0.28 * ridged(x * 0.01, zr * 0.01, 3));

  const drx = x - RUINS_REF_X;
  const drz = zr - RUINS_REF_Z;
  const dr = Math.sqrt(drx * drx + drz * drz);
  h += Math.pow(Math.max(0, 1 - dr / 130), 1.6) * 16;

  const ddx = x - DOOR_REF_X;
  const ddz = zr - DOOR_REF_Z;
  const dd = Math.sqrt(ddx * ddx + ddz * ddz);
  h += Math.pow(Math.max(0, 1 - dd / 55), 1.7) * 11;

  const dsx = x;
  const dsz = zr - SPAWN_REF_Z;
  const ds = Math.sqrt(dsx * dsx + dsz * dsz);
  const meadow = smoothstep(170, 50, ds);
  h = lerp(h, 5.5 + fbm(x * 0.01, zr * 0.01, 2) * 2.2, meadow * 0.85);

  const rd = Math.abs(zr - (-40 + 70 * Math.sin(x * 0.0052) + 18 * Math.sin(x * 0.013 + 2.1))) *
    (1 + 0.15 * snoise(x * 0.01, 7.3));
  const riverCut = smoothstep(26, 6, rd);
  h = lerp(h, -4.5, riverCut);

  const dlx = x - LAKE_REF_X;
  const dlz = zr - LAKE_REF_Z;
  const dl = Math.sqrt(dlx * dlx + dlz * dlz);
  const lakeCut = smoothstep(LAKE_CENTER.r + 34, LAKE_CENTER.r - 42, dl);
  h = lerp(h, -7, lakeCut);

  const td = trailDist(x, z);
  if (td < 14) {
    const flat = smoothstep(14, 3, td) * smoothstep(30, 16, h);
    const smoothH = 5 + fbm(x * 0.004, zr * 0.004, 2) * 8;
    if (riverCut < 0.35 && lakeCut < 0.35) {
      h = lerp(h, Math.max(smoothH, 1.2), flat * 0.55);
    }
  }

  for (const endZRef of [BZ - 17, BZ + 17]) {
    const de = Math.hypot(x - BRIDGE_X, zr - endZRef);
    if (de < 16) h = Math.max(h, 2.3 * smoothstep(16, 3, de));
  }

  // Level stone terrace for the Hollow Door on the riverbank.
  {
    const dDoor = Math.hypot(x - DOOR_REF_X, zr - DOOR_REF_Z);
    if (dDoor < 18) h = lerp(h, 7.1, smoothstep(18, 8, dDoor) * 0.94);
  }

  return h + L.heightOffset;
}

/** Height of the walkable ground at world (x, z). */
export function heightAt(x: number, z: number): number {
  const natural = naturalHeightAt(x, z);
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const flatten = smoothstep(L.cityFlattenOuter, L.cityFlattenInner, edge);
  return lerp(natural, 0, flatten);
}

/** Maximum grade (rise/run) around world (x, z). */
export function slopeAt(x: number, z: number): number {
  const e = 1.2;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.sqrt(dx * dx + dz * dz) / (2 * e);
}

/** True when a point lies inside the flat city footprint (with margin). */
export function inCityFootprint(x: number, z: number, margin = 0): boolean {
  const half = L.cityFlattenInner + margin;
  return Math.abs(x) <= half && Math.abs(z) <= half;
}

const C = {
  grass: new Color('#6fa856'),
  meadow: new Color('#8cbc62'),
  forest: new Color('#4c7f45'),
  dirt: new Color('#a08055'),
  sand: new Color('#cbb98a'),
  rock: new Color('#8d8577'),
  snow: new Color('#eef2f4'),
  riverbed: new Color('#9b8f6f'),
};

/** Biome-aware vertex colour used by the fallback terrain mesh. */
export function colorAt(x: number, z: number, h: number, slope: number, out: Color): Color {
  out.copy(C.grass);

  const ds = Math.hypot(x - SPAWN.x, z - SPAWN.z);
  out.lerp(C.meadow, smoothstep(190, 60, ds) * 0.8);

  const df = Math.hypot(x - FOREST.x, z - FOREST.z);
  out.lerp(C.forest, smoothstep(FOREST.r + 40, FOREST.r - 60, df) * 0.85);

  const zr = refZ(z);
  const n = snoise(x * 0.02, zr * 0.02) * 0.5 + snoise(x * 0.07, zr * 0.07) * 0.25;
  out.offsetHSL(0, n * 0.045, n * 0.035);

  out.lerp(C.sand, smoothstep(WATER_Y + 2.6, WATER_Y + 0.9, h));
  out.lerp(C.riverbed, smoothstep(WATER_Y + 0.4, WATER_Y - 2, h));

  out.lerp(C.rock, smoothstep(0.55, 1.0, slope) * 0.9);
  out.lerp(C.rock, smoothstep(38, 60, h) * 0.75);
  out.lerp(C.snow, smoothstep(62, 84, h));

  const td = trailDist(x, z);
  if (td < 7 && h > WATER_Y + 0.6) {
    out.lerp(C.dirt, smoothstep(4.6, 1.4, td) * 0.8);
  }
  return out;
}

/** Build the full terrain mesh with baked vertex colours (fallback material). */
export function buildTerrainGeometry(segments = L.terrainSegments): BufferGeometry {
  const geo = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const tmp = new Color();

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
  }
  geo.computeVertexNormals();

  const nrm = geo.getAttribute('normal');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const slope = Math.tan(Math.acos(clamp(nrm.getY(i), 0, 1)));
    colorAt(x, z, pos.getY(i), slope, tmp);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
}

export interface TerrainColliderData {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

/** Sample the analytic height function into a static trimesh for Rapier. */
export function buildTerrainColliderData(
  segments = L.terrainPhysicsSegments,
): TerrainColliderData {
  const side = segments + 1;
  const vertices = new Float32Array(side * side * 3);
  const half = WORLD_SIZE / 2;
  const step = WORLD_SIZE / segments;
  for (let j = 0; j < side; j += 1) {
    const z = -half + j * step;
    for (let i = 0; i < side; i += 1) {
      const x = -half + i * step;
      const idx = (j * side + i) * 3;
      vertices[idx] = x;
      vertices[idx + 1] = heightAt(x, z);
      vertices[idx + 2] = z;
    }
  }
  const indices = new Uint32Array(segments * segments * 6);
  let cursor = 0;
  for (let j = 0; j < segments; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const a = j * side + i;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      indices[cursor] = a;
      indices[cursor + 1] = c;
      indices[cursor + 2] = b;
      indices[cursor + 3] = b;
      indices[cursor + 4] = c;
      indices[cursor + 5] = d;
      cursor += 6;
    }
  }
  return { vertices, indices };
}

export const FOREST_REF = { x: FOREST_REF_X, z: FOREST_REF_Z, r: FOREST.r } as const;
