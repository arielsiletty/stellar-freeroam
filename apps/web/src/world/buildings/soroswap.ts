import { config } from '@core/config';
import { palette } from '@world/palette';
import { appendModel, getModel } from '@world/assets/models';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';
import type { SoroswapLayout } from '@world/layout';

const HALF = 0.5;
const BOARD_POST_INSET_FRACTION = 0.36;
const BOARD_TRIM_FRACTION = 0.12;

/**
 * Build the Soroswap market gate and its swap board.
 */
export function buildSoroswapGate(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: SoroswapLayout,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { x, z, boardX, boardZ } = layout;

  const pillar = getModel('dungeon-pillar');
  const pillarScale = d.soroswapPillarHeight / pillar.height;
  for (const side of [-1, 1]) {
    appendModel(lit, 'dungeon-pillar', {
      x: x + side * d.soroswapPillarOffsetX,
      z,
      scale: pillarScale,
    });
    glow.addBox(
      x + side * d.soroswapPillarOffsetX,
      d.soroswapPillarHeight + d.soroswapGateBeamHeight * HALF,
      z,
      pillar.width * pillarScale,
      BOARD_TRIM_FRACTION,
      pillar.depth * pillarScale,
      palette.accentSoroswap,
    );
  }

  const beamY = d.soroswapPillarHeight + d.soroswapGateBeamHeight * HALF;
  lit.addBox(
    x,
    beamY,
    z,
    d.soroswapGateBeamWidth,
    d.soroswapGateBeamHeight,
    d.soroswapGateBeamDepth,
    palette.roofDark,
  );
  glow.addBox(
    x,
    beamY + d.soroswapGateBeamHeight * HALF,
    z,
    d.soroswapGateBeamWidth,
    d.soroswapGateBeamHeight * BOARD_TRIM_FRACTION,
    d.soroswapGateBeamDepth,
    palette.accentSoroswap,
  );

  const portcullis = getModel('castle-portcullis');
  const portcullisScale = d.soroswapGateBarHeight / portcullis.height;
  appendModel(lit, 'castle-portcullis', {
    x,
    z,
    scale: portcullisScale,
  });

  const postWidth = d.soroswapBoardDepth * HALF;
  const postOffset = d.soroswapBoardWidth * BOARD_POST_INSET_FRACTION;
  for (const side of [-1, 1]) {
    lit.addBox(
      boardX + side * postOffset,
      d.soroswapBoardPostHeight * HALF,
      boardZ,
      postWidth,
      d.soroswapBoardPostHeight,
      postWidth,
      palette.wood,
    );
  }
  const boardY = d.soroswapBoardPostHeight + d.soroswapBoardHeight * HALF;
  lit.addBox(
    boardX,
    boardY,
    boardZ,
    d.soroswapBoardWidth,
    d.soroswapBoardHeight,
    d.soroswapBoardDepth,
    palette.roofDark,
  );
  glow.addBox(
    boardX,
    d.soroswapBoardPostHeight + d.soroswapBoardHeight * (HALF - BOARD_TRIM_FRACTION * HALF),
    boardZ - d.soroswapBoardDepth * HALF,
    d.soroswapBoardWidth,
    d.soroswapBoardHeight * BOARD_TRIM_FRACTION,
    d.soroswapBoardDepth,
    palette.accentSoroswap,
  );

  const colliders: StaticBoxSpec[] = [
    {
      kind: 'building',
      cx: x,
      cy: d.soroswapGateBarHeight * HALF,
      cz: z,
      hx: d.soroswapGateBeamWidth * HALF,
      hy: d.soroswapGateBarHeight * HALF,
      hz: d.soroswapGateBeamDepth * HALF,
    },
    {
      kind: 'prop',
      cx: boardX,
      cy: d.soroswapBoardPostHeight * HALF,
      cz: boardZ,
      hx: d.soroswapBoardWidth * HALF,
      hy: d.soroswapBoardPostHeight * HALF,
      hz: d.soroswapBoardDepth * HALF,
    },
  ];
  return colliders;
}
