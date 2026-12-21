import { describe, expect, it } from 'vitest';
import { EventBus } from '@core/events';
import type { StellarRpc, StellarSdk } from '@stellar/config';
import {
  LedgerWatcher,
  toSnapshot,
  type LedgerWatcherOptions,
} from '@stellar/ledgerWatcher';
import type { LedgerSnapshot } from '@stellar/StellarService';
import { RequestLimiter } from '@stellar/txPipeline';

type Timing = LedgerWatcherOptions['timing'];

interface RpcLatestLedger {
  readonly sequence: number;
  readonly closeTime?: string | number | undefined;
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

/** A manually settled promise used to hold RPC calls without real timers. */
function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface SleepRequest {
  readonly ms: number;
  readonly signal: AbortSignal | undefined;
  readonly settled: boolean;
  resolve(): void;
  reject(error: unknown): void;
}

/**
 * Timer-free, AbortSignal-aware sleep double. Each requested sleep stays
 * pending until the test resolves it explicitly or its signal aborts.
 */
class ManualSleep {
  readonly requests: SleepRequest[] = [];
  private active = 0;

  get pendingCount(): number {
    return this.active;
  }

  readonly sleep = (ms: number, signal?: AbortSignal): Promise<void> => {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error('sleep aborted before start'));
        return;
      }
      this.active += 1;
      let settled = false;
      let abortListener: (() => void) | null = null;

      const settle = (complete: () => void): void => {
        if (settled) return;
        settled = true;
        this.active -= 1;
        if (abortListener !== null) {
          signal?.removeEventListener('abort', abortListener);
          abortListener = null;
        }
        complete();
      };

      const request: SleepRequest = {
        ms,
        signal,
        get settled(): boolean {
          return settled;
        },
        resolve: () => settle(resolve),
        reject: (error: unknown) => settle(() => reject(error)),
      };

      abortListener = () => request.reject(new Error('sleep aborted'));
      this.requests.push(request);
      signal?.addEventListener('abort', abortListener, { once: true });
    });
  };
}

const DEFAULT_TIMING: Timing = {
  txPollMs: 1000,
  txTimeoutMs: 30_000,
  txTimeBoundsSeconds: 60,
  backoffBaseMs: 500,
  backoffMaxMs: 30_000,
  backoffJitterRatio: 0.2,
  maxRetries: 3,
  sdkTimeoutMs: 30_000,
};

interface HarnessOptions {
  readonly getLatestLedger: () => Promise<RpcLatestLedger>;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly ledgerPollMs?: number;
  readonly limiterMax?: number;
}

interface Harness {
  readonly watcher: LedgerWatcher;
  readonly bus: EventBus;
  readonly sleeper: ManualSleep;
  readonly limiter: RequestLimiter;
  readonly rpcCalls: () => number;
}

const FIXED_NOW_MS = Date.UTC(2026, 11, 22, 12, 0, 0);
const FIXED_NOW_ISO = new Date(FIXED_NOW_MS).toISOString();

function createHarness(options: HarnessOptions): Harness {
  const bus = new EventBus();
  const sleeper = new ManualSleep();
  const limiter = new RequestLimiter(options.limiterMax ?? 2);
  let calls = 0;

  const rpc = {
    getLatestLedger: (): Promise<RpcLatestLedger> => {
      calls += 1;
      return options.getLatestLedger();
    },
  } as unknown as StellarRpc;
  const sdk = {} as unknown as StellarSdk;

  const watcher = new LedgerWatcher({
    sdk,
    rpc,
    bus,
    timing: DEFAULT_TIMING,
    ledgerPollMs: options.ledgerPollMs ?? 5000,
    sleep: sleeper.sleep,
    now: options.now ?? (() => FIXED_NOW_MS),
    random: options.random ?? (() => 0.5),
    limiter,
  });

  return { watcher, bus, sleeper, limiter, rpcCalls: () => calls };
}

