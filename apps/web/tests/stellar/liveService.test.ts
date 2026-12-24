// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import * as sdk from '@stellar/stellar-sdk';
import { config } from '@core/config';
import { EventBus, type EventOf } from '@core/events';
import { StellarError } from '@stellar/errors';
import { CONTRACTS_STORAGE_KEY, createLiveStellarService } from '@stellar/liveService';
import { WALLET_STORAGE_KEY } from '@stellar/wallet';
import {
  createHarness,
  flushMicrotasks,
  jsonResponse,
  memoryStorage,
  TEST_PASSPHRASE,
  txBadSeqResult,
  txPaymentNoDestinationResult,
  txPaymentUnderfundedResult,
  wasmContractInstance,
  VALID_WASM,
  VALID_WASM_BASE64,
  VALID_WASM_HASH,
  type FakeClock,
  type MemoryStorage,
} from './fakeRpc';

const CONTRACT_ID = sdk.Asset.native().contractId(sdk.Networks.TESTNET);
const DESTINATION = sdk.Keypair.random().publicKey();
const BASE_FEE = config.network.baseFeeStroops;

interface ParsedOp {
  readonly type: string;
  readonly hostFunc?: string;
}

function parsedSentOps(xdr: string): ParsedOp[] {
  const tx = sdk.TransactionBuilder.fromXDR(xdr, TEST_PASSPHRASE);
  if ('innerTransaction' in tx) throw new Error('unexpected fee-bump transaction');
  return tx.operations.map((op) => {
    const record = op as unknown as Record<string, unknown>;
    const func = record['func'];
    let hostFunc: string | undefined;
    if (typeof func === 'object' && func !== null) {
      const name = (func as Record<string, unknown>)['type'];
      if (typeof name === 'string') hostFunc = name;
    }
    return hostFunc === undefined ? { type: op.type } : { type: op.type, hostFunc };
  });
}

function txEvents(bus: EventBus): EventOf<'tx'>[] {
  const events: EventOf<'tx'>[] = [];
  bus.on('tx', (event) => events.push(event));
  return events;
}

function routerAmounts(amounts: readonly bigint[]): sdk.xdr.ScVal {
  return sdk.xdr.ScVal.scvVec(
    amounts.map((amount) => sdk.nativeToScVal(amount, { type: 'i128' })),
  );
}

