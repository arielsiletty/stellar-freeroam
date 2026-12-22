/**
 * Deterministic greybox city builder (WP01 T01.12).
 *
 * Produces a 300 m x 300 m city split into 6 x 6 chunks of 50 m so the renderer
 * can frustum- and distance-cull each chunk independently. Every building, prop
 * and tree is placed from the seeded hash helpers, so the layout is identical
 * across reloads and clients. Geometry is merged per chunk and per material
 * family (lit vs glow) to keep draw calls low.
 *
 * This module performs no Three.js scene work and holds no WebGL state: it only
 * fills builders and returns plain data (chunk builders, collider specs, tree
 * placements). `scene.ts` turns the result into renderable objects.
 */

import { config } from '@core/config';
import {
  buildFountain,
  buildGuideMarkers,
  buildLedgerSign,
  buildObservatory,
  buildPostOffice,
  buildSoroswapGate,
  buildWalletHome,
  buildWorkshop,
} from './buildings';
import { CITY_LAYOUT } from './layout';
import {
  bench,
  boxBuilding,
  buildingAppearanceFromHash,
  districtTile,
  fence,
  groundPlane,
  lamp,
  roadStrip,
  tower,
} from './procedural/primitives';
import { GeometryBuilder } from './procedural/geometryBuilder';
import { districtAccents, palette, type DistrictAccentKey } from './palette';
import { hashParts, variantChance, variantFromHash, variantIndex, variantInt } from './hash';
import type { StaticBoxSpec } from './physics';

const HALF = 0.5;
const HALF_PI = Math.PI * 0.5;
const PI = Math.PI;

const GREYBOX = config.greybox;
/** Grid subdivisions per chunk used for building candidate cells. */
const BUILDING_SUB_CELL_AXIS = GREYBOX.buildingSubCellAxis;
const BUILDING_SUB_CELLS = BUILDING_SUB_CELL_AXIS * BUILDING_SUB_CELL_AXIS;
/** Candidate attempts per desired building before the chunk is left sparse. */
const BUILDING_ATTEMPTS_PER_TARGET = GREYBOX.buildingAttemptsPerTarget;
/** Clearance (m) kept between buildings and fixed obstacles such as the plaza. */
const OBSTACLE_MARGIN = GREYBOX.buildingObstacleMargin;
/** Extra clearance (m) kept between buildings and road strips. */
const ROAD_CLEAR_MARGIN = GREYBOX.buildingRoadMargin;
/** Grid subdivisions per chunk used for tree candidates. */
const TREE_GRID_PER_CHUNK = GREYBOX.treeGridPerChunk;
/** Half-extent (m) reserved around a tree when checking obstacles. */
const TREE_CLEARANCE = GREYBOX.treeClearance;
/** Distance (m) from the plaza fence to the corner lamps. */
const PLAZA_LAMP_INSET = GREYBOX.plazaLampInset;

export const CITY_HALF_SIZE = config.world.citySize * HALF;
export const CHUNK_SIZE = config.world.chunkSize;
export const CHUNKS_PER_SIDE = Math.round(config.world.citySize / config.world.chunkSize);
/** Bounding-sphere radius of one square chunk, used for conservative culling. */
export const CHUNK_BOUNDING_RADIUS = CHUNK_SIZE * Math.SQRT1_2;

export interface DistrictZone {
  readonly key: DistrictAccentKey;
  readonly x: number;
  readonly z: number;
  readonly accent: (typeof palette)['accentWallet'];
  readonly beacon: boolean;
  readonly locked: boolean;
}

export interface TreePlacement {
  readonly x: number;
  readonly z: number;
  readonly hash: number;
}

export interface CityChunk {
  readonly col: number;
  readonly row: number;
  readonly index: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly lit: GeometryBuilder;
  readonly glow: GeometryBuilder;
}

export interface BuiltCity {
  readonly chunks: readonly CityChunk[];
  readonly ground: GeometryBuilder;
  readonly trees: readonly TreePlacement[];
  readonly colliders: readonly StaticBoxSpec[];
  readonly zones: readonly DistrictZone[];
  readonly buildingCount: number;
}

