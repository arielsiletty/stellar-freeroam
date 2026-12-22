import { config, type DistrictKey } from '@core/config';
import {
  DISTRICT_REGISTRY,
  type DistrictDefinition,
} from './districts/registry';

const HALF = 0.5;

/** Horizontal world point (metres). */
export interface LayoutPoint {
  readonly x: number;
  readonly z: number;
}

/** World anchor for a DOM/projected sign label. */
export interface LayoutLabel extends LayoutPoint {
  readonly y: number;
}

export interface FountainLayout {
  readonly x: number;
  readonly z: number;
  readonly interact: LayoutPoint;
  readonly label: LayoutLabel;
}

export interface WalletLayout {
  readonly houseX: number;
  readonly houseZ: number;
  readonly signX: number;
  readonly signZ: number;
  readonly interact: LayoutPoint;
  readonly signLabel: LayoutLabel;
}

export interface PostOfficeLayout {
  readonly officeX: number;
  readonly officeZ: number;
  readonly counterX: number;
  readonly counterZ: number;
  readonly feeBoothX: number;
  readonly feeBoothZ: number;
  readonly postInteract: LayoutPoint;
  readonly feeBoothInteract: LayoutPoint;
  readonly feeBoothSign: LayoutLabel;
}

export interface ContractPlot {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly size: number;
}

export interface WorkshopLayout {
  readonly workshopX: number;
  readonly workshopZ: number;
  readonly interact: LayoutPoint;
  readonly plots: readonly ContractPlot[];
}

export interface ObservatoryLayout {
  readonly x: number;
  readonly z: number;
  readonly interact: LayoutPoint;
}

export interface SoroswapLayout {
  readonly x: number;
  readonly z: number;
  readonly boardX: number;
  readonly boardZ: number;
  readonly interact: LayoutPoint;
  readonly boardLabel: LayoutLabel;
}

export interface LedgerLayout {
  readonly x: number;
  readonly z: number;
  readonly interact: LayoutPoint;
  readonly sign: LayoutLabel;
}

export interface GuideMarkerLayout extends LayoutPoint {
  readonly id: string;
  readonly index: number;
}

export interface DistrictLabelLayout extends LayoutPoint {
  readonly y: number;
  readonly key: DistrictKey;
}

export interface CityLayout {
  readonly citySize: number;
  readonly spawn: LayoutPoint;
  readonly districts: readonly DistrictDefinition[];
  readonly districtLabels: readonly DistrictLabelLayout[];
  readonly fountain: FountainLayout;
  readonly ledger: LedgerLayout;
  readonly wallet: WalletLayout;
  readonly post: PostOfficeLayout;
  readonly workshop: WorkshopLayout;
  readonly observatory: ObservatoryLayout;
  readonly soroswap: SoroswapLayout;
  readonly markers: readonly GuideMarkerLayout[];
  readonly contractPlots: readonly ContractPlot[];
}

export interface MapDistrictMarker {
  readonly key: DistrictKey;
  readonly nameKey: string;
  readonly roleKey: string;
  readonly descriptionKey: string;
  readonly icon: string;
  readonly glyph: string;
  readonly accent: string;
  readonly x: number;
  readonly z: number;
  readonly leftPercent: number;
  readonly topPercent: number;
  readonly locked: boolean;
  readonly beacon: boolean;
}

export interface DistrictMapData {
  readonly citySize: number;
  readonly spawn: LayoutPoint;
  readonly spawnLeftPercent: number;
  readonly spawnTopPercent: number;
  readonly districts: readonly MapDistrictMarker[];
  readonly markers: readonly GuideMarkerLayout[];
  readonly contractPlots: readonly ContractPlot[];
}

function districtPoint(key: DistrictKey): LayoutPoint {
  const district = DISTRICT_REGISTRY.find((entry) => entry.key === key);
  if (!district) throw new Error(`Missing district anchor: ${key}`);
  return { x: district.x, z: district.z };
}

function labelAt(x: number, y: number, z: number): LayoutLabel {
  return { x, y, z };
}

function landmarkTopFor(key: DistrictKey): number {
  const d = config.districtWorld;
  const offset = d.districtLabelHeightOffset;
  switch (key) {
    case 'friendbot':
      return (
        d.fountainBasinHeight +
        d.fountainPedestalHeight +
        d.fountainBowlHeight +
        d.fountainJetHeight +
        offset
      );
    case 'ledger': {
      const g = config.greybox;
      return (
        g.ledgerTowerBaseHeight +
        g.ledgerTowerMidHeight +
        g.ledgerTowerSpireHeight +
        g.ledgerTowerCapHeight +
        offset
      );
    }
    case 'wallet':
      return d.walletHouseHeight + d.walletHouseRoofHeight + offset;
    case 'post':
      return (
        Math.max(
          d.postOfficeHeight + d.postOfficeRoofHeight,
          d.feeBoothHeight + d.feeBoothRoofHeight,
        ) + offset
      );
    case 'workshop':
      return d.workshopHeight + d.workshopRoofHeight + offset;
    case 'observatory':
      return (
        d.observatoryHeight +
        d.observatoryRoofHeight +
        d.observatoryDomeHeight +
        offset
      );
    case 'soroswap':
      return d.soroswapPillarHeight + d.soroswapGateBeamHeight + offset;
  }
}

