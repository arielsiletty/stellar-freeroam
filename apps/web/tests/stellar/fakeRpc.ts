/**
 * Test doubles and harness helpers for live Stellar service tests.
 *
 * The real `@stellar/stellar-sdk` is used for transaction building and XDR
 * encoding; only the RPC transport and HTTP fetch are faked.
 */
import * as sdk from '@stellar/stellar-sdk';
import { EventBus } from '@core/events';
import type { LiveStellarOptions, StellarRpc } from '@stellar/config';
import { createLiveStellarService, type LiveStellarService } from '@stellar/liveService';
import { StellarError } from '@stellar/errors';
import { bytesToHex } from '@stellar/txPipeline';
import type { WalletStorage } from '@stellar/wallet';

export const TEST_PASSPHRASE = 'Test SDF Network ; September 2015';

/** Minimal valid WASM module header; enough for upload/deploy tests. */
export const VALID_WASM = Uint8Array.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
export const VALID_WASM_BASE64 = btoa(String.fromCharCode(...VALID_WASM));
export const VALID_WASM_HASH = bytesToHex(sdk.hash(VALID_WASM));

export interface MemoryStorage extends WalletStorage {
  readonly data: Map<string, string>;
  failGet: boolean;
  failSet: boolean;
}

export function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    failGet: false,
    failSet: false,
    getItem(key: string): string | null {
      if (this.failGet) throw new Error('storage get failed');
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (this.failSet) throw new Error('storage set failed');
      data.set(key, value);
    },
  };
}

export interface FakeClock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  advance(ms: number): void;
  readonly sleeps: number[];
}

/** Clock whose sleep advances virtual time and resolves immediately. */
export function makeAutoClock(start = 1_700_000_000_000): FakeClock {
  let time = start;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: (ms: number, signal?: AbortSignal): Promise<void> => {
      if (signal?.aborted) {
        return Promise.reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
      }
      sleeps.push(ms);
      time += ms;
      return Promise.resolve();
    },
    advance: (ms: number): void => {
      time += ms;
    },
    sleeps,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text) as unknown,
  } as unknown as Response;
}

export function txResult(result: sdk.xdr.TransactionResultResult): sdk.xdr.TransactionResult {
  return new sdk.xdr.TransactionResult({
    feeCharged: 100n,
    result,
    ext: sdk.xdr.TransactionResultExt.v0(),
  });
}

export function txBadSeqResult(): sdk.xdr.TransactionResult {
  return txResult(sdk.xdr.TransactionResultResult.txBadSeq());
}

export function txPaymentUnderfundedResult(): sdk.xdr.TransactionResult {
  const op = sdk.xdr.OperationResult.opInner(
    sdk.xdr.OperationResultTr.payment(sdk.xdr.PaymentResult.paymentUnderfunded()),
  );
  return txResult(sdk.xdr.TransactionResultResult.txFailed([op]));
}

export function txPaymentNoDestinationResult(): sdk.xdr.TransactionResult {
  const op = sdk.xdr.OperationResult.opInner(
    sdk.xdr.OperationResultTr.payment(sdk.xdr.PaymentResult.paymentNoDestination()),
  );
  return txResult(sdk.xdr.TransactionResultResult.txFailed([op]));
}

export function txInvokeFailedResult(): sdk.xdr.TransactionResult {
  const op = sdk.xdr.OperationResult.opInner(
    sdk.xdr.OperationResultTr.invokeHostFunction(
      sdk.xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped(),
    ),
  );
  return txResult(sdk.xdr.TransactionResultResult.txFailed([op]));
}

export function wasmContractInstance(wasmHash: Uint8Array = sdk.hash(VALID_WASM)): sdk.xdr.ScContractInstance {
  return new sdk.xdr.ScContractInstance({
    executable: sdk.xdr.ContractExecutable.contractExecutableWasm(
      new sdk.xdr.Hash(wasmHash),
    ),
    storage: null,
  });
}

type SimulateResponse = Awaited<ReturnType<StellarRpc['simulateTransaction']>>;
type SendResponse = Awaited<ReturnType<StellarRpc['sendTransaction']>>;
type GetTransactionResponse = Awaited<ReturnType<StellarRpc['getTransaction']>>;
type LatestLedgerResponse = Awaited<ReturnType<StellarRpc['getLatestLedger']>>;
type AccountResponse = Awaited<ReturnType<StellarRpc['getAccount']>>;

