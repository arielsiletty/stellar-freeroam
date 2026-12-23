import { config } from '@core/config';
import type { EventBus } from '@core/events';
import { bus as defaultBus } from '@core/events';
import type { Interactable } from '@world/Interactable';
import { InteractionDetector } from './detector';
import { InteractableRegistry } from './registry';

export interface WorldInteractionPrompt {
  readonly id: string;
  readonly verbKey: string;
  readonly requiresHold: boolean;
}

export interface DistrictInteractionRuntimeOptions {
  readonly bus?: EventBus;
  readonly isOffline?: () => boolean;
  readonly onPromptChange?: (prompt: WorldInteractionPrompt | null) => void;
  readonly createPrompt?: (item: Interactable) => WorldInteractionPrompt;
}

/** Locked-interactable explanation notice key (content catalog). */
export const LOCKED_GATE_NOTICE_KEY = 'map.lockedHint';

/**
 * Runtime coordinator for interactable scanning, prompt caching and triggers.
 * `update()` obeys `config.interaction.scanInterval` and reuses its detector
 * buffers; prompt objects are created only when the winning item changes.
 */
export class DistrictInteractionRuntime {
  readonly registry: InteractableRegistry;
  private readonly detector = new InteractionDetector();
  private readonly bus: EventBus;
  private readonly isOffline: () => boolean;
  private readonly onPromptChange: ((prompt: WorldInteractionPrompt | null) => void) | null;
  private readonly createPrompt: (item: Interactable) => WorldInteractionPrompt;
  private scanTimer = 0;
  private prompt: WorldInteractionPrompt | null = null;
  private currentId: string | null = null;

  constructor(
    registry: InteractableRegistry,
    options: DistrictInteractionRuntimeOptions = {},
  ) {
    this.registry = registry;
    this.bus = options.bus ?? defaultBus;
    this.isOffline = options.isOffline ?? (() => false);
    this.onPromptChange = options.onPromptChange ?? null;
    this.createPrompt =
      options.createPrompt ??
      ((item) => ({
        id: item.id,
        verbKey: item.verbKey,
        requiresHold: item.requiresHold,
      }));
  }

  get current(): Interactable | null {
    return this.detector.current;
  }

  get currentPrompt(): WorldInteractionPrompt | null {
    return this.prompt;
  }

  /** Force an immediate scan (used by tests and by teleports). */
  scanNow(
    playerX: number,
    playerZ: number,
    forwardX: number,
    forwardZ: number,
  ): Interactable | null {
    const item = this.detector.scan(
      this.registry.list,
      playerX,
      playerZ,
      forwardX,
      forwardZ,
    );
    this.scanTimer = config.interaction.scanInterval;
    this.syncPrompt(item);
    return item;
  }

  /** Advance the scan timer; rescans when the interval elapses. Allocation-free. */
  update(
    dt: number,
    playerX: number,
    playerZ: number,
    forwardX: number,
    forwardZ: number,
  ): Interactable | null {
    if (!Number.isFinite(dt) || dt < 0) return this.detector.current;
    this.scanTimer -= dt;
    if (this.scanTimer > 0) return this.detector.current;
    this.scanTimer = config.interaction.scanInterval;
    const item = this.detector.scan(
      this.registry.list,
      playerX,
      playerZ,
      forwardX,
      forwardZ,
    );
    this.syncPrompt(item);
    return item;
  }

  /**
   * Trigger the currently focused interactable. Offline blockchain actions are
   * blocked with a clear notice; locked gates explain they are unavailable.
   */
  trigger(): Interactable | null {
    const item = this.detector.current;
    if (!item) return null;
    if (item.requiresHold && this.isOffline()) {
      this.bus.emit({
        type: 'notice',
        level: 'warn',
        key: config.districtWorld.offlineNoticeKey,
      });
      return null;
    }
    this.bus.emit({ type: 'interact', id: item.id, verbKey: item.verbKey });
    if (item.verbKey === 'verb.locked') {
      this.bus.emit({
        type: 'notice',
        level: 'info',
        key: LOCKED_GATE_NOTICE_KEY,
      });
    }
    return item;
  }

  addInteractable(item: Interactable): void {
    this.registry.add(item);
    this.scanTimer = 0;
  }

  removeInteractable(id: string): void {
    this.registry.remove(id);
    if (this.currentId === id) this.scanTimer = 0;
  }

  private syncPrompt(item: Interactable | null): void {
    const nextId = item?.id ?? null;
    if (nextId === this.currentId) return;
    this.currentId = nextId;
    this.prompt = item ? this.createPrompt(item) : null;
    this.onPromptChange?.(this.prompt);
  }
}
