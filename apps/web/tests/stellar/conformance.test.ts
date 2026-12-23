// @vitest-environment node
/**
 * Interface conformance suite shared by the mock and live StellarService
 * implementations (ADR-0010). The live service always runs here against a fake
 * RPC transport; the real testnet run is opt-in via `STELLAR_LIVE_SMOKE=1`.
 */
import { describe, expect, it } from 'vitest';
import * as sdk from '@stellar/stellar-sdk';
import { EventBus, type EventOf } from '@core/events';
import { config } from '@core/config';
import { MockStellarService } from '@stellar/MockStellarService';
import { createLiveStellarService } from '@stellar/liveService';
import { testnetEndpoints, type StellarService } from '@stellar/StellarService';
import { createHarness, memoryStorage } from './fakeRpc';

interface ConformanceContext {
  readonly service: StellarService;
  readonly bus: EventBus;
  dispose(): void;
}

type ConformanceFactory = () => Promise<ConformanceContext>;

const ADDRESS_PATTERN = /^G[A-Z2-7]{55}$/;
const SECRET_PATTERN = /^S[A-Z2-7]{55}$/;
const TX_STATES = ['preparing', 'signing', 'submitted', 'waiting', 'success'] as const;

function txEvents(bus: EventBus): EventOf<'tx'>[] {
  const events: EventOf<'tx'>[] = [];
  bus.on('tx', (event) => events.push(event));
  return events;
}

function stateOf(events: readonly EventOf<'tx'>[], kind: 'fund' | 'payment' | 'swap'): string[] {
  return events.filter((event) => event.kind === kind).map((event) => event.state);
}