export class FakeRpc implements StellarRpc {
  latestLedger = 1000;
  closeTime = '1700000000';
  accountSequence = '1';

  accountError: unknown = null;
  latestLedgerError: unknown = null;
  simulateError: unknown = null;
  sendError: unknown = null;
  getTransactionError: unknown = null;
  contractWasmError: unknown = null;
  contractInstanceError: unknown = null;

  existingWasmHash: string | null = null;
  contractInstance: sdk.xdr.ScContractInstance | null = null;

  /** Queue of statuses for sendTransaction; defaults to PENDING. */
  sendStatuses: Array<'PENDING' | 'DUPLICATE' | 'TRY_AGAIN_LATER' | 'ERROR'> = [];
  /** Queue of statuses for getTransaction; defaults to SUCCESS. */
  txStatuses: Array<'SUCCESS' | 'NOT_FOUND' | 'FAILED'> = [];
  /** Error result returned with ERROR send / FAILED tx statuses. */
  failureResult: sdk.xdr.TransactionResult | null = null;

  /** Queue of simulation error messages; null entry means success. */
  simulationErrors: Array<string | null> = [];
  /** Retval returned by the next successful simulation. */
  simulationRetval: sdk.xdr.ScVal | null = null;
  /** Authorization entries returned by the next successful simulation. */
  simulationAuth: sdk.xdr.SorobanAuthorizationEntry[] = [];
  /** When true, successful simulation advertises a restore preamble. */
  simulationNeedsRestore = false;
  /** Optional hook run before returning getLatestLedger. */
  onLatestLedger: (() => void) | null = null;
  /** Optional override for getAccount (used to gate/cancel in-flight work). */
  getAccountImpl: ((address: string) => Promise<AccountResponse>) | null = null;

  readonly calls = {
    getAccount: 0,
    getLatestLedger: 0,
    simulateTransaction: 0,
    sendTransaction: 0,
    getTransaction: 0,
    getContractWasmByHash: 0,
    getContractInstance: 0,
  };
  readonly sentXdr: string[] = [];
  readonly simulatedXdr: string[] = [];

  async getAccount(address: string): Promise<AccountResponse> {
    this.calls.getAccount += 1;
    if (this.accountError !== null) throw this.accountError;
    if (this.getAccountImpl !== null) return this.getAccountImpl(address);
    return new sdk.Account(address, this.accountSequence);
  }

  async getLatestLedger(): Promise<LatestLedgerResponse> {
    this.calls.getLatestLedger += 1;
    this.onLatestLedger?.();
    if (this.latestLedgerError !== null) throw this.latestLedgerError;
    return {
      id: 'latest-ledger',
      sequence: this.latestLedger,
      protocolVersion: '23',
      closeTime: this.closeTime,
    } as unknown as LatestLedgerResponse;
  }

  async simulateTransaction(
    tx: Parameters<StellarRpc['simulateTransaction']>[0],
  ): Promise<SimulateResponse> {
    this.calls.simulateTransaction += 1;
    const encoded = tx.toXDR();
    this.simulatedXdr.push(encoded);
    if (this.simulateError !== null) throw this.simulateError;
    const nextError = this.simulationErrors.shift() ?? null;
    if (nextError !== null) {
      return {
        _parsed: true,
        id: 'simulation',
        latestLedger: this.latestLedger,
        events: [],
        error: nextError,
      } as unknown as SimulateResponse;
    }
    const retval = this.simulationRetval ?? sdk.xdr.ScVal.scvVoid();
    const base = {
      _parsed: true,
      id: 'simulation',
      latestLedger: this.latestLedger,
      events: [],
      transactionData: new sdk.SorobanDataBuilder(),
      minResourceFee: '500',
      result: { auth: [...this.simulationAuth], retval },
    };
    if (this.simulationNeedsRestore) {
      return {
        ...base,
        restorePreamble: {
          minResourceFee: '100',
          transactionData: new sdk.SorobanDataBuilder(),
        },
      } as unknown as SimulateResponse;
    }
    return base as unknown as SimulateResponse;
  }

  async sendTransaction(
    tx: Parameters<StellarRpc['sendTransaction']>[0],
  ): Promise<SendResponse> {
    this.calls.sendTransaction += 1;
    const encoded = tx.toXDR();
    this.sentXdr.push(encoded);
    if (this.sendError !== null) throw this.sendError;
    const status = this.sendStatuses.shift() ?? 'PENDING';
    const hash = bytesToHex(tx.hash());
    const response: Record<string, unknown> = {
      status,
      hash,
      latestLedger: this.latestLedger,
      latestLedgerCloseTime: 0,
    };
    if (status === 'ERROR') {
      response['errorResult'] = this.failureResult ?? txBadSeqResult();
    }
    return response as unknown as SendResponse;
  }

