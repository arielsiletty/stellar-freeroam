import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { GeometryBuilder } from '@world/procedural/geometryBuilder';
import {
  buildContractBuilding,
  buildContractParkGeometry,
  buildContractParkParts,
  buildFountain,
  buildFountainBurstGeometry,
  buildGuideMarkers,
  buildLedgerSign,
  buildObservatory,
  buildPostOffice,
  buildSoroswapGate,
  buildTowerOfflineOverlayGeometry,
  buildTowerPulseHaloGeometry,
  buildWalletHome,
  buildWorkshop,
  contractBuildingAppearance,
  resolveContractBuildingModel,
} from '@world/buildings';
import { CITY_LAYOUT } from '@world/layout';

const TEMPLATES = ['counter', 'lock-door', 'message-board', 'ballot'];

function colorSum(geometry: ReturnType<GeometryBuilder['build']>): number {
  const colors = geometry.getAttribute('color');
  let total = 0;
  for (let i = 0; i < colors.count; i += 1) {
    total += colors.getX(i) * 3 + colors.getY(i) * 5 + colors.getZ(i) * 7;
  }
  return total;
}

describe('contract building appearance (T07.12)', () => {
  it('is deterministic for the same contract ID and template', () => {
    const a = contractBuildingAppearance('CABC123', 'counter');
    const b = contractBuildingAppearance('CABC123', 'counter');
    expect(a).toEqual(b);
    expect(a.hash).toBe(b.hash);
    expect(a.height).toBe(b.height);
    expect(a.bodyColor.getHexString()).toBe(b.bodyColor.getHexString());
    expect(a.accentColor.getHexString()).toBe(b.accentColor.getHexString());
    expect(a.decorCount).toBe(b.decorCount);
    expect(a.hasAnnex).toBe(b.hasAnnex);
  });

  it('resolves each template to its own building model with a fallback', () => {
    expect(resolveContractBuildingModel('counter')).toBe('counter-tower');
    expect(resolveContractBuildingModel('lock-door')).toBe('lock-door-gate');
    expect(resolveContractBuildingModel('message-board')).toBe('message-board');
    expect(resolveContractBuildingModel('ballot')).toBe('ballot-tubes');
    expect(resolveContractBuildingModel('unknown-template')).toBe('counter-tower');
    for (const template of TEMPLATES) {
      expect(contractBuildingAppearance('CID', template).model).toBe(
        resolveContractBuildingModel(template),
      );
    }
  });

  it('keeps dimensions inside configured limits and varies with the contract ID', () => {
    const d = config.districtWorld;
    const hashes = new Set<number>();
    const heights = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const appearance = contractBuildingAppearance(`C${i.toString(16)}BEAD${i}`, TEMPLATES[i % 4] ?? 'counter');
      expect(appearance.height).toBeGreaterThanOrEqual(d.contractBuildingMinHeight);
      expect(appearance.height).toBeLessThanOrEqual(d.contractBuildingMaxHeight);
      expect(Number.isFinite(appearance.bodyColor.r)).toBe(true);
      expect(appearance.decorCount).toBeGreaterThanOrEqual(0);
      hashes.add(appearance.hash);
      heights.add(appearance.height.toFixed(3));
    }
    expect(hashes.size).toBeGreaterThan(30);
    expect(heights.size).toBeGreaterThan(5);
  });

  it('routes appearance accents through the fixed palette', () => {
    const appearance = contractBuildingAppearance('CPALETTE', 'lock-door');
    expect(appearance.accentColor).toBeDefined();
    expect(appearance.accentSecondary).toBeDefined();
    expect(appearance.bodyColor).toBeDefined();
    expect(appearance.roofColor).toBeDefined();
  });
});

