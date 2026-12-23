import { describe, expect, it } from 'vitest';
import { EventBus } from '@core/events';
import { createStore, type Store } from '@core/store';
import { MissionEngine } from '@missions/engine';
import { MISSION_STORAGE_KEY, parseMissionState, serializeMissionState } from '@missions/state';
import type { MissionDefinition, MissionProgressSnapshot } from '@missions/types';
import { MemoryMissionStorage, TEST_MISSIONS } from './helpers';

interface MissionEventRecord {
  readonly id: string;
  readonly status: string;
}

function makeEngine(
  options: {
    readonly bus?: EventBus;
    readonly store?: Store;
    readonly storage?: MemoryMissionStorage | null;
    readonly missions?: readonly MissionDefinition[];
  } = {},
): {
  bus: EventBus;
  store: Store;
  storage: MemoryMissionStorage | null;
  engine: MissionEngine;
  progress: MissionProgressSnapshot[];
  missionEvents: MissionEventRecord[];
  notices: string[];
} {
  const bus = options.bus ?? new EventBus();
  const store = options.store ?? createStore({ locale: 'en' });
  const storage = options.storage === undefined ? new MemoryMissionStorage() : options.storage;
  const progress: MissionProgressSnapshot[] = [];
  const missionEvents: MissionEventRecord[] = [];
  const notices: string[] = [];
  bus.on('mission', (event) => missionEvents.push({ id: event.id, status: event.status }));
  bus.on('notice', (event) => notices.push(event.key));
  const engine = new MissionEngine({
    bus,
    store,
    storage,
    missions: options.missions ?? TEST_MISSIONS,
    onProgress: (snapshot) => progress.push(snapshot),
  });
  return { bus, store, storage, engine, progress, missionEvents, notices };
}

function interact(bus: EventBus, id: string): void {
  bus.emit({ type: 'interact', id, verbKey: 'interact.use' });
}

function touchMarkers(bus: EventBus, ids: readonly string[]): void {
  for (const id of ids) interact(bus, id);
}

function tx(bus: EventBus, kind: 'fund' | 'payment' | 'deploy' | 'invoke', state: 'success' | 'failed' = 'success'): void {
  bus.emit({ type: 'tx', kind, state });
}

