import { config } from '@core/config';
import { palette } from '@world/palette';
import { GeometryBuilder } from '@world/procedural/geometryBuilder';
import { tower } from '@world/procedural/primitives';
import { towerColors } from '@world/tower';
import type { LedgerLayout } from '@world/layout';

const HALF = 0.5;
const SIGN_TRIM_FRACTION = 0.12;

/** Build the ledger-number board on the tower's south face. */
export function buildLedgerSign(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  layout: LedgerLayout,
): void {
  const d = config.districtWorld;
  const x = layout.sign.x;
  const y = layout.sign.y;
  const z = layout.sign.z;
  lit.addBox(
    x,
    y,
    z,
    d.ledgerSignWidth,
    d.ledgerSignBoardHeight,
    d.ledgerSignBoardDepth,
    palette.roofDark,
  );
  glow.addBox(
    x,
    y + d.ledgerSignBoardHeight * (HALF - SIGN_TRIM_FRACTION * HALF),
    z + d.ledgerSignBoardDepth * HALF,
    d.ledgerSignWidth,
    d.ledgerSignBoardHeight * SIGN_TRIM_FRACTION,
    d.ledgerSignBoardDepth,
    palette.accentLedger,
  );
  glow.addBox(
    x,
    y - d.ledgerSignBoardHeight * (HALF - SIGN_TRIM_FRACTION * HALF),
    z + d.ledgerSignBoardDepth * HALF,
    d.ledgerSignWidth,
    d.ledgerSignBoardHeight * SIGN_TRIM_FRACTION,
    d.ledgerSignBoardDepth,
    palette.accentLedger,
  );
}

/** Build a local grey tower overlay shown while the game is offline. */
export function buildTowerOfflineOverlayGeometry(): ReturnType<GeometryBuilder['build']> {
  const g = config.greybox;
  const builder = new GeometryBuilder();
  const colors = towerColors(true);
  tower(builder, builder, {
    x: 0,
    z: 0,
    baseWidth: g.ledgerTowerBaseWidth,
    baseDepth: g.ledgerTowerBaseDepth,
    baseHeight: g.ledgerTowerBaseHeight,
    midWidth: g.ledgerTowerMidWidth,
    midHeight: g.ledgerTowerMidHeight,
    spireWidth: g.ledgerTowerSpireWidth,
    spireHeight: g.ledgerTowerSpireHeight,
    capWidth: g.ledgerTowerCapWidth,
    capHeight: g.ledgerTowerCapHeight,
    bodyColor: colors.bodyColor,
    midColor: colors.midColor,
    spireColor: colors.spireColor,
    accentColor: colors.accentColor,
  });
  return builder.build();
}

/** Build the local pulse halo placed above the tower cap. */
export function buildTowerPulseHaloGeometry(): ReturnType<GeometryBuilder['build']> {
  const d = config.districtWorld;
  const builder = new GeometryBuilder();
  builder.addBox(
    0,
    0,
    0,
    d.towerPulseHaloWidth,
    d.towerPulseHaloHeight,
    d.towerPulseHaloDepth,
    palette.accentLedger,
  );
  return builder.build();
}
