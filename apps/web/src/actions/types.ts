import type { ScreenId, TxKind, TxState } from '@core/events';
import type { InterpolationValues } from '@core/i18n';

/** Minimal signal shape shared with the UI controller. */
export interface SignalLike<T> {
  readonly value: T;
}

/** Structural handle contract used by actions (identical to the UI tx handle). */
export interface ActionTxHandle {
  readonly hash: string | null;
  readonly state: TxState;
  readonly kind: TxKind;
  onState(listener: (state: TxState) => void): () => void;
  readonly result: Promise<TxState>;
  cancel?(): void;
}

export type ActionSorobanArg =
  | { readonly type: 'number'; readonly value: string }
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'address'; readonly value: string }
  | { readonly type: 'bool'; readonly value: boolean };

export interface ActionPreview {
  readonly feeStroops: string | null;
  readonly ok: boolean;
  readonly errorKey?: string;
}

/** Structural swap quote used by the action layer (mirrors `SwapQuote`). */
export interface ActionSwapQuote {
  readonly ok: boolean;
  readonly amountIn: string;
  readonly amountOut: string;
  readonly minAmountOut: string;
  readonly amountInStroops: string;
  readonly amountOutStroops: string;
  readonly feeStroops: string | null;
  readonly errorKey?: string;
}

export interface ActionAccount {
  readonly address: string;
  readonly funded: boolean;
  readonly balanceXlm: string;
  readonly sequence: string | null;
}

export interface ActionLedger {
  readonly sequence: number;
  readonly closedAt: string;
}

export interface ActionNetworkStatus {
  readonly reachable: boolean;
  readonly latencyMs: number | null;
}

export interface ActionTxStatus {
  readonly state: TxState;
  readonly ledger?: number;
  readonly feeStroops?: string;
  readonly errorKey?: string;
}

/** Narrow structural port of StellarService used by the action layer. */
export interface ActionServicePort {
  hasWallet(): boolean;
  createWallet(): string;
  getAddress(): string;
  getAccount(): Promise<ActionAccount>;
  fundWithFriendbot(): Promise<ActionTxHandle>;
  sendPayment(to: string, amountXlm: string): Promise<ActionTxHandle>;
  preview(
    kind: 'payment' | 'deploy' | 'invoke',
    target: string,
    args: readonly ActionSorobanArg[],
  ): Promise<ActionPreview>;
  quoteSwap(amountXlm: string): Promise<ActionSwapQuote>;
  swap(amountXlm: string): Promise<ActionTxHandle>;
  getLedger(): Promise<ActionLedger>;
  watchLedger?(listener: (ledger: ActionLedger) => void): () => void;
  networkStatus(): Promise<ActionNetworkStatus>;
  checkTransaction?(hash: string): Promise<ActionTxStatus | undefined>;
}

/** Structural copy of the UI action request so layers do not cross-import. */
export interface ActionRequestLike {
  readonly kind: TxKind;
  readonly titleKey: string;
  readonly effectKey: string;
  readonly costKey: string;
  readonly changeKey: string;
  readonly values?: InterpolationValues;
  readonly amountXlm?: string;
  readonly previewErrorKey?: string;
  readonly run: () => ActionTxHandle | Promise<ActionTxHandle>;
  readonly onCheckStatus?: (hash: string) => Promise<TxState | undefined> | TxState | undefined;
}

export interface LearningCardDetailLike {
  readonly operationKey?: string;
  readonly feeStroops?: string;
  readonly sequence?: string;
  readonly hash?: string;
}

export interface MissionHintLike {
  readonly x: number;
  readonly z: number;
  readonly labelKey: string;
  readonly shortHintKey: string | null;
}

export interface HistoryEntryLike {
  readonly hash: string;
  readonly kind: TxKind;
  readonly state: TxState;
  readonly feeStroops?: string;
  readonly ledger?: number;
  readonly errorKey?: string;
}

/** Narrow UI port used by the interaction orchestrator. */
export interface ActionUiPort {
  readonly screen: SignalLike<ScreenId>;
  readonly action: SignalLike<unknown>;
  openAction(request: ActionRequestLike): void;
  navigate(screen: ScreenId): void;
  showLearningMoment(id: string, detail?: LearningCardDetailLike): boolean;
}

/** Narrow UI port used by the mission runtime. */
export interface RuntimeUiPort extends ActionUiPort {
  readonly history: SignalLike<readonly HistoryEntryLike[]>;
  setMissionHint(hint: MissionHintLike | null): void;
  showBadgeCelebration(badgeId: string): void;
  offerTestnetReset(): void;
}
