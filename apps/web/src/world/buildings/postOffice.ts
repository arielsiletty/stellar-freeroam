import { config } from '@core/config';
import { palette } from '@world/palette';
import { appendModel, getModel } from '@world/assets/models';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';
import type { PostOfficeLayout } from '@world/layout';

const HALF = 0.5;
const SIGN_STRIP_FRACTION = 0.14;
const WINDOW_WIDTH_FRACTION = 0.18;
const WINDOW_HEIGHT_FRACTION = 0.22;
const WINDOW_OFFSET_FRACTION = 0.25;

/** Build the Post Office cottage, counter and adjacent Fee Booth. */
export function buildPostOffice(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: PostOfficeLayout,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { officeX, officeZ, counterX, counterZ, feeBoothX, feeBoothZ } = layout;

  const office = getModel('village-house-thatch-b');
  const officeScale = Math.min(
    d.postOfficeWidth / office.width,
    d.postOfficeDepth / office.depth,
  );
  appendModel(lit, 'village-house-thatch-b', {
    x: officeX,
    z: officeZ,
    rotY: Math.PI,
    scale: officeScale,
  });

  const officeFrontZ = officeZ - d.postOfficeDepth * HALF;
  const windowWidth = d.postOfficeWidth * WINDOW_WIDTH_FRACTION;
  const windowHeight = d.postOfficeHeight * WINDOW_HEIGHT_FRACTION;
  const windowOffset = d.postOfficeWidth * WINDOW_OFFSET_FRACTION;
  for (const side of [-1, 1]) {
    glow.addBox(
      officeX + side * windowOffset,
      d.postOfficeHeight * 0.55,
      officeFrontZ - d.postOfficeRoofOverhang * HALF,
      windowWidth,
      windowHeight,
      d.postOfficeRoofOverhang,
      palette.accentPost,
    );
  }
  glow.addBox(
    officeX,
    d.postOfficeHeight + d.postOfficeRoofHeight * HALF,
    officeZ - d.postOfficeDepth * HALF - d.postOfficeRoofOverhang,
    d.postOfficeWidth * 0.8,
    d.postOfficeRoofHeight * SIGN_STRIP_FRACTION,
    d.postOfficeRoofOverhang,
    palette.accentPost,
  );

  // Stand-alone payment counter facing the plaza approach.
  lit.addBox(
    counterX,
    d.postCounterHeight * HALF,
    counterZ,
    d.postCounterWidth,
    d.postCounterHeight,
    d.postCounterDepth,
    palette.wood,
  );
  lit.addBox(
    counterX,
    d.postCounterHeight,
    counterZ,
    d.postCounterWidth,
    d.postCounterHeight * SIGN_STRIP_FRACTION,
    d.postCounterDepth * HALF,
    palette.buildingCream,
  );

  // Fee Booth: compact medieval hut with an accent sign board.
  const booth = getModel('village-hut-a');
  const boothScale = Math.min(
    d.feeBoothWidth / booth.width,
    d.feeBoothDepth / booth.depth,
  );
  appendModel(lit, 'village-hut-a', {
    x: feeBoothX,
    z: feeBoothZ,
    rotY: Math.PI,
    scale: boothScale,
  });

  const boothSignZ = feeBoothZ - d.feeBoothDepth * HALF - d.feeBoothSignDepth * HALF;
  const boothSignY = d.feeBoothHeight + d.feeBoothSignHeight * HALF;
  lit.addBox(
    feeBoothX,
    boothSignY,
    boothSignZ,
    d.feeBoothSignWidth,
    d.feeBoothSignHeight,
    d.feeBoothSignDepth,
    palette.roofDark,
  );
  glow.addBox(
    feeBoothX,
    boothSignY + d.feeBoothSignHeight * (HALF - SIGN_STRIP_FRACTION * HALF),
    boothSignZ - d.feeBoothSignDepth * HALF,
    d.feeBoothSignWidth,
    d.feeBoothSignHeight * SIGN_STRIP_FRACTION,
    d.feeBoothSignDepth,
    palette.accentPost,
  );
  glow.addBox(
    feeBoothX,
    d.feeBoothHeight * 0.45,
    feeBoothZ - d.feeBoothDepth * HALF - d.feeBoothSignDepth * HALF,
    d.feeBoothWidth * WINDOW_WIDTH_FRACTION,
    d.feeBoothHeight * WINDOW_HEIGHT_FRACTION,
    d.feeBoothSignDepth,
    palette.accentPost,
  );

  return [
    {
      kind: 'building',
      cx: officeX,
      cy: d.postOfficeHeight * HALF,
      cz: officeZ,
      hx: d.postOfficeWidth * HALF,
      hy: d.postOfficeHeight * HALF,
      hz: d.postOfficeDepth * HALF,
    },
    {
      kind: 'prop',
      cx: counterX,
      cy: d.postCounterHeight * HALF,
      cz: counterZ,
      hx: d.postCounterWidth * HALF,
      hy: d.postCounterHeight * HALF,
      hz: d.postCounterDepth * HALF,
    },
    {
      kind: 'building',
      cx: feeBoothX,
      cy: d.feeBoothHeight * HALF,
      cz: feeBoothZ,
      hx: d.feeBoothWidth * HALF,
      hy: d.feeBoothHeight * HALF,
      hz: d.feeBoothDepth * HALF,
    },
  ];
}
