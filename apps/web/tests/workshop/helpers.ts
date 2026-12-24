import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventBus } from '@core/events';
import { MockStellarService } from '@stellar/MockStellarService';
import { WorkshopRuntime } from '@workshop/runtime';
import type {
  WorkshopFetcher,
  WorkshopFetcherResponse,
} from '@workshop/types';

export const CONTRACTS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../public/contracts',
);

/** Split a manifest URL into `[baseUrl, relativeFile]`. */
export function splitContractsUrl(
  input: string,
  baseUrl: string,
): { readonly baseUrl: string; readonly relative: string } {
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  if (input.startsWith(`${base}/`)) {
    return { baseUrl: base, relative: input.slice(base.length + 1) };
  }
  throw new Error(`Unexpected contracts URL: ${input}`);
}

function responseOf(bytes: Uint8Array): WorkshopFetcherResponse {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy.buffer;
    },
    text: async () => new TextDecoder().decode(bytes),
  };
}

export interface FileFetcherOptions {
  readonly overrides?: Readonly<Record<string, Uint8Array | string | null>>;
  readonly failures?: ReadonlySet<string>;
  readonly requests?: string[];
}

/**
 * Serve files from `public/contracts` for workshop tests, optionally overriding
 * individual files (to simulate tampered WASM or network failures).
 */
export function createContractsFetcher(
  baseUrl: string,
  options: FileFetcherOptions = {},
): WorkshopFetcher {
  return async (input: string): Promise<WorkshopFetcherResponse> => {
    options.requests?.push(input);
    const { relative } = splitContractsUrl(input, baseUrl);
    if (options.failures?.has(relative)) throw new Error(`failed to fetch ${relative}`);
    const override = options.overrides?.[relative];
    if (override === null) {
      return {
        ok: false,
        status: 404,
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => '',
      };
    }
    if (override !== undefined) {
      const bytes = typeof override === 'string' ? new TextEncoder().encode(override) : override;
      return responseOf(bytes);
    }
    const bytes = readFileSync(join(CONTRACTS_DIR, normalize(relative)));
    return responseOf(bytes);
  };
}

export function readContractsFile(relative: string): string {
  return readFileSync(join(CONTRACTS_DIR, relative), 'utf8');
}

export function readContractsBytes(relative: string): Uint8Array {
  return new Uint8Array(readFileSync(join(CONTRACTS_DIR, relative)));
}

export interface WorkshopHarnessOptions {
  readonly createWallet?: boolean;
  readonly fetcherOptions?: FileFetcherOptions;
  readonly baseUrl?: string;
  readonly readRadius?: number;
  readonly contractPositions?: Readonly<Record<string, { readonly x: number; readonly z: number }>>;
}

export interface WorkshopHarness {
  readonly bus: EventBus;
  readonly service: MockStellarService;
  readonly runtime: WorkshopRuntime;
  readonly opened: RequestLike[];
  dispose(): void;
}

type RequestLike = Parameters<NonNullable<import('@workshop/runtime').WorkshopUiPort['openAction']>>[0];

export function createWorkshopHarness(options: WorkshopHarnessOptions = {}): WorkshopHarness {
  const bus = new EventBus();
  const service = new MockStellarService({
    bus,
    latencyMs: 0,
    jitterMs: 0,
    manualLedger: true,
  });
  const baseUrl = options.baseUrl ?? '/contracts';
  if (options.createWallet !== false) service.createWallet();
  const opened: RequestLike[] = [];
  const runtime = new WorkshopRuntime({
    bus,
    service,
    ui: {
      openAction: (request) => {
        opened.push(request);
      },
    },
    fetcher: createContractsFetcher(baseUrl, options.fetcherOptions),
    baseUrl,
    translate: (key) => key,
    getContractPosition: (contract, positionIndex) => {
      const override = options.contractPositions?.[contract.contractId];
      if (override) return override;
      return { x: positionIndex * 2 + 1, z: positionIndex * 2 + 1 };
    },
    ...(options.readRadius !== undefined ? { readRadius: options.readRadius } : {}),
  });
  return {
    bus,
    service,
    runtime,
    opened,
    dispose(): void {
      runtime.dispose();
      service.dispose();
    },
  };
}

/** Let queued microtasks and zero-delay mock timers settle. */
export async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