async function flushMicrotasks(rounds = 20): Promise<void> {
  for (let round = 0; round < rounds; round += 1) {
    await Promise.resolve();
  }
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  maxRounds = 200,
): Promise<void> {
  for (let round = 0; round < maxRounds; round += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function waitForSleep(
  sleeper: ManualSleep,
  index: number,
): Promise<SleepRequest> {
  const ordinal = index + 1;
  await waitFor(() => sleeper.requests.length > index, `sleep request #${ordinal}`);
  const request = sleeper.requests[index];
  if (!request) throw new Error(`Sleep request #${ordinal} missing`);
  return request;
}

async function shutdown(harness: Harness): Promise<void> {
  harness.watcher.dispose();
  await flushMicrotasks(30);
  if (harness.sleeper.pendingCount !== 0) {
    throw new Error(
      `Expected all sleeps to settle after dispose, ${harness.sleeper.pendingCount} still pending`,
    );
  }
}

describe('toSnapshot', () => {
  const closeSeconds = 1_700_000_000;
  const expectedIso = '2023-11-14T22:13:20.000Z';

  it('converts numeric seconds strings to an ISO close time', () => {
    expect(toSnapshot({ sequence: 7, closeTime: String(closeSeconds) }, FIXED_NOW_MS)).toEqual({
      sequence: 7,
      closedAt: expectedIso,
    });
  });

  it('treats large numeric strings as milliseconds', () => {
    const result = toSnapshot(
      { sequence: 8, closeTime: String(closeSeconds * 1000) },
      FIXED_NOW_MS,
    );
    expect(result).toEqual({ sequence: 8, closedAt: expectedIso });
  });

  it('parses ISO-ish close time strings', () => {
    expect(
      toSnapshot({ sequence: 9, closeTime: '2026-12-22T10:00:00Z' }, FIXED_NOW_MS).closedAt,
    ).toBe('2026-12-22T10:00:00.000Z');
    expect(
      toSnapshot(
        { sequence: 10, closeTime: '2026-12-22T10:00:00+02:00' },
        FIXED_NOW_MS,
      ).closedAt,
    ).toBe('2026-12-22T08:00:00.000Z');
  });

  it('converts numeric close times as seconds', () => {
    expect(toSnapshot({ sequence: 11, closeTime: closeSeconds }, FIXED_NOW_MS)).toEqual({
      sequence: 11,
      closedAt: expectedIso,
    });
  });

  it('falls back to now when closeTime is missing or unparseable', () => {
    expect(toSnapshot({ sequence: 12 }, FIXED_NOW_MS).closedAt).toBe(FIXED_NOW_ISO);
    expect(toSnapshot({ sequence: 13, closeTime: undefined }, FIXED_NOW_MS).closedAt).toBe(
      FIXED_NOW_ISO,
    );
    expect(toSnapshot({ sequence: 14, closeTime: '' }, FIXED_NOW_MS).closedAt).toBe(
      FIXED_NOW_ISO,
    );
    expect(
      toSnapshot({ sequence: 15, closeTime: 'not-a-close-time' }, FIXED_NOW_MS).closedAt,
    ).toBe(FIXED_NOW_ISO);
  });
});

describe('LedgerWatcher', () => {
  it('replays the latest snapshot to a new listener without re-emitting the bus event', async () => {
    const harness = createHarness({
      getLatestLedger: async () => ({ sequence: 10, closeTime: '1700000000' }),
    });
    try {
      const busEvents: Array<{ sequence: number; closedAt: string }> = [];
      harness.bus.on('ledger', (event) => {
        busEvents.push({ sequence: event.sequence, closedAt: event.closedAt });
      });

      const initial = await harness.watcher.getLedger();
      expect(initial).toEqual({
        sequence: 10,
        closedAt: new Date(1_700_000_000_000).toISOString(),
      });
      expect(busEvents).toHaveLength(1);

      const seen: LedgerSnapshot[] = [];
      harness.watcher.watch((ledger) => seen.push(ledger));

      // The replay is synchronous and carries the exact latest snapshot.
      expect(seen).toEqual([initial]);

      const firstSleep = await waitForSleep(harness.sleeper, 0);
      expect(firstSleep.ms).toBe(5000);
      await flushMicrotasks();

      // Polling fetched the same sequence: no duplicate bus event or callback.
      expect(harness.rpcCalls()).toBe(2);
      expect(busEvents).toEqual([
        { sequence: 10, closedAt: new Date(1_700_000_000_000).toISOString() },
      ]);
      expect(seen).toEqual([initial]);
    } finally {
      await shutdown(harness);
    }
  });

  it('emits bus ledger events and notifies listeners only when the sequence changes', async () => {
    const responses: RpcLatestLedger[] = [
      { sequence: 100, closeTime: '1700000000' },
      { sequence: 100, closeTime: '1700000005' },
      { sequence: 101, closeTime: '1700000010' },
    ];
    let next = 0;
    const harness = createHarness({
      getLatestLedger: async () => {
        const response = responses[Math.min(next, responses.length - 1)];
        if (!response) throw new Error('missing ledger response');
        next += 1;
        return response;
      },
    });
    try {
      const busEvents: Array<{ sequence: number; closedAt: string }> = [];
      const seen: LedgerSnapshot[] = [];
      harness.bus.on('ledger', (event) => {
        busEvents.push({ sequence: event.sequence, closedAt: event.closedAt });
      });
      harness.watcher.watch((ledger) => seen.push(ledger));

      const sleep1 = await waitForSleep(harness.sleeper, 0);
      expect(sleep1.ms).toBe(5000);
      expect(busEvents.map((event) => event.sequence)).toEqual([100]);
      expect(seen.map((snapshot) => snapshot.sequence)).toEqual([100]);

      sleep1.resolve();
      const sleep2 = await waitForSleep(harness.sleeper, 1);
      expect(sleep2.ms).toBe(5000);
      // A newer closeTime for the same sequence still updates `snapshot`.
      expect(harness.watcher.snapshot).toEqual({
        sequence: 100,
        closedAt: new Date(1_700_000_005_000).toISOString(),
      });
      expect(busEvents.map((event) => event.sequence)).toEqual([100]);
      expect(seen.map((snapshot) => snapshot.sequence)).toEqual([100]);

      sleep2.resolve();
      const sleep3 = await waitForSleep(harness.sleeper, 2);
      expect(sleep3.ms).toBe(5000);
      expect(busEvents.map((event) => event.sequence)).toEqual([100, 101]);
      expect(seen.map((snapshot) => snapshot.sequence)).toEqual([100, 101]);
      expect(busEvents[1]).toEqual({
        sequence: 101,
        closedAt: new Date(1_700_000_010_000).toISOString(),
      });

      // Direct getLedger() also deduplicates by sequence.
      const direct = await harness.watcher.getLedger();
      expect(direct.sequence).toBe(101);
      expect(busEvents).toHaveLength(2);
      expect(seen).toHaveLength(2);
    } finally {
      await shutdown(harness);
    }
  });

  it('keeps polling and notifying other listeners when one listener throws', async () => {
    let sequence = 200;
    const harness = createHarness({
      getLatestLedger: async () => {
        sequence += 1;
        return { sequence, closeTime: '1700000000' };
      },
    });
    try {
      const received: number[] = [];
      harness.watcher.watch(() => {
        throw new Error('faulty listener');
      });
      harness.watcher.watch((ledger) => received.push(ledger.sequence));

      const sleep1 = await waitForSleep(harness.sleeper, 0);
      expect(sleep1.ms).toBe(5000);
      expect(received).toEqual([201]);

      sleep1.resolve();
      const sleep2 = await waitForSleep(harness.sleeper, 1);
      expect(sleep2.ms).toBe(5000);
      expect(received).toEqual([201, 202]);
    } finally {
      await shutdown(harness);
    }
  });

  it('keeps polling after one of two listeners unsubscribes and stops after the last one does', async () => {
    let sequence = 300;
    const harness = createHarness({
      getLatestLedger: async () => {
        sequence += 1;
        return { sequence, closeTime: '1700000000' };
      },
    });
    try {
      const first: number[] = [];
      const second: number[] = [];
      const unsubscribeFirst = harness.watcher.watch((ledger) => first.push(ledger.sequence));
      const unsubscribeSecond = harness.watcher.watch((ledger) => second.push(ledger.sequence));

      const sleep1 = await waitForSleep(harness.sleeper, 0);
      expect(first).toEqual([301]);
      expect(second).toEqual([301]);

      unsubscribeFirst();
      expect(harness.sleeper.pendingCount).toBe(1);
      sleep1.resolve();
      const sleep2 = await waitForSleep(harness.sleeper, 1);
      expect(sleep2.ms).toBe(5000);
      expect(first).toEqual([301]);
      expect(second).toEqual([301, 302]);

      unsubscribeSecond();
      await waitFor(() => harness.sleeper.pendingCount === 0, 'pending sleep to abort');
      const callsAtStop = harness.rpcCalls();
      const requestsAtStop = harness.sleeper.requests.length;

      await flushMicrotasks(50);
      expect(harness.rpcCalls()).toBe(callsAtStop);
      expect(harness.sleeper.requests.length).toBe(requestsAtStop);
      expect(harness.sleeper.pendingCount).toBe(0);
    } finally {
      await shutdown(harness);
    }
  });

  it('runs getLedger through the RequestLimiter and returns the snapshot', async () => {
    const rpcDeferred = createDeferred<RpcLatestLedger>();
    const harness = createHarness({
      limiterMax: 1,
      getLatestLedger: () => rpcDeferred.promise,
    });
    const blocker = createDeferred<void>();
    try {
      const busEvents: number[] = [];
      harness.bus.on('ledger', (event) => busEvents.push(event.sequence));

      const blockerPromise = harness.limiter.run(() => blocker.promise);
      const ledgerPromise = harness.watcher.getLedger();
      await flushMicrotasks();

      // Limiter is saturated by the blocker, so getLedger has not hit the RPC.
      expect(harness.rpcCalls()).toBe(0);
      expect(harness.limiter.inFlight).toBe(1);
      expect(harness.limiter.pending).toBe(1);

      blocker.resolve(undefined);
      await blockerPromise;
      await flushMicrotasks();
      expect(harness.rpcCalls()).toBe(1);

      rpcDeferred.resolve({ sequence: 77, closeTime: '1700000000' });
      await expect(ledgerPromise).resolves.toEqual({
        sequence: 77,
        closedAt: new Date(1_700_000_000_000).toISOString(),
      });
      expect(busEvents).toEqual([77]);
      expect(harness.limiter.inFlight).toBe(0);
      expect(harness.limiter.pending).toBe(0);
    } finally {
      blocker.resolve(undefined);
      rpcDeferred.resolve({ sequence: 0, closeTime: undefined });
      await shutdown(harness);
    }
  });

  it('backs off exponentially after failures and recovers once the RPC succeeds', async () => {
    let attempts = 0;
    let randomCalls = 0;
    const harness = createHarness({
      random: () => {
        const value = randomCalls === 0 ? 0 : 1;
        randomCalls += 1;
        return value;
      },
      getLatestLedger: () => {
        attempts += 1;
        if (attempts <= 2) {
          return Promise.reject(new Error(`transient RPC failure ${attempts}`));
        }
        return Promise.resolve({ sequence: 42, closeTime: '1700000000' });
      },
    });
    try {
      const busEvents: Array<{ sequence: number; closedAt: string }> = [];
      const seen: LedgerSnapshot[] = [];
      harness.bus.on('ledger', (event) => {
        busEvents.push({ sequence: event.sequence, closedAt: event.closedAt });
      });
      harness.watcher.watch((ledger) => seen.push(ledger));

      const backoff1 = await waitForSleep(harness.sleeper, 0);
      // First failure: base 500ms, random 0 => -20% jitter => 400ms.
      expect(backoff1.ms).toBeGreaterThanOrEqual(400);
      expect(backoff1.ms).toBeLessThanOrEqual(600);
      expect(backoff1.ms).toBe(400);
      expect(backoff1.signal?.aborted).toBe(false);
      expect(attempts).toBe(1);
      expect(seen).toEqual([]);

      backoff1.resolve();
      const backoff2 = await waitForSleep(harness.sleeper, 1);
      // Second failure: raw 1000ms, random 1 => +20% jitter => 1200ms.
      expect(backoff2.ms).toBeGreaterThanOrEqual(800);
      expect(backoff2.ms).toBeLessThanOrEqual(1200);
      expect(backoff2.ms).toBe(1200);
      expect(backoff2.ms).toBeGreaterThan(backoff1.ms);
      expect(attempts).toBe(2);
      expect(seen).toEqual([]);

      backoff2.resolve();
      const pollSleep = await waitForSleep(harness.sleeper, 2);
      expect(pollSleep.ms).toBe(5000);
      expect(attempts).toBe(3);

      const expected = {
        sequence: 42,
        closedAt: new Date(1_700_000_000_000).toISOString(),
      };
      expect(seen).toEqual([expected]);
      expect(busEvents).toEqual([expected]);
    } finally {
      await shutdown(harness);
    }
  });

  it('dispose stops the loop and makes later watch calls no-ops', async () => {
    let sequence = 400;
    const harness = createHarness({
      getLatestLedger: async () => {
        sequence += 1;
        return { sequence, closeTime: '1700000000' };
      },
    });
    try {
      const first: number[] = [];
      harness.watcher.watch((ledger) => first.push(ledger.sequence));
      const firstSleep = await waitForSleep(harness.sleeper, 0);
      expect(firstSleep.ms).toBe(5000);
      expect(first).toEqual([401]);

      harness.watcher.dispose();
      await waitFor(() => harness.sleeper.pendingCount === 0, 'dispose to abort pending sleep');
      await flushMicrotasks(50);

      const callsAfterDispose = harness.rpcCalls();
      const requestsAfterDispose = harness.sleeper.requests.length;

      const later: number[] = [];
      const unsubscribe = harness.watcher.watch((ledger) => later.push(ledger.sequence));
      expect(() => unsubscribe()).not.toThrow();
      await flushMicrotasks(20);

      expect(later).toEqual([]);
      expect(first).toEqual([401]);
      expect(harness.rpcCalls()).toBe(callsAfterDispose);
      expect(harness.sleeper.requests.length).toBe(requestsAfterDispose);
      expect(harness.sleeper.pendingCount).toBe(0);
    } finally {
      await shutdown(harness);
    }
  });

  it('dispose while an RPC poll is in flight drains without starting another poll', async () => {
    const rpcDeferred = createDeferred<RpcLatestLedger>();
    const harness = createHarness({ getLatestLedger: () => rpcDeferred.promise });
    try {
      const seen: number[] = [];
      harness.watcher.watch((ledger) => seen.push(ledger.sequence));
      await flushMicrotasks(5);
      expect(harness.rpcCalls()).toBe(1);
      expect(seen).toEqual([]);

      harness.watcher.dispose();
      rpcDeferred.resolve({ sequence: 500, closeTime: '1700000000' });
      await flushMicrotasks(50);

      expect(harness.rpcCalls()).toBe(1);
      expect(seen).toEqual([]);
      expect(harness.sleeper.requests).toHaveLength(0);
      expect(harness.sleeper.pendingCount).toBe(0);
    } finally {
      rpcDeferred.resolve({ sequence: 500, closeTime: '1700000000' });
      await shutdown(harness);
    }
  });
});