/** Build the complete static layout for Kota Pertama's districts. */
export function createCityLayout(): CityLayout {
  const d = config.districtWorld;
  const spawn: LayoutPoint = { x: config.world.spawnX, z: config.world.spawnZ };

  const friendbotAnchor = districtPoint('friendbot');
  const fountainX = friendbotAnchor.x;
  const fountainZ = friendbotAnchor.z + d.fountainOffsetZ;
  const fountain: FountainLayout = {
    x: fountainX,
    z: fountainZ,
    interact: { x: fountainX, z: fountainZ + d.fountainInteractOffsetZ },
    label: labelAt(
      fountainX,
      d.fountainBasinHeight +
        d.fountainPedestalHeight +
        d.fountainBowlHeight +
        d.fountainJetHeight +
        d.districtLabelHeightOffset,
      fountainZ,
    ),
  };

  const ledgerAnchor = districtPoint('ledger');
  const ledger: LedgerLayout = {
    x: ledgerAnchor.x,
    z: ledgerAnchor.z,
    interact: { x: ledgerAnchor.x, z: ledgerAnchor.z + d.ledgerInteractOffsetZ },
    sign: labelAt(
      ledgerAnchor.x,
      d.ledgerSignHeight,
      ledgerAnchor.z + d.ledgerSignOffsetZ,
    ),
  };

  const walletAnchor = districtPoint('wallet');
  const walletHouseX = walletAnchor.x + d.walletHouseOffsetX;
  const walletHouseZ = walletAnchor.z + d.walletHouseOffsetZ;
  const walletSignX = walletAnchor.x + d.walletSignOffsetX;
  const walletSignZ = walletAnchor.z + d.walletSignOffsetZ;
  const wallet: WalletLayout = {
    houseX: walletHouseX,
    houseZ: walletHouseZ,
    signX: walletSignX,
    signZ: walletSignZ,
    interact: {
      x: walletAnchor.x + d.walletInteractOffsetX,
      z: walletAnchor.z + d.walletInteractOffsetZ,
    },
    signLabel: labelAt(
      walletSignX,
      d.walletSignPostHeight + d.walletSignBoardHeight * HALF,
      walletSignZ,
    ),
  };

  const postAnchor = districtPoint('post');
  const officeX = postAnchor.x + d.postOfficeOffsetX;
  const officeZ = postAnchor.z + d.postOfficeOffsetZ;
  const feeBoothX = postAnchor.x + d.feeBoothOffsetX;
  const feeBoothZ = postAnchor.z + d.feeBoothOffsetZ;
  const feeBoothSignZ = feeBoothZ - d.feeBoothDepth * HALF - d.feeBoothSignDepth * HALF;
  const post: PostOfficeLayout = {
    officeX,
    officeZ,
    counterX: postAnchor.x + d.postCounterOffsetX,
    counterZ: postAnchor.z + d.postCounterOffsetZ,
    feeBoothX,
    feeBoothZ,
    postInteract: {
      x: postAnchor.x + d.postInteractOffsetX,
      z: postAnchor.z + d.postInteractOffsetZ,
    },
    feeBoothInteract: {
      x: postAnchor.x + d.feeBoothInteractOffsetX,
      z: postAnchor.z + d.feeBoothInteractOffsetZ,
    },
    feeBoothSign: labelAt(
      feeBoothX,
      d.feeBoothHeight + d.feeBoothSignHeight * HALF,
      feeBoothSignZ,
    ),
  };

  const workshopAnchor = districtPoint('workshop');
  const workshopX = workshopAnchor.x + d.workshopOffsetX;
  const workshopZ = workshopAnchor.z + d.workshopOffsetZ;
  const contractPlots: ContractPlot[] = [];
  for (let row = 0; row < d.parkRows; row += 1) {
    for (let col = 0; col < d.parkColumns; col += 1) {
      contractPlots.push({
        index: row * d.parkColumns + col,
        x: workshopAnchor.x + d.parkOriginOffsetX + col * d.parkSpacingX,
        z: workshopAnchor.z + d.parkOriginOffsetZ + row * d.parkSpacingZ,
        size: d.parkPlotSize,
      });
    }
  }
  const workshop: WorkshopLayout = {
    workshopX,
    workshopZ,
    interact: {
      x: workshopAnchor.x + d.workshopInteractOffsetX,
      z: workshopAnchor.z + d.workshopInteractOffsetZ,
    },
    plots: contractPlots,
  };

  const observatoryAnchor = districtPoint('observatory');
  const observatory: ObservatoryLayout = {
    x: observatoryAnchor.x + d.observatoryOffsetX,
    z: observatoryAnchor.z + d.observatoryOffsetZ,
    interact: {
      x: observatoryAnchor.x + d.observatoryInteractOffsetX,
      z: observatoryAnchor.z + d.observatoryInteractOffsetZ,
    },
  };

  const soroswapAnchor = districtPoint('soroswap');
  const boardX = soroswapAnchor.x + d.soroswapBoardOffsetX;
  const boardZ = soroswapAnchor.z + d.soroswapBoardOffsetZ;
  const soroswap: SoroswapLayout = {
    x: soroswapAnchor.x,
    z: soroswapAnchor.z,
    boardX,
    boardZ,
    interact: {
      x: soroswapAnchor.x + d.soroswapInteractOffsetX,
      z: soroswapAnchor.z + d.soroswapInteractOffsetZ,
    },
    boardLabel: labelAt(
      boardX,
      d.soroswapBoardPostHeight + d.soroswapBoardHeight * HALF,
      boardZ,
    ),
  };

  const markers: GuideMarkerLayout[] = d.markerPositions.map((point, index) => ({
    id: `marker-${index + 1}`,
    index,
    x: point.x,
    z: point.z,
  }));

  const districtLabels: DistrictLabelLayout[] = DISTRICT_REGISTRY.map((district) => {
    const label =
      district.key === 'friendbot'
        ? fountain.label
        : district.key === 'ledger'
          ? labelAt(ledger.x, landmarkTopFor('ledger'), ledger.z)
          : district.key === 'wallet'
            ? labelAt(
                walletHouseX,
                landmarkTopFor('wallet'),
                walletHouseZ,
              )
            : district.key === 'post'
              ? labelAt(
                  officeX,
                  landmarkTopFor('post'),
                  officeZ,
                )
              : district.key === 'workshop'
                ? labelAt(
                    workshopX,
                    landmarkTopFor('workshop'),
                    workshopZ,
                  )
                : district.key === 'observatory'
                  ? labelAt(
                      observatory.x,
                      landmarkTopFor('observatory'),
                      observatory.z,
                    )
                  : labelAt(
                      soroswap.x,
                      landmarkTopFor('soroswap'),
                      soroswap.z,
                    );
    return {
      key: district.key,
      x: label.x,
      y: label.y,
      z: label.z,
    };
  });

  return {
    citySize: config.world.citySize,
    spawn,
    districts: DISTRICT_REGISTRY,
    districtLabels,
    fountain,
    ledger,
    wallet,
    post,
    workshop,
    observatory,
    soroswap,
    markers,
    contractPlots,
  };
}

