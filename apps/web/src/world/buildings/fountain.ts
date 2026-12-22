import { config } from '@core/config';
import { palette } from '@world/palette';
import { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';

const HALF = 0.5;
const TWO_PI = Math.PI * 2;
const JET_SIDES = 6;

export interface FountainBuildOptions {
  readonly x: number;
  readonly z: number;
}

/** Build the static Friendbot Fountain at the spawn plaza. */
export function buildFountain(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  options: FountainBuildOptions,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { x, z } = options;
  const basinTop = d.fountainBasinHeight;

  lit.addCylinder(
    x,
    0,
    z,
    d.fountainBasinRadius,
    d.fountainBasinRadius,
    d.fountainBasinHeight,
    d.fountainBasinSides,
    palette.buildingMist,
    true,
    false,
  );
  glow.addCylinder(
    x,
    basinTop,
    z,
    d.fountainWaterRadius,
    d.fountainWaterRadius,
    d.fountainWaterHeight,
    d.fountainBasinSides,
    palette.accentFriendbot,
    true,
    false,
  );

  const pedestalBase = basinTop + d.fountainWaterHeight;
  lit.addCylinder(
    x,
    pedestalBase,
    z,
    d.fountainPedestalRadius,
    d.fountainPedestalRadius,
    d.fountainPedestalHeight,
    d.fountainBasinSides,
    palette.buildingCream,
    false,
    false,
  );

  const bowlBase = pedestalBase + d.fountainPedestalHeight;
  lit.addCylinder(
    x,
    bowlBase,
    z,
    d.fountainBowlRadius,
    d.fountainBowlRadius,
    d.fountainBowlHeight,
    d.fountainBasinSides,
    palette.metal,
    true,
    true,
  );

  glow.addCylinder(
    x,
    bowlBase + d.fountainBowlHeight,
    z,
    d.fountainJetRadius,
    d.fountainJetRadius,
    d.fountainJetHeight,
    JET_SIDES,
    palette.accentFriendbot,
    false,
    false,
  );

  const halfExtent = d.fountainBasinRadius * Math.SQRT1_2;
  return [
    {
      kind: 'prop',
      cx: x,
      cy: d.fountainBasinHeight * HALF,
      cz: z,
      hx: halfExtent,
      hy: d.fountainBasinHeight * HALF,
      hz: halfExtent,
    },
  ];
}

/**
 * Build the reusable burst ring geometry shown briefly after funding. The
 * mesh is positioned at the fountain and scaled/rotated at runtime.
 */
export function buildFountainBurstGeometry(): ReturnType<GeometryBuilder['build']> {
  const d = config.districtWorld;
  const builder = new GeometryBuilder();
  const drop = d.fountainBurstDropSize;
  const baseY = d.fountainBasinHeight + d.fountainJetHeight * HALF;
  for (let i = 0; i < d.fountainBurstJets; i += 1) {
    const angle = (i / d.fountainBurstJets) * TWO_PI;
    const x = Math.cos(angle) * d.fountainBurstRadius;
    const z = Math.sin(angle) * d.fountainBurstRadius;
    const y = baseY + (i % 2) * drop;
    builder.addBox(x, y, z, drop, drop, drop, palette.accentFriendbot);
  }
  return builder.build();
}
