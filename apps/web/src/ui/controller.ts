import { signal, type ReadonlySignal } from '@preact/signals';
import { config, type DistrictKey } from '@core/config';
import {
  bus as defaultBus,
  type EventBus,
  type PerformanceMode,
  type ScreenId,
  type TxKind,
  type TxState,
} from '@core/events';
import type { I18n } from '@core/i18n';
import { store as defaultStore, type PlayerProfile, type Store } from '@core/store';
import { DEFAULT_CHARACTER_COLOR, MAX_HISTORY_ENTRIES, MAX_NOTICES, STORAGE_KEYS } from './constants';
import type {
  ActionRequest,
  ActiveAction,
  ActiveLearningCard,
  BadgeCelebration,
  InteractionPrompt,
  LearningCard,
  LearningCardDetail,
  MissionHint,
  OfflineState,
  PlayerMode,
  StorageLike,
  TxHistoryEntry,
  UiAccountAdapter,
  UiCatalogs,
  UiNotice,
  UiTxHandle,
} from './models';

export interface UiControllerOptions {
  readonly store?: Store;
  readonly i18n: I18n;
  readonly bus?: EventBus;
  readonly catalogs?: UiCatalogs;
  readonly storage?: StorageLike | null;
  readonly account?: UiAccountAdapter;
  readonly onAdventureStart?: (profile: PlayerProfile) => void;
  readonly onRestartAdventure?: () => void;
  readonly onDeleteData?: () => void;
  readonly onRetryNetwork?: () => Promise<boolean> | boolean;
  /** Notified whenever the active screen changes (for audio, camera locks, etc.). */
  readonly onScreenChange?: (screen: ScreenId) => void;
  /** Title-screen attract camera hook: true while the title screen is showing. */
  readonly onTitleAttract?: (active: boolean) => void;
  /** Initial screen to show; defaults to `title`. */
  readonly initialScreen?: ScreenId;
  /** Notified when gameplay input should lock (panels/screens open). */
  readonly onInputLockChange?: (locked: boolean) => void;
}

const TERMINAL_STATES: ReadonlySet<TxState> = new Set([
  'success',
  'failed',
  'timeout',
  'unknown',
]);

function isTerminal(state: TxState): boolean {
  return TERMINAL_STATES.has(state);
}

function resolveStorage(provided: StorageLike | null | undefined): StorageLike | null {
  if (provided !== undefined) return provided;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function errorKeyFromUnknown(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const key = record['errorKey'];
    if (typeof key === 'string' && key.length > 0) return key;
  }
  return fallback;
}

/**
 * UI state machine: screen router, HUD notifications, action panel, learning
 * cards, settings-adjacent actions and offline flow. Event-driven; no polling.
 */
export class UiController {
  readonly store: Store;
  readonly i18n: I18n;
  readonly bus: EventBus;
  readonly catalogs: UiCatalogs;
  readonly account: UiAccountAdapter | undefined;

  readonly screen: ReadonlySignal<ScreenId>;
  readonly history: ReadonlySignal<readonly TxHistoryEntry[]>;
  readonly notices: ReadonlySignal<readonly UiNotice[]>;
  readonly action: ReadonlySignal<ActiveAction | null>;
  readonly learning: ReadonlySignal<ActiveLearningCard | null>;
  readonly interactionPrompt: ReadonlySignal<InteractionPrompt | null>;
  readonly destination: ReadonlySignal<string | null>;
  readonly trackedMissionId: ReadonlySignal<string | null>;
  readonly glossaryFocus: ReadonlySignal<string | null>;
  readonly offline: ReadonlySignal<OfflineState>;
  readonly playerPosition: ReadonlySignal<{ readonly x: number; readonly z: number }>;
  readonly missionHint: ReadonlySignal<MissionHint | null>;
  readonly badgeCelebration: ReadonlySignal<BadgeCelebration | null>;
  readonly testnetResetOffer: ReadonlySignal<boolean>;
  /** Camera bearing in radians clockwise from north, for the HUD compass. */
  readonly cameraHeading: ReadonlySignal<number>;
  /** Current travel mode reported by the player rig. */
  readonly playerMode: ReadonlySignal<PlayerMode>;
  /** Districts discovered while exploring. */
  readonly discoveredPlaces: ReadonlySignal<readonly DistrictKey[]>;
  /** Nearest district anchor to the player, or null outside the city. */
  readonly currentPlace: ReadonlySignal<DistrictKey | null>;
  /** Active performance mode reported by the world (auto / 60 / 30). */
  readonly performanceMode: ReadonlySignal<PerformanceMode>;

