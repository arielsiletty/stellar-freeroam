/**
 * Ledger watcher: polls the latest ledger sequence every `ledgerPollSeconds`
 * and uses exponential backoff with jitter after transient failures. No timer
 * or promise work ever blocks the simulation/render loop.
 */
import type { EventBus } from '@core/events';
import type { StellarRpc, StellarSdk } from './config';
import type { LedgerSnapshot } from './StellarService';
import { computeBackoff, type PipelineContext, type TxPipelineTiming } from './txPipeline';

export interface LedgerWatcherOptions {
  readonly sdk: StellarSdk;
  readonly rpc: StellarRpc;
  readonly bus: EventBus;
  readonly timing: Pick<
    TxPipelineTiming,
    | 'txPollMs'
    | 'txTimeoutMs'
    | 'txTimeBoundsSeconds'
    | 'backoffBaseMs'
    | 'backoffMaxMs'
    | 'backoffJitterRatio'
    | 'maxRetries'
    | 'sdkTimeoutMs'
  >;
  readonly ledgerPollMs: number;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now: () => number;
  readonly random: () => number;
  readonly limiter: PipelineContext['limiter'];
}

export class LedgerWatcher {
  private readonly listeners = new Set<(ledger: LedgerSnapshot) => void>();
  private controller: AbortController | null = null;
  private generation = 0;
  private latest: LedgerSnapshot | null = null;
  private disposed = false;

  constructor(private readonly opts: LedgerWatcherOptions) {}

  get snapshot(): LedgerSnapshot | null {
    return this.latest;
  }

  watch(listener: (ledger: LedgerSnapshot) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    if (this.latest) {
      try {
        listener(this.latest);
      } catch {
        // A faulty listener must not prevent polling from starting for others.
      }
    }
    this.ensureRunning();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  async getLedger(): Promise<LedgerSnapshot> {
    const snapshot = await this.fetchSnapshot();
    this.publish(snapshot);
    return snapshot;
  }

  private async fetchSnapshot(signal?: AbortSignal): Promise<LedgerSnapshot> {
    const result = await this.opts.limiter.run(
      () => this.opts.rpc.getLatestLedger(),
      signal,
    );
    return toSnapshot(result, this.opts.now());
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.listeners.clear();
  }

  private ensureRunning(): void {
    if (this.disposed) return;
    if (this.controller && !this.controller.signal.aborted) return;
    const controller = new AbortController();
    this.controller = controller;
    const generation = ++this.generation;
    const loop = this.run(controller);
    void loop.finally(() => {
      if (this.generation !== generation) return;
      if (this.controller === controller) this.controller = null;
    }).catch(() => {
      // run() never rejects; swallow cleanup rejection defensively.
    });
  }

  private stop(): void {
    this.generation += 1;
    const controller = this.controller;
    this.controller = null;
    controller?.abort();
  }

  private publish(snapshot: LedgerSnapshot): void {
    const isNewSequence = this.latest === null || snapshot.sequence !== this.latest.sequence;
    this.latest = snapshot;
    if (!isNewSequence) return;
    this.opts.bus.emit({
      type: 'ledger',
      sequence: snapshot.sequence,
      closedAt: snapshot.closedAt,
    });
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // One faulty subscriber must not stop ledger polling for others.
      }
    }
  }

  private async run(controller: AbortController): Promise<void> {
    let failures = 0;
    while (!controller.signal.aborted) {
      try {
        const snapshot = await this.fetchSnapshot(controller.signal);
        if (controller.signal.aborted || this.disposed) return;
        this.publish(snapshot);
        failures = 0;
        await this.opts.sleep(this.opts.ledgerPollMs, controller.signal);
      } catch {
        failures += 1;
        if (controller.signal.aborted) return;
        const delay = computeBackoff(
          failures - 1,
          this.opts.random,
          this.opts.timing.backoffBaseMs,
          this.opts.timing.backoffMaxMs,
          this.opts.timing.backoffJitterRatio,
        );
        try {
          await this.opts.sleep(delay, controller.signal);
        } catch {
          if (controller.signal.aborted) return;
        }
      }
    }
  }
}

export function toSnapshot(
  latest: { readonly sequence: number; readonly closeTime?: string | number | undefined },
  nowMs: number,
): LedgerSnapshot {
  const fallback = new Date(nowMs).toISOString();
  const raw = latest.closeTime;
  let closedAt = fallback;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw >= 1e12 ? raw : raw * 1000;
    const parsed = new Date(ms);
    if (!Number.isNaN(parsed.getTime())) closedAt = parsed.toISOString();
  } else if (typeof raw === 'string' && raw.length > 0) {
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric > 0) {
      const ms = numeric >= 1e12 ? numeric : numeric * 1000;
      const parsed = new Date(ms);
      if (!Number.isNaN(parsed.getTime())) closedAt = parsed.toISOString();
    } else {
      const parsed = Date.parse(raw);
      if (!Number.isNaN(parsed)) closedAt = new Date(parsed).toISOString();
    }
  }
  return { sequence: latest.sequence, closedAt };
}
