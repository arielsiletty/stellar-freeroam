import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  Matrix4,
} from 'three';
import { config } from '@core/config';
import { buildingColors, palette, roofColors } from '@world/palette';
import { variantChance, variantFromHash, variantIndex } from '@world/hash';
import { appendModel, buildBakedGeometry } from '@world/assets/models';
import { GeometryBuilder } from './geometryBuilder';

/** Structural constants for primitive construction (not tuning knobs). */
const HALF = 0.5;
const TWO_PI = Math.PI * 2;
const CAPSULE_CAP_SEGMENTS = 4;
const CAPSULE_RADIAL_SEGMENTS = 8;

export interface Placement {
  readonly x: number;
  readonly z: number;
  /** Rotation around Y in radians. Defaults to 0. */
  readonly rotY?: number;
}

export interface BoxBuildingOptions extends Placement {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly bodyColor: Color;
  readonly roofColor: Color;
  /** Base elevation; defaults to 0. */
  readonly baseY?: number;
  /** Include the overhanging roof slab. Defaults to true. */
  readonly roof?: boolean;
  /** Include a rooftop mechanical unit. Defaults to false. */
  readonly rooftopUnit?: boolean;
  /** Rooftop unit colour; defaults to roofColor. */
  readonly rooftopUnitColor?: Color;
  /** Include a glowing accent strip on the roof. Defaults to false. */
  readonly rooftopAccent?: boolean;
  /** Accent colour for the rooftop strip; defaults to the roof colour. */
  readonly rooftopAccentColor?: Color;
}

export interface TowerOptions extends Placement {
  readonly baseWidth: number;
  readonly baseDepth: number;
  readonly baseHeight: number;
  readonly midWidth: number;
  readonly midHeight: number;
  readonly spireWidth: number;
  readonly spireHeight: number;
  readonly capWidth: number;
  readonly capHeight: number;
  readonly bodyColor: Color;
  readonly midColor: Color;
  readonly spireColor: Color;
  readonly accentColor: Color;
}

export interface BenchOptions extends Placement {
  readonly woodColor?: Color;
  readonly legColor?: Color;
}

export interface LampOptions extends Placement {
  readonly poleColor?: Color;
  readonly glowColor?: Color;
}

export interface FenceOptions extends Placement {
  readonly color?: Color;
}

export interface DistrictTileOptions {
  readonly x: number;
  readonly z: number;
  readonly accentColor: Color;
  /** Include the beacon box at the tile centre. Defaults to true. */
  readonly beacon?: boolean;
}

export interface RoadStripOptions {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  /** True when the strip runs along Z; false when it runs along X. */
  readonly alongZ: boolean;
}

export interface GroundOptions {
  readonly size: number;
  readonly y?: number;
}

export interface BuildingAppearance {
  readonly bodyColor: Color;
  readonly roofColor: Color;
  readonly height: number;
  readonly width: number;
  readonly depth: number;
  readonly rooftopUnit: boolean;
  readonly rooftopUnitColor: Color;
  readonly rooftopAccent: boolean;
  readonly rooftopAccentColor: Color;
}

/**
 * Derive a deterministic building appearance from a chunk seed hash. Heights
 * skew taller toward the city centre so the skyline reads as a downtown.
 */
