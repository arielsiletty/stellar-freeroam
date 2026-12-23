import { config } from '@core/config';
import type { EventBus, EventOf, TxKind } from '@core/events';
import type { Store } from '@core/store';
import { MissionEngine } from '@missions/engine';
import { resolveMissionHint } from '@missions/hints';
import type {
  MissionDefinition,
  MissionProgressSnapshot,
  MissionStorage,
} from '@missions/types';
import { ActionOrchestrator } from './orchestrator';
import { ACTION_LEARNING_CARD } from './specs';
import type {
  ActionAccount,
  ActionServicePort,
  LearningCardDetailLike,
  RuntimeUiPort,
} from './types';

export interface MissionRuntimeOptions {
  readonly bus: EventBus;
  readonly store: Store;
  readonly service: ActionServicePort;
  readonly ui: RuntimeUiPort;
  readonly storage?: MissionStorage | null;
  readonly missions: readonly MissionDefinition[];
  /** Enable live testnet account reset detection. */
  readonly live?: boolean;
  /** Open the workshop screen, optionally focused on a deployed contract. */
  readonly openWorkshop?: (contractId: string | null) => void;
  readonly onDispose?: () => void;
}

/**
 * Composition root for mission progress, action routing, learning moments,
 * HUD hints and testnet account sync. Everything is event-driven; no polling in
 * the frame loop.
 */
export class MissionRuntime {
  readonly engine: MissionEngine;
  readonly orchestrator: ActionOrchestrator;

  private readonly bus: EventBus;
  private readonly store: Store;
  private readonly service: ActionServicePort;
  private readonly ui: RuntimeUiPort;
  private readonly missions: readonly MissionDefinition[];
  private readonly live: boolean;
  private readonly onDispose: (() => void) | undefined;
  private readonly unsubs: (() => void)[] = [];
  private pendingAccount: Promise<ActionAccount | null> | null = null;
  private ledgerUnsubscribe: (() => void) | null = null;
  private inTxEvent = false;
  private missionCompletedDuringTx = false;
  private resetOffered = false;
  private disposed = false;

  constructor(options: MissionRuntimeOptions) {
    this.bus = options.bus;
    this.store = options.store;
    this.service = options.service;
    this.ui = options.ui;
    this.missions = options.missions;
    this.live = options.live ?? false;
    this.onDispose = options.onDispose;

    // Registered before the engine so mission completions caused by a tx event
    // can be detected synchronously by the learning-card listener below.
    this.unsubs.push(
      this.bus.on('tx', () => {
        this.inTxEvent = true;
      }),
    );

    this.engine = new MissionEngine({
      bus: this.bus,
      store: this.store,
      storage: options.storage ?? null,
      missions: this.missions,
      onProgress: (snapshot) => this.updateHint(snapshot),
    });

    this.unsubs.push(
      this.bus.on('mission', (event) => this.handleMissionEvent(event)),
      this.bus.on('tx', (event) => this.handleTxEvent(event)),
      this.bus.on('screen', (event) => {
        if (event.screen !== 'game') return;
        this.engine.ensureActive();
        this.updateHint(this.engine.snapshot());
        void this.refreshAccount();
      }),
    );

    this.orchestrator = new ActionOrchestrator({
      service: this.service,
      ui: this.ui,
      bus: this.bus,
      ...(options.openWorkshop !== undefined ? { openWorkshop: options.openWorkshop } : {}),
    });

    this.updateHint(this.engine.snapshot());
    void this.initialiseService();
  }

  /** Create the wallet if missing, publish its address and fetch account state. */
  ensureWallet(): void {
    if (this.disposed) return;
    try {
      if (!this.service.hasWallet()) {
        const address = this.service.createWallet();
        const wallet = this.store.wallet.value;
        this.store.setWallet({ ...wallet, address });
      }
      void this.refreshAccount();
    } catch {
      // Wallet creation failures surface through actions/offline flow.
    }
  }

  /** Sync wallet/account/ledger from the service; also used after reset checks. */
  async refreshAccount(): Promise<void> {
    if (this.disposed) return;
    const account = await this.fetchAccount();
    if (!account || this.disposed) return;
    const address = account.address.length > 0 ? account.address : null;
    this.store.setWallet({
      address,
      funded: account.funded,
      balanceXlm: account.balanceXlm,
    });
    if (account.address.length > 0) {
      this.bus.emit({
        type: 'wallet',
        address: account.address,
        funded: account.funded,
      });
      this.bus.emit({ type: 'balance', xlm: account.balanceXlm });
    }
    if (this.live && !account.funded && this.engine.hasOnChainProgress() && !this.resetOffered) {
      this.resetOffered = true;
      this.ui.offerTestnetReset();
    }
  }

  /** Reset mission progress for a fresh adventure without replacing the wallet. */
  resetMissions(): void {
    this.resetOffered = false;
    this.engine.reset();
  }