  private readonly screenSignal = signal<ScreenId>('title');
  private readonly historySignal = signal<readonly TxHistoryEntry[]>([]);
  private readonly noticesSignal = signal<readonly UiNotice[]>([]);
  private readonly actionSignal = signal<ActiveAction | null>(null);
  private readonly learningSignal = signal<ActiveLearningCard | null>(null);
  private readonly promptSignal = signal<InteractionPrompt | null>(null);
  private readonly destinationSignal = signal<string | null>(null);
  private readonly trackedSignal = signal<string | null>(null);
  private readonly glossaryFocusSignal = signal<string | null>(null);
  private readonly offlineSignal = signal<OfflineState>({
    status: 'idle',
    errorKey: null,
    returnScreen: 'title',
  });
  private readonly positionSignal = signal<{ readonly x: number; readonly z: number }>({
    x: config.world.spawnX,
    z: config.world.spawnZ,
  });
  private readonly missionHintSignal = signal<MissionHint | null>(null);
  private readonly badgeCelebrationSignal = signal<BadgeCelebration | null>(null);
  private readonly testnetResetOfferSignal = signal(false);
  private readonly cameraHeadingSignal = signal(0);
  private readonly playerModeSignal = signal<PlayerMode>('onFoot');
  private readonly discoveredSignal = signal<readonly DistrictKey[]>([]);
  private readonly currentPlaceSignal = signal<DistrictKey | null>(null);
  private readonly performanceSignal = signal<PerformanceMode>('auto');

  private readonly storage: StorageLike | null;
  private readonly options: UiControllerOptions;
  private readonly screenStack: ScreenId[] = [];
  private readonly seenLearning = new Set<string>();
  private readonly noticeTimers = new Map<string, number>();
  private readonly txAmounts = new Map<string, string>();
  private readonly disposers: (() => void)[] = [];

  private activeHandle: UiTxHandle | null = null;
  private activeUnsubscribe: (() => void) | null = null;
  private titleAttractActive = false;
  private actionToken = 0;
  private noticeCounter = 0;
  private txCounter = 0;
  private badgeTimer: number | null = null;
  private inputLocked = false;
  private disposed = false;

