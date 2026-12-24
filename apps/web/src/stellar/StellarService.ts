/**
 * Frozen interface between the game and the Stellar testnet.
 *
 * Money is always a decimal string. Snapshots are plain data. Mock and live
 * implementations must behave identically at this boundary (ADR-0010).
 */

import type { TxState } from '@core/events';

export type { TxState };

/**
 * A transaction in flight. `onState` fires for every state transition, including
 * the terminal one. `result` resolves exactly once with the final state.
 */
export interface TxHandle {
  /** Hash, available after signing/submission (`unknown` onward). */
  readonly hash: string | null;
  /** Current lifecycle state. */
  readonly state: TxState;
  readonly kind: 'fund' | 'payment' | 'deploy' | 'invoke' | 'swap';
  /** Subscribe to state changes. Returns an unsubscribe function. */
  onState(listener: (state: TxState) => void): () => void;
  /** Resolves with the terminal state. Never rejects. */
  readonly result: Promise<TxState>;
  /**
   * Abort before the transaction is signed/submitted. Once bytes may have
   * reached the network this is a no-op: the outcome must be resolved by
   * polling, never by resending (ADR-0016).
   */
  cancel?(): void;
}

export interface AccountSnapshot {
  readonly address: string;
  readonly funded: boolean;
  readonly balanceXlm: string;
  readonly sequence: string | null;
}

export interface LedgerSnapshot {
  readonly sequence: number;
  readonly closedAt: string;
}

export interface NetworkStatus {
  readonly reachable: boolean;
  readonly latencyMs: number | null;
}

export type SorobanValue =
  | { readonly type: 'number'; readonly value: string }
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'address'; readonly value: string }
  | { readonly type: 'bool'; readonly value: boolean };

export type SorobanValueType = SorobanValue['type'];

export interface PreviewResult {
  /** Estimated fee in stroops as a decimal string, when simulation succeeded. */
  readonly feeStroops: string | null;
  /** Whether simulation succeeded. */
  readonly ok: boolean;
  /** i18n key describing a simulation failure. */
  readonly errorKey?: string;
}

/**
 * Optional inputs for simulating a contract deploy before confirmation. The
 * workshop sends the verified manifest hash and WASM bytes so the live service
 * can simulate the real upload/create (and init fallback) operations.
 */
export interface PreviewOptions {
  readonly wasmHash?: string;
  readonly wasmBase64?: string;
}

export interface ContractCallResult {
  readonly ok: boolean;
  readonly value?: SorobanValue;
  readonly errorKey?: string;
}

/**
 * Quote for swapping native XLM into testnet USDC through the Soroswap
 * router. Amounts are decimal strings; the service hides stroop conversion.
 */
export interface SwapQuote {
  readonly ok: boolean;
  /** XLM offered as input, normalized decimal string. */
  readonly amountIn: string;
  /** Expected USDC output before slippage, decimal string. */
  readonly amountOut: string;
  /** Minimum USDC accepted after slippage tolerance, decimal string. */
  readonly minAmountOut: string;
  /** XLM input in stroops (integer string). */
  readonly amountInStroops: string;
  /** Expected USDC output in stroops (integer string). */
  readonly amountOutStroops: string;
  /** Estimated total fee in stroops when simulation succeeded. */
  readonly feeStroops: string | null;
  /** i18n key describing why the quote failed. */
  readonly errorKey?: string;
}

/** Result of looking up a previously submitted transaction by hash. */
export interface TxStatusResult {
  readonly state: TxState;
  readonly ledger?: number;
  readonly feeStroops?: string;
  readonly errorKey?: string;
}

export interface DeployedContract {
  readonly contractId: string;
  readonly templateId: string;
  readonly wasmHash: string;
  readonly deployedAt: string;
}

export interface StellarService {
  /** The testnet network passphrase the service targets. */
  readonly networkPassphrase: string;

  /** Local wallet address derived at onboarding. */
  getAddress(): string;
  /** Secret key, only ever surfaced in the Account settings screen. */
  getSecret(): string;
  /** Whether a local wallet exists. */
  hasWallet(): boolean;
  /** Create the local wallet. Idempotent: returns the existing address if present. */
  createWallet(): string;

  /** Fetch the account state. */
  getAccount(): Promise<AccountSnapshot>;
  /** Whether the account exists on testnet. */
  ensureAccount(): Promise<boolean>;
  /** Fund the local wallet via Friendbot. */
  fundWithFriendbot(): Promise<TxHandle>;
  /** Current native balance as an XLM decimal string. */
  getBalance(): Promise<string>;
  /** Send native XLM to an address. */
  sendPayment(to: string, amountXlm: string): Promise<TxHandle>;

  /** Quote XLM → USDC through the Soroswap router without submitting a transaction. */
  quoteSwap(amountXlm: string): Promise<SwapQuote>;
  /** Swap native XLM for testnet USDC through the Soroswap router. */
  swap(amountXlm: string): Promise<TxHandle>;

  /** Current ledger snapshot. */
  getLedger(): Promise<LedgerSnapshot>;

  /** Deploy a template contract from the manifest. */
  deployTemplate(
    templateId: string,
    wasmHash: string,
    wasmBase64: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle>;

  /** Contracts deployed by this wallet, in deployment order. */
  getDeployedContracts(): readonly DeployedContract[];

  /** Invoke a contract function. */
  invoke(
    contractId: string,
    fn: string,
    args: readonly SorobanValue[],
  ): Promise<TxHandle>;

  /** Simulate a transaction before the player confirms it. */
  preview(
    kind: 'payment' | 'deploy' | 'invoke',
    target: string,
    args: readonly SorobanValue[],
    options?: PreviewOptions,
  ): Promise<PreviewResult>;

  /** Read a contract function without submitting a transaction. */
  readContract(contractId: string, fn: string, args?: readonly SorobanValue[]): Promise<ContractCallResult>;

  /** Watch ledger closes. The listener is called on each new ledger. */
  watchLedger(listener: (ledger: LedgerSnapshot) => void): () => void;

  /** Lightweight reachability probe. */
  networkStatus(): Promise<NetworkStatus>;

  /**
   * Look up a submitted transaction by hash without resending it. Optional so
   * older test fakes remain valid; the live and mock services implement it.
   */
  checkTransaction?(hash: string): Promise<TxStatusResult | undefined>;

  /** Remove the local wallet, deployments and cached data (delete-all-data). */
  clearLocalData?(): void;

  /** Stop background watchers and timers. The service is not reused after disposal. */
  dispose?(): void;
}

/** Stellar network configuration for the live service. */
export interface StellarEndpoints {
  readonly rpcUrl: string;
  readonly horizonUrl: string;
  readonly friendbotUrl: string;
  readonly networkPassphrase: string;
}

/**
 * Testnet endpoints. WP03 verifies these against official Stellar docs.
 */
export const testnetEndpoints: StellarEndpoints = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  friendbotUrl: 'https://friendbot.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
};
