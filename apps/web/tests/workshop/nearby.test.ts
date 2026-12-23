import { describe, expect, it, vi } from 'vitest';
import { NearbyContractCache } from '@workshop/nearby';
import type { ContractCallResult, DeployedContract, SorobanValue } from '@stellar/StellarService';
import type { NearbyContractValue } from '@workshop/types';

function contract(contractId: string, templateId = 'counter'): DeployedContract {
  return {
    contractId,
    templateId,
    wasmHash: 'a'.repeat(64),
    deployedAt: '2026-01-01T00:00:00.000Z',
  };
}

const POSITIONS: Readonly<Record<string, { x: number; z: number }>> = {
  near: { x: 0, z: 0 },
  far: { x: 100, z: 0 },
  edge: { x: 30, z: 0 },
};

function createCache(read: (id: string, fn: string, args: readonly SorobanValue[]) => Promise<ContractCallResult>) {
  const changes: (readonly NearbyContractValue[])[] = [];
  const cache = new NearbyContractCache({
    read,
    getPosition: (entry) => POSITIONS[entry.contractId] ?? null,
    radius: 30,
    onChange: (values) => changes.push(values),
  });
  cache.setPlayerPosition(0, 0);
  return { cache, changes };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('NearbyContractCache', () => {
  it('reads only contracts within 30 m and caches each read per ledger', async () => {
    const read = vi.fn(async (id: string): Promise<ContractCallResult> => ({
      ok: true,
      value: { type: 'number', value: id === 'near' ? '1' : '9' },
    }));
    const { cache, changes } = createCache(read);
    cache.setLedger(7);
    cache.setContracts([contract('near'), contract('far'), contract('edge', 'lock-door')]);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledWith('near', 'get', []);
    expect(read).toHaveBeenCalledWith('edge', 'is_open', []);
    const snapshot = cache.snapshot();
    expect(snapshot.map((entry) => entry.contractId)).toEqual(['near', 'edge']);
    expect(snapshot[0]).toMatchObject({
      templateId: 'counter',
      fn: 'get',
      value: { type: 'number', value: '1' },
    });
    expect(snapshot[0]?.distance).toBe(0);
    expect(changes.length).toBeGreaterThan(0);

    cache.setPlayerPosition(10, 0);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(cache.snapshot().find((entry) => entry.contractId === 'near')?.distance).toBe(10);
    cache.dispose();
  });

  it('re-reads on a new ledger and prunes removed contracts', async () => {
    const read = vi.fn(async (): Promise<ContractCallResult> => ({
      ok: true,
      value: { type: 'number', value: '3' },
    }));
    const { cache } = createCache(read);
    cache.setLedger(1);
    cache.setContracts([contract('near'), contract('edge')]);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);

    cache.setContracts([contract('near')]);
    expect(cache.snapshot().map((entry) => entry.contractId)).toEqual(['near']);

    cache.setLedger(2);
    await flush();
    expect(read).toHaveBeenCalledTimes(3);

    cache.setPlayerPosition(500, 500);
    expect(cache.snapshot()).toEqual([]);
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    cache.dispose();
  });

  it('surfaces read failures and thrown errors with error keys', async () => {
    const read = vi
      .fn<(id: string) => Promise<ContractCallResult>>()
      .mockResolvedValueOnce({ ok: false, errorKey: 'errors.network.offline' })
      .mockRejectedValueOnce(new Error('socket closed'));
    const { cache } = createCache(read);
    cache.setLedger(1);
    cache.setContracts([contract('near')]);
    await flush();
    expect(cache.snapshot()[0]).toMatchObject({
      contractId: 'near',
      errorKey: 'errors.network.offline',
    });

    cache.setLedger(2);
    await flush();
    expect(cache.snapshot()[0]).toMatchObject({
      contractId: 'near',
      errorKey: 'errors.network.unreachable',
    });
    cache.dispose();
  });

  it('ignores results from an older ledger after a tick', async () => {
    const pending: { resolve?: (value: ContractCallResult) => void } = {};
    const read = vi
      .fn<(id: string, fn: string, args: readonly SorobanValue[]) => Promise<ContractCallResult>>()
      .mockImplementationOnce(
        () =>
          new Promise<ContractCallResult>((resolve) => {
            pending.resolve = resolve;
          }),
      )
      .mockResolvedValue({ ok: true, value: { type: 'number', value: '5' } });
    const { cache } = createCache(read);
    cache.setLedger(1);
    cache.setContracts([contract('near')]);
    cache.setLedger(2);
    expect(read).toHaveBeenCalledTimes(2);
    pending.resolve?.({ ok: true, value: { type: 'number', value: '99' } });
    await flush();
    expect(cache.snapshot()[0]?.value).toEqual({ type: 'number', value: '5' });
    cache.dispose();
  });

  it('skips contracts without a known position', async () => {
    const read = vi.fn(async (): Promise<ContractCallResult> => ({
      ok: true,
      value: { type: 'number', value: '0' },
    }));
    const { cache } = createCache(read);
    cache.setLedger(1);
    cache.setContracts([contract('unknown')]);
    await flush();
    expect(read).not.toHaveBeenCalled();
    expect(cache.snapshot()).toEqual([]);
    cache.dispose();
  });
});