export function buildingAppearanceFromHash(
  hash: number,
  distFromCentre: number,
): BuildingAppearance {
  const g = config.greybox;
  const halfCity = config.world.citySize * HALF;
  const centreNorm = Math.min(1, distFromCentre / halfCity);
  const heightScale = 1 - g.heightCenterBias * centreNorm;

  const hWidth = Math.imul(hash ^ 0x9e3779b1, 0x85ebca6b) >>> 0;
  const hDepth = Math.imul(hash ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const hHeight = Math.imul(hash ^ 0x165667b1, 0x9e3779b9) >>> 0;
  const hBody = Math.imul(hash ^ 0x3c6ef372, 0xa54ff53a) >>> 0;
  const hRoof = Math.imul(hash ^ 0x510e527f, 0x9b05688c) >>> 0;
  const hMisc = Math.imul(hash ^ 0x1f83d9ab, 0x5be0cd19) >>> 0;

  const width = variantFromHash(hWidth, g.minBuildingWidth, g.maxBuildingWidth);
  const depth = variantFromHash(hDepth, g.minBuildingDepth, g.maxBuildingDepth);
  const height = Math.max(
    g.minBuildingHeight,
    variantFromHash(hHeight, g.minBuildingHeight, g.maxBuildingHeight) * heightScale,
  );
  const bodyColor = buildingColors[variantIndex(hBody, buildingColors.length)] ?? palette.buildingCream;
  const roofColor = roofColors[variantIndex(hRoof, roofColors.length)] ?? palette.roofDark;

  return {
    width,
    depth,
    height,
    bodyColor,
    roofColor,
    rooftopUnit: variantChance(hMisc, g.rooftopUnitChance),
    rooftopUnitColor: roofColor,
    rooftopAccent: variantChance(Math.imul(hMisc ^ 0x68e31da4, 0x1b873593) >>> 0, g.rooftopAccentChance),
    rooftopAccentColor: roofColor,
  };
}

/** Build a single box building with an optional roof, unit and roof accent. */
export function boxBuilding(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  options: BoxBuildingOptions,
): void {
  const g = config.greybox;
  const { x, z, width, depth, height, bodyColor, roofColor } = options;
  const rotY = options.rotY ?? 0;
  const baseY = options.baseY ?? 0;
  const withRoof = options.roof ?? true;

  lit.addBox(x, baseY + height * HALF, z, width, height, depth, bodyColor, rotY);

  let topY = baseY + height;
  if (withRoof) {
    const overhang = g.roofOverhang;
    lit.addBox(
      x,
      topY + g.roofThickness * HALF,
      z,
      width + overhang * 2,
      g.roofThickness,
      depth + overhang * 2,
      roofColor,
      rotY,
    );
    topY += g.roofThickness;
  }

  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);

  if (options.rooftopUnit) {
    const lx = width * config.greybox.rooftopUnitOffsetFx;
    const lz = depth * config.greybox.rooftopUnitOffsetFz;
    lit.addBox(
      x + lx * cos + lz * sin,
      topY + g.rooftopUnitHeight * HALF,
      z - lx * sin + lz * cos,
      g.rooftopUnitWidth,
      g.rooftopUnitHeight,
      g.rooftopUnitDepth,
      options.rooftopUnitColor ?? roofColor,
      rotY,
    );
  }

  if (options.rooftopAccent) {
    glow.addBox(
      x,
      topY + g.rooftopAccentHeight * HALF,
      z,
      g.rooftopAccentWidth,
      g.rooftopAccentHeight,
      g.rooftopAccentDepth,
      options.rooftopAccentColor ?? palette.lampGlow,
      rotY,
    );
  }
}

/** Nominal width of the baked Avramania round-tower composite (metres). */
const TOWER_MODEL_WIDTH = 16;

/** Build the stepped medieval Ledger Tower from the baked castle tower stack. */
export function tower(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  options: TowerOptions,
): void {
  const { x, z } = options;
  const rotY = options.rotY ?? 0;
  const scale = options.baseWidth / TOWER_MODEL_WIDTH;
  appendModel(lit, 'castle-tower-ledger', { x, z, rotY, scale });
  const bodyTop = options.baseHeight + options.midHeight + options.spireHeight;

  glow.addBox(
    x,
    bodyTop + options.capHeight * HALF,
    z,
    options.capWidth,
    options.capHeight,
    options.capWidth,
    options.accentColor,
    rotY,
  );
}

/** Build the shared tree geometry from the baked Avramania apple-tree model. */
export function buildTreeGeometry(): BufferGeometry {
  return buildBakedGeometry('nature-tree-default');
}

const scratchColor = new Color();

/**
 * Write the instance transform (position, Y rotation, uniform scale) and leaf
 * tint for one tree into caller-owned outputs. No allocation.
 */
export function writeTreeInstance(
  hash: number,
  x: number,
  y: number,
  z: number,
  outMatrix: Matrix4,
  outColor: Color,
): void {
  const g = config.greybox;
  const scale = variantFromHash(hash, g.treeMinScale, g.treeMaxScale);
  const rotY = variantFromHash(Math.imul(hash ^ 0x5bd1e995, 0x27d4eb2f) >>> 0, 0, TWO_PI);
  const cos = Math.cos(rotY) * scale;
  const sin = Math.sin(rotY) * scale;
  // Column-major Matrix4: rotation around Y with uniform scale, then translation.
  const e = outMatrix.elements;
  e[0] = cos;
  e[1] = 0;
  e[2] = -sin;
  e[3] = 0;
  e[4] = 0;
  e[5] = scale;
  e[6] = 0;
  e[7] = 0;
  e[8] = sin;
  e[9] = 0;
  e[10] = cos;
  e[11] = 0;
  e[12] = x;
  e[13] = y;
  e[14] = z;
  e[15] = 1;

  const hTint = Math.imul(hash ^ 0x68e31da4, 0x1b873593) >>> 0;
  const tint = variantFromHash(hTint, g.treeTintMin, g.treeTintMax);
  scratchColor.setRGB(tint, tint, tint);
  outColor.copy(scratchColor);
}