function addressAuthEntry(address: string): sdk.xdr.SorobanAuthorizationEntry {
  return new sdk.xdr.SorobanAuthorizationEntry({
    credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsAddress(
      new sdk.xdr.SorobanAddressCredentials({
        address: sdk.Address.fromString(address).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 0,
        signature: sdk.xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
      function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new sdk.xdr.InvokeContractArgs({
          contractAddress: sdk.Address.fromString(
            config.soroswap.routerContractId,
          ).toScAddress(),
          functionName: config.soroswap.swapFunction,
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  });
}

function sourceAccountAuthEntry(): sdk.xdr.SorobanAuthorizationEntry {
  return new sdk.xdr.SorobanAuthorizationEntry({
    credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
      function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new sdk.xdr.InvokeContractArgs({
          contractAddress: sdk.Address.fromString(
            config.soroswap.routerContractId,
          ).toScAddress(),
          functionName: config.soroswap.swapFunction,
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  });
}

interface DecodedAuthCredentials {
  readonly type: string;
  readonly value?:
    | {
        readonly signature?: { readonly type: string } | null;
        readonly signatureExpirationLedger?: number;
      }
    | null;
}

interface DecodedAuthEntry {
  readonly credentials: DecodedAuthCredentials;
}

interface DecodedEnv {
  readonly v1: {
    readonly tx: {
      readonly operations: readonly {
        readonly body: {
          readonly invokeHostFunctionOp?: {
            readonly hostFunction: {
              readonly invokeContract?: {
                readonly functionName: { toString(): string };
                readonly args: readonly sdk.xdr.ScVal[];
              } | null;
            };
            readonly auth: readonly DecodedAuthEntry[];
          };
        };
      }[];
    };
  };
}

function sentInvokeOperation(xdr: string): {
  readonly functionName: string;
  readonly args: readonly sdk.xdr.ScVal[];
  readonly auth: readonly DecodedAuthEntry[];
} {
  const env = sdk.xdr.TransactionEnvelope.fromXDR(xdr, 'base64') as unknown as DecodedEnv;
  const operation = env.v1.tx.operations[0];
  const invoke = operation?.body.invokeHostFunctionOp;
  if (!invoke) throw new Error('expected invokeHostFunction operation');
  const contractFn = invoke.hostFunction.invokeContract;
  if (!contractFn) throw new Error('expected invokeContract host function');
  return {
    functionName: contractFn.functionName.toString(),
    args: contractFn.args,
    auth: invoke.auth,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function blockingClock(): FakeClock & { readonly pending: number } {
  const sleeps: number[] = [];
  let pending = 0;
  return {
    sleeps,
    get pending() {
      return pending;
    },
    now: () => 1_700_000_000_000,
    advance: () => {},
    sleep: (ms: number, signal?: AbortSignal): Promise<void> => {
      sleeps.push(ms);
      pending += 1;
      return new Promise<void>((_resolve, reject) => {
        const abort = (): void => {
          pending -= 1;
          reject(new StellarError('tx-cancelled', 'Request cancelled', { retryable: false }));
        };
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
      });
    },
  };
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

describe('LiveStellarService', () => {
  describe('factory and wallet', () => {
    it('loads the SDK through the injected loader only on creation', async () => {
      let loads = 0;
      const h = await createHarness({
        sdkLoader: async () => {
          loads += 1;
          return sdk;
        },
      });
      expect(loads).toBe(1);
      expect(h.service.networkPassphrase).toBe(TEST_PASSPHRASE);
    });

    it('maps an SDK load failure to sdk-load-failed', async () => {
      await expect(
        createLiveStellarService({
          sdkLoader: async () => {
            throw new Error('chunk failed to load');
          },
        }),
      ).rejects.toMatchObject({ code: 'sdk-load-failed', errorKey: 'errors.sdk.load' });
    });

    it('creates and persists a wallet under the versioned key', async () => {
      const h = await createHarness();
      expect(h.service.hasWallet()).toBe(false);
      const address = h.service.createWallet();
      expect(address).toMatch(/^G[A-Z2-7]{55}$/);
      expect(h.service.hasWallet()).toBe(true);
      expect(h.service.createWallet()).toBe(address);
      expect(h.service.getAddress()).toBe(address);
      expect(h.service.getSecret()).toMatch(/^S[A-Z2-7]{55}$/);
      const stored = h.storage?.getItem(WALLET_STORAGE_KEY);
      expect(stored).toBeTruthy();
      const parsed = JSON.parse(stored ?? '{}') as { version?: number; secret?: string };
      expect(parsed.version).toBe(1);
      expect(parsed.secret).toBe(h.service.getSecret());
      expect(stored).not.toContain(address);
    });

    it('restores the same wallet on a new service instance', async () => {
      const storage = memoryStorage();
      const first = await createHarness({ storage });
      const address = first.service.createWallet();
      const second = await createHarness({ storage });
      expect(second.service.hasWallet()).toBe(true);
      expect(second.service.getAddress()).toBe(address);
      expect(second.service.getSecret()).toBe(first.service.getSecret());
    });

    it('propagates a malformed stored wallet on creation', async () => {
      const storage = memoryStorage({ [WALLET_STORAGE_KEY]: '{not json' });
      await expect(createLiveStellarService({ sdkLoader: async () => sdk, storage })).rejects.toMatchObject({
        code: 'wallet-invalid',
      });
    });
  });

  describe('account reads', () => {
    it('returns an empty snapshot before any wallet exists', async () => {
      const h = await createHarness();
      expect(await h.service.getAccount()).toEqual({
        address: '',
        funded: false,
        balanceXlm: '0',
        sequence: null,
      });
      expect(await h.service.getBalance()).toBe('0');
      expect(await h.service.ensureAccount()).toBe(false);
      expect(h.fetchCalls).toHaveLength(0);
    });

    it('reads funded account state and native balance from Horizon', async () => {
      const h = await createHarness();
      const address = h.service.createWallet();
      const account = await h.service.getAccount();
      expect(account).toEqual({
        address,
        funded: true,
        balanceXlm: '10000.0000000',
        sequence: '10',
      });
      expect(await h.service.ensureAccount()).toBe(true);
      expect(await h.service.getBalance()).toBe('10000.0000000');
      expect(h.fetchCalls).toHaveLength(3);
      expect(h.fetchCalls[0]?.url).toContain('/accounts/');
      expect(h.fetchCalls[0]?.url).toContain(encodeURIComponent(address));
      expect(h.fetchCalls[0]?.init?.headers).toEqual({ Accept: 'application/json' });
    });

    it('treats a 404 account as unfunded', async () => {
      const missingFetch: typeof fetch = () => Promise.resolve(jsonResponse('Not found', 404));
      const h = await createHarness({ fetch: missingFetch });
      const address = h.service.createWallet();
      expect(await h.service.getAccount()).toEqual({
        address,
        funded: false,
        balanceXlm: '0',
        sequence: null,
      });
      expect(await h.service.ensureAccount()).toBe(false);
    });

    it('retries transient server failures with backoff', async () => {
      let calls = 0;
      const flakyFetch: typeof fetch = () => {
        calls += 1;
        if (calls === 1) return Promise.resolve(jsonResponse('server error', 500));
        return Promise.resolve(
          jsonResponse({
            sequence: '7',
            balances: [{ asset_type: 'native', balance: '42.5000000' }],
          }),
        );
      };
      const h = await createHarness({ fetch: flakyFetch });
      h.service.createWallet();
      const account = await h.service.getAccount();
      expect(account.funded).toBe(true);
      expect(account.balanceXlm).toBe('42.5000000');
      expect(account.sequence).toBe('7');
      expect(calls).toBe(2);
      expect(h.clock.sleeps).toHaveLength(1);
    });

    it('maps persistent 429 responses to rate-limit after retries', async () => {
      let calls = 0;
      const limitedFetch: typeof fetch = () => {
        calls += 1;
        return Promise.resolve(jsonResponse('too many requests', 429));
      };
      const h = await createHarness({ fetch: limitedFetch });
      h.service.createWallet();
      await expect(h.service.getAccount()).rejects.toMatchObject({
        code: 'rate-limit',
        errorKey: 'errors.network.rate-limit',
      });
      expect(calls).toBe(config.network.maxRetries + 1);
      expect(h.clock.sleeps).toHaveLength(config.network.maxRetries);
    });

    it('maps offline fetch failures after retries', async () => {
      let calls = 0;
      const offlineFetch: typeof fetch = () => {
        calls += 1;
        return Promise.reject(new Error('offline'));
      };
      const h = await createHarness({ fetch: offlineFetch });
      h.service.createWallet();
      await expect(h.service.getAccount()).rejects.toMatchObject({
        code: 'offline',
        errorKey: 'errors.network.offline',
      });
      expect(calls).toBe(config.network.maxRetries + 1);
    });

    it('rejects malformed account payloads', async () => {
      const malformedFetch: typeof fetch = () => Promise.resolve(jsonResponse({ sequence: 3 }));
      const h = await createHarness({ fetch: malformedFetch });
      h.service.createWallet();
      await expect(h.service.getAccount()).rejects.toMatchObject({
        errorKey: 'errors.network.unreachable',
      });
    });
  });

  describe('friendbot funding', () => {
    it('funds the wallet, emits events and records hash/ledger', async () => {
      const bus = new EventBus();
      const h = await createHarness({ bus });
      const address = h.service.createWallet();
      const events = txEvents(bus);
      const walletEvents: EventOf<'wallet'>[] = [];
      const balanceEvents: EventOf<'balance'>[] = [];
      bus.on('wallet', (event) => walletEvents.push(event));
      bus.on('balance', (event) => balanceEvents.push(event));

      const handle = await h.service.fundWithFriendbot();
      expect(handle.kind).toBe('fund');
      expect(await handle.result).toBe('success');
      expect(events.map((event) => event.state)).toEqual([
        'preparing',
        'signing',
        'submitted',
        'waiting',
        'success',
      ]);
      expect(handle.hash).toBe('friendbot-hash');
      expect(walletEvents).toEqual([{ type: 'wallet', address, funded: true }]);
      await flushMicrotasks(8);
      expect(balanceEvents).toEqual([{ type: 'balance', xlm: '10000.0000000' }]);
      const friendbotCall = h.fetchCalls.find((call) => call.url.includes('friendbot'));
      expect(friendbotCall?.url).toContain(`addr=${encodeURIComponent(address)}`);
    });

    it('maps already-funded, rate-limit and server failures', async () => {
      const cases: Array<{ status: number; body: string; key: string }> = [
        { status: 400, body: 'account already exists', key: 'errors.fund.already-funded' },
        { status: 429, body: 'rate limit exceeded', key: 'errors.network.rate-limit' },
        { status: 503, body: 'service unavailable', key: 'errors.network.server' },
        { status: 400, body: 'bad request', key: 'errors.fund.failed' },
      ];
      for (const testCase of cases) {
        const fetchMock: typeof fetch = () =>
          Promise.resolve(jsonResponse(testCase.body, testCase.status));
        const h = await createHarness({ fetch: fetchMock });
        h.service.createWallet();
        const bus = h.bus;
        const events = txEvents(bus);
        const handle = await h.service.fundWithFriendbot();
        expect(await handle.result).toBe('failed');
        expect(events.at(-1)?.detail?.errorKey).toBe(testCase.key);
        expect(await h.service.fundWithFriendbot().then((next) => next.result)).toBe('failed');
      }
    });

    it('maps a timeout body and an offline fetch to network errors', async () => {
      const timeoutFetch: typeof fetch = () =>
        Promise.resolve(jsonResponse('friendbot timeout', 503));
      const timeoutBus = new EventBus();
      const timeoutHarness = await createHarness({ fetch: timeoutFetch, bus: timeoutBus });
      timeoutHarness.service.createWallet();
      const timeoutEvents = txEvents(timeoutBus);
      const timeoutHandle = await timeoutHarness.service.fundWithFriendbot();
      expect(await timeoutHandle.result).toBe('failed');
      expect(timeoutEvents.at(-1)?.detail?.errorKey).toBe('errors.network.timeout');

      const offlineFetch: typeof fetch = () => Promise.reject(new Error('offline'));
      const offlineHarness = await createHarness({ fetch: offlineFetch });
      offlineHarness.service.createWallet();
      const bus = offlineHarness.bus;
      const events = txEvents(bus);
      const offlineHandle = await offlineHarness.service.fundWithFriendbot();
      expect(await offlineHandle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.network.offline');
    });

    it('fails cleanly when the Friendbot endpoint is invalid', async () => {
      const h = await createHarness({
        endpoints: {
          rpcUrl: 'https://rpc.invalid',
          horizonUrl: 'https://horizon.invalid',
          friendbotUrl: 'not a url',
          networkPassphrase: TEST_PASSPHRASE,
        },
      });
      h.service.createWallet();
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.fundWithFriendbot();
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.fund.failed');
    });

    it('honours cancellation while the Friendbot request is pending', async () => {
      const gate = deferred<Response>();
      const fetchMock: typeof fetch = () => gate.promise;
      const h = await createHarness({ fetch: fetchMock });
      h.service.createWallet();
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.fundWithFriendbot();
      handle.cancel?.();
      gate.resolve(jsonResponse({ hash: 'late' }));
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.tx.cancelled');
    });
  });

  describe('payments', () => {
    it('sends a payment through prepare, sign, submit and poll', async () => {
      const bus = new EventBus();
      const h = await createHarness({ bus });
      h.service.createWallet();
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1.25');
      expect(await handle.result).toBe('success');
      expect(handle.kind).toBe('payment');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(events.map((event) => event.state)).toEqual([
        'preparing',
        'signing',
        'submitted',
        'waiting',
        'success',
      ]);
      expect(events.at(-1)?.detail?.hash).toBe(handle.hash);
      expect(events.at(-1)?.detail?.ledger).toBe(1000);
      expect(h.rpc.calls.simulateTransaction).toBe(0);
      expect(h.rpc.sentXdr).toHaveLength(1);
      const ops = parsedSentOps(h.rpc.sentXdr[0] ?? '');
      expect(ops).toEqual([{ type: 'payment' }]);
      expect(h.rpc.calls.getTransaction).toBe(1);
    });

    it('serializes concurrent wallet transactions on the source account', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const gate = deferred<void>();
      let first = true;
      h.rpc.getAccountImpl = async (address) => {
        if (first) {
          first = false;
          await gate.promise;
        }
        return new sdk.Account(address, '1');
      };
      const firstHandle = await h.service.sendPayment(DESTINATION, '1');
      const secondHandle = await h.service.sendPayment(DESTINATION, '2');
      await flushMicrotasks(10);
      expect(h.rpc.calls.getAccount).toBe(1);
      expect(h.rpc.calls.sendTransaction).toBe(0);
      gate.resolve();
      expect(await firstHandle.result).toBe('success');
      expect(await secondHandle.result).toBe('success');
      expect(h.rpc.calls.getAccount).toBe(2);
      expect(h.rpc.calls.sendTransaction).toBe(2);
    });

    it('rejects invalid destination and amount without touching RPC', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const bus = h.bus;
      const events = txEvents(bus);
      const badDest = await h.service.sendPayment('not-an-address', '1');
      expect(await badDest.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.payment.destination');

      for (const amount of ['0', '-1', 'abc', '1.12345678']) {
        const badAmount = await h.service.sendPayment(DESTINATION, amount);
        expect(await badAmount.result).toBe('failed');
        expect(events.at(-1)?.detail?.errorKey).toBe('errors.tx.rejected');
      }
      expect(h.rpc.calls.getAccount).toBe(0);
      expect(h.rpc.calls.sendTransaction).toBe(0);
    });

    it('maps a missing source account to unfunded', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.accountError = new Error('Account not found: G');
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.account.unfunded');
      expect(h.rpc.calls.sendTransaction).toBe(0);
    });

    it('maps ERROR submission results to content keys', async () => {
      const cases: Array<{
        result: sdk.xdr.TransactionResult;
        key: string;
        attempts: number;
      }> = [
        { result: txBadSeqResult(), key: 'errors.tx.sequence', attempts: config.network.maxRetries + 1 },
        { result: txPaymentUnderfundedResult(), key: 'errors.payment.insufficient', attempts: 1 },
        { result: txPaymentNoDestinationResult(), key: 'errors.payment.destination', attempts: 1 },
      ];
      for (const testCase of cases) {
        const h = await createHarness();
        h.service.createWallet();
        h.rpc.sendStatuses = Array.from({ length: testCase.attempts }, () => 'ERROR' as const);
        h.rpc.failureResult = testCase.result;
        const bus = h.bus;
        const events = txEvents(bus);
        const handle = await h.service.sendPayment(DESTINATION, '1');
        expect(await handle.result).toBe('failed');
        expect(events.at(-1)?.detail?.errorKey).toBe(testCase.key);
        expect(h.rpc.calls.sendTransaction).toBe(testCase.attempts);
      }
    });

    it('rebuilds and succeeds when the first submission is rejected for a stale sequence', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.sendStatuses = ['ERROR', 'PENDING'];
      h.rpc.failureResult = txBadSeqResult();
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('success');
      expect(h.rpc.calls.sendTransaction).toBe(2);
      expect(h.rpc.calls.getAccount).toBe(2);
      expect(h.rpc.calls.simulateTransaction).toBe(0);
      expect(events.some((event) => event.detail?.errorKey === 'errors.tx.sequence')).toBe(false);
      expect(events.at(-1)?.state).toBe('success');
    });

    it('enters unknown with a preserved hash when submission is ambiguous', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.sendError = new Error('fetch failed');
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('unknown');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.network.unreachable');
      expect(h.rpc.calls.sendTransaction).toBe(1);
      expect(h.rpc.calls.getTransaction).toBe(0);
    });

    it('times out to unknown without resending when polling never settles', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.txStatuses = Array.from({ length: 80 }, () => 'NOT_FOUND' as const);
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('unknown');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.network.timeout');
      expect(h.rpc.calls.sendTransaction).toBe(1);
      expect(h.rpc.calls.getTransaction).toBeGreaterThan(0);
      expect(h.clock.sleeps.filter((ms) => ms === config.network.txPollSeconds * 1000).length).toBe(
        config.network.txTimeoutSeconds,
      );
    });

    it('maps a FAILED polled transaction result', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.txStatuses = ['FAILED'];
      h.rpc.failureResult = txPaymentUnderfundedResult();
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.payment.insufficient');
      expect(h.rpc.calls.sendTransaction).toBe(1);
    });

    it('retries a TRY_AGAIN_LATER response with the same signed bytes', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.sendStatuses = ['TRY_AGAIN_LATER', 'PENDING'];
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('success');
      expect(h.rpc.calls.sendTransaction).toBe(2);
      expect(h.rpc.sentXdr[0]).toBe(h.rpc.sentXdr[1]);
    });

    it('ends unknown when the node keeps answering TRY_AGAIN_LATER', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.sendStatuses = Array.from({ length: 10 }, () => 'TRY_AGAIN_LATER' as const);
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('unknown');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.network.timeout');
      expect(h.rpc.calls.sendTransaction).toBe(config.network.maxRetries + 1);
      expect(h.rpc.calls.getTransaction).toBe(0);
    });

    it('maps a non-retryable poll read failure to unknown with the error key', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.getTransactionError = new StellarError('tx-rejected', 'bad read', { retryable: false });
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(await handle.result).toBe('unknown');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.tx.rejected');
      expect(handle.hash).toBeTruthy();
    });

    it('cancels before signing/submission', async () => {
      const h = await createHarness();
      const address = h.service.createWallet();
      const gate = deferred<void>();
      h.rpc.getAccountImpl = async (addr) => {
        await gate.promise;
        return new sdk.Account(addr, '1');
      };
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.sendPayment(DESTINATION, '1');
      expect(handle.hash).toBeNull();
      handle.cancel?.();
      gate.resolve();
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.tx.cancelled');
      expect(h.rpc.calls.sendTransaction).toBe(0);
      expect(address).toBe(h.service.getAddress());
    });
  });

  describe('deployTemplate', () => {
    it('rejects invalid wasm, hash mismatch and invalid arguments before RPC', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const badBase64 = await h.service.deployTemplate('counter', VALID_WASM_HASH, '***', []);
      expect(await badBase64.result).toBe('failed');

      const mismatch = await h.service.deployTemplate(
        'counter',
        '0'.repeat(64),
        VALID_WASM_BASE64,
        [],
      );
      expect(await mismatch.result).toBe('failed');

      const badArg = await h.service.deployTemplate('counter', VALID_WASM_HASH, VALID_WASM_BASE64, [
        { type: 'number', value: 'not-a-number' },
      ]);
      expect(await badArg.result).toBe('failed');
      expect(h.rpc.calls.sendTransaction).toBe(0);
      expect(h.rpc.calls.getContractWasmByHash).toBe(0);
    });

    it('uploads wasm, deploys with a salt and persists the record', async () => {
      const bus = new EventBus();
      const h = await createHarness({ bus });
      const address = h.service.createWallet();
      const deployedEvents: EventOf<'contract-deployed'>[] = [];
      bus.on('contract-deployed', (event) => deployedEvents.push(event));

      const handle = await h.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await handle.result).toBe('success');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(h.rpc.sentXdr).toHaveLength(2);
      const uploadOps = parsedSentOps(h.rpc.sentXdr[0] ?? '');
      expect(uploadOps[0]?.hostFunc).toBe('hostFunctionTypeUploadContractWasm');
      const createOps = parsedSentOps(h.rpc.sentXdr[1] ?? '');
      expect(createOps[0]?.hostFunc).toContain('CreateContract');
      expect(h.rpc.calls.simulateTransaction).toBe(2);
      expect(h.rpc.calls.getContractWasmByHash).toBe(1);

      const deployed = h.service.getDeployedContracts();
      expect(deployed).toHaveLength(1);
      const contract = deployed[0];
      expect(contract).toBeDefined();
      expect(contract?.templateId).toBe('counter');
      expect(contract?.wasmHash).toBe(VALID_WASM_HASH);
      expect(contract?.contractId).toMatch(/^C[A-Z2-7]{55}$/);
      expect(sdk.StrKey.isValidContract(contract?.contractId ?? '')).toBe(true);
      expect(deployedEvents).toEqual([
        { type: 'contract-deployed', contractId: contract?.contractId, templateId: 'counter' },
      ]);

      const stored = JSON.parse(h.storage?.getItem(CONTRACTS_STORAGE_KEY) ?? '{}') as {
        version?: number;
        contracts?: Array<{ contractId?: string }>;
      };
      expect(stored.version).toBe(1);
      expect(stored.contracts?.[0]?.contractId).toBe(contract?.contractId);
      expect(address).toBe(h.service.getAddress());
    });

    it('skips upload when the wasm hash already exists', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      const handle = await h.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await handle.result).toBe('success');
      expect(h.rpc.calls.getContractWasmByHash).toBe(1);
      expect(h.rpc.calls.simulateTransaction).toBe(1);
      expect(h.rpc.sentXdr).toHaveLength(1);
      expect(parsedSentOps(h.rpc.sentXdr[0] ?? '')[0]?.hostFunc).toContain('CreateContract');
    });

    it('uses constructor args when the create simulation succeeds', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      const handle = await h.service.deployTemplate('counter', VALID_WASM_HASH, VALID_WASM_BASE64, [
        { type: 'number', value: '5' },
      ]);
      expect(await handle.result).toBe('success');
      expect(h.rpc.calls.simulateTransaction).toBe(2);
      expect(h.rpc.sentXdr).toHaveLength(1);
      expect(h.service.getDeployedContracts()).toHaveLength(1);
    });

    it('falls back to a create without args plus init invocation', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      h.rpc.simulationErrors = ['no constructor', null, null];
      const handle = await h.service.deployTemplate('message-board', VALID_WASM_HASH, VALID_WASM_BASE64, [
        { type: 'string', value: 'hello' },
      ]);
      expect(await handle.result).toBe('success');
      expect(h.rpc.calls.simulateTransaction).toBe(3);
      expect(h.rpc.sentXdr).toHaveLength(2);
      expect(parsedSentOps(h.rpc.sentXdr[0] ?? '')[0]?.hostFunc).toContain('CreateContract');
      expect(parsedSentOps(h.rpc.sentXdr[1] ?? '')[0]?.hostFunc).toBe(
        'hostFunctionTypeInvokeContract',
      );
      expect(h.service.getDeployedContracts()).toHaveLength(1);
    });

    it('fails when upload simulation fails and records nothing', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationErrors = ['HostError: invalid wasm'];
      const bus = h.bus;
      const events = txEvents(bus);
      const handle = await h.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.simulation.failed');
      expect(h.rpc.calls.sendTransaction).toBe(0);
      expect(h.service.getDeployedContracts()).toHaveLength(0);
    });

    it('extends storage TTL after a successful deploy when the instance exists', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      h.rpc.contractInstance = wasmContractInstance();
      const handle = await h.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await handle.result).toBe('success');
      for (let i = 0; i < 100 && h.rpc.sentXdr.length < 2; i += 1) {
        await Promise.resolve();
      }
      expect(h.rpc.calls.getContractInstance).toBe(1);
      expect(h.rpc.sentXdr).toHaveLength(2);
      const ttlOps = parsedSentOps(h.rpc.sentXdr[1] ?? '');
      expect(ttlOps[0]?.type).toBe('extendFootprintTtl');
    });

    it('reloads deployed contracts from storage', async () => {
      const storage: MemoryStorage = memoryStorage();
      const first = await createHarness({ storage });
      first.service.createWallet();
      first.rpc.existingWasmHash = VALID_WASM_HASH;
      const handle = await first.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await handle.result).toBe('success');
      const contractId = first.service.getDeployedContracts()[0]?.contractId;
      const second = await createHarness({ storage });
      expect(second.service.getDeployedContracts()).toHaveLength(1);
      expect(second.service.getDeployedContracts()[0]?.contractId).toBe(contractId);
    });
  });

  describe('invoke', () => {
    it('invokes a deployed contract and encodes arguments', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      const deployed = await h.service.deployTemplate(
        'counter',
        VALID_WASM_HASH,
        VALID_WASM_BASE64,
        [],
      );
      expect(await deployed.result).toBe('success');
      const contractId = h.service.getDeployedContracts()[0]?.contractId ?? '';
      const handle = await h.service.invoke(contractId, 'increment', [
        { type: 'number', value: '2' },
      ]);
      expect(await handle.result).toBe('success');
      expect(handle.kind).toBe('invoke');
      const last = h.rpc.sentXdr.at(-1) ?? '';
      expect(parsedSentOps(last)[0]?.hostFunc).toBe('hostFunctionTypeInvokeContract');
    });

    it('rejects invalid contract ids, function names and args before RPC', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const queriesBefore = h.rpc.calls.getAccount;
      const invalidId = await h.service.invoke('not-a-contract', 'get', []);
      expect(await invalidId.result).toBe('failed');
      const emptyFn = await h.service.invoke(CONTRACT_ID, '  ', []);
      expect(await emptyFn.result).toBe('failed');
      const badArg = await h.service.invoke(CONTRACT_ID, 'set', [
        { type: 'number', value: 'NaN' },
      ]);
      expect(await badArg.result).toBe('failed');
      expect(h.rpc.calls.getAccount).toBe(queriesBefore);
      expect(h.rpc.calls.sendTransaction).toBe(0);
    });

    it('maps simulation failures and restore preambles without sending', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const bus = h.bus;
      const events = txEvents(bus);
      h.rpc.simulationErrors = ['HostError: trapped'];
      const failed = await h.service.invoke(CONTRACT_ID, 'increment', []);
      expect(await failed.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.simulation.failed');
      expect(h.rpc.calls.sendTransaction).toBe(0);

      h.rpc.simulationNeedsRestore = true;
      const restore = await h.service.invoke(CONTRACT_ID, 'increment', []);
      expect(await restore.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.simulation.failed');
      expect(h.rpc.calls.sendTransaction).toBe(0);
    });
  });

  describe('readContract and preview', () => {
    it('rejects an invalid contract id without RPC', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const result = await h.service.readContract('invalid', 'get', []);
      expect(result).toEqual({ ok: false, errorKey: 'errors.contract.not-found' });
      expect(h.rpc.calls.getLatestLedger).toBe(0);
      expect(h.rpc.calls.simulateTransaction).toBe(0);
    });

    it('reports unfunded when no wallet or source account exists', async () => {
      const h = await createHarness();
      expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual({
        ok: false,
        errorKey: 'errors.account.unfunded',
      });
      h.service.createWallet();
      h.rpc.accountError = new Error('Account not found: G');
      expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual({
        ok: false,
        errorKey: 'errors.account.unfunded',
      });
    });

    it('converts numeric, boolean, string and address return values', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const cases: Array<{ val: sdk.xdr.ScVal; expected: unknown }> = [
        {
          val: sdk.nativeToScVal(42n, { type: 'i128' }),
          expected: { ok: true, value: { type: 'number', value: '42' } },
        },
        {
          val: sdk.nativeToScVal(true, { type: 'bool' }),
          expected: { ok: true, value: { type: 'bool', value: true } },
        },
        {
          val: sdk.nativeToScVal('hello', { type: 'string' }),
          expected: { ok: true, value: { type: 'string', value: 'hello' } },
        },
        {
          val: sdk.Address.fromString(DESTINATION).toScVal(),
          expected: { ok: true, value: { type: 'address', value: DESTINATION } },
        },
        {
          val: sdk.xdr.ScVal.scvVoid(),
          expected: { ok: true },
        },
      ];
      for (const testCase of cases) {
        h.rpc.latestLedger += 1;
        h.rpc.simulationRetval = testCase.val;
        expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual(testCase.expected);
      }
    });

    it('returns contract/simulation failures from read simulations', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationErrors = ['Could not obtain contract instance from server'];
      expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual({
        ok: false,
        errorKey: 'errors.contract.not-found',
      });
      h.rpc.simulationErrors = ['HostError: trapped'];
      expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual({
        ok: false,
        errorKey: 'errors.simulation.failed',
      });
    });

    it('caches read simulations per ledger and invalidates on a new ledger', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationRetval = sdk.nativeToScVal(7n, { type: 'i128' });
      const first = await h.service.readContract(CONTRACT_ID, 'get', []);
      const second = await h.service.readContract(CONTRACT_ID, 'get', []);
      expect(first).toEqual({ ok: true, value: { type: 'number', value: '7' } });
      expect(second).toEqual(first);
      expect(h.rpc.calls.simulateTransaction).toBe(1);

      h.rpc.latestLedger += 1;
      h.rpc.simulationRetval = sdk.nativeToScVal(8n, { type: 'i128' });
      const third = await h.service.readContract(CONTRACT_ID, 'get', []);
      expect(third).toEqual({ ok: true, value: { type: 'number', value: '8' } });
      expect(h.rpc.calls.simulateTransaction).toBe(2);
    });

    it('drops an in-flight read that resolves after the cache is cleared', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationRetval = sdk.nativeToScVal(0n, { type: 'i128' });
      const original = h.rpc.simulateTransaction.bind(h.rpc);
      let first = true;
      let markStarted!: () => void;
      let release!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      h.rpc.simulateTransaction = async (tx) => {
        const response = await original(tx);
        if (first) {
          first = false;
          markStarted();
          await gate;
        }
        return response;
      };

      const pending = h.service.readContract(CONTRACT_ID, 'get', []);
      await started;
      h.service.clearLocalData();
      release();
      expect(await pending).toEqual({ ok: true, value: { type: 'number', value: '0' } });
      // The cleared snapshot must not satisfy the next read after the wallet is gone.
      expect(await h.service.readContract(CONTRACT_ID, 'get', [])).toEqual({
        ok: false,
        errorKey: 'errors.account.unfunded',
      });
    });

    it('previews payments with validation against the live balance', async () => {
      const h = await createHarness();
      h.service.createWallet();
      expect(await h.service.preview('payment', DESTINATION, [{ type: 'string', value: '1' }])).toEqual({
        feeStroops: BASE_FEE,
        ok: true,
      });
      expect(await h.service.preview('payment', 'bad', [{ type: 'string', value: '1' }])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.payment.destination',
      });
      expect(await h.service.preview('payment', DESTINATION, [{ type: 'string', value: 'abc' }])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.tx.rejected',
      });
      expect(
        await h.service.preview('payment', DESTINATION, [{ type: 'string', value: '20000' }]),
      ).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.payment.insufficient',
      });
    });

    it('previews deploy and reports unfunded accounts', async () => {
      const unfundedFetch: typeof fetch = (input) => {
        const url = urlOf(input);
        if (url.includes('/accounts/')) return Promise.resolve(jsonResponse('Not found', 404));
        return Promise.resolve(jsonResponse({}, 404));
      };
      const h = await createHarness({ fetch: unfundedFetch });
      h.service.createWallet();
      expect(await h.service.preview('deploy', CONTRACT_ID, [])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.account.unfunded',
      });

      const funded = await createHarness();
      funded.service.createWallet();
      expect(await funded.service.preview('deploy', CONTRACT_ID, [])).toEqual({
        feeStroops: BASE_FEE,
        ok: true,
      });
    });

    it('previews deploy by simulating the upload when the WASM hash is new', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const preview = await h.service.preview('deploy', 'counter', [], {
        wasmHash: VALID_WASM_HASH,
        wasmBase64: VALID_WASM_BASE64,
      });
      expect(preview).toEqual({ feeStroops: String(Number(BASE_FEE) + 500), ok: true });
      expect(h.rpc.calls.simulateTransaction).toBe(1);
      const simulated = parsedSentOps(h.rpc.simulatedXdr[0] ?? '');
      expect(simulated[0]?.hostFunc).toBe('hostFunctionTypeUploadContractWasm');
    });

    it('previews deploy by simulating contract creation when the WASM exists', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      const args = [
        { type: 'number' as const, value: '42' },
        { type: 'string' as const, value: 'hello' },
      ];
      const preview = await h.service.preview('deploy', 'counter', args, {
        wasmHash: VALID_WASM_HASH,
        wasmBase64: VALID_WASM_BASE64,
      });
      expect(preview).toEqual({ feeStroops: String(Number(BASE_FEE) + 500), ok: true });
      expect(h.rpc.calls.simulateTransaction).toBe(1);
      const simulated = parsedSentOps(h.rpc.simulatedXdr[0] ?? '');
      expect(simulated[0]?.hostFunc).toContain('CreateContract');
    });

    it('falls back to create plus init simulation when the constructor fails', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.existingWasmHash = VALID_WASM_HASH;
      h.rpc.simulationErrors = ['HostError: constructor missing', null, null];
      const preview = await h.service.preview(
        'deploy',
        'counter',
        [{ type: 'number', value: '1' }],
        { wasmHash: VALID_WASM_HASH, wasmBase64: VALID_WASM_BASE64 },
      );
      expect(preview).toEqual({
        feeStroops: String((Number(BASE_FEE) + 500) * 2),
        ok: true,
      });
      expect(h.rpc.calls.simulateTransaction).toBe(3);
      const init = sentInvokeOperation(h.rpc.simulatedXdr[2] ?? '');
      expect(init.functionName).toBe('init');
      expect(init.args).toHaveLength(1);
    });

    it('rejects mismatched WASM during deploy preview and maps simulation failures', async () => {
      const h = await createHarness();
      h.service.createWallet();
      expect(
        await h.service.preview('deploy', 'counter', [], {
          wasmHash: '0'.repeat(64),
          wasmBase64: btoa(String.fromCharCode(...VALID_WASM)),
        }),
      ).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.workshop.wasm-hash',
      });
      expect(h.rpc.calls.simulateTransaction).toBe(0);

      h.rpc.simulationErrors = ['HostError: trapped'];
      expect(
        await h.service.preview('deploy', 'counter', [], {
          wasmHash: VALID_WASM_HASH,
          wasmBase64: VALID_WASM_BASE64,
        }),
      ).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.simulation.failed',
      });
    });

    it('previews invoke with simulated resource fees and failure mapping', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const fnArg = { type: 'string' as const, value: 'increment' };
      const preview = await h.service.preview('invoke', CONTRACT_ID, [fnArg]);
      expect(preview).toEqual({ feeStroops: String(Number(BASE_FEE) + 500), ok: true });

      expect(await h.service.preview('invoke', 'bad', [fnArg])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.contract.not-found',
      });
      expect(await h.service.preview('invoke', CONTRACT_ID, [])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.simulation.failed',
      });

      h.rpc.simulationErrors = ['HostError: trapped'];
      expect(await h.service.preview('invoke', CONTRACT_ID, [fnArg])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.simulation.failed',
      });
      h.rpc.simulationErrors = ['Could not obtain contract instance'];
      expect(await h.service.preview('invoke', CONTRACT_ID, [fnArg])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.contract.not-found',
      });
      h.rpc.accountError = new Error('Account not found: G');
      expect(await h.service.preview('invoke', CONTRACT_ID, [fnArg])).toEqual({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.account.unfunded',
      });
    });
  });

  describe('soroswap', () => {
    it('quotes XLM to USDC by simulating the router without submitting', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationRetval = routerAmounts([10_000_000n, 1_125_242n]);
      const quote = await h.service.quoteSwap('1');
      expect(quote).toEqual({
        ok: true,
        amountIn: '1',
        amountOut: '0.1125242',
        minAmountOut: '0.1119615',
        amountInStroops: '10000000',
        amountOutStroops: '1125242',
        feeStroops: (BigInt(config.network.baseFeeStroops) + 500n).toString(),
      });
      expect(h.rpc.calls.simulateTransaction).toBe(1);
      expect(h.rpc.calls.sendTransaction).toBe(0);
      const quoted = sentInvokeOperation(h.rpc.simulatedXdr[0] ?? '');
      expect(quoted.functionName).toBe(config.soroswap.quoteFunction);
      expect(quoted.args).toHaveLength(2);
    });

    it('rejects invalid swap amounts and unfunded quotes without RPC', async () => {
      const h = await createHarness();
      const unfunded = await h.service.quoteSwap('1');
      expect(unfunded.ok).toBe(false);
      expect(unfunded.errorKey).toBe('errors.account.unfunded');
      expect(h.rpc.calls.simulateTransaction).toBe(0);

      h.service.createWallet();
      for (const amount of ['0', '-1', 'abc', '0.05', '101']) {
        const quote = await h.service.quoteSwap(amount);
        expect(quote.ok, amount).toBe(false);
        expect(quote.errorKey, amount).toBe('errors.swap.amount');
      }
      expect(h.rpc.calls.simulateTransaction).toBe(0);
    });

    it('maps failed and malformed quote simulations to swap errors', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationErrors = ['HostError: trapped'];
      const failed = await h.service.quoteSwap('1');
      expect(failed.ok).toBe(false);
      expect(failed.errorKey).toBe('errors.swap.failed');

      h.rpc.simulationRetval = sdk.xdr.ScVal.scvVoid();
      const malformed = await h.service.quoteSwap('1');
      expect(malformed.ok).toBe(false);
      expect(malformed.errorKey).toBe('errors.swap.failed');
    });

    it('submits a router swap with the quoted minimum and signed auth entries', async () => {
      const h = await createHarness();
      const address = h.service.createWallet();
      h.rpc.simulationRetval = routerAmounts([10_000_000n, 1_125_242n]);
      const sourceEntry = sourceAccountAuthEntry();
      h.rpc.simulationAuth = [addressAuthEntry(address), sourceEntry];
      const expectedDeadline = Math.floor(h.clock.now() / 1000) + config.soroswap.deadlineSeconds;
      const handle = await h.service.swap('1');
      expect(handle.kind).toBe('swap');
      expect(await handle.result).toBe('success');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(h.rpc.calls.simulateTransaction).toBe(2);
      expect(h.rpc.calls.sendTransaction).toBe(1);

      const sent = sentInvokeOperation(h.rpc.sentXdr[0] ?? '');
      expect(sent.functionName).toBe(config.soroswap.swapFunction);
      expect(sent.args).toHaveLength(5);
      expect(sent.args[0] ? sdk.scValToBigInt(sent.args[0]).toString() : null).toBe('10000000');
      expect(sent.args[1] ? sdk.scValToBigInt(sent.args[1]).toString() : null).toBe('1119615');
      const pathArg = sent.args[2] as unknown as { readonly type: string; readonly value?: unknown };
      expect(pathArg.type).toBe('scvVec');
      expect(Array.isArray(pathArg.value) ? pathArg.value.length : 0).toBe(2);
      expect(sent.args[4] ? sdk.scValToBigInt(sent.args[4]).toString() : null).toBe(
        String(expectedDeadline),
      );
      expect(sent.auth).toHaveLength(2);
      expect(sent.auth[0]?.credentials.type).toBe('sorobanCredentialsAddress');
      expect(sent.auth[0]?.credentials.value?.signature?.type).toBe('scvVec');
      expect(sent.auth[0]?.credentials.value?.signatureExpirationLedger).toBe(
        h.rpc.latestLedger + config.network.authEntryValidLedgers,
      );
      expect(sent.auth[1]?.credentials.type).toBe('sorobanCredentialsSourceAccount');
      expect(sent.auth[1]?.credentials.value).toBeNull();
    });

    it('leaves source-account-only auth untouched and never resends on timeout', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationRetval = routerAmounts([10_000_000n, 1_125_242n]);
      h.rpc.simulationAuth = [sourceAccountAuthEntry()];
      const ok = await h.service.swap('1');
      expect(await ok.result).toBe('success');
      const sent = sentInvokeOperation(h.rpc.sentXdr[0] ?? '');
      expect(sent.auth).toHaveLength(1);
      expect(sent.auth[0]?.credentials.type).toBe('sorobanCredentialsSourceAccount');
    });

    it('times out the swap to unknown without resending signed bytes', async () => {
      const h = await createHarness();
      h.service.createWallet();
      h.rpc.simulationRetval = routerAmounts([10_000_000n, 1_125_242n]);
      h.rpc.txStatuses = Array.from({ length: 80 }, () => 'NOT_FOUND' as const);
      const events = txEvents(h.bus);
      const handle = await h.service.swap('1');
      expect(await handle.result).toBe('unknown');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.network.timeout');
      expect(h.rpc.calls.sendTransaction).toBe(1);
    });

    it('fails swap with the amount error when validation rejects input', async () => {
      const h = await createHarness();
      h.service.createWallet();
      const events = txEvents(h.bus);
      const handle = await h.service.swap('1000');
      expect(await handle.result).toBe('failed');
      expect(events.at(-1)?.detail?.errorKey).toBe('errors.swap.amount');
      expect(h.rpc.calls.sendTransaction).toBe(0);
    });
  });

  describe('ledger and network status', () => {
    it('reads the latest ledger and emits a ledger event', async () => {
      const bus = new EventBus();
      const h = await createHarness({ bus });
      const events: EventOf<'ledger'>[] = [];
      bus.on('ledger', (event) => events.push(event));
      const snapshot = await h.service.getLedger();
      expect(snapshot).toEqual({
        sequence: 1000,
        closedAt: new Date(1700000000 * 1000).toISOString(),
      });
      expect(events).toEqual([
        { type: 'ledger', sequence: 1000, closedAt: snapshot.closedAt },
      ]);
      expect(h.rpc.calls.getLatestLedger).toBe(1);
    });

    it('streams new ledgers to watchLedger listeners', async () => {
      const clock = blockingClock();
      const bus = new EventBus();
      const h = await createHarness({ bus, clock });
      let unsubscribe = (): void => {};
      const first = new Promise<number>((resolve) => {
        unsubscribe = h.service.watchLedger((ledger) => resolve(ledger.sequence));
      });
      const sequence = await first;
      expect(sequence).toBe(1000);
      await flushMicrotasks(4);
      expect(clock.sleeps).toEqual([config.network.ledgerPollSeconds * 1000]);
      unsubscribe();
      const events: EventOf<'ledger'>[] = [];
      bus.on('ledger', (event) => events.push(event));
      expect(events).toHaveLength(0);
    });

    it('reports reachable latency and false when the RPC probe fails', async () => {
      const h = await createHarness();
      h.rpc.onLatestLedger = () => h.clock.advance(25);
      expect(await h.service.networkStatus()).toEqual({ reachable: true, latencyMs: 25 });
      h.rpc.latestLedgerError = new Error('offline');
      expect(await h.service.networkStatus()).toEqual({ reachable: false, latencyMs: null });
    });

    it('stop polling on dispose', async () => {
      const h = await createHarness();
      h.service.dispose();
      const listener = vi.fn();
      const unsubscribe = h.service.watchLedger(listener);
      await flushMicrotasks(4);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });
});
