import type { MissionTrigger } from '@content/schema';

/** Mission catalog entry consumed by the engine and hint resolver. */
export interface MissionDefinition {
  readonly id: string;
  readonly chapter: number;
  readonly titleKey: string;
  readonly descriptionKey?: string;
  readonly requires: readonly string[];
  readonly trigger: MissionTrigger;
  readonly learningMoment: string;
  readonly reward: string;
}

/** Read-only snapshot of mission progress emitted after state changes. */
export interface MissionProgressSnapshot {
  readonly completed: readonly string[];
  readonly active: string | null;
  readonly badges: readonly string[];
  readonly markers: readonly string[];
}

/** Storage shape used by the mission engine (compatible with localStorage). */
export interface MissionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
