import { config } from '@core/config';
import { palette } from '@world/palette';
import type { StaticBoxSpec } from '@world/physics';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { GuideMarkerLayout } from '@world/layout';

const HALF = 0.5;
const TRIM_FRACTION = 0.16;

/** Build the three chapter-0 guide marker signposts. */
export function buildGuideMarkers(
  markers: readonly GuideMarkerLayout[],
  addToBuilder: (x: number, z: number) => { readonly lit: GeometryBuilder; readonly glow: GeometryBuilder },
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const colliders: StaticBoxSpec[] = [];
  for (const marker of markers) {
    const builders = addToBuilder(marker.x, marker.z);
    const litTarget = builders.lit;
    const glowTarget = builders.glow;
    litTarget.addBox(
      marker.x,
      d.markerPostHeight * HALF,
      marker.z,
      d.markerPostWidth,
      d.markerPostHeight,
      d.markerPostWidth,
      palette.wood,
    );
    const boardY = d.markerPostHeight + d.markerBoardHeight * HALF;
    litTarget.addBox(
      marker.x,
      boardY,
      marker.z,
      d.markerBoardWidth,
      d.markerBoardHeight,
      d.markerBoardDepth,
      palette.roofDark,
    );
    glowTarget.addBox(
      marker.x,
      d.markerPostHeight + d.markerBoardHeight * (HALF - TRIM_FRACTION * HALF),
      marker.z - d.markerBoardDepth * HALF,
      d.markerBoardWidth,
      d.markerBoardHeight * TRIM_FRACTION,
      d.markerBoardDepth * HALF,
      palette.accentFriendbot,
    );
    colliders.push({
      kind: 'prop',
      cx: marker.x,
      cy: d.markerPostHeight * HALF,
      cz: marker.z,
      hx: d.markerBoardWidth * HALF,
      hy: d.markerPostHeight * HALF,
      hz: d.markerBoardDepth * HALF,
    });
  }
  return colliders;
}
