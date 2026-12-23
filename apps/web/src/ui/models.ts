import type { NoticeLevel, ScreenId, TxKind, TxState } from '@core/events';
import type { InterpolationValues } from '@core/i18n';
import type { MissionTrigger } from '@content/schema';

export interface GlossaryTerm {
  readonly id: string;
  readonly termKey: string;
  readonly definitionKey: string;
}

export interface MissionEntry {
  readonly id: string;
  readonly chapter: number;
  readonly titleKey: string;
  readonly descriptionKey?: string;
  readonly requires: readonly string[];
  readonly trigger?: MissionTrigger;
  readonly learningMoment: string;
  readonly reward: string;
}

export interface MissionHint {
  readonly x: number;
  readonly z: number;
  readonly labelKey: string;
  readonly shortHintKey: string | null;
}

export interface BadgeCelebration {
  readonly badgeId: string;
}

/** Player travel mode shown in the HUD. */
export type PlayerMode = 'onFoot' | 'riding' | 'flying';

export interface BadgeEntry {
  readonly id: string;
  readonly nameKey: string;
}

export interface LearningCardLink {
  readonly labelKey: string;
  /** Navigate to an in-game screen when clicked. */
  readonly screen?: ScreenId;
  /** External testnet explorer / docs link. */
  readonly url?: string;
}

export interface LearningCardBehind {
  readonly operationKey: string;
  readonly feeStroops?: string;
  readonly sequence?: string;
  readonly hash?: string;
}

export interface LearningCard {
  readonly id: string;
  readonly titleKey: string;
  readonly bodyKey: string;
  readonly behind?: LearningCardBehind;
  readonly links?: readonly LearningCardLink[];
  readonly termIds?: readonly string[];
}

export interface LearningCardDetail {
  readonly operationKey?: string;
  readonly feeStroops?: string;
  readonly sequence?: string;
  readonly hash?: string;
}

export interface CreditEntry {
  readonly name: string;
  readonly creator?: string;
  readonly license?: string;
  readonly url?: string;
}

export interface UiCatalogs {
  readonly glossary?: readonly GlossaryTerm[];
  readonly missions?: readonly MissionEntry[];
  readonly badges?: readonly BadgeEntry[];
  readonly learningCards?: readonly LearningCard[];
  readonly credits?: readonly CreditEntry[];
}

export interface UiClipboard {
  writeText(text: string): Promise<void> | void;
}

export interface UiAccountAdapter {
  readonly getAddress?: () => string | null;
  readonly getSecret?: () => string | null;
  readonly deleteData?: () => void;
}

export interface MutablePlayerPosition {
  x: number;
  z: number;
}

export type PlayerPositionProvider = (out: MutablePlayerPosition) => void;

export interface UiNotice {
  readonly id: string;
  readonly level: NoticeLevel;
  readonly key: string;
  readonly kind?: TxKind;
  readonly state?: TxState;
  readonly hash?: string;
  readonly errorKey?: string;
  readonly createdAt: number;
}

export interface TxHistoryEntry {
  readonly id: string;
  readonly hash: string;
  readonly kind: TxKind;
  readonly state: TxState;
  readonly amountXlm?: string;
  readonly ledger?: number;
  readonly feeStroops?: string;
  readonly errorKey?: string;
  readonly createdAt: string;
}

export interface UiTxHandle {
  readonly hash: string | null;
  readonly state: TxState;
  readonly kind: TxKind;
  onState(listener: (state: TxState) => void): () => void;
  readonly result: Promise<TxState>;
  cancel?(): void;
}

export interface ActionRequest {
  readonly kind: TxKind;
  readonly titleKey: string;
  readonly effectKey: string;
  readonly costKey: string;
  readonly changeKey: string;
  readonly values?: InterpolationValues;
  readonly amountXlm?: string;
  readonly previewErrorKey?: string;
  readonly run: () => UiTxHandle | Promise<UiTxHandle>;
  /** Re-check status by hash; never resubmits the transaction. */
  readonly onCheckStatus?: (hash: string) => Promise<TxState | undefined> | TxState | undefined;
}

export interface ActiveAction {
  readonly request: ActionRequest;
  readonly phase: 'preview' | 'running' | 'done';
  readonly state: TxState;
  readonly hash: string | null;
  readonly errorKey: string | null;
  readonly checkState: 'idle' | 'checking' | 'checked';
}

export interface ActiveLearningCard {
  readonly card: LearningCard;
  readonly collapsed: boolean;
}

export interface InteractionPrompt {
  readonly id: string;
  readonly verbKey: string;
  readonly requiresHold: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OfflineState {
  readonly status: 'idle' | 'checking' | 'online' | 'offline';
  readonly errorKey: string | null;
  readonly returnScreen: ScreenId;
}