/** Project a world X/Z point into map percentages (north = -Z at top). */
export function mapPointPercent(
  x: number,
  z: number,
  citySize: number = config.world.citySize,
): LayoutPoint {
  const half = citySize * HALF;
  return {
    x: Math.min(100, Math.max(0, ((x + half) / citySize) * 100)),
    z: Math.min(100, Math.max(0, ((z + half) / citySize) * 100)),
  };
}

/** Generate the map view model from a city layout (for UI map/minimap). */
export function createDistrictMapData(
  layout: CityLayout = createCityLayout(),
): DistrictMapData {
  const spawnPercent = mapPointPercent(layout.spawn.x, layout.spawn.z, layout.citySize);
  return {
    citySize: layout.citySize,
    spawn: layout.spawn,
    spawnLeftPercent: spawnPercent.x,
    spawnTopPercent: spawnPercent.z,
    districts: layout.districts.map((district) => {
      const point = mapPointPercent(district.x, district.z, layout.citySize);
      return {
        key: district.key,
        nameKey: district.nameKey,
        roleKey: district.roleKey,
        descriptionKey: district.descriptionKey,
        icon: district.icon,
        glyph: district.glyph,
        accent: `#${district.accent.getHexString()}`,
        x: district.x,
        z: district.z,
        leftPercent: point.x,
        topPercent: point.z,
        locked: district.locked,
        beacon: district.beacon,
      };
    }),
    markers: layout.markers,
    contractPlots: layout.contractPlots,
  };
}

/** Shared static layout instance (plain immutable data). */
export const CITY_LAYOUT: CityLayout = createCityLayout();
/** Shared map data derived from `CITY_LAYOUT`. */
export const DISTRICT_MAP_DATA: DistrictMapData = createDistrictMapData(CITY_LAYOUT);