function defineConformanceSuite(name: string, create: ConformanceFactory): void {
  describe(`${name} StellarService conformance`, () => {
    it('starts without a wallet and targets the testnet passphrase', async () => {
      const context = await create();
      try {
        const { service } = context;
        expect(service.networkPassphrase).toBe(testnetEndpoints.networkPassphrase);
        expect(service.hasWallet()).toBe(false);
        expect(await service.getAccount()).toEqual({
          address: '',
          funded: false,
          balanceXlm: '0',
          sequence: null,
        });
        expect(await service.getBalance()).toBe('0');
        expect(await service.ensureAccount()).toBe(false);
        expect(service.getDeployedContracts()).toEqual([]);
      } finally {
        context.dispose();
      }
    });

    it('creates a wallet idempotently with valid address and secret', async () => {
      const context = await create();
      try {
        const { service } = context;
        const address = service.createWallet();
        expect(address).toMatch(ADDRESS_PATTERN);
        expect(service.hasWallet()).toBe(true);
        expect(service.createWallet()).toBe(address);
        expect(service.getAddress()).toBe(address);
        expect(service.getSecret()).toMatch(SECRET_PATTERN);
      } finally {
        context.dispose();
      }
    });

    it('funds through Friendbot and exposes the funded account', async () => {
      const context = await create();
      try {
        const { service, bus } = context;
        const address = service.createWallet();
        const events = txEvents(bus);
        const handle = await service.fundWithFriendbot();
        expect(handle.kind).toBe('fund');
        expect(await handle.result).toBe('success');
        expect(handle.state).toBe('success');
        expect(handle.hash).toBeTruthy();
        expect(stateOf(events, 'fund')).toEqual([...TX_STATES]);

        expect(await service.ensureAccount()).toBe(true);
        const account = await service.getAccount();
        expect(account.address).toBe(address);
        expect(account.funded).toBe(true);
        expect(account.sequence).not.toBeNull();
        expect(Number(account.balanceXlm)).toBeGreaterThan(0);
        expect(await service.getBalance()).toBe(account.balanceXlm);
      } finally {
        context.dispose();
      }
    });

    it('sends a payment and tracks the transaction lifecycle', async () => {
      const context = await create();
      try {
        const { service, bus } = context;
        await (await service.fundWithFriendbot()).result;
        const address = service.getAddress();
        const events = txEvents(bus);
        const handle = await service.sendPayment(address, '1');
        expect(handle.kind).toBe('payment');
        expect(await handle.result).toBe('success');
        expect(handle.state).toBe('success');
        expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
        expect(stateOf(events, 'payment')).toEqual([...TX_STATES]);
      } finally {
        context.dispose();
      }
    });

    it('rejects a payment to an invalid destination', async () => {
      const context = await create();
      try {
        const { service, bus } = context;
        await (await service.fundWithFriendbot()).result;
        const events = txEvents(bus);
        const handle = await service.sendPayment('not-an-address', '1');
        expect(await handle.result).toBe('failed');
        expect(events.at(-1)?.detail?.errorKey).toBe('errors.payment.destination');
      } finally {
        context.dispose();
      }
    });

    it('quotes and executes a Soroswap swap on the shared interface', async () => {
    const context = await create();
    try {
      const { service, bus } = context;
      await (await service.fundWithFriendbot()).result;
      const quote = await service.quoteSwap(config.soroswap.defaultAmountXlm);
      expect(quote.ok).toBe(true);
      expect(Number(quote.amountIn)).toBeGreaterThan(0);
      expect(Number(quote.amountOut)).toBeGreaterThan(0);
      expect(Number(quote.minAmountOut)).toBeLessThanOrEqual(Number(quote.amountOut));
      expect(BigInt(quote.amountOutStroops)).toBeGreaterThan(0n);

      const events = txEvents(bus);
      const handle = await service.swap(config.soroswap.defaultAmountXlm);
      expect(handle.kind).toBe('swap');
      expect(await handle.result).toBe('success');
      expect(handle.state).toBe('success');
      expect(handle.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stateOf(events, 'swap')).toEqual([...TX_STATES]);

      const invalid = await service.quoteSwap('0');
      expect(invalid.ok).toBe(false);
      expect(invalid.errorKey).toBe('errors.swap.amount');
    } finally {
      context.dispose();
    }
  });

  it('returns ledger snapshots and network status', async () => {
      const context = await create();
      try {
        const { service } = context;
        const ledger = await service.getLedger();
        expect(Number.isInteger(ledger.sequence)).toBe(true);
        expect(ledger.sequence).toBeGreaterThan(0);
        expect(Number.isNaN(Date.parse(ledger.closedAt))).toBe(false);

        const status = await service.networkStatus();
        expect(status.reachable).toBe(true);
        expect(status.latencyMs === null || status.latencyMs >= 0).toBe(true);
      } finally {
        context.dispose();
      }
    });

    it('previews a valid payment with the configured base fee', async () => {
      const context = await create();
      try {
        const { service } = context;
        await (await service.fundWithFriendbot()).result;
        const preview = await service.preview('payment', service.getAddress(), [
          { type: 'string', value: '1' },
        ]);
        expect(preview).toEqual({
          ok: true,
          feeStroops: config.network.baseFeeStroops,
        });
      } finally {
        context.dispose();
      }
    });

    it('reports unknown contracts consistently', async () => {
      const context = await create();
      try {
        const { service } = context;
        expect(await service.readContract('not-a-contract', 'get', [])).toEqual({
          ok: false,
          errorKey: 'errors.contract.not-found',
        });
      } finally {
        context.dispose();
      }
    });
  });
}

defineConformanceSuite('mock', async () => {
  const bus = new EventBus();
  const service = new MockStellarService({
    latencyMs: 0,
    jitterMs: 0,
    manualLedger: true,
    bus,
  });
  return { service, bus, dispose: () => service.dispose() };
});

defineConformanceSuite('live (fake transport)', async () => {
  const bus = new EventBus();
  const harness = await createHarness({ bus });
  harness.rpc.simulationRetval = sdk.nativeToScVal([10_000_000n, 1_125_242n], {
    type: 'i128',
  });
  return { service: harness.service, bus, dispose: () => harness.service.dispose() };
});

const liveOptIn = process.env['STELLAR_LIVE_SMOKE'] === '1';

if (liveOptIn) {
  defineConformanceSuite('live testnet (opt-in)', async () => {
    const bus = new EventBus();
    const service = await createLiveStellarService({
      storage: memoryStorage(),
      bus,
    });
    return { service, bus, dispose: () => service.dispose() };
  });
} else {
  describe.skip('live testnet conformance (opt-in via STELLAR_LIVE_SMOKE=1)', () => {
    it('runs the shared suite against the real testnet service', () => {
      expect(sdk.Networks.TESTNET).toBe(testnetEndpoints.networkPassphrase);
    });
  });
}