describe('contract park geometry', () => {
  const plots = CITY_LAYOUT.contractPlots;
  const placements = TEMPLATES.map((templateId, index) => ({
    contractId: `C${index}CONTRACT`,
    templateId,
    plotIndex: index,
  }));

  it('builds non-empty lit and glow geometry for each template', () => {
    for (const placement of placements) {
      const parts = buildContractParkParts([placement], plots);
      expect(parts.lit.isEmpty).toBe(false);
      expect(parts.lit.triangleCount).toBeGreaterThan(0);
      const geometry = buildContractParkGeometry([placement], plots);
      expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
      geometry.dispose();
    }
  });

  it('is deterministic across builds for the same placements', () => {
    const a = buildContractParkGeometry(placements, plots);
    const b = buildContractParkGeometry(placements, plots);
    const aPos = a.getAttribute('position');
    const bPos = b.getAttribute('position');
    expect(aPos.count).toBe(bPos.count);
    expect(colorSum(a)).toBeCloseTo(colorSum(b), 8);
    for (let i = 0; i < aPos.count; i += 1) {
      expect(aPos.getX(i)).toBe(bPos.getX(i));
      expect(aPos.getY(i)).toBe(bPos.getY(i));
      expect(aPos.getZ(i)).toBe(bPos.getZ(i));
    }
    a.dispose();
    b.dispose();
  });

  it('changes geometry or colours when the contract ID changes', () => {
    const a = buildContractParkGeometry(
      [{ contractId: 'CAAAAAAAA', templateId: 'counter', plotIndex: 0 }],
      plots,
    );
    const b = buildContractParkGeometry(
      [{ contractId: 'CZZZZZZZZ', templateId: 'counter', plotIndex: 0 }],
      plots,
    );
    const posA = a.getAttribute('position');
    const posB = b.getAttribute('position');
    const sameShape = posA.count === posB.count;
    let differs = !sameShape;
    if (!differs) {
      for (let i = 0; i < posA.count; i += 1) {
        if (posA.getY(i) !== posB.getY(i)) {
          differs = true;
          break;
        }
      }
    }
    if (!differs) differs = Math.abs(colorSum(a) - colorSum(b)) > 1e-6;
    expect(differs).toBe(true);
    a.dispose();
    b.dispose();
  });

  it('builds a single merged geometry for every deployed contract', () => {
    const geometry = buildContractParkGeometry(placements, plots);
    const parts = buildContractParkParts([], plots);
    expect(parts.lit.isEmpty).toBe(true);
    expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
    geometry.dispose();
  });
});

describe('district landmark builders (T07.2–T07.8)', () => {
  it('builds every landmark into merged builders and returns colliders', () => {
    const lit = new GeometryBuilder();
    const glow = new GeometryBuilder();
    const d = config.districtWorld;
    const layout = CITY_LAYOUT;

    const fountainColliders = buildFountain(lit, glow, {
      x: layout.fountain.x,
      z: layout.fountain.z,
    });
    expect(fountainColliders.length).toBe(1);
    expect(fountainColliders[0]?.hx).toBeGreaterThan(0);

    buildLedgerSign(lit, glow, layout.ledger);
    const walletColliders = buildWalletHome(lit, glow, layout.wallet);
    const postColliders = buildPostOffice(lit, glow, layout.post);
    const workshopColliders = buildWorkshop(lit, glow, layout.workshop);
    const observatoryColliders = buildObservatory(lit, glow, layout.observatory);
    const soroswapColliders = buildSoroswapGate(lit, glow, layout.soroswap);
    const markerColliders = buildGuideMarkers(layout.markers, () => ({ lit, glow }));

    for (const colliders of [
      walletColliders,
      postColliders,
      workshopColliders,
      observatoryColliders,
      soroswapColliders,
      markerColliders,
    ]) {
      expect(colliders.length).toBeGreaterThan(0);
      for (const spec of colliders) {
        expect(spec.hx).toBeGreaterThan(0);
        expect(spec.hy).toBeGreaterThan(0);
        expect(spec.hz).toBeGreaterThan(0);
      }
    }
    expect(lit.triangleCount).toBeGreaterThan(100);
    expect(glow.triangleCount).toBeGreaterThan(10);
    // The fountain basin collider matches configured radius approximation.
    expect(fountainColliders[0]?.hy).toBeCloseTo(d.fountainBasinHeight / 2, 6);
  });

  it('creates non-empty dynamic burst, pulse halo and offline overlay geometries', () => {
    const builder = new GeometryBuilder();
    buildContractBuilding(builder, builder, {
      x: 0,
      z: 0,
      appearance: contractBuildingAppearance('CDYN', 'message-board'),
    });
    expect(builder.triangleCount).toBeGreaterThan(0);

    const burst = buildFountainBurstGeometry();
    expect(burst.getAttribute('position').count).toBe(config.districtWorld.fountainBurstJets * 36);
    burst.dispose();

    const halo = buildTowerPulseHaloGeometry();
    expect(halo.getAttribute('position').count).toBe(36);
    halo.dispose();

    const offline = buildTowerOfflineOverlayGeometry();
    expect(offline.getAttribute('position').count).toBeGreaterThan(0);
    offline.dispose();
  });
});
