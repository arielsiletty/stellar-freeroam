import { config } from '@core/config';
import {
  buildingColors,
  palette,
  roofColors,
  type PaletteColor,
} from '@world/palette';
import { hashParts, variantChance, variantFromHash, variantIndex, variantInt } from '@world/hash';
import { GeometryBuilder } from '@world/procedural/geometryBuilder';
import type { ContractPlot } from '@world/layout';

const HALF = 0.5;
const HASH_SEED = 'contract-building';
const MAX_DECOR = 3;
const BOARD_POST_INSET_FRACTION = 0.36;
const TRIM_FRACTION = 0.14;
const ANNEX_GAP_FRACTION = 0.5;
const GATE_BEAM_Y_FRACTION = 0.5;

export type ContractBuildingModel =
  | 'counter-tower'
  | 'lock-door-gate'
  | 'message-board'
  | 'ballot-tubes';

export interface ContractBuildingAppearance {
  readonly templateId: string;
  readonly contractId: string;
  readonly model: ContractBuildingModel;
  readonly hash: number;
  readonly height: number;
  readonly bodyColor: PaletteColor;
  readonly roofColor: PaletteColor;
  readonly accentColor: PaletteColor;
  readonly accentSecondary: PaletteColor;
  readonly hasAnnex: boolean;
  readonly decorCount: number;
}

export interface ContractBuildingOptions {
  readonly x: number;
  readonly z: number;
  readonly appearance: ContractBuildingAppearance;
}

const ACCENT_COLORS: readonly PaletteColor[] = [
  palette.accentWallet,
  palette.accentFriendbot,
  palette.accentLedger,
  palette.accentPost,
  palette.accentWorkshop,
  palette.accentObservatory,
  palette.accentSoroswap,
];

const MODEL_BY_TEMPLATE: Readonly<Record<string, ContractBuildingModel>> = {
  counter: 'counter-tower',
  'counter-tower': 'counter-tower',
  'lock-door': 'lock-door-gate',
  'lock-door-gate': 'lock-door-gate',
  'message-board': 'message-board',
  ballot: 'ballot-tubes',
  'ballot-tubes': 'ballot-tubes',
};

/** Resolve the template's building model, falling back deterministically. */
export function resolveContractBuildingModel(templateId: string): ContractBuildingModel {
  return MODEL_BY_TEMPLATE[templateId] ?? 'counter-tower';
}

/**
 * Derive a deterministic building appearance from contract ID + template.
 * Pure FNV hashing keeps colours and decorations identical across devices.
 */
