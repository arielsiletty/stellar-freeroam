import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import {
  buildContractParkParts,
  buildFountainBurstGeometry,
  buildTowerOfflineOverlayGeometry,
  buildTowerPulseHaloGeometry,
} from '@world/buildings';
import { createCity, summarizeCity } from '@world/city';
import { CITY_LAYOUT } from '@world/layout';
import {
  buildTreeGeometry,
  createCapsuleGeometry,
} from '@world/procedural/primitives';
import { BASE_MATERIAL_COUNT } from '@world/scene';

function countTriangles(geometry: {
  index: { count: number } | null;
  getAttribute(name: string): { count: number };
}): number {
  const position = geometry.getAttribute('position');
  return (geometry.index ? geometry.index.count : position.count) / 3;
}

describe('full district scene budgets (T07.15)', () => {
  const built = createCity();
  const summary = summarizeCity(built);
  const treeTriangles = countTriangles(buildTreeGeometry());
  const capsuleTriangles = countTriangles(createCapsuleGeometry());

  const templates = ['counter', 'lock-door', 'message-board', 'ballot'];
  const maxContracts = CITY_LAYOUT.contractPlots.map((plot, index) => ({
    contractId: `C${index}MAXCONTRACT`,
    templateId: templates[index % templates.length] ?? 'counter',
    plotIndex: plot.index,
  }));
  const parts = buildContractParkParts(maxContracts, CITY_LAYOUT.contractPlots);
  const parkLit = parts.lit.build();
  const parkGlow = parts.glow.build();
  const parkTriangles = countTriangles(parkLit) + countTriangles(parkGlow);
  const burst = buildFountainBurstGeometry();
  const halo = buildTowerPulseHaloGeometry();
  const offline = buildTowerOfflineOverlayGeometry();
  const dynamicTriangles =
    countTriangles(burst) + countTriangles(halo) + countTriangles(offline);

  it('keeps total visible triangles within the 150k budget with all contracts deployed', () => {
    const total =
      summary.staticTriangles +
      treeTriangles * summary.treeCount +
      capsuleTriangles +
      parkTriangles +
      dynamicTriangles;
    expect(parkTriangles).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(config.budgets.maxTriangles);
    parkLit.dispose();
    parkGlow.dispose();
    burst.dispose();
    halo.dispose();
    offline.dispose();
  });

  it('keeps worst-case draw calls within the 150 budget including district overlays', () => {
    const shadows = config.render.maxLights >= 1;
    const chunkMeshes = built.chunks.length * 2;
    const singleMeshes = 4; // ground, trees, capsule, sky
    const districtDynamicMeshes = 5; // burst, halo, offline overlay, contract lit + glow
    const shadowCasters = shadows
      ? built.chunks.length + 2 + 1 // lit chunks, trees, capsule, contract lit
      : 0;
    const worstCaseDrawCalls =
      chunkMeshes + singleMeshes + districtDynamicMeshes + shadowCasters;
    expect(worstCaseDrawCalls).toBeLessThanOrEqual(config.budgets.maxDrawCalls);
    // Only the three base materials are reused by every district object.
    expect(BASE_MATERIAL_COUNT).toBe(3);
    expect(BASE_MATERIAL_COUNT + 1).toBeLessThanOrEqual(config.budgets.maxMaterials);
  });

  it('keeps one merged chunk per district in the 36-chunk grid', () => {
    expect(built.chunks.length).toBe(36);
    for (const chunk of built.chunks) {
      expect(chunk.lit.triangleCount).toBeGreaterThan(0);
    }
    const districtChunks = new Set(
      built.zones.map((zone) => {
        const col = Math.floor((zone.x + config.world.citySize / 2) / config.world.chunkSize);
        const row = Math.floor((zone.z + config.world.citySize / 2) / config.world.chunkSize);
        return `${col}:${row}`;
      }),
    );
    expect(districtChunks.size).toBeGreaterThanOrEqual(6);
  });
});
