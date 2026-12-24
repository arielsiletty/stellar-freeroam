/**
 * Typed event bus — the only sanctioned channel between layers.
 *
 * Layers may import `core/*` and their own layer. They may not import a sibling
 * layer. Anything cross-cutting travels through this bus.
 */

/** The kinds of testnet action the game can trigger. */
export type TxKind = 'fund' | 'payment' | 'deploy' | 'invoke' | 'swap';

/**
 * Lifecycle states of a blockchain action. Matches the PRD action-state table:
 * idle → preparing → signing → submitted → waiting → success | failed | timeout.
 * `unknown` is entered when a submitted transaction's final status cannot be read.
 */
export type TxState =
  | 'idle'
  | 'preparing'
  | 'signing'
  | 'submitted'
  | 'waiting'
  | 'success'
  | 'failed'
  | 'timeout'
  | 'unknown';

export interface TxDetail {
  readonly hash: string;
  readonly kind: TxKind;
  readonly ledger?: number;
  readonly feeStroops?: string;
  /** i18n key for the failure cause, when state is `failed`. */
  readonly errorKey?: string;
}

export type MissionStatus = 'started' | 'completed' | 'failed';

export type NoticeLevel = 'info' | 'warn' | 'error';

export type ScreenId =
  | 'boot'
  | 'title'
  | 'onboarding'
  | 'game'
  | 'pause'
  | 'settings'
  | 'journal'
  | 'map'
  | 'glossary'
  | 'workshop'
  | 'history'
  | 'about'
  | 'offline';

export type PerformanceMode = 'auto' | '60' | '30';

/** Short one-shot sound effects (local assets, gesture-gated). */
export type SfxName =
  | 'step'
  | 'jump'
  | 'land'
  | 'interact'
  | 'click'
  | 'txSubmitted'
  | 'success'
  | 'fail'
  | 'badge';

/** Every event that may cross a layer boundary. */
export type GameEvent =
  | { readonly type: 'tx'; readonly kind: TxKind; readonly state: TxState; readonly detail?: TxDetail }
  | { readonly type: 'ledger'; readonly sequence: number; readonly closedAt: string }
  | { readonly type: 'interact'; readonly id: string; readonly verbKey: string }
  | { readonly type: 'tx-detail-opened'; readonly kind?: TxKind }
  | { readonly type: 'mission'; readonly id: string; readonly status: MissionStatus }
  | { readonly type: 'notice'; readonly level: NoticeLevel; readonly key: string }
  | { readonly type: 'screen'; readonly screen: ScreenId }
  | { readonly type: 'wallet'; readonly address: string; readonly funded: boolean }
  | { readonly type: 'balance'; readonly xlm: string }
  | { readonly type: 'contract-deployed'; readonly contractId: string; readonly templateId: string }
  | { readonly type: 'performance-mode'; readonly mode: PerformanceMode; readonly reason: string }
  | { readonly type: 'quality-changed'; readonly tier: 'low' | 'medium' | 'high' }
  | { readonly type: 'sfx'; readonly name: SfxName }
  | { readonly type: 'learning-card'; readonly open: boolean };

export type EventType = GameEvent['type'];

export type EventOf<T extends EventType> = Extract<GameEvent, { readonly type: T }>;

export type Listener<T extends EventType> = (event: EventOf<T>) => void;

type AnyListener = (event: GameEvent) => void;

interface Entry {
  readonly listener: AnyListener;
  readonly once: boolean;
}

/**
 * Synchronous, strongly typed event bus.
 *
 * `emit` is safe against listeners that unsubscribe during dispatch: the listener
 * list is snapshotted per emission.
 */
export class EventBus {
  private readonly entries = new Map<EventType, Entry[]>();

  on<T extends EventType>(type: T, listener: Listener<T>): () => void {
    return this.add(type, listener as AnyListener, false);
  }

  once<T extends EventType>(type: T, listener: Listener<T>): () => void {
    return this.add(type, listener as AnyListener, true);
  }

  off<T extends EventType>(type: T, listener: Listener<T>): void {
    const list = this.entries.get(type);
    if (!list) return;
    const next = list.filter((entry) => entry.listener !== (listener as AnyListener));
    if (next.length === 0) {
      this.entries.delete(type);
    } else {
      this.entries.set(type, next);
    }
  }

  emit(event: GameEvent): void {
    const list = this.entries.get(event.type);
    if (!list || list.length === 0) return;
    const snapshot = list.slice();
    for (const entry of snapshot) {
      if (entry.once) {
        this.removeEntry(event.type, entry);
      }
      entry.listener(event);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  /** Number of live listeners for a type. Intended for tests and diagnostics. */
  listenerCount(type: EventType): number {
    return this.entries.get(type)?.length ?? 0;
  }

  private add(type: EventType, listener: AnyListener, once: boolean): () => void {
    const list = this.entries.get(type);
    const entry: Entry = { listener, once };
    if (list) {
      list.push(entry);
    } else {
      this.entries.set(type, [entry]);
    }
    return () => this.removeEntry(type, entry);
  }

  private removeEntry(type: EventType, entry: Entry): void {
    const list = this.entries.get(type);
    if (!list) return;
    const index = list.indexOf(entry);
    if (index === -1) return;
    list.splice(index, 1);
    if (list.length === 0) {
      this.entries.delete(type);
    }
  }
}

/** Process-wide bus. Injected into modules so tests can substitute a fresh one. */
export const bus = new EventBus();