export function contractBuildingAppearance(
  contractId: string,
  templateId: string,
): ContractBuildingAppearance {
  const d = config.districtWorld;
  const hash = hashParts(HASH_SEED, contractId, templateId);
  const hHeight = Math.imul(hash ^ 0x9e3779b1, 0x85ebca6b) >>> 0;
  const hBody = Math.imul(hash ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const hRoof = Math.imul(hash ^ 0x165667b1, 0x9e3779b9) >>> 0;
  const hAccent = Math.imul(hash ^ 0x3c6ef372, 0xa54ff53a) >>> 0;
  const hSecondary = Math.imul(hash ^ 0x510e527f, 0x9b05688c) >>> 0;
  const hAnnex = Math.imul(hash ^ 0x1f83d9ab, 0x5be0cd19) >>> 0;
  const hDecor = Math.imul(hash ^ 0x68e31da4, 0x1b873593) >>> 0;

  const model = resolveContractBuildingModel(templateId);
  const bodyColor =
    buildingColors[variantIndex(hBody, buildingColors.length)] ?? palette.buildingCream;
  const roofColor = roofColors[variantIndex(hRoof, roofColors.length)] ?? palette.roofDark;
  const accentColor = ACCENT_COLORS[variantIndex(hAccent, ACCENT_COLORS.length)] ?? palette.accentWorkshop;
  const accentSecondary =
    ACCENT_COLORS[variantIndex(hSecondary, ACCENT_COLORS.length)] ?? palette.accentWorkshop;

  return {
    templateId,
    contractId,
    model,
    hash,
    height: variantFromHash(
      hHeight,
      d.contractBuildingMinHeight,
      d.contractBuildingMaxHeight,
    ),
    bodyColor,
    roofColor,
    accentColor,
    accentSecondary,
    hasAnnex: variantChance(hAnnex, 0.5),
    decorCount: variantInt(hDecor, 1, MAX_DECOR),
  };
}

/** Build one deterministic contract building on a Contract Park plot. */
export function buildContractBuilding(
  lit: GeometryBuilder,
  glow: GeometryBuilder,
  options: ContractBuildingOptions,
): void {
  const d = config.districtWorld;
  const { x, z, appearance } = options;
  const baseY = d.parkPlotThickness * 2;
  const body = appearance.bodyColor;
  const roof = appearance.roofColor;
  const accent = appearance.accentColor;

  switch (appearance.model) {
    case 'counter-tower': {
      const topHeight = d.contractTowerTopHeight;
      const baseHeight = Math.max(appearance.height - topHeight, topHeight * HALF);
      lit.addBox(
        x,
        baseY + baseHeight * HALF,
        z,
        d.contractBaseWidth,
        baseHeight,
        d.contractBaseDepth,
        body,
      );
      const topY = baseY + baseHeight + topHeight * HALF;
      lit.addBox(x, topY, z, d.contractTowerTopWidth, topHeight, d.contractTowerTopWidth, roof);
      glow.addBox(
        x,
        topY + topHeight * HALF,
        z,
        d.contractTowerTopWidth * HALF,
        d.contractDecorHeight * HALF,
        d.contractTowerTopWidth * HALF,
        accent,
      );
      break;
    }
    case 'lock-door-gate': {
      const pillarHeight = Math.max(
        appearance.height - d.contractGateBeamHeight,
        d.contractGateBeamHeight,
      );
      const halfGate = d.contractGateWidth * HALF;
      for (const side of [-1, 1]) {
        lit.addBox(
          x + side * halfGate,
          baseY + pillarHeight * HALF,
          z,
          d.contractGatePillarWidth,
          pillarHeight,
          d.contractGatePillarWidth,
          body,
        );
      }
      const beamY = baseY + pillarHeight + d.contractGateBeamHeight * GATE_BEAM_Y_FRACTION;
      lit.addBox(
        x,
        beamY,
        z,
        d.contractGateWidth + d.contractGatePillarWidth,
        d.contractGateBeamHeight,
        d.contractGatePillarWidth,
        roof,
      );
      glow.addBox(
        x,
        beamY + d.contractGateBeamHeight * HALF,
        z,
        d.contractGateWidth,
        d.contractDecorHeight * HALF,
        d.contractGatePillarWidth,
        accent,
      );
      lit.addBox(
        x,
        baseY + pillarHeight * 0.35,
        z,
        d.contractGateWidth * 0.4,
        pillarHeight * 0.7,
        d.contractGatePillarWidth * HALF,
        roof,
      );
      break;
    }
    case 'message-board': {
      const postWidth = d.contractBoardThickness * HALF;
      const postOffset = d.contractBoardWidth * BOARD_POST_INSET_FRACTION;
      for (const side of [-1, 1]) {
        lit.addBox(
          x + side * postOffset,
          baseY + d.contractBoardPostHeight * HALF,
          z,
          postWidth,
          d.contractBoardPostHeight,
          postWidth,
          body,
        );
      }
      const boardY = baseY + d.contractBoardPostHeight + d.contractBoardHeight * HALF;
      lit.addBox(
        x,
        boardY,
        z,
        d.contractBoardWidth,
        d.contractBoardHeight,
        d.contractBoardThickness,
        roof,
      );
      glow.addBox(
        x,
        baseY + d.contractBoardPostHeight + d.contractBoardHeight * (HALF - TRIM_FRACTION * HALF),
        z - d.contractBoardThickness * HALF,
        d.contractBoardWidth,
        d.contractBoardHeight * TRIM_FRACTION,
        d.contractBoardThickness,
        accent,
      );
      break;
    }
    case 'ballot-tubes': {
      const count = d.contractTubeCount;
      const span = d.contractTubeSpacing * Math.max(0, count - 1);
      for (let i = 0; i < count; i += 1) {
        const t = count > 1 ? i / (count - 1) - HALF : 0;
        const tubeColor = i % 2 === 0 ? body : roof;
        lit.addCylinder(
          x + t * span,
          baseY,
          z,
          d.contractTubeRadius,
          d.contractTubeRadius,
          d.contractTubeHeight,
          d.contractTubeSides,
          tubeColor,
          true,
          false,
        );
      }
      const baseHeight = Math.max(d.contractAnnexHeight * HALF, d.contractDecorHeight);
      lit.addBox(
        x,
        baseY + baseHeight * HALF,
        z,
        span + d.contractTubeRadius * 2,
        baseHeight,
        d.contractBaseDepth * HALF,
        body,
      );
      glow.addBox(
        x,
        baseY + d.contractTubeHeight,
        z,
        d.contractDecorWidth,
        d.contractDecorHeight,
        d.contractDecorDepth,
        accent,
      );
      break;
    }
  }

  if (appearance.hasAnnex) {
    const annexX =
      x + d.contractBaseWidth * HALF + d.contractAnnexWidth * HALF + d.contractAnnexWidth * ANNEX_GAP_FRACTION;
    lit.addBox(
      annexX,
      baseY + d.contractAnnexHeight * HALF,
      z,
      d.contractAnnexWidth,
      d.contractAnnexHeight,
      d.contractAnnexDepth,
      appearance.accentSecondary,
    );
  }

  for (let i = 0; i < appearance.decorCount; i += 1) {
    const t = appearance.decorCount > 1 ? i / (appearance.decorCount - 1) - HALF : 0;
    glow.addBox(
      x + t * d.contractBaseWidth * HALF,
      baseY + appearance.height,
      z - d.contractBaseDepth * HALF - d.contractDecorDepth * HALF,
      d.contractDecorWidth,
      d.contractDecorHeight,
      d.contractDecorDepth,
      accent,
    );
  }
}

export interface DeployedContractPlacement {
  readonly contractId: string;
  readonly templateId: string;
  readonly plotIndex: number;
}

export interface ContractParkBuilders {
  readonly lit: GeometryBuilder;
  readonly glow: GeometryBuilder;
}

/** Build separate lit and glow builders for all deployed contract buildings. */
export function buildContractParkParts(
  contracts: readonly DeployedContractPlacement[],
  plots: readonly ContractPlot[],
): ContractParkBuilders {
  const lit = new GeometryBuilder();
  const glow = new GeometryBuilder();
  if (plots.length === 0) return { lit, glow };
  for (let i = 0; i < contracts.length; i += 1) {
    const contract = contracts[i];
    if (!contract) continue;
    const plot = plots[contract.plotIndex % plots.length];
    if (!plot) continue;
    buildContractBuilding(lit, glow, {
      x: plot.x,
      z: plot.z,
      appearance: contractBuildingAppearance(contract.contractId, contract.templateId),
    });
  }
  return { lit, glow };
}

/** Build merged geometry for all deployed contracts in Contract Park. */
export function buildContractParkGeometry(
  contracts: readonly DeployedContractPlacement[],
  plots: readonly ContractPlot[],
): ReturnType<GeometryBuilder['build']> {
  const builder = new GeometryBuilder();
  if (plots.length === 0) return builder.build();
  for (let i = 0; i < contracts.length; i += 1) {
    const contract = contracts[i];
    if (!contract) continue;
    const plot = plots[contract.plotIndex % plots.length];
    if (!plot) continue;
    buildContractBuilding(builder, builder, {
      x: plot.x,
      z: plot.z,
      appearance: contractBuildingAppearance(contract.contractId, contract.templateId),
    });
  }
  return builder.build();
}
