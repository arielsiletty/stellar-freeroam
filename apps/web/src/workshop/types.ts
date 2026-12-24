import type {
  ActionRequestLike,
  ActionTxStatus,
} from '@actions/types';
import type {
  ContractCallResult,
  DeployedContract,
  LedgerSnapshot,
  PreviewOptions,
  PreviewResult,
  SorobanValue,
  TxHandle,
  TxStatusResult,
} from '@stellar/StellarService';

export type { SorobanValue } from '@stellar/StellarService';

export type TemplateFieldType = 'address' | 'number' | 'string' | 'bool';

export interface TemplateField {
  readonly name: string;
  readonly type: TemplateFieldType;
  readonly labelKey: string;
  readonly required: boolean;
  readonly defaultSource?: 'wallet';
  readonly format?: 'stellar-address';
  readonly default?: string | boolean;
  readonly min?: string;
  readonly max?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly lengthUnit?: 'utf8-bytes';
}

export type TemplateAuth = 'owner' | 'voter' | 'none';

export interface TemplateFunction {
  readonly name: string;
  readonly labelKey: string;
  readonly mutates: boolean;
  readonly auth: TemplateAuth;
  readonly args: readonly TemplateField[];
  readonly returns: string;
}

export interface TemplateInvoke {
  readonly fn: string;
  readonly args: readonly TemplateField[];
}

export type ContractBuildingModelName =
  | 'counter-tower'
  | 'lock-door-gate'
  | 'message-board'
  | 'ballot-tubes';

export interface TemplateDefinition {
  readonly id: string;
  readonly name: string;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly version: string;
  readonly wasmFile: string;
  readonly wasmHash: string;
  readonly wasmSize: number;
  readonly sourceFile: string;
  readonly schema: { readonly fields: readonly TemplateField[] };
  readonly functions: readonly TemplateFunction[];
  readonly invoke: TemplateInvoke;
  readonly buildingModel: ContractBuildingModelName;
  readonly learningCardId: string;
  readonly invokeLearningCardId: string;
}

export interface TemplateManifest {
  readonly schemaVersion: 1;
  readonly network: 'testnet';
  readonly templates: readonly TemplateDefinition[];
}

/** Error carrying an i18n key so UI can show cause and next step. */
export class WorkshopError extends Error {
  readonly errorKey: string;

  constructor(errorKey: string, message: string) {
    super(message);
    this.name = 'WorkshopError';
    this.errorKey = errorKey;
  }
}

export interface FieldValidation {
  readonly ok: boolean;
  readonly errorKey?: string;
  readonly normalized?: string;
  readonly value?: SorobanValue;
}

export interface FormValidation {
  readonly ok: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly values: Readonly<Record<string, string>>;
  readonly args: readonly SorobanValue[];
}

export interface PreviewState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly feeStroops?: string | null;
  readonly errorKey?: string;
}

export interface ReadbackState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly value?: SorobanValue;
  readonly errorKey?: string;
}

export interface NearbyContractValue {
  readonly contractId: string;
  readonly templateId: string;
  readonly fn: string;
  readonly value?: SorobanValue;
  readonly errorKey?: string;
  readonly distance: number;
}

/** Narrow service contract used by the workshop runtime. */
export interface WorkshopServicePort {
  hasWallet(): boolean;
  getAddress(): string;
  deployTemplate(
    templateId: string,
    wasmHash: string,
    wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle>;
  getDeployedContracts(): readonly DeployedContract[];
  invoke(
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle>;
  preview(
    kind: 'payment' | 'deploy' | 'invoke',
    target: string,
    args: readonly SorobanValue[],
    options?: PreviewOptions,
  ): Promise<PreviewResult>;
  readContract(
    contractId: string,
    fn: string,
    args?: readonly SorobanValue[],
  ): Promise<ContractCallResult>;
  getLedger?(): Promise<LedgerSnapshot>;
  watchLedger?(listener: (ledger: LedgerSnapshot) => void): () => void;
}

export interface WorkshopFetcherResponse {
  readonly ok: boolean;
  readonly status?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export type WorkshopFetcher = (input: string) => Promise<WorkshopFetcherResponse>;

export interface WasmBundle {
  readonly bytes: Uint8Array;
  readonly base64: string;
  readonly hash: string;
}

export interface DeployActionValues {
  readonly templateName: string;
  readonly fee: string;
}

export interface InvokeActionValues {
  readonly contract: string;
  readonly function: string;
  readonly fee: string;
}

export type WorkshopActionRequest = ActionRequestLike;

export type WorkshopTxStatus = TxStatusResult;
export type WorkshopTxHandle = TxHandle;
export type WorkshopActionTxStatus = ActionTxStatus;