  async getTransaction(hash: string): Promise<GetTransactionResponse> {
    this.calls.getTransaction += 1;
    if (this.getTransactionError !== null) throw this.getTransactionError;
    const status = this.txStatuses.shift() ?? 'SUCCESS';
    const base = {
      status,
      txHash: hash,
      latestLedger: this.latestLedger,
      latestLedgerCloseTime: 0,
      oldestLedger: 1,
      oldestLedgerCloseTime: 0,
    };
    if (status === 'SUCCESS') {
      return {
        ...base,
        ledger: this.latestLedger,
        createdAt: 0,
        applicationOrder: 1,
        feeBump: false,
      } as unknown as GetTransactionResponse;
    }
    if (status === 'FAILED') {
      return {
        ...base,
        ledger: this.latestLedger,
        createdAt: 0,
        applicationOrder: 1,
        feeBump: false,
        resultXdr: this.failureResult ?? txBadSeqResult(),
      } as unknown as GetTransactionResponse;
    }
    return base as unknown as GetTransactionResponse;
  }

  async getContractWasmByHash(
    wasmHash: Uint8Array | string,
    _format?: undefined | 'hex' | 'base64',
  ): Promise<Uint8Array> {
    this.calls.getContractWasmByHash += 1;
    if (this.contractWasmError !== null) throw this.contractWasmError;
    const hex =
      typeof wasmHash === 'string'
        ? wasmHash
        : Array.from(wasmHash)
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('');
    if (this.existingWasmHash !== null && this.existingWasmHash === hex) return VALID_WASM;
    throw { code: 404, message: 'Could not obtain contract wasm from server' };
  }

  async getContractInstance(contractId: string): Promise<sdk.xdr.ScContractInstance> {
    this.calls.getContractInstance += 1;
    if (this.contractInstanceError !== null) throw this.contractInstanceError;
    if (this.contractInstance !== null) return this.contractInstance;
    throw { code: 404, message: `Contract instance not found: ${contractId}` };
  }
}

export interface HarnessOptions {
  readonly rpc?: FakeRpc;
  readonly clock?: FakeClock;
  readonly storage?: MemoryStorage | null;
  readonly bus?: EventBus;
  readonly fetch?: typeof fetch;
  readonly endpoints?: LiveStellarOptions['endpoints'];
  readonly sdkLoader?: LiveStellarOptions['sdkLoader'];
}

export interface Harness {
  readonly service: LiveStellarService;
  readonly rpc: FakeRpc;
  readonly clock: FakeClock;
  readonly storage: MemoryStorage | null;
  readonly bus: EventBus;
  readonly fetchCalls: Array<{ readonly url: string; readonly init: RequestInit | undefined }>;
}

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const rpc = options.rpc ?? new FakeRpc();
  const clock = options.clock ?? makeAutoClock();
  const storage = options.storage === undefined ? memoryStorage() : options.storage;
  const bus = options.bus ?? new EventBus();
  const fetchCalls: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
  const defaultFetch: typeof fetch = (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchCalls.push({ url, init });
    if (url.includes('friendbot')) {
      return Promise.resolve(jsonResponse({ hash: 'friendbot-hash', ledger: 101 }));
    }
    if (url.includes('/accounts/')) {
      return Promise.resolve(
        jsonResponse({
          sequence: '10',
          balances: [{ asset_type: 'native', balance: '10000.0000000' }],
        }),
      );
    }
    return Promise.resolve(jsonResponse('Not found', 404));
  };
  const fetchImpl: typeof fetch = (input, init) => {
    if (options.fetch) return options.fetch(input, init);
    return defaultFetch(input, init);
  };
  const service = await createLiveStellarService({
    sdkLoader: options.sdkLoader ?? (async () => sdk),
    rpc,
    storage,
    bus,
    fetch: fetchImpl,
    sleep: clock.sleep,
    now: clock.now,
    random: () => 0.5,
    randomBytes: (length) => new Uint8Array(length).fill(7),
    ...(options.endpoints ? { endpoints: options.endpoints } : {}),
  });
  return { service, rpc, clock, storage, bus, fetchCalls };
}

export async function flushMicrotasks(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}
