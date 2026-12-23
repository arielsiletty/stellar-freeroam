import { config, type DistrictKey } from '@core/config';
import type { MissionDefinition } from './types';
import { MARKER_ID_PREFIX } from './triggers';

export interface ResolvedMissionHint {
  readonly x: number;
  readonly z: number;
  readonly labelKey: string;
  readonly shortHintKey: string | null;
}

function anchorPoint(key: DistrictKey): { readonly x: number; readonly z: number } | null {
  const anchor = config.districts.anchors.find((entry) => entry.key === key);
  return anchor ? { x: anchor.x, z: anchor.z } : null;
}

/**
 * Resolve the world target and progressive hint copy for a mission. Called
 * only when mission progress changes, never per frame.
 */
export function resolveMissionHint(
  mission: MissionDefinition,
  markers: readonly string[],
): ResolvedMissionHint | null {
  const shortHintKey = `hint.${mission.id}.short`;
  if (mission.chapter === 0) {
    const touched = new Set(markers);
    for (let index = 0; index < config.districtWorld.markerPositions.length; index += 1) {
      const point = config.districtWorld.markerPositions[index];
      if (!point) continue;
      const id = `${MARKER_ID_PREFIX}${index + 1}`;
      if (touched.has(id)) continue;
      return {
        x: point.x,
        z: point.z,
        labelKey: 'hint.marker',
        shortHintKey,
      };
    }
    return null;
  }
  const districtByChapter: Readonly<Record<number, DistrictKey>> = {
    1: 'friendbot',
    2: 'post',
    3: 'ledger',
    4: 'workshop',
    5: 'workshop',
  };
  const key = districtByChapter[mission.chapter];
  if (!key) return null;
  const point = anchorPoint(key);
  if (!point) return null;
  return {
    x: point.x,
    z: point.z,
    labelKey: `district.${key}.name`,
    shortHintKey,
  };
}