/** Build a park bench facing local +Z (backrest on the local -Z side). */
export function bench(lit: GeometryBuilder, _glow: GeometryBuilder, options: BenchOptions): void {
  const g = config.greybox;
  const x = options.x;
  const z = options.z;
  const rotY = options.rotY ?? 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const wood = options.woodColor ?? palette.wood;
  const leg = options.legColor ?? palette.metal;

  const legHeight = g.benchSeatHeight - g.benchSeatThickness;
  const legOffset =
    g.benchWidth * HALF - g.benchLegWidth * HALF - g.benchWidth * g.benchLegInsetFraction;
  const legDepth = g.benchDepth * g.benchLegDepthFraction;

  for (let side = -1; side <= 1; side += 2) {
    const lx = legOffset * side;
    lit.addBox(
      x + lx * cos,
      legHeight * HALF,
      z - lx * sin,
      g.benchLegWidth,
      legHeight,
      legDepth,
      leg,
      rotY,
    );
  }

  lit.addBox(
    x,
    g.benchSeatHeight - g.benchSeatThickness * HALF,
    z,
    g.benchWidth,
    g.benchSeatThickness,
    g.benchDepth,
    wood,
    rotY,
  );

  const backZ = -g.benchDepth * HALF + g.benchBackThickness * HALF;
  lit.addBox(
    x + backZ * sin,
    g.benchSeatHeight + g.benchBackHeight * HALF,
    z + backZ * cos,
    g.benchWidth,
    g.benchBackHeight,
    g.benchBackThickness,
    wood,
    rotY,
  );
}

/** Build a street lamp; the arm extends along local +X and the head glows. */
export function lamp(lit: GeometryBuilder, glow: GeometryBuilder, options: LampOptions): void {
  const g = config.greybox;
  const x = options.x;
  const z = options.z;
  const rotY = options.rotY ?? 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const poleColor = options.poleColor ?? palette.metal;
  const glowColor = options.glowColor ?? palette.lampGlow;

  lit.addBox(x, g.lampPoleHeight * HALF, z, g.lampPoleWidth, g.lampPoleHeight, g.lampPoleWidth, poleColor, rotY);

  const armY = g.lampPoleHeight - g.lampArmThickness * HALF;
  const armCentre = g.lampArmLength * HALF;
  lit.addBox(
    x + armCentre * cos,
    armY,
    z - armCentre * sin,
    g.lampArmLength,
    g.lampArmThickness,
    g.lampArmThickness,
    poleColor,
    rotY,
  );

  const headHeight = g.lampHeadSize * HALF;
  const headY = g.lampPoleHeight - g.lampArmThickness - headHeight * HALF;
  glow.addBox(
    x + g.lampArmLength * cos,
    headY,
    z - g.lampArmLength * sin,
    g.lampHeadSize,
    headHeight,
    g.lampHeadSize,
    glowColor,
    rotY,
  );
}

/** Build a fence segment along local X: end/intermediate posts and two rails. */
export function fence(lit: GeometryBuilder, _glow: GeometryBuilder, options: FenceOptions): void {
  const g = config.greybox;
  const x = options.x;
  const z = options.z;
  const rotY = options.rotY ?? 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const color = options.color ?? palette.wood;
  const length = g.fenceLength;
  const half = length * HALF;
  const postSpan = g.fencePostCount > 1 ? g.fencePostCount - 1 : 1;

  for (let i = 0; i < g.fencePostCount; i++) {
    const lx = -half + (length * i) / postSpan;
    lit.addBox(
      x + lx * cos,
      g.fenceHeight * HALF,
      z - lx * sin,
      g.fencePostWidth,
      g.fenceHeight,
      g.fencePostWidth,
      color,
      rotY,
    );
  }

  for (const railY of [g.fenceRailLow, g.fenceRailHigh]) {
    lit.addBox(x, railY, z, length, g.fenceRailThickness, g.fenceRailThickness, color, rotY);
  }
}

