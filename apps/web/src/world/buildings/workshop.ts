import { config } from '@core/config';
import { palette } from '@world/palette';
import type { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { StaticBoxSpec } from '@world/physics';
import type { WorkshopLayout } from '@world/layout';

const HALF = 0.5;
const SIGN_STRIP_FRACTION = 0.14;
const SHELF_ITEM_COUNT = 4;
const SHELF_ITEM_WIDTH_FRACTION = 0.16;
const SHELF_ITEM_HEIGHT_FRACTION = 0.75;
const PLOT_INNER_FRACTION = 0.82;
const WINDOW_WIDTH_FRACTION = 0.2;
const WINDOW_HEIGHT_FRACTION = 0.22;

/** Build the Contract Workshop, template shelf and Contract Park plot pads. */
export function buildWorkshop(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: WorkshopLayout,
): readonly StaticBoxSpec[] {
  const d = config.districtWorld;
  const { workshopX, workshopZ, plots } = layout;

  lit.addBox(
    workshopX,
    d.workshopHeight * HALF,
    workshopZ,
    d.workshopWidth,
    d.workshopHeight,
    d.workshopDepth,
    palette.buildingClay,
  );
  lit.addBox(
    workshopX,
    d.workshopHeight + d.workshopRoofHeight * HALF,
    workshopZ,
    d.workshopWidth + d.workshopRoofOverhang * 2,
    d.workshopRoofHeight,
    d.workshopDepth + d.workshopRoofOverhang * 2,
    palette.roofDark,
  );

  const frontZ = workshopZ + d.workshopDepth * HALF;
  glow.addBox(
    workshopX,
    d.workshopHeight * 0.58,
    frontZ + d.workshopRoofOverhang * HALF,
    d.workshopWidth * WINDOW_WIDTH_FRACTION,
    d.workshopHeight * WINDOW_HEIGHT_FRACTION,
    d.workshopRoofOverhang,
    palette.accentWorkshop,
  );
  glow.addBox(
    workshopX,
    d.workshopHeight + d.workshopRoofHeight * HALF,
    frontZ + d.workshopRoofOverhang,
    d.workshopWidth,
    d.workshopRoofHeight * SIGN_STRIP_FRACTION,
    d.workshopRoofOverhang,
    palette.accentWorkshop,
  );

  // Template shelf on the workshop front with four small template tiles.
  const shelfZ = frontZ + d.workshopShelfDepth * HALF;
  lit.addBox(
    workshopX,
    d.workshopShelfOffsetY,
    shelfZ,
    d.workshopShelfWidth,
    d.workshopShelfHeight,
    d.workshopShelfDepth,
    palette.wood,
  );
  const itemWidth = d.workshopShelfWidth * SHELF_ITEM_WIDTH_FRACTION;
  const itemHeight = d.workshopShelfHeight * SHELF_ITEM_HEIGHT_FRACTION;
  const itemSpan = d.workshopShelfWidth * (1 - SHELF_ITEM_WIDTH_FRACTION);
  const itemColors = [
    palette.accentLedger,
    palette.accentPost,
    palette.accentFriendbot,
    palette.accentObservatory,
  ] as const;
  for (let i = 0; i < SHELF_ITEM_COUNT; i += 1) {
    const t = SHELF_ITEM_COUNT > 1 ? i / (SHELF_ITEM_COUNT - 1) - HALF : 0;
    glow.addBox(
      workshopX + t * itemSpan,
      d.workshopShelfOffsetY + d.workshopShelfHeight * HALF + itemHeight * HALF,
      shelfZ,
      itemWidth,
      itemHeight,
      d.workshopShelfDepth * HALF,
      itemColors[i] ?? palette.accentWorkshop,
    );
  }

  // Contract Park plots: empty pads waiting for deployed buildings.
  for (const plot of plots) {
    lit.addBox(
      plot.x,
      d.parkPlotThickness * HALF,
      plot.z,
      plot.size,
      d.parkPlotThickness,
      plot.size,
      palette.plazaTile,
    );
    lit.addBox(
      plot.x,
      d.parkPlotThickness,
      plot.z,
      plot.size * PLOT_INNER_FRACTION,
      d.parkPlotThickness,
      plot.size * PLOT_INNER_FRACTION,
      palette.accentWorkshop,
    );
  }

  return [
    {
      kind: 'building',
      cx: workshopX,
      cy: d.workshopHeight * HALF,
      cz: workshopZ,
      hx: d.workshopWidth * HALF,
      hy: d.workshopHeight * HALF,
      hz: d.workshopDepth * HALF,
    },
  ];
}