export interface CitySummary {
  readonly chunkCount: number;
  readonly litChunks: number;
  readonly glowChunks: number;
  readonly buildingCount: number;
  readonly treeCount: number;
  readonly colliderCount: number;
  readonly litTriangles: number;
  readonly glowTriangles: number;
  readonly groundTriangles: number;
  readonly staticTriangles: number;
}

interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function rectFor(x: number, z: number, halfX: number, halfZ: number): Rect {
  return { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ };
}

function inflate(rect: Rect, margin: number): Rect {
  return {
    minX: rect.minX - margin,
    maxX: rect.maxX + margin,
    minZ: rect.minZ - margin,
    maxZ: rect.maxZ + margin,
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

function rectFree(box: Rect, obstacles: readonly Rect[], margin: number): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const obstacle = obstacles[i];
    if (obstacle !== undefined && overlaps(box, inflate(obstacle, margin))) return false;
  }
  return true;
}

/** Interior road seams (chunk boundaries skipping the centre axis). */
function roadSeamOffsets(): number[] {
  const offsets: number[] = [];
  for (let seam = 1; seam < CHUNKS_PER_SIDE - 1; seam++) {
    if (seam * 2 === CHUNKS_PER_SIDE) continue;
    offsets.push(-CITY_HALF_SIZE + seam * CHUNK_SIZE);
  }
  return offsets;
}

/**
 * District zones from `config.districts.anchors`: the six playable districts
 * plus the locked Soroswap gate. Each anchor carries its own accent colour.
 */
export function createDistrictZones(): readonly DistrictZone[] {
  return config.districts.anchors.map((anchor) => ({
    key: anchor.key,
    x: anchor.x,
    z: anchor.z,
    accent: districtAccents[anchor.key],
    beacon: anchor.beacon,
    locked: anchor.locked,
  }));
}