/**
 * Stone district court with an accent-coloured inlaid border plus an optional
 * beacon box with a glowing cap. Keeping the accent on a trim border lets the
 * plazas read as medieval stone while preserving district colour identity.
 */
export function districtTile(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  options: DistrictTileOptions,
): void {
  const g = config.greybox;
  const half = g.districtTileSize * HALF;
  const border = g.districtTileBorderWidth;
  const trimY = g.districtTileThickness + g.roadThickness;
  lit.addGroundRect(
    options.x,
    g.districtTileThickness,
    options.z,
    g.districtTileSize,
    g.districtTileSize,
    palette.plazaTile,
  );
  lit.addGroundRect(
    options.x,
    trimY,
    options.z + half - border * HALF,
    g.districtTileSize,
    border,
    options.accentColor,
  );
  lit.addGroundRect(
    options.x,
    trimY,
    options.z - half + border * HALF,
    g.districtTileSize,
    border,
    options.accentColor,
  );
  const sideLength = g.districtTileSize - border * 2;
  lit.addGroundRect(
    options.x - half + border * HALF,
    trimY,
    options.z,
    border,
    sideLength,
    options.accentColor,
  );
  lit.addGroundRect(
    options.x + half - border * HALF,
    trimY,
    options.z,
    border,
    sideLength,
    options.accentColor,
  );
  if (options.beacon === false) {
    return;
  }
  const beaconBase = g.districtTileThickness;
  lit.addBox(
    options.x,
    beaconBase + g.districtBeaconBaseHeight * HALF,
    options.z,
    g.districtBeaconBaseWidth,
    g.districtBeaconBaseHeight,
    g.districtBeaconBaseWidth,
    palette.buildingSlate,
  );
  const plinthTop = beaconBase + g.districtBeaconBaseHeight;
  lit.addBox(
    options.x,
    plinthTop + g.districtBeaconHeight * HALF,
    options.z,
    g.districtBeaconWidth,
    g.districtBeaconHeight,
    g.districtBeaconDepth,
    options.accentColor,
  );
  glow.addBox(
    options.x,
    plinthTop + g.districtBeaconHeight + g.districtBeaconCapHeight * HALF,
    options.z,
    g.districtBeaconCapWidth,
    g.districtBeaconCapHeight,
    g.districtBeaconCapWidth,
    options.accentColor,
  );
}

/** Road strip laid at chunk seams on top of the ground. */
export function roadStrip(lit: GeometryBuilder, options: RoadStripOptions): void {
  const g = config.greybox;
  const width = g.roadHalfWidth * 2;
  if (options.alongZ) {
    lit.addGroundRect(options.x, g.roadThickness, options.z, width, options.length, palette.road);
  } else {
    lit.addGroundRect(options.x, g.roadThickness, options.z, options.length, width, palette.road);
  }
}

/** Flat ground plane of the city. */
export function groundPlane(lit: GeometryBuilder, options: GroundOptions): void {
  lit.addGroundRect(0, options.y ?? 0, 0, options.size, options.size, palette.ground);
}

/** Vertex-coloured capsule geometry for the placeholder player body. */
export function createCapsuleGeometry(): BufferGeometry {
  const radius = config.movement.capsuleRadius;
  const cylinderLength = config.movement.capsuleHeight - radius * 2;
  const geometry = new CapsuleGeometry(
    radius,
    cylinderLength,
    CAPSULE_CAP_SEGMENTS,
    CAPSULE_RADIAL_SEGMENTS,
  );
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    colors[i * 3] = palette.player.r;
    colors[i * 3 + 1] = palette.player.g;
    colors[i * 3 + 2] = palette.player.b;
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** Rebuild the instance colour buffer for an InstancedMesh-compatible set. */
export function fillInstanceTintColors(
  hashes: readonly number[],
  out: Float32Array,
): void {
  const g = config.greybox;
  for (let i = 0; i < hashes.length; i++) {
    const hTint = Math.imul((hashes[i] ?? 0) ^ 0x68e31da4, 0x1b873593) >>> 0;
    const tint = variantFromHash(hTint, g.treeTintMin, g.treeTintMax);
    out[i * 3] = tint;
    out[i * 3 + 1] = tint;
    out[i * 3 + 2] = tint;
  }
}
