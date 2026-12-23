import type { EventBus, GameEvent } from '@core/events';
import type { Store } from '@core/store';
import {
  clearMissionState,
  loadMissionState,
  saveMissionState,
  type StoredMissionState,
} from './state';
import {
  evaluateTrigger,
  isMarkerInteractable,
  type TriggerContext,
} from './triggers';
import type {
  MissionDefinition,
  MissionProgressSnapshot,
  MissionStorage,
} from './types';

export interface MissionEngineOptions {
  readonly bus: EventBus;
  readonly store: Store;
  readonly storage?: MissionStorage | null;
  readonly missions: readonly MissionDefinition[];
  readonly onProgress?: (snapshot: MissionProgressSnapshot) => void;
}

/**
 * Event-driven mission engine. It owns dependency resolution, trigger
 * evaluation, badge awarding and versioned persistence, and mirrors progress
 * into the shared store for the HUD and journal.
 */
export class MissionEngine {
  private readonly bus: EventBus;
  private readonly store: Store;
  private readonly storage: MissionStorage | null;
  private readonly missions: readonly MissionDefinition[];
  private readonly onProgress: ((snapshot: MissionProgressSnapshot) => void) | undefined;
  private readonly missionById = new Map<string, MissionDefinition>();
  private readonly validBadges = new Set<string>();
  private readonly completed = new Set<string>();
  private readonly badges = new Set<string>();
  private readonly markers = new Set<string>();
  private readonly interactCounts = new Map<string, number>();
  private readonly unsubs: (() => void)[] = [];
  private activeId: string | null = null;
  private disposed = false;

  constructor(options: MissionEngineOptions) {
    this.bus = options.bus;
    this.store = options.store;
    this.storage = options.storage ?? null;
    this.onProgress = options.onProgress;
    this.missions = [...options.missions].sort((a, b) => a.chapter - b.chapter);
    for (const mission of this.missions) {
      if (!this.missionById.has(mission.id)) this.missionById.set(mission.id, mission);
      if (mission.reward.length > 0) this.validBadges.add(mission.reward);
    }

    this.restore();
    this.selectActive();
    this.syncStore();
    this.persist();
    this.emitProgress();
    if (this.activeId !== null) this.emitMission(this.activeId, 'started');

    const onEvent = (event: GameEvent): void => this.handleEvent(event);
    this.unsubs.push(
      this.bus.on('tx', onEvent),
      this.bus.on('interact', onEvent),
      this.bus.on('wallet', onEvent),
      this.bus.on('contract-deployed', onEvent),
      this.bus.on('screen', onEvent),
      this.bus.on('tx-detail-opened', onEvent),
    );
  }

  get active(): string | null {
    return this.activeId;
  }

  getActiveMission(): MissionDefinition | null {
    return this.activeId !== null ? (this.missionById.get(this.activeId) ?? null) : null;
  }

  getMarkers(): readonly string[] {
    return [...this.markers];
  }

  getCompleted(): readonly string[] {
    return [...this.completed];
  }

  getBadges(): readonly string[] {
    return [...this.badges];
  }

  /** True when saved progress proves a funded/active testnet account existed. */
  hasOnChainProgress(): boolean {
    for (const mission of this.missions) {
      if (!this.completed.has(mission.id)) continue;
      if (mission.trigger.event === 'tx' && mission.trigger.state === 'success') return true;
    }
    return false;
  }

  snapshot(): MissionProgressSnapshot {
    return {
      completed: [...this.completed],
      active: this.activeId,
      badges: [...this.badges],
      markers: [...this.markers],
    };
  }

  /** Ensure an active mission exists after onboarding or a reset. */
  ensureActive(): void {
    if (this.disposed) return;
    const changed = this.selectActive();
    this.syncStore();
    this.emitProgress();
    this.persist();
    if (changed && this.activeId !== null) this.emitMission(this.activeId, 'started');
  }

  /** Re-publish current progress to the shared store (used after UI resets). */
  sync(): void {
    if (this.disposed) return;
    this.selectActive();
    this.syncStore();
    this.emitProgress();
  }

  reset(): void {
    if (this.disposed) return;
    this.completed.clear();
    this.badges.clear();
    this.markers.clear();
    this.interactCounts.clear();
    clearMissionState(this.storage);
    this.activeId = null;
    this.selectActive();
    this.syncStore();
    this.emitProgress();
    if (this.activeId !== null) this.emitMission(this.activeId, 'started');
  }