/** Build the deterministic greybox city. */
export function createCity(): BuiltCity {
  const g = config.greybox;
  const spawnX = config.world.spawnX;
  const spawnZ = config.world.spawnZ;

  const chunks: CityChunk[] = [];
  for (let row = 0; row < CHUNKS_PER_SIDE; row++) {
    for (let col = 0; col < CHUNKS_PER_SIDE; col++) {
      const minX = -CITY_HALF_SIZE + col * CHUNK_SIZE;
      const minZ = -CITY_HALF_SIZE + row * CHUNK_SIZE;
      chunks.push({
        col,
        row,
        index: row * CHUNKS_PER_SIDE + col,
        minX,
        maxX: minX + CHUNK_SIZE,
        minZ,
        maxZ: minZ + CHUNK_SIZE,
        centerX: minX + CHUNK_SIZE * HALF,
        centerZ: minZ + CHUNK_SIZE * HALF,
        lit: new GeometryBuilder(),
        glow: new GeometryBuilder(),
      });
    }
  }

  const chunkAt = (x: number, z: number): CityChunk => {
    const rawCol = Math.floor((x + CITY_HALF_SIZE) / CHUNK_SIZE);
    const rawRow = Math.floor((z + CITY_HALF_SIZE) / CHUNK_SIZE);
    const col = Math.min(CHUNKS_PER_SIDE - 1, Math.max(0, rawCol));
    const row = Math.min(CHUNKS_PER_SIDE - 1, Math.max(0, rawRow));
    const chunk = chunks[row * CHUNKS_PER_SIDE + col];
    if (chunk === undefined) throw new Error(`No city chunk for (${x}, ${z})`);
    return chunk;
  };

  const zones = createDistrictZones();
  const layout = CITY_LAYOUT;
  const districtWorld = config.districtWorld;
  const tileHalf = g.districtTileSize * HALF;

  // Fixed obstacles that no building may overlap: birth plaza, district tiles,
  // the Ledger Tower footprint and guide marker signposts.
  const staticObstacles: Rect[] = [
    rectFor(spawnX, spawnZ, g.plazaClearHalf, g.plazaClearHalf),
    ...zones.map((zone) => rectFor(zone.x, zone.z, tileHalf, tileHalf)),
    rectFor(
      g.ledgerOffsetX,
      g.ledgerOffsetZ,
      g.ledgerTowerBaseWidth * HALF,
      g.ledgerTowerBaseDepth * HALF,
    ),
    ...layout.markers.map((marker) =>
      rectFor(
        marker.x,
        marker.z,
        Math.max(districtWorld.markerBoardWidth, districtWorld.markerPostWidth) * HALF,
        Math.max(districtWorld.markerBoardDepth, districtWorld.markerPostWidth) * HALF,
      ),
    ),
  ];

  const roadRectList: Rect[] = [];
  for (const offset of roadSeamOffsets()) {
    roadRectList.push(rectFor(offset, 0, g.roadHalfWidth, CITY_HALF_SIZE));
    roadRectList.push(rectFor(0, offset, CITY_HALF_SIZE, g.roadHalfWidth));
  }

  const colliders: StaticBoxSpec[] = [];
  const trees: TreePlacement[] = [];
  let buildingCount = 0;

  // --- Buildings and trees, chunk by chunk ---------------------------------
  const cellSize = CHUNK_SIZE / BUILDING_SUB_CELL_AXIS;
  const treeCellSize = CHUNK_SIZE / TREE_GRID_PER_CHUNK;

  for (const chunk of chunks) {
    const localBuildings: Rect[] = [];

    const countHash = hashParts(g.seed, 'chunk-count', chunk.col, chunk.row);
    const target = variantInt(countHash, g.minBuildingsPerChunk, g.maxBuildingsPerChunk);
    const attempts = target * BUILDING_ATTEMPTS_PER_TARGET;

    let placed = 0;
    for (let attempt = 0; attempt < attempts && placed < target; attempt++) {
      const slotHash = hashParts(g.seed, 'building', chunk.col, chunk.row, attempt);
      const subCell = variantIndex(slotHash, BUILDING_SUB_CELLS);
      const subX = subCell % BUILDING_SUB_CELL_AXIS;
      const subZ = Math.floor(subCell / BUILDING_SUB_CELL_AXIS);
      const jitterX = variantFromHash(
        hashParts(g.seed, 'building-x', chunk.col, chunk.row, attempt),
        -g.buildingJitter,
        g.buildingJitter,
      );
      const jitterZ = variantFromHash(
        hashParts(g.seed, 'building-z', chunk.col, chunk.row, attempt),
        -g.buildingJitter,
        g.buildingJitter,
      );
      const x = chunk.minX + subX * cellSize + g.cellCentreOffset + jitterX;
      const z = chunk.minZ + subZ * cellSize + g.cellCentreOffset + jitterZ;

      const appearance = buildingAppearanceFromHash(
        hashParts(g.seed, 'building-look', chunk.col, chunk.row, attempt),
        Math.hypot(x - spawnX, z - spawnZ),
      );
      const box = rectFor(x, z, appearance.width * HALF, appearance.depth * HALF);
      if (!rectFree(box, localBuildings, OBSTACLE_MARGIN)) continue;
      if (!rectFree(box, staticObstacles, OBSTACLE_MARGIN)) continue;
      if (!rectFree(box, roadRectList, ROAD_CLEAR_MARGIN)) continue;

      boxBuilding(chunk.lit, chunk.glow, {
        x,
        z,
        width: appearance.width,
        depth: appearance.depth,
        height: appearance.height,
        bodyColor: appearance.bodyColor,
        roofColor: appearance.roofColor,
        rooftopUnit: appearance.rooftopUnit,
        rooftopUnitColor: appearance.rooftopUnitColor,
        rooftopAccent: appearance.rooftopAccent,
        rooftopAccentColor: appearance.rooftopAccentColor,
      });
      localBuildings.push(box);
      colliders.push({
        kind: 'building',
        cx: x,
        cy: appearance.height * HALF,
        cz: z,
        hx: appearance.width * HALF,
        hy: appearance.height * HALF,
        hz: appearance.depth * HALF,
      });
      placed++;
      buildingCount++;
    }

    for (let gz = 0; gz < TREE_GRID_PER_CHUNK; gz++) {
      for (let gx = 0; gx < TREE_GRID_PER_CHUNK; gx++) {
        const hash = hashParts(g.seed, 'tree', chunk.col, chunk.row, gx, gz);
        if (!variantChance(hash, g.treeChance)) continue;
        const offsetX = variantFromHash(
          hashParts(g.seed, 'tree-x', chunk.col, chunk.row, gx, gz),
          -g.treeJitter,
          g.treeJitter,
        );
        const offsetZ = variantFromHash(
          hashParts(g.seed, 'tree-z', chunk.col, chunk.row, gx, gz),
          -g.treeJitter,
          g.treeJitter,
        );
        const x = chunk.minX + (gx + HALF) * treeCellSize + offsetX;
        const z = chunk.minZ + (gz + HALF) * treeCellSize + offsetZ;
        const box = rectFor(x, z, TREE_CLEARANCE, TREE_CLEARANCE);
        if (!rectFree(box, localBuildings, 0)) continue;
        if (!rectFree(box, staticObstacles, 0)) continue;
        if (!rectFree(box, roadRectList, 0)) continue;
        trees.push({ x, z, hash });
      }
    }
  }

  // --- Roads along internal chunk seams -------------------------------------
  for (let seam = 1; seam < CHUNKS_PER_SIDE - 1; seam++) {
    if (seam * 2 === CHUNKS_PER_SIDE) continue;
    const offset = -CITY_HALF_SIZE + seam * CHUNK_SIZE;
    for (let other = 0; other < CHUNKS_PER_SIDE; other++) {
      const mid = -CITY_HALF_SIZE + (other + HALF) * CHUNK_SIZE;
      const verticalChunk = chunks[other * CHUNKS_PER_SIDE + seam];
      const horizontalChunk = chunks[seam * CHUNKS_PER_SIDE + other];
      if (verticalChunk !== undefined) {
        roadStrip(verticalChunk.lit, { x: offset, z: mid, length: CHUNK_SIZE, alongZ: true });
      }
      if (horizontalChunk !== undefined) {
        roadStrip(horizontalChunk.lit, { x: mid, z: offset, length: CHUNK_SIZE, alongZ: false });
      }
    }
  }

  // --- District accent zones ------------------------------------------------
  for (const zone of zones) {
    const chunk = chunkAt(zone.x, zone.z);
    districtTile(chunk.lit, chunk.glow, {
      x: zone.x,
      z: zone.z,
      accentColor: zone.accent,
      beacon: false,
    });
    if (zone.beacon) {
      const beaconOffset = districtWorld.beaconOffsets[zone.key];
      const beaconX = zone.x + beaconOffset.x;
      const beaconZ = zone.z + beaconOffset.z;
      const beaconChunk = chunkAt(beaconX, beaconZ);
      const beaconBase = g.districtTileThickness;
      beaconChunk.lit.addBox(
        beaconX,
        beaconBase + g.districtBeaconHeight * HALF,
        beaconZ,
        g.districtBeaconWidth,
        g.districtBeaconHeight,
        g.districtBeaconDepth,
        zone.accent,
      );
      beaconChunk.glow.addBox(
        beaconX,
        beaconBase + g.districtBeaconHeight + g.districtBeaconCapHeight * HALF,
        beaconZ,
        g.districtBeaconCapWidth,
        g.districtBeaconCapHeight,
        g.districtBeaconCapWidth,
        zone.accent,
      );
      colliders.push({
        kind: 'prop',
        cx: beaconX,
        cy: beaconBase + g.districtBeaconHeight * HALF,
        cz: beaconZ,
        hx: g.districtBeaconWidth * HALF,
        hy: g.districtBeaconHeight * HALF,
        hz: g.districtBeaconDepth * HALF,
      });
    }
  }

  // --- Ledger Tower ---------------------------------------------------------
  const towerChunk = chunkAt(g.ledgerOffsetX, g.ledgerOffsetZ);
  tower(towerChunk.lit, towerChunk.glow, {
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
  colliders.push({
    kind: 'building',
    cx: g.ledgerOffsetX,
    cy: g.ledgerTowerBaseHeight * HALF,
    cz: g.ledgerOffsetZ,
    hx: g.ledgerTowerBaseWidth * HALF,
    hy: g.ledgerTowerBaseHeight * HALF,
    hz: g.ledgerTowerBaseDepth * HALF,
  });
  colliders.push({
    kind: 'building',
    cx: g.ledgerOffsetX,
    cy: g.ledgerTowerBaseHeight + g.ledgerTowerMidHeight * HALF,
    cz: g.ledgerOffsetZ,
    hx: g.ledgerTowerMidWidth * HALF,
    hy: g.ledgerTowerMidHeight * HALF,
    hz: g.ledgerTowerMidWidth * HALF,
  });

  const buildersFor = (x: number, z: number): { readonly lit: GeometryBuilder; readonly glow: GeometryBuilder } => {
    const chunk = chunkAt(x, z);
    return { lit: chunk.lit, glow: chunk.glow };
  };

  // --- District landmarks ---------------------------------------------------
  const fountainBuilders = buildersFor(layout.fountain.x, layout.fountain.z);
  colliders.push(
    ...buildFountain(fountainBuilders.lit, fountainBuilders.glow, {
      x: layout.fountain.x,
      z: layout.fountain.z,
    }),
  );

  const ledgerSignBuilders = buildersFor(layout.ledger.sign.x, layout.ledger.sign.z);
  buildLedgerSign(ledgerSignBuilders.lit, ledgerSignBuilders.glow, layout.ledger);

  const walletBuilders = buildersFor(layout.wallet.houseX, layout.wallet.houseZ);
  colliders.push(
    ...buildWalletHome(walletBuilders.lit, walletBuilders.glow, layout.wallet),
  );

  const postBuilders = buildersFor(layout.post.officeX, layout.post.officeZ);
  colliders.push(
    ...buildPostOffice(postBuilders.lit, postBuilders.glow, layout.post),
  );

  const workshopBuilders = buildersFor(layout.workshop.workshopX, layout.workshop.workshopZ);
  colliders.push(
    ...buildWorkshop(workshopBuilders.lit, workshopBuilders.glow, layout.workshop),
  );

  const observatoryBuilders = buildersFor(layout.observatory.x, layout.observatory.z);
  colliders.push(
    ...buildObservatory(observatoryBuilders.lit, observatoryBuilders.glow, layout.observatory),
  );

  const soroswapBuilders = buildersFor(layout.soroswap.x, layout.soroswap.z);
  colliders.push(
    ...buildSoroswapGate(soroswapBuilders.lit, soroswapBuilders.glow, layout.soroswap),
  );

  colliders.push(...buildGuideMarkers(layout.markers, buildersFor));

  // --- Birth plaza props ----------------------------------------------------
  const plazaChunk = chunkAt(spawnX, spawnZ);
  const plazaHalf = g.plazaClearHalf;
  plazaChunk.lit.addGroundRect(
    spawnX,
    g.roadThickness,
    spawnZ,
    plazaHalf * 2,
    plazaHalf * 2,
    palette.plazaTile,
  );

  // Four benches facing the centre.
  const benchSpots: readonly { readonly x: number; readonly z: number; readonly rotY: number }[] = [
    { x: spawnX + g.benchOffset, z: spawnZ, rotY: -HALF_PI },
    { x: spawnX - g.benchOffset, z: spawnZ, rotY: HALF_PI },
    { x: spawnX, z: spawnZ + g.benchOffset, rotY: PI },
    { x: spawnX, z: spawnZ - g.benchOffset, rotY: 0 },
  ];
  const fountainClearance = districtWorld.fountainBasinRadius + g.benchWidth * HALF;
  for (const spot of benchSpots) {
    const benchDx = spot.x - layout.fountain.x;
    const benchDz = spot.z - layout.fountain.z;
    if (benchDx * benchDx + benchDz * benchDz <= fountainClearance * fountainClearance) {
      continue;
    }
    bench(plazaChunk.lit, plazaChunk.glow, { x: spot.x, z: spot.z, rotY: spot.rotY });
    const cos = Math.abs(Math.cos(spot.rotY));
    const sin = Math.abs(Math.sin(spot.rotY));
    colliders.push({
      kind: 'prop',
      cx: spot.x,
      cy: g.benchSeatHeight * HALF,
      cz: spot.z,
      hx: (g.benchWidth * cos + g.benchDepth * sin) * HALF,
      hy: g.benchSeatHeight * HALF,
      hz: (g.benchWidth * sin + g.benchDepth * cos) * HALF,
    });
  }

  // Fence perimeter with one opening per side.
  const fenceOffset = g.fenceOpeningHalf + g.fenceLength * HALF;
  for (const side of [-1, 1]) {
    for (const along of [-1, 1]) {
      const fx = spawnX + along * fenceOffset;
      const fz = spawnZ + side * plazaHalf;
      fence(plazaChunk.lit, plazaChunk.glow, { x: fx, z: fz, rotY: 0 });
      colliders.push({
        kind: 'prop',
        cx: fx,
        cy: g.fenceHeight * HALF,
        cz: fz,
        hx: g.fenceLength * HALF,
        hy: g.fenceHeight * HALF,
        hz: g.fencePostWidth * HALF,
      });

      const rx = spawnX + side * plazaHalf;
      const rz = spawnZ + along * fenceOffset;
      fence(plazaChunk.lit, plazaChunk.glow, { x: rx, z: rz, rotY: HALF_PI });
      colliders.push({
        kind: 'prop',
        cx: rx,
        cy: g.fenceHeight * HALF,
        cz: rz,
        hx: g.fencePostWidth * HALF,
        hy: g.fenceHeight * HALF,
        hz: g.fenceLength * HALF,
      });
    }
  }

  // Corner lamps with arms pointing at the plaza centre.
  const lampInset = plazaHalf - PLAZA_LAMP_INSET;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = spawnX + sx * lampInset;
      const lz = spawnZ + sz * lampInset;
      const rotY = Math.atan2(lz - spawnZ, spawnX - lx);
      lamp(plazaChunk.lit, plazaChunk.glow, { x: lx, z: lz, rotY });
      colliders.push({
        kind: 'prop',
        cx: lx,
        cy: g.lampPoleHeight * HALF,
        cz: lz,
        hx: g.lampPoleWidth * HALF,
        hy: g.lampPoleHeight * HALF,
        hz: g.lampPoleWidth * HALF,
      });
    }
  }

  // --- Ground plane ---------------------------------------------------------
  const ground = new GeometryBuilder();
  groundPlane(ground, { size: config.world.citySize });

  return { chunks, ground, trees, colliders, zones, buildingCount };
}

/** Compact triangle and object counts for tests, stats overlay and budgets. */
export function summarizeCity(built: BuiltCity): CitySummary {
  let litChunks = 0;
  let glowChunks = 0;
  let litTriangles = 0;
  let glowTriangles = 0;
  for (const chunk of built.chunks) {
    if (!chunk.lit.isEmpty) {
      litChunks++;
      litTriangles += chunk.lit.triangleCount;
    }
    if (!chunk.glow.isEmpty) {
      glowChunks++;
      glowTriangles += chunk.glow.triangleCount;
    }
  }
  const groundTriangles = built.ground.triangleCount;
  return {
    chunkCount: built.chunks.length,
    litChunks,
    glowChunks,
    buildingCount: built.buildingCount,
    treeCount: built.trees.length,
    colliderCount: built.colliders.length,
    litTriangles,
    glowTriangles,
    groundTriangles,
    staticTriangles: litTriangles + glowTriangles + groundTriangles,
  };
}
