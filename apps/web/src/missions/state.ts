import type { MissionStorage } from './types';

/** Versioned browser storage key for mission progress. */
export const MISSION_STORAGE_KEY = 'sf:missions:v1';
export const MISSION_STATE_VERSION = 1;

export interface StoredMissionState {
  readonly completed: readonly string[];
  readonly active: string | null;
  readonly badges: readonly string[];
  readonly markers: readonly string[];
  readonly interactCounts: Readonly<Record<string, number>>;
}

export function emptyMissionState(): StoredMissionState {
  return {
    completed: [],
    active: null,
    badges: [],
    markers: [],
    interactCounts: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readUniqueStrings(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0 || seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

function readInteractCounts(value: unknown): Record<string, number> | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key.length === 0) continue;
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return null;
    if (raw > 0) out[key] = raw;
  }
  return out;
}

/** Parse a persisted payload. Unknown versions or malformed shapes return null. */
export function parseMissionState(raw: unknown): StoredMissionState | null {
  if (!isRecord(raw)) return null;
  if (raw['version'] !== MISSION_STATE_VERSION) return null;
  const completed = readUniqueStrings(raw['completed']);
  const badges = readUniqueStrings(raw['badges']);
  if (completed === null || badges === null) return null;
  const activeRaw = raw['active'];
  if (activeRaw !== null && activeRaw !== undefined && typeof activeRaw !== 'string') return null;
  const active =
    typeof activeRaw === 'string' && activeRaw.length > 0 ? activeRaw : null;
  const markers = raw['markers'] === undefined ? [] : readUniqueStrings(raw['markers']);
  if (markers === null) return null;
  const interactCounts = readInteractCounts(raw['interactCounts']);
  if (interactCounts === null) return null;
  return { completed, active, badges, markers, interactCounts };
}

export function loadMissionState(storage: MissionStorage | null): StoredMissionState | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(MISSION_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null || raw.length === 0) return null;
  try {
    return parseMissionState(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function serializeMissionState(state: StoredMissionState): string {
  return JSON.stringify({
    version: MISSION_STATE_VERSION,
    completed: state.completed,
    active: state.active,
    badges: state.badges,
    markers: state.markers,
    interactCounts: state.interactCounts,
  });
}

export function saveMissionState(
  storage: MissionStorage | null,
  state: StoredMissionState,
): void {
  if (!storage) return;
  try {
    storage.setItem(MISSION_STORAGE_KEY, serializeMissionState(state));
  } catch {
    // Storage may be full or blocked; progress still lives in memory.
  }
}

export function clearMissionState(storage: MissionStorage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(MISSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures during cleanup.
  }
}
