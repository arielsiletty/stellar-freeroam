import { describe, expect, it } from 'vitest';
import {
  MISSION_STATE_VERSION,
  MISSION_STORAGE_KEY,
  clearMissionState,
  emptyMissionState,
  loadMissionState,
  parseMissionState,
  saveMissionState,
  serializeMissionState,
  type StoredMissionState,
} from '@missions/state';
import { MemoryMissionStorage } from './helpers';

const VALID: StoredMissionState = {
  completed: ['ch0', 'ch1'],
  active: 'ch2',
  badges: ['badge.explorer', 'badge.resident'],
  markers: ['marker-1', 'marker-2', 'marker-3'],
  interactCounts: { 'marker-1': 1, lever: 2 },
};

describe('mission state persistence', () => {
  it('uses a versioned storage key', () => {
    expect(MISSION_STORAGE_KEY).toBe('sf:missions:v1');
    expect(MISSION_STATE_VERSION).toBe(1);
  });

  it('round-trips a valid state through serialization', () => {
    const raw = serializeMissionState(VALID);
    expect(JSON.parse(raw)).toEqual({
      version: MISSION_STATE_VERSION,
      ...VALID,
    });
    expect(parseMissionState(JSON.parse(raw) as unknown)).toEqual(VALID);
  });

  it('returns an empty state when nothing is stored', () => {
    expect(emptyMissionState()).toEqual({
      completed: [],
      active: null,
      badges: [],
      markers: [],
      interactCounts: {},
    });
  });

  it('rejects malformed payloads and unknown versions', () => {
    expect(parseMissionState(null)).toBeNull();
    expect(parseMissionState('string')).toBeNull();
    expect(parseMissionState([])).toBeNull();
    expect(parseMissionState({})).toBeNull();
    expect(parseMissionState({ version: 2, completed: [], badges: [] })).toBeNull();
    expect(parseMissionState({ version: 1, completed: 'ch0', badges: [] })).toBeNull();
    expect(parseMissionState({ version: 1, completed: [], badges: {} })).toBeNull();
    expect(parseMissionState({ version: 1, completed: [], badges: [], active: 7 })).toBeNull();
    expect(parseMissionState({ version: 1, completed: [], badges: [], markers: 'bad' })).toBeNull();
    expect(parseMissionState({ version: 1, completed: [], badges: [], markers: [1] })?.markers).toEqual([]);
    expect(
      parseMissionState({
        version: 1,
        completed: [],
        badges: [],
        interactCounts: { lever: -1 },
      }),
    ).toBeNull();
    expect(
      parseMissionState({
        version: 1,
        completed: [],
        badges: [],
        interactCounts: { lever: 1.5 },
      }),
    ).toBeNull();
    expect(
      parseMissionState({
        version: 1,
        completed: [],
        badges: [],
        interactCounts: { lever: '1' },
      }),
    ).toBeNull();
  });

  it('deduplicates ids, drops empty strings and defaults optional collections', () => {
    expect(
      parseMissionState({
        version: 1,
        completed: ['ch0', 'ch0', '', 4, 'ch1'],
        badges: ['badge.explorer', 'badge.explorer'],
        active: '',
        interactCounts: { lever: 0, door: 2 },
      }),
    ).toEqual({
      completed: ['ch0', 'ch1'],
      active: null,
      badges: ['badge.explorer'],
      markers: [],
      interactCounts: { door: 2 },
    });
  });

  it('loads, saves and clears state through storage', () => {
    const storage = new MemoryMissionStorage();
    expect(loadMissionState(storage)).toBeNull();

    saveMissionState(storage, VALID);
    expect(storage.getItem(MISSION_STORAGE_KEY)).not.toBeNull();
    expect(loadMissionState(storage)).toEqual(VALID);

    clearMissionState(storage);
    expect(storage.getItem(MISSION_STORAGE_KEY)).toBeNull();
    expect(loadMissionState(storage)).toBeNull();
  });

  it('ignores corrupt JSON and storage failures', () => {
    const storage = new MemoryMissionStorage();
    storage.setItem(MISSION_STORAGE_KEY, '{not json');
    expect(loadMissionState(storage)).toBeNull();
    storage.setItem(MISSION_STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(loadMissionState(storage)).toBeNull();

    expect(loadMissionState(null)).toBeNull();
    saveMissionState(null, VALID);
    clearMissionState(null);

    const throwing = {
      getItem(): string | null {
        throw new Error('blocked');
      },
      setItem(): void {
        throw new Error('quota');
      },
      removeItem(): void {
        throw new Error('blocked');
      },
    };
    expect(loadMissionState(throwing)).toBeNull();
    expect(() => saveMissionState(throwing, VALID)).not.toThrow();
    expect(() => clearMissionState(throwing)).not.toThrow();
  });
});
