import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { resolveMissionHint } from '@missions/hints';
import type { MissionDefinition } from '@missions/types';
import { TEST_MISSIONS } from './helpers';

function missionById(id: string): MissionDefinition {
  const mission = TEST_MISSIONS.find((entry) => entry.id === id);
  if (!mission) throw new Error(`Missing test mission ${id}`);
  return mission;
}

function anchor(key: string): { readonly x: number; readonly z: number } {
  const found = config.districts.anchors.find((entry) => entry.key === key);
  if (!found) throw new Error(`Missing district anchor ${key}`);
  return { x: found.x, z: found.z };
}

describe('progressive mission hints', () => {
  it('walks the chapter 0 hint through the untouched guide markers', () => {
    const mission = missionById('ch0');
    const first = resolveMissionHint(mission, []);
    expect(first).not.toBeNull();
    expect(first?.x).toBe(config.districtWorld.markerPositions[0]?.x);
    expect(first?.z).toBe(config.districtWorld.markerPositions[0]?.z);
    expect(first?.labelKey).toBe('hint.marker');
    expect(first?.shortHintKey).toBe('hint.ch0.short');

    const second = resolveMissionHint(mission, ['marker-1']);
    expect(second?.x).toBe(config.districtWorld.markerPositions[1]?.x);
    expect(second?.z).toBe(config.districtWorld.markerPositions[1]?.z);

    const third = resolveMissionHint(mission, ['marker-1', 'marker-2']);
    expect(third?.x).toBe(config.districtWorld.markerPositions[2]?.x);
    expect(third?.z).toBe(config.districtWorld.markerPositions[2]?.z);

    expect(resolveMissionHint(mission, ['marker-1', 'marker-2', 'marker-3'])).toBeNull();
  });

  it('does not mutate the marker list', () => {
    const markers = ['marker-1'];
    resolveMissionHint(missionById('ch0'), markers);
    expect(markers).toEqual(['marker-1']);
  });

  it('targets the district anchor for chapters 1 to 3', () => {
    const expected: readonly [string, string][] = [
      ['ch1', 'friendbot'],
      ['ch2', 'post'],
      ['ch3', 'ledger'],
    ];
    for (const [id, key] of expected) {
      const hint = resolveMissionHint(missionById(id), []);
      const point = anchor(key);
      expect(hint).not.toBeNull();
      expect(hint?.x).toBe(point.x);
      expect(hint?.z).toBe(point.z);
      expect(hint?.labelKey).toBe(`district.${key}.name`);
      expect(hint?.shortHintKey).toBe(`hint.${id}.short`);
    }
  });

  it('returns null for a chapter without a world destination', () => {
    const unknown: MissionDefinition = {
      ...missionById('ch0'),
      id: 'unknown',
      chapter: 99,
    };
    expect(resolveMissionHint(unknown, [])).toBeNull();
  });

  it('maps chapters 4 and 5 to the contract workshop', () => {
    const point = anchor('workshop');
    for (const id of ['ch4', 'ch5']) {
      const hint = resolveMissionHint(missionById(id), []);
      expect(hint?.x).toBe(point.x);
      expect(hint?.z).toBe(point.z);
      expect(hint?.labelKey).toBe('district.workshop.name');
    }
  });
});
