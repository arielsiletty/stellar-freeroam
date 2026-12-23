import { describe, expect, it, vi } from 'vitest';
import { MockStellarService } from '@stellar/MockStellarService';

/**
 * Create a mock with zero latency and no timers so every test is deterministic
 * and driven explicitly.
 */
function make(options: {
  latencyMs?: number;
  jitterMs?: number;
  startingBalanceXlm?: string;
  random?: () => number;
} = {}): MockStellarService {
  return new MockStellarService({
    latencyMs: 0,
    jitterMs: 0,
    manualLedger: true,
    ...options,
  });
}

describe('MockStellarService', () => {
  describe('wallet', () => {
    it('starts without a wallet and derives one on createWallet', () => {
      const svc = make();
      expect(svc.hasWallet()).toBe(false);
      const address = svc.createWallet();
      expect(svc.hasWallet()).toBe(true);
      expect(address).toMatch(/^G[A-Z2-7]{55}$/);
      expect(svc.getAddress()).toBe(address);
      expect(svc.getSecret()).toBeTruthy();
    });

    it('is deterministic for a given random source', () => {
      const sequence = [0.1, 0.2, 0.3, 0.4];
      const next = (): number => sequence.shift() ?? 0.5;
      const a = make({ random: next }).createWallet();
      const nextAgain = (): number => [0.1, 0.2, 0.3, 0.4].shift() ?? 0.5;
      const b = make({ random: nextAgain }).createWallet();
      expect(a).toBe(b);
    });
  });

  describe('friendbot funding', () => {
    it('funds an account and reports the configured starting balance', async () => {
      const svc = make({ startingBalanceXlm: '2500' });
      const handle = await svc.fundWithFriendbot();
      const state = await handle.result;
      expect(state).toBe('success');
      expect(handle.hash).toBeTruthy();

      const account = await svc.getAccount();
      expect(account.funded).toBe(true);
      expect(account.balanceXlm).toBe('2500');
    });

    it('exposes a failed fund when friendbot is injected to fail', async () => {
      const svc = make();
      svc.failNext('unfunded');
      const handle = await svc.fundWithFriendbot();
      expect(await handle.result).toBe('failed');
    });

    it('throws the offline error when the network is unreachable', async () => {
      const svc = make();
      svc.setReachable(false);
      await expect(svc.getAccount()).rejects.toThrow(/offline|errors\.network/i);
    });
  });

  describe('balance', () => {
    it('returns zero before funding and the funded balance afterwards', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      expect(await svc.getBalance()).toBe('0');
      await (await svc.fundWithFriendbot()).result;
      expect(await svc.getBalance()).toBe('100');
    });
  });

  describe('payment', () => {
    it('moves funds and debits the sender', async () => {
      const svc = make({ startingBalanceXlm: '1000' });
      await (await svc.fundWithFriendbot()).result;
      const recipient = make().createWallet();

      const handle = await svc.sendPayment(recipient, '40');
      expect(await handle.result).toBe('success');
      expect(await svc.getBalance()).toBe('960');
    });

    it('rejects a payment to an invalid destination', async () => {
      const svc = make({ startingBalanceXlm: '1000' });
      await (await svc.fundWithFriendbot()).result;
      const handle = await svc.sendPayment('not-an-address', '10');
      expect(await handle.result).toBe('failed');
    });

    it('fails on insufficient balance', async () => {
      const svc = make({ startingBalanceXlm: '10' });
      await (await svc.fundWithFriendbot()).result;
      const handle = await svc.sendPayment(make().createWallet(), '11');
      expect(await handle.result).toBe('failed');
    });

    it('fails on a zero or negative amount', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      const zero = await svc.sendPayment(make().createWallet(), '0');
      expect(await zero.result).toBe('failed');
      const negative = await svc.sendPayment(make().createWallet(), '-5');
      expect(await negative.result).toBe('failed');
    });

    it('honours injected failure kinds for the next payment', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      svc.failNext('sequence-mismatch');
      const handle = await svc.sendPayment(make().createWallet(), '1');
      expect(await handle.result).toBe('failed');
    });
  });

  describe('deploy and invoke', () => {
    it('deploys a template and returns a contract result', async () => {
      const svc = make();
      await (await svc.fundWithFriendbot()).result;
      const handle = await svc.deployTemplate('counter', 'deadbeef', 'AAAA', []);
      expect(await handle.result).toBe('success');
      expect(handle.hash).toBeTruthy();
    });

    it('invokes a counter increment and reads the updated value', async () => {
      const svc = make();
      await (await svc.fundWithFriendbot()).result;
      const deployed = await svc.deployTemplate('counter', 'deadbeef', 'AAAA', []);
      await deployed.result;
      const deployedContract = svc.getDeployedContracts()[0];
      expect(deployedContract).toBeDefined();
      if (!deployedContract) throw new Error('expected a deployed contract');
      const contractId = deployedContract.contractId;

      const invoke = await svc.invoke(contractId, 'increment', []);
      expect(await invoke.result).toBe('success');

      const read = await svc.readContract(contractId, 'get', []);
      expect(read.ok).toBe(true);
      expect(read.value?.type).toBe('number');
    });

    it('reports a simulation failure via preview', async () => {
      const svc = make();
      await (await svc.fundWithFriendbot()).result;
      svc.failNext('simulation-failed');
      const result = await svc.preview('invoke', 'C'.padEnd(56, 'A'), []);
      expect(result.ok).toBe(false);
    });
  });

  describe('soroswap swap', () => {
    it('quotes a deterministic XLM to USDC rate with slippage', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      const quote = await svc.quoteSwap('2');
      expect(quote).toEqual({
        ok: true,
        amountIn: '2',
        amountOut: '0.225',
        minAmountOut: '0.223875',
        amountInStroops: '20000000',
        amountOutStroops: '2250000',
        feeStroops: '100',
      });
    });

    it('rejects unfunded, invalid and out-of-range quotes', async () => {
      const unfunded = make();
      expect((await unfunded.quoteSwap('1')).errorKey).toBe('errors.account.unfunded');
      const svc = make({ startingBalanceXlm: '50' });
      await (await svc.fundWithFriendbot()).result;
      for (const amount of ['0', '-1', 'abc', '0.05', '101']) {
        const quote = await svc.quoteSwap(amount);
        expect(quote.ok, amount).toBe(false);
        expect(quote.errorKey, amount).toBe('errors.swap.amount');
      }
      const tooMuch = await svc.quoteSwap('100');
      expect(tooMuch.ok).toBe(false);
      expect(tooMuch.errorKey).toBe('errors.payment.insufficient');
    });

    it('debits XLM and succeeds on a valid swap', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      const handle = await svc.swap('2');
      expect(handle.kind).toBe('swap');
      expect(await handle.result).toBe('success');
      expect(handle.hash).toBeTruthy();
      expect(await svc.getBalance()).toBe('98');
    });

    it('fails swap on invalid amount, unfunded account and injected failures', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      const events: string[] = [];
      const invalid = await svc.swap('0');
      expect(await invalid.result).toBe('failed');
      expect(invalid.hash).toBeNull();
      const quoteFail = await svc.quoteSwap('2');
      expect(quoteFail.ok).toBe(true);
      svc.failNext('simulation-failed');
      expect((await svc.quoteSwap('2')).errorKey).toBe('errors.swap.failed');
      svc.failNext('insufficient-balance');
      const noFunds = await svc.swap('2');
      expect(await noFunds.result).toBe('failed');
      expect(await svc.getBalance()).toBe('100');
      const offlineSvc = make({ startingBalanceXlm: '100' });
      await (await offlineSvc.fundWithFriendbot()).result;
      offlineSvc.setReachable(false);
      const offline = await offlineSvc.swap('1');
      expect(await offline.result).toBe('failed');
      expect(events).toEqual([]);
    });

    it('clears mock USDC state on clearLocalData', async () => {
      const svc = make({ startingBalanceXlm: '100' });
      await (await svc.fundWithFriendbot()).result;
      await (await svc.swap('1')).result;
      svc.clearLocalData();
      expect(svc.hasWallet()).toBe(false);
      const quote = await svc.quoteSwap('1');
      expect(quote.errorKey).toBe('errors.account.unfunded');
    });
  });

  describe('ledger ticks', () => {
    it('advances the ledger sequence on tickLedger and notifies watchers', () => {
      const svc = make();
      const seen: number[] = [];
      const unsubscribe = svc.watchLedger((ledger) => seen.push(ledger.sequence));

      const first = svc.tickLedger();
      svc.tickLedger();
      unsubscribe();
      svc.tickLedger();

      expect(seen).toEqual([first.sequence, first.sequence + 1]);
    });

    it('does not tick on its own when manualLedger is set', async () => {
      vi.useFakeTimers();
      try {
        const svc = make();
        const before = await svc.getLedger();
        vi.advanceTimersByTime(60_000);
        const after = await svc.getLedger();
        expect(after.sequence).toBe(before.sequence);
        svc.dispose();
      } finally {
        vi.useRealTimers();
      }
    });

    it('ticks on the configured interval when the timer is enabled', async () => {
      vi.useFakeTimers();
      try {
        const svc = new MockStellarService({
          latencyMs: 0,
          jitterMs: 0,
          ledgerIntervalSeconds: 1,
        });
        const before = await svc.getLedger();
        await vi.advanceTimersByTimeAsync(3000);
        const after = await svc.getLedger();
        expect(after.sequence).toBeGreaterThan(before.sequence);
        svc.dispose();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('network status', () => {
    it('reports reachable by default and unreachable after setReachable(false)', async () => {
      const svc = make();
      expect((await svc.networkStatus()).reachable).toBe(true);
      svc.setReachable(false);
      expect((await svc.networkStatus()).reachable).toBe(false);
    });
  });

  describe('tx state transitions', () => {
    it('reports terminal state and never rejects the result promise', async () => {
      const svc = make();
      const handle = await svc.fundWithFriendbot();
      const states: string[] = [];
      handle.onState((s) => states.push(s));
      const final = await handle.result;
      expect(['success', 'failed', 'unknown']).toContain(final);
    });
  });
});
