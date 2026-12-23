import { EventBus } from '@core/events';
import { I18n } from '@core/i18n';
import { createStore, type Store } from '@core/store';
import type { MissionDefinition, MissionStorage } from '@missions/types';
import { MockStellarService } from '@stellar/MockStellarService';
import {
  createUiController,
  type MissionEntry,
  type StorageLike,
  type UiCatalogs,
  type UiController,
} from '@ui/index';
import { MissionRuntime } from '@actions/index';

export const TEST_MISSIONS: readonly MissionDefinition[] = [
  {
    id: 'ch0',
    chapter: 0,
    titleKey: 'mission.ch0.title',
    descriptionKey: 'mission.ch0.description',
    requires: [],
    trigger: { event: 'markers', count: 3 },
    learningMoment: 'lm.first-steps',
    reward: 'badge.explorer',
  },
  {
    id: 'ch1',
    chapter: 1,
    titleKey: 'mission.ch1.title',
    descriptionKey: 'mission.ch1.description',
    requires: ['ch0'],
    trigger: { event: 'tx', kind: 'fund', state: 'success' },
    learningMoment: 'lm.account',
    reward: 'badge.resident',
  },
  {
    id: 'ch2',
    chapter: 2,
    titleKey: 'mission.ch2.title',
    descriptionKey: 'mission.ch2.description',
    requires: ['ch1'],
    trigger: { event: 'tx', kind: 'payment', state: 'success' },
    learningMoment: 'lm.payment',
    reward: 'badge.courier',
  },
  {
    id: 'ch3',
    chapter: 3,
    titleKey: 'mission.ch3.title',
    descriptionKey: 'mission.ch3.description',
    requires: ['ch2'],
    trigger: { event: 'tx-detail-opened', kind: 'payment' },
    learningMoment: 'lm.ledger',
    reward: 'badge.witness',
  },
  {
    id: 'ch4',
    chapter: 4,
    titleKey: 'mission.ch4.title',
    descriptionKey: 'mission.ch4.description',
    requires: ['ch3'],
    trigger: { event: 'tx', kind: 'deploy', state: 'success' },
    learningMoment: 'lm.deploy',
    reward: 'badge.builder',
  },
  {
    id: 'ch5',
    chapter: 5,
    titleKey: 'mission.ch5.title',
    descriptionKey: 'mission.ch5.description',
    requires: ['ch4'],
    trigger: { event: 'tx', kind: 'invoke', state: 'success' },
    learningMoment: 'lm.invoke',
    reward: 'badge.engineer',
  },
];

const CARD_IDS: readonly string[] = [
  'lm.first-steps',
  'lm.account',
  'lm.payment',
  'lm.ledger',
  'lm.deploy',
  'lm.invoke',
  'lm.keypair',
  'lm.fee',
  'lm.explorer',
];

const BADGES: readonly string[] = [
  'badge.explorer',
  'badge.resident',
  'badge.courier',
  'badge.witness',
  'badge.builder',
  'badge.engineer',
];

export class MemoryMissionStorage implements MissionStorage, StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

export function makeCatalogs(missions: readonly MissionDefinition[] = TEST_MISSIONS): UiCatalogs {
  const missionEntries: MissionEntry[] = missions.map((mission) => ({
    id: mission.id,
    chapter: mission.chapter,
    titleKey: mission.titleKey,
    ...(mission.descriptionKey !== undefined ? { descriptionKey: mission.descriptionKey } : {}),
    requires: mission.requires,
    trigger: mission.trigger,
    learningMoment: mission.learningMoment,
    reward: mission.reward,
  }));
  return {
    missions: missionEntries,
    badges: BADGES.map((id) => ({ id, nameKey: `${id}.name` })),
    learningCards: CARD_IDS.map((id) => ({
      id,
      titleKey: `${id}.title`,
      bodyKey: `${id}.body`,
    })),
  };
}

export interface HarnessOptions {
  readonly storage?: MemoryMissionStorage | null;
  readonly live?: boolean;
  readonly missions?: readonly MissionDefinition[];
  readonly catalogs?: UiCatalogs;
  readonly initialScreen?: UiController['screen']['value'];
  readonly latencyMs?: number;
}

export interface MissionHarness {
  readonly bus: EventBus;
  readonly store: Store;
  readonly storage: MemoryMissionStorage | null;
  readonly service: MockStellarService;
  readonly controller: UiController;
  readonly runtime: MissionRuntime;
  readonly lockEvents: boolean[];
  settle(): Promise<void>;
  dispose(): void;
}

interface DeferredHarness {
  runtime: MissionRuntime | null;
}

/**
 * Mirror the production composition root: controller first, then the mission
 * runtime, with callbacks wired to the same lifecycle actions.
 */
export function createMissionHarness(options: HarnessOptions = {}): MissionHarness {
  const bus = new EventBus();
  const store = createStore({ locale: 'en' });
  const storage = options.storage === undefined ? new MemoryMissionStorage() : options.storage;
  const missions = options.missions ?? TEST_MISSIONS;
  const catalogs = options.catalogs ?? makeCatalogs(missions);
  const i18n = new I18n({ id: {}, en: {} }, 'en');
  const service = new MockStellarService({
    bus,
    latencyMs: options.latencyMs ?? 0,
    jitterMs: 0,
    manualLedger: true,
  });
  const lockEvents: boolean[] = [];
  const deferred: DeferredHarness = { runtime: null };
  const controller = createUiController({
    store,
    i18n,
    bus,
    catalogs,
    storage,
    initialScreen: options.initialScreen ?? 'title',
    onAdventureStart: () => {
      deferred.runtime?.ensureWallet();
    },
    onRestartAdventure: () => {
      deferred.runtime?.resetMissions();
    },
    onDeleteData: () => {
      deferred.runtime?.clearMissions();
      service.clearLocalData();
    },
    onRetryNetwork: () =>
      deferred.runtime ? deferred.runtime.retryNetwork() : Promise.resolve(false),
    onInputLockChange: (locked) => {
      lockEvents.push(locked);
    },
  });
  const runtime = new MissionRuntime({
    bus,
    store,
    service,
    ui: controller,
    storage,
    missions,
    live: options.live ?? false,
  });
  deferred.runtime = runtime;

  let disposed = false;
  return {
    bus,
    store,
    storage,
    service,
    controller,
    runtime,
    lockEvents,
    async settle(): Promise<void> {
      await settle();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      runtime.dispose();
      controller.dispose();
      service.dispose();
    },
  };
}

export async function settle(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1);
    });
  }
}

export async function waitFor(
  predicate: () => boolean,
  label = 'condition',
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1);
    });
  }
}