describe('mission engine', () => {
  it('starts the first available mission and mirrors it into the store', () => {
    const { bus, engine, store, progress, missionEvents } = makeEngine();
    expect(engine.active).toBe('ch0');
    expect(store.missions.value).toEqual({
      completed: [],
      active: 'ch0',
      badges: [],
    });
    expect(progress[0]).toEqual({
      completed: [],
      active: 'ch0',
      badges: [],
      markers: [],
    });
    expect(missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);

    // A second ensureActive while the mission is still valid emits nothing new.
    engine.ensureActive();
    expect(missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);

    // Reloading the module must not emit a duplicate start from the same snapshot.
    engine.dispose();
    const reloaded = makeEngine({ bus, store });
    expect(reloaded.missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);
    reloaded.engine.dispose();
  });

  it('tracks chapter 0 guide markers event-driven until all three are touched', () => {
    const { bus, engine, store, missionEvents, notices } = makeEngine();

    interact(bus, 'marker-1');
    expect(engine.getMarkers()).toEqual(['marker-1']);
    expect(store.missions.value.completed).toEqual([]);
    expect(engine.active).toBe('ch0');
    expect(notices).toEqual(['hud.markerTouched']);

    interact(bus, 'wall');
    expect(engine.getMarkers()).toEqual(['marker-1']);
    expect(notices).toEqual(['hud.markerTouched']);

    interact(bus, 'marker-2');
    expect(engine.getMarkers()).toEqual(['marker-1', 'marker-2']);
    expect(engine.active).toBe('ch0');

    interact(bus, 'marker-3');
    expect(engine.getMarkers()).toEqual(['marker-1', 'marker-2', 'marker-3']);
    expect(engine.getCompleted()).toEqual(['ch0']);
    expect(engine.getBadges()).toEqual(['badge.explorer']);
    expect(engine.active).toBe('ch1');
    expect(store.missions.value).toEqual({
      completed: ['ch0'],
      active: 'ch1',
      badges: ['badge.explorer'],
    });
    expect(missionEvents).toEqual([
      { id: 'ch0', status: 'started' },
      { id: 'ch0', status: 'completed' },
      { id: 'ch1', status: 'started' },
    ]);
    expect(notices).toEqual(['hud.markerTouched', 'hud.markerTouched']);
  });

  it('ignores events that do not satisfy the active mission trigger', () => {
    const { bus, engine, store } = makeEngine();
    tx(bus, 'payment', 'success');
    tx(bus, 'fund', 'failed');
    interact(bus, 'friendbot-fountain');
    bus.emit({ type: 'wallet', address: 'GABC', funded: true });
    bus.emit({ type: 'screen', screen: 'history' });
    expect(engine.active).toBe('ch0');
    expect(store.missions.value.completed).toEqual([]);
  });

  it('advances the dependency chain chapters 0 through 5 in order', () => {
    const { bus, engine, store, missionEvents } = makeEngine();

    tx(bus, 'payment', 'success');
    expect(engine.active).toBe('ch0');

    touchMarkers(bus, ['marker-1', 'marker-2', 'marker-3']);
    expect(engine.active).toBe('ch1');

    tx(bus, 'fund', 'success');
    expect(engine.active).toBe('ch2');

    tx(bus, 'payment', 'failed');
    expect(engine.active).toBe('ch2');

    tx(bus, 'payment', 'success');
    expect(engine.active).toBe('ch3');

    bus.emit({ type: 'tx-detail-opened', kind: 'fund' });
    expect(engine.active).toBe('ch3');

    bus.emit({ type: 'tx-detail-opened', kind: 'payment' });
    expect(engine.active).toBe('ch4');

    tx(bus, 'deploy', 'success');
    expect(engine.active).toBe('ch5');

    tx(bus, 'invoke', 'success');
    expect(engine.active).toBeNull();

    expect(engine.getCompleted()).toEqual(['ch0', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5']);
    expect(engine.getBadges()).toEqual([
      'badge.explorer',
      'badge.resident',
      'badge.courier',
      'badge.witness',
      'badge.builder',
      'badge.engineer',
    ]);
    expect(store.missions.value).toEqual({
      completed: ['ch0', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5'],
      active: null,
      badges: [
        'badge.explorer',
        'badge.resident',
        'badge.courier',
        'badge.witness',
        'badge.builder',
        'badge.engineer',
      ],
    });
    expect(missionEvents.filter((event) => event.status === 'completed').map((event) => event.id)).toEqual([
      'ch0',
      'ch1',
      'ch2',
      'ch3',
      'ch4',
      'ch5',
    ]);
  });

  it('blocks missions whose dependencies are missing', () => {
    const missions: readonly MissionDefinition[] = [
      {
        id: 'start',
        chapter: 0,
        titleKey: 'mission.start.title',
        requires: [],
        trigger: { event: 'interact', id: 'button' },
        learningMoment: 'lm.start',
        reward: '',
      },
      {
        id: 'orphan',
        chapter: 1,
        titleKey: 'mission.orphan.title',
        requires: ['missing'],
        trigger: { event: 'screen', screen: 'history' },
        learningMoment: 'lm.orphan',
        reward: '',
      },
    ];
    const { bus, engine, store } = makeEngine({ missions });
    expect(engine.active).toBe('start');
    interact(bus, 'button');
    expect(engine.getCompleted()).toEqual(['start']);
    expect(engine.active).toBeNull();
    expect(store.missions.value.active).toBeNull();
  });

  it('tracks repeated interactions with a counted interact trigger', () => {
    const missions: readonly MissionDefinition[] = [
      {
        id: 'lever',
        chapter: 0,
        titleKey: 'mission.lever.title',
        requires: [],
        trigger: { event: 'interact', id: 'lever', count: 2 },
        learningMoment: 'lm.lever',
        reward: 'badge.lever',
      },
    ];
    const { bus, engine, storage } = makeEngine({ missions });
    interact(bus, 'lever');
    expect(engine.active).toBe('lever');
    expect(engine.getCompleted()).toEqual([]);

    // The partial count persists and completes after a reload.
    engine.dispose();
    const reloaded = makeEngine({
      bus: new EventBus(),
      storage,
      missions,
    });
    expect(reloaded.engine.active).toBe('lever');
    interact(reloaded.bus, 'lever');
    expect(reloaded.engine.getCompleted()).toEqual(['lever']);
    expect(reloaded.engine.getBadges()).toEqual(['badge.lever']);
  });

  it('persists progress and restores it after a reload', () => {
    const storage = new MemoryMissionStorage();
    const first = makeEngine({ storage });
    touchMarkers(first.bus, ['marker-1', 'marker-2', 'marker-3']);
    tx(first.bus, 'fund', 'success');
    expect(first.engine.getCompleted()).toEqual(['ch0', 'ch1']);
    expect(first.engine.active).toBe('ch2');

    const stored = parseMissionState(JSON.parse(storage.getItem(MISSION_STORAGE_KEY) ?? 'null') as unknown);
    expect(stored?.completed).toEqual(['ch0', 'ch1']);
    expect(stored?.active).toBe('ch2');
    expect(stored?.badges).toEqual(['badge.explorer', 'badge.resident']);
    expect(stored?.markers).toEqual(['marker-1', 'marker-2', 'marker-3']);
    first.engine.dispose();

    const second = makeEngine({ storage });
    expect(second.engine.getCompleted()).toEqual(['ch0', 'ch1']);
    expect(second.engine.getBadges()).toEqual(['badge.explorer', 'badge.resident']);
    expect(second.engine.getMarkers()).toEqual(['marker-1', 'marker-2', 'marker-3']);
    expect(second.engine.active).toBe('ch2');
    expect(second.store.missions.value).toEqual({
      completed: ['ch0', 'ch1'],
      active: 'ch2',
      badges: ['badge.explorer', 'badge.resident'],
    });
    expect(second.missionEvents).toEqual([{ id: 'ch2', status: 'started' }]);
    second.engine.dispose();
  });

  it('re-derives badges and the active mission when the stored payload is partial', () => {
    const storage = new MemoryMissionStorage();
    storage.setItem(
      MISSION_STORAGE_KEY,
      serializeMissionState({
        completed: ['ch0'],
        active: null,
        badges: [],
        markers: ['marker-1'],
        interactCounts: {},
      }),
    );
    const { engine } = makeEngine({ storage });
    expect(engine.getCompleted()).toEqual(['ch0']);
    expect(engine.getBadges()).toEqual(['badge.explorer']);
    expect(engine.active).toBe('ch1');
    engine.dispose();
  });

  it('ignores unknown saved ids and corrupt storage', () => {
    const storage = new MemoryMissionStorage();
    storage.setItem(
      MISSION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        completed: ['ch0', 'unknown-mission'],
        active: 'unknown-mission',
        badges: ['badge.explorer', 'badge.unknown'],
        markers: ['marker-1', 'not-a-marker'],
        interactCounts: { 'marker-1': 1 },
      }),
    );
    const { engine } = makeEngine({ storage });
    expect(engine.getCompleted()).toEqual(['ch0']);
    expect(engine.getBadges()).toEqual(['badge.explorer']);
    expect(engine.getMarkers()).toEqual(['marker-1']);
    expect(engine.active).toBe('ch1');
    engine.dispose();

    const corrupt = new MemoryMissionStorage();
    corrupt.setItem(MISSION_STORAGE_KEY, 'not-json');
    const fresh = makeEngine({ storage: corrupt });
    expect(fresh.engine.getCompleted()).toEqual([]);
    expect(fresh.store.missions.value.active).toBe('ch0');
    fresh.engine.dispose();
  });

  it('drops a saved active mission whose requirements are no longer met', () => {
    const storage = new MemoryMissionStorage();
    storage.setItem(
      MISSION_STORAGE_KEY,
      serializeMissionState({
        completed: [],
        active: 'ch3',
        badges: [],
        markers: [],
        interactCounts: {},
      }),
    );
    const { engine } = makeEngine({ storage });
    expect(engine.active).toBe('ch0');
    engine.dispose();
  });

  it('reports saved on-chain progress only after a successful transaction mission', () => {
    const { bus, engine } = makeEngine();
    expect(engine.hasOnChainProgress()).toBe(false);
    touchMarkers(bus, ['marker-1', 'marker-2', 'marker-3']);
    expect(engine.hasOnChainProgress()).toBe(false);
    tx(bus, 'fund', 'failed');
    expect(engine.hasOnChainProgress()).toBe(false);
    tx(bus, 'fund', 'success');
    expect(engine.hasOnChainProgress()).toBe(true);
    engine.dispose();
  });

  it('resets progress for a new adventure and clears it when data is deleted', () => {
    const storage = new MemoryMissionStorage();
    const { bus, engine, store, missionEvents } = makeEngine({ storage });
    touchMarkers(bus, ['marker-1', 'marker-2', 'marker-3']);
    tx(bus, 'fund', 'success');
    expect(engine.getCompleted()).toEqual(['ch0', 'ch1']);
    missionEvents.length = 0;

    engine.reset();
    expect(engine.getCompleted()).toEqual([]);
    expect(engine.getBadges()).toEqual([]);
    expect(engine.getMarkers()).toEqual([]);
    expect(engine.active).toBe('ch0');
    expect(store.missions.value).toEqual({ completed: [], active: 'ch0', badges: [] });
    expect(missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);
    expect(storage.getItem(MISSION_STORAGE_KEY)).toBeNull();

    engine.clear();
    expect(engine.getCompleted()).toEqual([]);
    expect(engine.active).toBeNull();
    expect(store.missions.value).toEqual({ completed: [], active: null, badges: [] });
    expect(storage.getItem(MISSION_STORAGE_KEY)).toBeNull();

    engine.ensureActive();
    expect(engine.active).toBe('ch0');
    expect(store.missions.value.active).toBe('ch0');
    engine.dispose();
  });

  it('does not emit mission starts twice for an active mission after ensureActive', () => {
    const { engine, missionEvents } = makeEngine();
    engine.clear();
    missionEvents.length = 0;
    engine.ensureActive();
    expect(engine.active).toBe('ch0');
    expect(missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);
    engine.ensureActive();
    expect(missionEvents).toEqual([{ id: 'ch0', status: 'started' }]);
    engine.dispose();
  });

  it('stops reacting to events once disposed', () => {
    const { bus, engine, store } = makeEngine();
    engine.dispose();
    engine.ensureActive();
    engine.reset();
    engine.clear();
    bus.emit({ type: 'interact', id: 'marker-1', verbKey: 'interact.use' });
    bus.emit({ type: 'interact', id: 'marker-2', verbKey: 'interact.use' });
    bus.emit({ type: 'interact', id: 'marker-3', verbKey: 'interact.use' });
    expect(engine.getCompleted()).toEqual([]);
    expect(store.missions.value.completed).toEqual([]);
  });
});