  constructor(options: UiControllerOptions) {
    this.options = options;
    this.store = options.store ?? defaultStore;
    this.i18n = options.i18n;
    this.bus = options.bus ?? defaultBus;
    this.catalogs = options.catalogs ?? {};
    this.account = options.account;
    this.storage = resolveStorage(options.storage);

    if (options.initialScreen !== undefined) this.screenSignal.value = options.initialScreen;
    this.performanceSignal.value = this.store.settings.value.graphics.performanceMode;
    this.screen = this.screenSignal;
    this.history = this.historySignal;
    this.notices = this.noticesSignal;
    this.action = this.actionSignal;
    this.learning = this.learningSignal;
    this.interactionPrompt = this.promptSignal;
    this.destination = this.destinationSignal;
    this.trackedMissionId = this.trackedSignal;
    this.glossaryFocus = this.glossaryFocusSignal;
    this.offline = this.offlineSignal;
    this.playerPosition = this.positionSignal;
    this.missionHint = this.missionHintSignal;
    this.badgeCelebration = this.badgeCelebrationSignal;
    this.testnetResetOffer = this.testnetResetOfferSignal;
    this.cameraHeading = this.cameraHeadingSignal;
    this.playerMode = this.playerModeSignal;
    this.discoveredPlaces = this.discoveredSignal;
    this.currentPlace = this.currentPlaceSignal;
    this.performanceMode = this.performanceSignal;

    this.loadPersistedState();
    this.updateTitleAttract(this.screenSignal.value === 'title');
    this.syncInputLock();

    this.i18n.setLocale('en');
    this.updateExploration(this.positionSignal.value.x, this.positionSignal.value.z);

    this.disposers.push(
      this.bus.on('tx', (event) => {
        this.handleTxEvent(event.kind, event.state, event.detail);
      }),
      this.bus.on('notice', (event) => {
        this.pushNotice({
          id: `notice-${(this.noticeCounter += 1)}`,
          level: event.level,
          key: event.key,
          createdAt: Date.now(),
        });
      }),
      this.bus.on('ledger', (event) => {
        this.store.setLedger(event.sequence);
      }),
      this.bus.on('balance', (event) => {
        const wallet = this.store.wallet.value;
        this.store.setWallet({ ...wallet, balanceXlm: event.xlm });
      }),
      this.bus.on('wallet', (event) => {
        const wallet = this.store.wallet.value;
        this.store.setWallet({ ...wallet, address: event.address, funded: event.funded });
      }),
      this.bus.on('performance-mode', (event) => {
        this.performanceSignal.value = event.mode;
      }),
    );
  }

  // ---- options / account --------------------------------------------------

  get accountAdapter(): UiAccountAdapter | undefined {
    return this.account;
  }

  getOption(name: keyof UiControllerOptions): UiControllerOptions[keyof UiControllerOptions] {
    return this.options[name];
  }

  // ---- routing ------------------------------------------------------------

  navigate(screen: ScreenId): void {
    if (screen === this.screenSignal.value) return;
    this.screenStack.push(this.screenSignal.value);
    this.setScreen(screen);
  }

  goToRoot(screen: ScreenId): void {
    this.screenStack.length = 0;
    if (screen === this.screenSignal.value) return;
    this.setScreen(screen);
  }

  back(): void {
    const next = this.screenStack.pop() ?? 'title';
    if (next === this.screenSignal.value) return;
    this.setScreen(next);
  }

  handleEscape(): void {
    if (this.disposed) return;
    if (this.actionSignal.value !== null) {
      this.closeAction();
      return;
    }
    if (this.learningSignal.value !== null) {
      this.closeLearningCard();
      return;
    }
    const screen = this.screenSignal.value;
    if (screen === 'offline') {
      this.continueOffline();
      return;
    }
    if (screen === 'game') {
      this.navigate('pause');
      return;
    }
    if (screen === 'title' || screen === 'boot') return;
    this.back();
  }

  private setScreen(screen: ScreenId): void {
    this.screenSignal.value = screen;
    this.updateTitleAttract(screen === 'title');
    this.syncInputLock();
    this.options.onScreenChange?.(screen);
    this.bus.emit({ type: 'screen', screen });
  }

  /**
   * True while gameplay input and the camera should be frozen. Learning cards
   * sit at the side of the screen and never block movement; modal action panels,
   * non-game screens and the reset offer do.
   */
  isInputLocked(): boolean {
    return (
      this.screenSignal.value !== 'game' ||
      this.actionSignal.value !== null ||
      this.testnetResetOfferSignal.value
    );
  }

  private syncInputLock(): void {
    const locked = this.isInputLocked();
    if (locked === this.inputLocked) return;
    this.inputLocked = locked;
    this.options.onInputLockChange?.(locked);
  }