  /** Clear all mission progress (delete-all-data path). */
  clear(): void {
    if (this.disposed) return;
    this.completed.clear();
    this.badges.clear();
    this.markers.clear();
    this.interactCounts.clear();
    clearMissionState(this.storage);
    this.activeId = null;
    this.syncStore();
    this.emitProgress();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubs) unsubscribe();
    this.unsubs.length = 0;
  }

  private restore(): void {
    const stored = loadMissionState(this.storage);
    if (!stored) return;
    for (const id of stored.completed) {
      if (this.missionById.has(id)) this.completed.add(id);
    }
    for (const id of stored.badges) {
      if (this.validBadges.has(id)) this.badges.add(id);
    }
    for (const id of stored.markers) {
      if (isMarkerInteractable(id)) this.markers.add(id);
    }
    for (const [id, count] of Object.entries(stored.interactCounts)) {
      if (count > 0) this.interactCounts.set(id, count);
    }
    if (stored.active !== null) {
      const mission = this.missionById.get(stored.active);
      if (mission && !this.completed.has(mission.id) && this.requirementsMet(mission)) {
        this.activeId = mission.id;
        return;
      }
    }
    // Re-derive any badges implied by completed missions if storage was partial.
    for (const mission of this.missions) {
      if (this.completed.has(mission.id) && mission.reward.length > 0) {
        this.badges.add(mission.reward);
      }
    }
  }

  private requirementsMet(mission: MissionDefinition): boolean {
    for (const requirement of mission.requires) {
      if (!this.completed.has(requirement)) return false;
    }
    return true;
  }

  private selectActive(): boolean {
    if (this.activeId !== null) {
      const active = this.missionById.get(this.activeId);
      if (active && !this.completed.has(active.id) && this.requirementsMet(active)) return false;
    }
    let next: string | null = null;
    for (const mission of this.missions) {
      if (this.completed.has(mission.id)) continue;
      if (!this.requirementsMet(mission)) continue;
      next = mission.id;
      break;
    }
    const changed = next !== this.activeId;
    this.activeId = next;
    return changed;
  }

  private handleEvent(event: GameEvent): void {
    if (this.disposed) return;

    let interactionChanged = false;
    if (event.type === 'interact') {
      if (isMarkerInteractable(event.id) && !this.markers.has(event.id)) {
        this.markers.add(event.id);
        interactionChanged = true;
      }
      const count = this.interactCounts.get(event.id) ?? 0;
      this.interactCounts.set(event.id, count + 1);
      interactionChanged = true;
    }

    const active = this.getActiveMission();
    if (active === null) {
      if (interactionChanged) {
        this.persist();
        this.emitProgress();
      }
      return;
    }

    let matched = false;
    if (this.matches(active.trigger, event)) {
      matched = true;
      this.completeMission(active);
      return;
    }

    if (interactionChanged) {
      this.persist();
      this.emitProgress();
      if (
        active.trigger.event === 'markers' &&
        event.type === 'interact' &&
        isMarkerInteractable(event.id) &&
        !matched
      ) {
        this.bus.emit({ type: 'notice', level: 'info', key: 'hud.markerTouched' });
      }
    }
  }

  private matches(trigger: MissionDefinition['trigger'], event: GameEvent): boolean {
    const context: TriggerContext = {
      markers: this.markers,
      markerCount: this.markers.size,
      interactCounts: this.interactCounts,
      interactCount: (id: string) => this.interactCounts.get(id) ?? 0,
    };
    return evaluateTrigger(trigger, event, context);
  }

  private completeMission(mission: MissionDefinition): void {
    if (this.completed.has(mission.id)) return;
    this.completed.add(mission.id);
    if (mission.reward.length > 0 && this.validBadges.has(mission.reward)) {
      this.badges.add(mission.reward);
    }
    this.activeId = null;
    const previousNext = this.selectActive();
    this.persist();
    this.syncStore();
    this.emitProgress();
    this.emitMission(mission.id, 'completed');
    if (previousNext && this.activeId !== null) {
      this.emitMission(this.activeId, 'started');
    }
  }

  private persistedState(): StoredMissionState {
    const interactCounts: Record<string, number> = {};
    for (const [id, count] of this.interactCounts) interactCounts[id] = count;
    return {
      completed: [...this.completed],
      active: this.activeId,
      badges: [...this.badges],
      markers: [...this.markers],
      interactCounts,
    };
  }

  private persist(): void {
    saveMissionState(this.storage, this.persistedState());
  }

  private syncStore(): void {
    this.store.setMissions({
      completed: [...this.completed],
      active: this.activeId,
      badges: [...this.badges],
    });
  }

  private emitProgress(): void {
    this.onProgress?.(this.snapshot());
  }

  private emitMission(id: string, status: 'started' | 'completed'): void {
    this.bus.emit({ type: 'mission', id, status });
  }
}
