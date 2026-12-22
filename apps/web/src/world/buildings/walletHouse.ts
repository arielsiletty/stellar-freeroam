import { config } from '@core/config';
import { palette } from '@world/palette';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';
import type { WalletLayout } from '@world/layout';

const HALF = 0.5;
const SIGN_POST_INSET_FRACTION = 0.36;
const DOOR_WIDTH_FRACTION = 0.22;
const WINDOW_WIDTH_FRACTION = 0.16;
const WINDOW_HEIGHT_FRACTION = 0.18;
const FRAME_STRIP_HEIGHT_FRACTION = 0.12;

/** Build the Wallet Home house and its balance-sign board. */
export function buildWalletHome(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: WalletLayout,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { houseX, houseZ, signX, signZ } = layout;
  const width = d.walletHouseWidth;
  const depth = d.walletHouseDepth;
  const height = d.walletHouseHeight;
  const roofHeight = d.walletHouseRoofHeight;
  const overhang = d.walletHouseRoofOverhang;

  lit.addBox(houseX, height * HALF, houseZ, width, height, depth, palette.buildingCream);

  // Roof slab with an overhang plus a smaller raised cap to read as low-poly roof.
  lit.addBox(
    houseX,
    height + roofHeight * HALF,
    houseZ,
    width + overhang * 2,
    roofHeight,
    depth + overhang * 2,
    palette.roofWarm,
  );

  const frontZ = houseZ - depth * HALF;
  const doorWidth = width * DOOR_WIDTH_FRACTION;
  const doorHeight = height * 0.48;
  lit.addBox(
    houseX,
    doorHeight * HALF,
    frontZ - d.walletSignBoardDepth * HALF,
    doorWidth,
    doorHeight,
    d.walletSignBoardDepth,
    palette.wood,
  );

  const windowWidth = width * WINDOW_WIDTH_FRACTION;
  const windowHeight = height * WINDOW_HEIGHT_FRACTION;
  const windowOffsetX = width * 0.28;
  for (const side of [-1, 1]) {
    glow.addBox(
      houseX + side * windowOffsetX,
      height * 0.56,
      frontZ - d.walletSignBoardDepth * HALF,
      windowWidth,
      windowHeight,
      d.walletSignBoardDepth,
      palette.accentWallet,
    );
  }

  // Accent eave strip along the front of the roof.
  glow.addBox(
    houseX,
    height + roofHeight * 0.5,
    houseZ - depth * HALF - overhang - d.walletSignBoardDepth * HALF,
    width,
    roofHeight * FRAME_STRIP_HEIGHT_FRACTION,
    d.walletSignBoardDepth,
    palette.accentWallet,
  );

  // Balance sign: two posts carry a dark board with an accent strip.
  const postWidth = d.walletSignBoardDepth * HALF;
  const postOffset = d.walletSignBoardWidth * SIGN_POST_INSET_FRACTION;
  for (const side of [-1, 1]) {
    lit.addBox(
      signX + side * postOffset,
      d.walletSignPostHeight * HALF,
      signZ,
      postWidth,
      d.walletSignPostHeight,
      postWidth,
      palette.wood,
    );
  }
  const boardY = d.walletSignPostHeight + d.walletSignBoardHeight * HALF;
  lit.addBox(
    signX,
    boardY,
    signZ,
    d.walletSignBoardWidth,
    d.walletSignBoardHeight,
    d.walletSignBoardDepth,
    palette.roofDark,
  );
  glow.addBox(
    signX,
    d.walletSignPostHeight + d.walletSignBoardHeight * FRAME_STRIP_HEIGHT_FRACTION * HALF,
    signZ - d.walletSignBoardDepth * HALF,
    d.walletSignBoardWidth,
    d.walletSignBoardHeight * FRAME_STRIP_HEIGHT_FRACTION,
    d.walletSignBoardDepth * HALF,
    palette.accentWallet,
  );

  return [
    {
      kind: 'building',
      cx: houseX,
      cy: height * HALF,
      cz: houseZ,
      hx: width * HALF,
      hy: height * HALF,
      hz: depth * HALF,
    },
    {
      kind: 'prop',
      cx: signX,
      cy: d.walletSignPostHeight * HALF,
      cz: signZ,
      hx: d.walletSignBoardWidth * HALF,
      hy: d.walletSignPostHeight * HALF,
      hz: d.walletSignBoardDepth * HALF,
    },
  ];
}