  private updateTitleAttract(active: boolean): void {
    if (this.titleAttractActive === active) return;
    this.titleAttractActive = active;
    this.options.onTitleAttract?.(active);
  }

  // ---- title / onboarding -------------------------------------------------

  hasProfile(): boolean {
    return this.store.player.value.nickname.trim().length > 0;
  }

  startNewAdventure(): void {
    this.navigate('onboarding');
  }

  continueAdventure(): void {
    if (this.hasProfile()) this.goToRoot('game');
    else this.navigate('onboarding');
  }

  completeOnboarding(profile: PlayerProfile): void {
    const trimmed: PlayerProfile = {
      nickname: profile.nickname.trim(),
      bodyColor: profile.bodyColor,
      accessory: profile.accessory,
    };
    this.store.setPlayer(trimmed);
    this.options.onAdventureStart?.(trimmed);
    this.goToRoot('game');
  }

  // ---- HUD ----------------------------------------------------------------

  setInteractionPrompt(prompt: InteractionPrompt | null): void {
    this.promptSignal.value = prompt;
  }

  setPlayerPosition(x: number, z: number): void {
    const current = this.positionSignal.value;
    if (Math.abs(current.x - x) < 0.001 && Math.abs(current.z - z) < 0.001) return;
    this.positionSignal.value = { x, z };
    this.updateExploration(x, z);
  }

  /** Update the camera bearing shown on the HUD compass (radians clockwise from north). */
  setCameraHeading(yaw: number): void {
    const twoPi = Math.PI * 2;
    let normalized = yaw % twoPi;
    if (normalized < 0) normalized += twoPi;
    const current = this.cameraHeadingSignal.value;
    let diff = Math.abs(normalized - current);
    if (diff > Math.PI) diff = twoPi - diff;
    if (diff < config.exploration.headingEpsilon) return;
    this.cameraHeadingSignal.value = normalized;
  }

  /** Update the HUD travel mode from the player rig. */
  setPlayerMode(mode: PlayerMode): void {
    if (this.playerModeSignal.value === mode) return;
    this.playerModeSignal.value = mode;
  }

  private updateExploration(x: number, z: number): void {
    const anchors = config.districts.anchors;
    let nearest: (typeof anchors)[number] | null = null;
    let nearestDistance = Infinity;
    for (const anchor of anchors) {
      const distance = Math.hypot(anchor.x - x, anchor.z - z);
      if (distance < nearestDistance) {
        nearest = anchor;
        nearestDistance = distance;
      }
    }
    const place = nearest !== null && nearestDistance <= config.exploration.discoverRadius ? nearest.key : null;
    if (this.currentPlaceSignal.value !== place) this.currentPlaceSignal.value = place;
    if (place !== null && !this.discoveredSignal.value.includes(place)) {
      this.discoveredSignal.value = [...this.discoveredSignal.value, place];
    }
  }

  setMissionHint(hint: MissionHint | null): void {
    this.missionHintSignal.value = hint;
  }

