import { config } from '@core/config';
import { palette } from '@world/palette';
import { appendModel, getModel } from '@world/assets/models';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';
import type { ObservatoryLayout } from '@world/layout';

const HALF = 0.5;
const DOME_LOWER_FRACTION = 0.55;
const DOME_TOP_RADIUS_FRACTION = 0.72;
const DOME_UPPER_FRACTION = 0.45;
const TELESCOPE_Y_FRACTION = 0.6;
const SIGN_STRIP_FRACTION = 0.14;
const DOOR_WIDTH_FRACTION = 0.2;
const DOOR_HEIGHT_FRACTION = 0.42;

/** Build the Observatory building, dome and telescope. */
export function buildObservatory(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: ObservatoryLayout,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { x, z } = layout;
  const bodyTop = d.observatoryHeight;

  const towerBase = getModel('castle-tower-base');
  const towerScale = d.observatoryWidth / towerBase.width;
  appendModel(lit, 'castle-tower-base', {
    x,
    z,
    scale: towerScale,
  });
  lit.addBox(
    x,
    bodyTop + d.observatoryRoofHeight * HALF,
    z,
    d.observatoryWidth + d.observatoryRoofOverhang * 2,
    d.observatoryRoofHeight,
    d.observatoryDepth + d.observatoryRoofOverhang * 2,
    palette.roofDark,
  );

  const frontZ = z + d.observatoryDepth * HALF;
  const doorWidth = d.observatoryWidth * DOOR_WIDTH_FRACTION;
  const doorHeight = d.observatoryHeight * DOOR_HEIGHT_FRACTION;
  lit.addBox(
    x,
    doorHeight * HALF,
    frontZ + d.observatoryRoofOverhang * HALF,
    doorWidth,
    doorHeight,
    d.observatoryRoofOverhang,
    palette.wood,
  );
  glow.addBox(
    x,
    bodyTop + d.observatoryRoofHeight * HALF,
    frontZ + d.observatoryRoofOverhang,
    d.observatoryWidth,
    d.observatoryRoofHeight * SIGN_STRIP_FRACTION,
    d.observatoryRoofOverhang,
    palette.accentObservatory,
  );

  const domeBase = bodyTop + d.observatoryRoofHeight;
  const lowerHeight = d.observatoryDomeHeight * DOME_LOWER_FRACTION;
  const upperHeight = d.observatoryDomeHeight * DOME_UPPER_FRACTION;
  const upperRadius = d.observatoryDomeRadius * DOME_TOP_RADIUS_FRACTION;
  lit.addCylinder(
    x,
    domeBase,
    z,
    d.observatoryDomeRadius,
    upperRadius,
    lowerHeight,
    d.observatoryDomeSides,
    palette.buildingMist,
    false,
    false,
  );
  lit.addCylinder(
    x,
    domeBase + lowerHeight,
    z,
    upperRadius,
    0,
    upperHeight,
    d.observatoryDomeSides,
    palette.buildingSand,
    false,
    false,
  );

  // Telescope barrel protruding sideways from the dome with an accent lens.
  const telescopeY = domeBase + d.observatoryDomeHeight * TELESCOPE_Y_FRACTION;
  const telescopeX = x + d.observatoryTelescopeLength * HALF;
  lit.addBox(
    telescopeX,
    telescopeY,
    z,
    d.observatoryTelescopeLength,
    d.observatoryTelescopeWidth,
    d.observatoryTelescopeWidth,
    palette.metal,
  );
  glow.addBox(
    x + d.observatoryTelescopeLength,
    telescopeY,
    z,
    d.observatoryTelescopeWidth * HALF,
    d.observatoryTelescopeWidth,
    d.observatoryTelescopeWidth,
    palette.accentObservatory,
  );

  return [
    {
      kind: 'building',
      cx: x,
      cy: d.observatoryHeight * HALF,
      cz: z,
      hx: (towerBase.width * towerScale) * HALF,
      hy: d.observatoryHeight * HALF,
      hz: (towerBase.depth * towerScale) * HALF,
    },
  ];
}
