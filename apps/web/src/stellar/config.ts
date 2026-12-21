/**
 * Single place for live Stellar endpoints and SDK loading options.
 * Endpoints come from the frozen `testnetEndpoints` contract.
 */
import { config } from '@core/config';
import type { EventBus } from '@core/events';
import { testnetEndpoints, type StellarEndpoints } from './StellarService';
import type { WalletStorage } from './wallet';

export type StellarSdk = typeof import('@stellar/stellar-sdk');

/**
 * Narrow RPC surface used by the live service and its tests. The real
 * `rpc.Server` satisfies it structurally; test fakes only implement these
 * calls.
 */
export type StellarRpc = Pick<
  import('@stellar/stellar-sdk').rpc.Server,
  | 'getAccount'
  | 'simulateTransaction'
  | 'sendTransaction'
  | 'getTransaction'
  | 'getLatestLedger'
  | 'getContractWasmByHash'
  | 'getContractInstance'
>;

export interface LiveStellarOptions {
  readonly endpoints?: StellarEndpoints;
  /** Injectable fetch for tests; defaults to the global fetch. */
  readonly fetch?: typeof fetch;
  /** Injectable random source for backoff jitter. */
  readonly random?: () => number;
  /** Injectable wall-clock source in milliseconds for tests. */
  readonly now?: () => number;
  /** Injectable sleep used by polling and backoff; receives a signal. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Injectable SDK loader so tests can verify lazy loading. */
  readonly sdkLoader?: () => Promise<StellarSdk>;
  /** Injectable RPC client for tests; defaults to a real `rpc.Server`. */
  readonly rpc?: StellarRpc;
  /** Injectable storage for wallet and deployment persistence. */
  readonly storage?: WalletStorage | null;
  /** Injectable event bus; defaults to the process-wide bus. */
  readonly bus?: EventBus;
  /**
   * Injectable random bytes for deployment salts. Defaults to the platform
   * Web Crypto CSPRNG.
   */
  readonly randomBytes?: (length: number) => Uint8Array;
}

export const liveEndpoints: StellarEndpoints = testnetEndpoints;

export const stellarTiming = {
  sdkTimeoutMs: config.network.sdkTimeoutMs,
  httpTimeoutMs: config.network.httpTimeoutMs,
  backoffBaseMs: config.network.backoffBaseMs,
  backoffMaxMs: config.network.backoffMaxMs,
  backoffJitterRatio: config.network.backoffJitterRatio,
  maxRetries: config.network.maxRetries,
  ledgerPollSeconds: config.network.ledgerPollSeconds,
  txPollSeconds: config.network.txPollSeconds,
  txTimeoutSeconds: config.network.txTimeoutSeconds,
  maxConcurrentRequests: config.network.maxConcurrentRequests,
  baseFeeStroops: config.network.baseFeeStroops,
  contractTtlLedgers: config.network.contractTtlLedgers,
  readCacheMaxEntries: config.network.readCacheMaxEntries,
  deploySaltBytes: config.network.deploySaltBytes,
  friendbotAmountXlm: config.network.friendbotAmountXlm,
} as const;