  showBadgeCelebration(badgeId: string): void {
    if (badgeId.length === 0) return;
    if (this.badgeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.badgeTimer);
      this.badgeTimer = null;
    }
    this.badgeCelebrationSignal.value = { badgeId };
    if (typeof window !== 'undefined') {
      this.badgeTimer = window.setTimeout(() => {
        this.badgeTimer = null;
        this.badgeCelebrationSignal.value = null;
      }, config.ui.toastMs);
    }
  }

  dismissBadgeCelebration(): void {
    if (this.badgeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.badgeTimer);
      this.badgeTimer = null;
    }
    this.badgeCelebrationSignal.value = null;
  }

  offerTestnetReset(): void {
    if (this.testnetResetOfferSignal.value) return;
    this.testnetResetOfferSignal.value = true;
    this.syncInputLock();
  }

  dismissTestnetReset(): void {
    if (!this.testnetResetOfferSignal.value) return;
    this.testnetResetOfferSignal.value = false;
    this.syncInputLock();
  }

  setDestination(id: string | null): void {
    if (id === null) {
      this.destinationSignal.value = null;
      return;
    }
    const anchor = config.districts.anchors.find((entry) => entry.key === id);
    if (!anchor || anchor.locked) return;
    this.destinationSignal.value = id;
  }

  clearDestination(): void {
    this.destinationSignal.value = null;
  }

  setTrackedMission(id: string | null): void {
    this.trackedSignal.value = id;
    if (this.storage) {
      try {
        if (id === null) this.storage.removeItem(STORAGE_KEYS.trackedMission);
        else this.storage.setItem(STORAGE_KEYS.trackedMission, id);
      } catch {
        // Ignore storage failures; tracking still works in memory.
      }
    }
  }

  // ---- notices / history --------------------------------------------------

  dismissNotice(id: string): void {
    const timer = this.noticeTimers.get(id);
    if (timer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timer);
      this.noticeTimers.delete(id);
    }
    this.noticesSignal.value = this.noticesSignal.value.filter((notice) => notice.id !== id);
  }

  clearHistory(): void {
    this.historySignal.value = [];
  }

  private pushNotice(notice: UiNotice): void {
    const existingIndex = this.noticesSignal.value.findIndex((entry) => entry.id === notice.id);
    if (existingIndex >= 0) {
      const next = this.noticesSignal.value.slice();
      next[existingIndex] = notice;
      this.noticesSignal.value = next;
    } else {
      const next = [notice, ...this.noticesSignal.value].slice(0, MAX_NOTICES);
      this.noticesSignal.value = next;
    }
    if (!this.noticeTimers.has(notice.id) && typeof window !== 'undefined') {
      const timer = window.setTimeout(() => {
        this.noticeTimers.delete(notice.id);
        this.noticesSignal.value = this.noticesSignal.value.filter((entry) => entry.id !== notice.id);
      }, config.ui.toastMs);
      this.noticeTimers.set(notice.id, timer);
    }
  }

  private handleTxEvent(
    kind: TxKind,
    state: TxState,
    detail: { readonly hash?: string; readonly ledger?: number; readonly feeStroops?: string; readonly errorKey?: string } | undefined,
  ): void {
    const action = this.actionSignal.value;
    const rawHash = detail?.hash && detail.hash.length > 0 ? detail.hash : null;
    const activeHash = action?.phase === 'running' && action.request.kind === kind ? action.hash : null;
    const hash = rawHash ?? activeHash ?? '';
    const id = hash.length > 0 ? hash : `tx-${(this.txCounter += 1)}`;

    const sameHash =
      action !== null && (action.hash === null || hash === '' || hash === action.hash);
    const matchesAction =
      action !== null &&
      action.request.kind === kind &&
      sameHash &&
      (action.phase === 'running' || (action.phase === 'done' && action.state === state));
    if (matchesAction && action !== null) {
      if (hash.length > 0 && action.request.amountXlm !== undefined) {
        this.txAmounts.set(hash, action.request.amountXlm);
      }
      this.applyActionEvent(state, hash.length > 0 ? hash : action.hash, detail?.errorKey ?? null);
    } else if (hash.length > 0 && action?.request?.amountXlm !== undefined && action.request.kind === kind) {
      this.txAmounts.set(hash, action.request.amountXlm);
    }

    if (hash.length > 0 && kind === 'payment' && !this.txAmounts.has(hash)) {
      // External payment events may omit amounts; leave undefined rather than guess.
    }

    const existing = this.historySignal.value.find((entry) => entry.id === id);
    const amountXlm = hash.length > 0 ? this.txAmounts.get(hash) : undefined;
    const createdAt = existing?.createdAt ?? new Date().toISOString();
    const entry: TxHistoryEntry = {
      id,
      hash,
      kind,
      state,
      createdAt,
      ...(amountXlm !== undefined ? { amountXlm } : {}),
      ...(detail?.ledger !== undefined ? { ledger: detail.ledger } : {}),
      ...(detail?.feeStroops !== undefined ? { feeStroops: detail.feeStroops } : {}),
      ...(detail?.errorKey !== undefined ? { errorKey: detail.errorKey } : {}),
    };
    const rest = this.historySignal.value.filter((candidate) => candidate.id !== id);
    this.historySignal.value = [entry, ...rest].slice(0, MAX_HISTORY_ENTRIES);

    const level = state === 'failed' ? 'error' : state === 'timeout' || state === 'unknown' ? 'warn' : 'info';
    this.pushNotice({
      id: hash.length > 0 ? hash : id,
      level,
      key: `action.state.${state}`,
      kind,
      state,
      ...(hash.length > 0 ? { hash } : {}),
      ...(detail?.errorKey !== undefined ? { errorKey: detail.errorKey } : {}),
      createdAt: Date.now(),
    });
  }

  // ---- action panel -------------------------------------------------------

  openAction(request: ActionRequest): void {
    this.actionToken += 1;
    this.activeUnsubscribe?.();
    this.activeUnsubscribe = null;
    this.activeHandle = null;
    this.actionSignal.value = {
      request,
      phase: 'preview',
      state: 'idle',
      hash: null,
      errorKey: null,
      checkState: 'idle',
    };
    this.syncInputLock();
  }

  async startAction(): Promise<void> {
    const current = this.actionSignal.value;
    if (current === null || current.phase !== 'preview' || current.request.previewErrorKey !== undefined) return;
    if (this.activeHandle !== null) return;
    const token = (this.actionToken += 1);
    const request = current.request;
    this.actionSignal.value = {
      ...current,
      phase: 'running',
      state: 'preparing',
      hash: null,
      errorKey: null,
      checkState: 'idle',
    };
    try {
      const handle = await request.run();
      if (token !== this.actionToken) {
        handle.cancel?.();
        return;
      }
      this.activeHandle = handle;
      const initial: TxState = handle.state === 'idle' ? 'preparing' : handle.state;
      this.applyActionEvent(initial, handle.hash, null);
      if (!isTerminal(initial)) {
        this.activeUnsubscribe = handle.onState((state) => {
          if (token !== this.actionToken) return;
          this.applyActionEvent(state, handle.hash, null);
        });
      }
      void handle.result.then((state) => {
        if (token !== this.actionToken) return;
        this.applyActionEvent(state, handle.hash, null);
      });
    } catch (error: unknown) {
      if (token !== this.actionToken) return;
      this.applyActionEvent('failed', null, errorKeyFromUnknown(error, 'errors.tx.failed'));
    }
  }

  private applyActionEvent(state: TxState, hash: string | null, errorKey: string | null): void {
    const current = this.actionSignal.value;
    if (current === null) return;
    const terminal = isTerminal(state);
    if (hash !== null && hash.length > 0 && current.request.amountXlm !== undefined) {
      this.txAmounts.set(hash, current.request.amountXlm);
    }
    this.actionSignal.value = {
      ...current,
      state,
      hash: hash ?? current.hash,
      errorKey: errorKey ?? current.errorKey,
      phase: terminal ? 'done' : current.phase === 'preview' ? 'running' : current.phase,
    };
    if (terminal) {
      this.activeUnsubscribe?.();
      this.activeUnsubscribe = null;
    }
  }

  async checkActionStatus(): Promise<void> {
    const current = this.actionSignal.value;
    if (current === null || current.hash === null || current.hash.length === 0) return;
    if (current.request.onCheckStatus === undefined) return;
    if (current.state !== 'timeout' && current.state !== 'unknown') return;
    if (current.checkState === 'checking') return;
    this.actionSignal.value = { ...current, checkState: 'checking' };
    try {
      const next = await current.request.onCheckStatus(current.hash);
      const after = this.actionSignal.value;
      if (after === null) return;
      if (next !== undefined) {
        this.actionSignal.value = {
          ...after,
          state: next,
          phase: isTerminal(next) ? 'done' : 'running',
          checkState: 'checked',
        };
      } else {
        this.actionSignal.value = { ...after, checkState: 'checked' };
      }
    } catch {
      const after = this.actionSignal.value;
      if (after !== null) this.actionSignal.value = { ...after, checkState: 'checked' };
    }
  }

  closeAction(): void {
    this.actionToken += 1;
    this.activeUnsubscribe?.();
    this.activeUnsubscribe = null;
    const handle = this.activeHandle;
    this.activeHandle = null;
    handle?.cancel?.();
    this.actionSignal.value = null;
    this.syncInputLock();
  }

  // ---- learning cards -----------------------------------------------------

  showLearningCard(card: LearningCard, detail?: LearningCardDetail): void {
    const merged: LearningCard = detail
      ? {
          ...card,
          behind: {
            operationKey: detail.operationKey ?? card.behind?.operationKey ?? card.titleKey,
            ...(detail.feeStroops !== undefined
              ? { feeStroops: detail.feeStroops }
              : card.behind?.feeStroops !== undefined
                ? { feeStroops: card.behind.feeStroops }
                : {}),
            ...(detail.sequence !== undefined
              ? { sequence: detail.sequence }
              : card.behind?.sequence !== undefined
                ? { sequence: card.behind.sequence }
                : {}),
            ...(detail.hash !== undefined
              ? { hash: detail.hash }
              : card.behind?.hash !== undefined
                ? { hash: card.behind.hash }
                : {}),
          },
        }
      : card;
    const alreadySeen = this.seenLearning.has(card.id);
    if (!alreadySeen) {
      this.seenLearning.add(card.id);
      this.persistLearningSeen();
    }
    this.learningSignal.value = { card: merged, collapsed: alreadySeen };
    this.bus.emit({ type: 'learning-card', open: true });
    this.syncInputLock();
  }

  showLearningMoment(id: string, detail?: LearningCardDetail): boolean {
    const card = this.catalogs.learningCards?.find((entry) => entry.id === id);
    if (!card) {
      if (typeof console !== 'undefined') console.warn(`[ui] missing learning moment "${id}"`);
      return false;
    }
    this.showLearningCard(card, detail);
    return true;
  }

  closeLearningCard(): void {
    if (this.learningSignal.value === null) return;
    this.learningSignal.value = null;
    this.bus.emit({ type: 'learning-card', open: false });
    this.syncInputLock();
  }

  openGlossaryTerm(termId: string): void {
    this.glossaryFocusSignal.value = termId;
    this.closeLearningCard();
    if (this.screenSignal.value !== 'glossary') this.navigate('glossary');
  }

  clearGlossaryFocus(): void {
    this.glossaryFocusSignal.value = null;
  }

  // ---- offline ------------------------------------------------------------

  openOffline(): void {
    const current = this.screenSignal.value === 'offline' ? this.offlineSignal.value.returnScreen : this.screenSignal.value;
    this.store.setOffline(true);
    this.offlineSignal.value = { status: 'offline', errorKey: null, returnScreen: current };
    if (this.screenSignal.value !== 'offline') this.navigate('offline');
  }

  async retryNetwork(): Promise<boolean> {
    const state = this.offlineSignal.value;
    this.offlineSignal.value = { ...state, status: 'checking', errorKey: null };
    let ok = false;
    try {
      if (this.options.onRetryNetwork) {
        ok = await this.options.onRetryNetwork();
      } else if (typeof navigator !== 'undefined') {
        ok = navigator.onLine !== false;
      } else {
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      this.offlineSignal.value = {
        status: 'offline',
        errorKey: 'errors.network.unreachable',
        returnScreen: state.returnScreen,
      };
      return false;
    }
    this.store.setOffline(false);
    this.offlineSignal.value = { status: 'online', errorKey: null, returnScreen: state.returnScreen };
    this.leaveOffline(state.returnScreen);
    return true;
  }

  continueOffline(): void {
    const state = this.offlineSignal.value;
    this.store.setOffline(false);
    this.offlineSignal.value = { ...state, status: 'offline', errorKey: null };
    this.leaveOffline(state.returnScreen);
  }

  private leaveOffline(returnScreen: ScreenId): void {
    const stackIndex = this.screenStack.lastIndexOf('offline');
    if (stackIndex >= 0) this.screenStack.splice(stackIndex, 1);
    if (this.screenSignal.value === 'offline') {
      if (returnScreen === 'offline' || returnScreen === 'boot') this.setScreen('title');
      else this.setScreen(returnScreen);
    }
  }

  // ---- account / settings actions ----------------------------------------

  restartAdventure(): void {
    this.options.onRestartAdventure?.();
    this.dismissBadgeCelebration();
    this.testnetResetOfferSignal.value = false;
    this.missionHintSignal.value = null;
    this.store.setPlayer({ nickname: '', bodyColor: DEFAULT_CHARACTER_COLOR, accessory: 'none' });
    this.store.setMissions({ completed: [], active: null, badges: [] });
    this.store.setLedger(0);
    this.store.setOffline(false);
    this.seenLearning.clear();
    this.persistLearningSeen();
    this.setTrackedMission(null);
    this.clearDestination();
    this.historySignal.value = [];
    this.noticesSignal.value = [];
    this.closeLearningCard();
    this.closeAction();
    this.goToRoot('title');
    this.syncInputLock();
  }

  deleteAllData(): void {
    this.options.onDeleteData?.();
    this.dismissBadgeCelebration();
    this.testnetResetOfferSignal.value = false;
    this.missionHintSignal.value = null;
    this.store.reset();
    this.seenLearning.clear();
    this.setTrackedMission(null);
    this.clearDestination();
    this.historySignal.value = [];
    this.noticesSignal.value = [];
    this.closeLearningCard();
    this.closeAction();
    if (this.storage) {
      try {
        this.storage.removeItem(STORAGE_KEYS.learningSeen);
        this.storage.removeItem(STORAGE_KEYS.trackedMission);
      } catch {
        // Ignore storage failures during cleanup.
      }
    }
    this.i18n.setLocale('en');
    this.goToRoot('title');
    this.syncInputLock();
  }

  // ---- persistence --------------------------------------------------------

  private loadPersistedState(): void {
    if (this.storage) {
      try {
        const rawSeen = this.storage.getItem(STORAGE_KEYS.learningSeen);
        if (rawSeen !== null) {
          const parsed: unknown = JSON.parse(rawSeen);
          if (Array.isArray(parsed)) {
            for (const value of parsed) {
              if (typeof value === 'string') this.seenLearning.add(value);
            }
          }
        }
        const tracked = this.storage.getItem(STORAGE_KEYS.trackedMission);
        if (tracked !== null && tracked.length > 0) this.trackedSignal.value = tracked;
      } catch {
        // Corrupt storage falls back to defaults.
      }
    }
  }

  private persistLearningSeen(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEYS.learningSeen, JSON.stringify([...this.seenLearning]));
    } catch {
      // Ignore storage quota errors; the in-memory set still works.
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.actionToken += 1;
    this.activeUnsubscribe?.();
    this.activeHandle = null;
    this.updateTitleAttract(false);
    if (this.badgeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.badgeTimer);
      this.badgeTimer = null;
    }
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    if (typeof window !== 'undefined') {
      for (const timer of this.noticeTimers.values()) window.clearTimeout(timer);
    }
    this.noticeTimers.clear();
  }
}

export function createUiController(options: UiControllerOptions): UiController {
  return new UiController(options);
}