  /** Clear stored mission progress when the player deletes all data. */
  clearMissions(): void {
    this.resetOffered = false;
    this.engine.clear();
  }

  async retryNetwork(): Promise<boolean> {
    try {
      const status = await this.service.networkStatus();
      if (status.reachable) void this.refreshAccount();
      return status.reachable;
    } catch {
      return false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubs) unsubscribe();
    this.unsubs.length = 0;
    this.orchestrator.dispose();
    this.engine.dispose();
    this.ledgerUnsubscribe?.();
    this.ledgerUnsubscribe = null;
    this.onDispose?.();
  }

  private async initialiseService(): Promise<void> {
    try {
      if (this.service.hasWallet()) {
        const address = this.service.getAddress();
        if (address.length > 0) {
          const wallet = this.store.wallet.value;
          if (wallet.address === null) {
            this.store.setWallet({ ...wallet, address });
          }
        }
      }
    } catch {
      // Wallet creation failures surface through actions/offline flow.
    }
    if (this.service.watchLedger) {
      try {
        this.ledgerUnsubscribe = this.service.watchLedger(() => undefined);
      } catch {
        this.ledgerUnsubscribe = null;
      }
    }
    try {
      const snapshot = await this.service.getLedger();
      if (!this.disposed) this.store.setLedger(snapshot.sequence);
    } catch {
      // The ledger HUD keeps its last known value while offline.
    }
    await this.refreshAccount();
  }

  private fetchAccount(): Promise<ActionAccount | null> {
    if (this.pendingAccount) return this.pendingAccount;
    this.pendingAccount = this.service
      .getAccount()
      .then(
        (account) => {
          this.pendingAccount = null;
          return account;
        },
        () => {
          this.pendingAccount = null;
          return null;
        },
      );
    return this.pendingAccount;
  }

  private handleMissionEvent(event: EventOf<'mission'>): void {
    if (event.status !== 'completed') return;
    const mission = this.missions.find((entry) => entry.id === event.id);
    if (!mission) return;
    this.missionCompletedDuringTx = this.inTxEvent;
    this.ui.showBadgeCelebration(mission.reward);
    this.bus.emit({ type: 'notice', level: 'info', key: 'mission.rewardAwarded' });
    const kind = this.missionKind(mission);
    void this.presentLearningCard(mission.learningMoment, kind);
  }

  private handleTxEvent(event: EventOf<'tx'>): void {
    try {
      if (event.state !== 'success') return;
      if (this.missionCompletedDuringTx) {
        // The mission card already covers this transaction.
      } else {
        const cardId = ACTION_LEARNING_CARD[event.kind];
        if (cardId) void this.presentLearningCard(cardId, event.kind);
      }
      void this.refreshAccount();
    } finally {
      this.inTxEvent = false;
      this.missionCompletedDuringTx = false;
    }
  }

  private missionKind(mission: MissionDefinition): TxKind | null {
    if (mission.trigger.event === 'tx') return mission.trigger.kind;
    if (mission.trigger.event === 'tx-detail-opened') return mission.trigger.kind ?? null;
    return null;
  }

  private async presentLearningCard(cardId: string, kind: TxKind | null): Promise<void> {
    const history = this.ui.history.value;
    let entry = kind !== null
      ? history.find((candidate) => candidate.kind === kind && candidate.state === 'success')
      : history.find((candidate) => candidate.state === 'success');
    if (!entry && kind !== null) {
      entry = history.find((candidate) => candidate.state === 'success');
    }
    const hash = entry && entry.hash.length > 0 ? entry.hash : undefined;
    const feeStroops =
      kind !== null
        ? (entry?.feeStroops ?? config.network.baseFeeStroops)
        : entry?.feeStroops;
    let sequence: string | undefined;
    if (kind !== null) {
      const account = await this.fetchAccount();
      if (account && account.sequence !== null && account.sequence.length > 0) {
        sequence = account.sequence;
      }
    }
    if (this.disposed) return;
    const detail: LearningCardDetailLike = {
      ...(feeStroops !== undefined ? { feeStroops } : {}),
      ...(sequence !== undefined ? { sequence } : {}),
      ...(hash !== undefined ? { hash } : {}),
    };
    const hasDetail =
      detail.feeStroops !== undefined || detail.sequence !== undefined || detail.hash !== undefined;
    this.ui.showLearningMoment(cardId, hasDetail ? detail : undefined);
  }

  private updateHint(snapshot: MissionProgressSnapshot): void {
    if (snapshot.active === null) {
      this.ui.setMissionHint(null);
      return;
    }
    const mission = this.missions.find((entry) => entry.id === snapshot.active);
    if (!mission) {
      this.ui.setMissionHint(null);
      return;
    }
    const hint = resolveMissionHint(mission, snapshot.markers);
    this.ui.setMissionHint(hint ?? null);
  }
}
