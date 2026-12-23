import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { EventBus, type ScreenId } from '@core/events';
import { ActionOrchestrator } from '@actions/orchestrator';
import type {
  ActionPreview,
  ActionRequestLike,
  ActionServicePort,
  ActionTxHandle,
  ActionUiPort,
  LearningCardDetailLike,
} from '@actions/types';

function fakeHandle(kind: ActionRequestLike['kind']): ActionTxHandle {
  return {
    hash: 'hash',
    state: 'success',
    kind,
    onState: () => () => undefined,
    result: Promise.resolve('success'),
  };
}

function makeService(): ActionServicePort {
  return {
    hasWallet: () => true,
    createWallet: () => 'GADDRESS',
    getAddress: () => 'GADDRESS',
    getAccount: async () => ({
      address: 'GADDRESS',
      funded: true,
      balanceXlm: '10',
      sequence: '1',
    }),
    fundWithFriendbot: vi.fn(async () => fakeHandle('fund')),
    sendPayment: vi.fn(async () => fakeHandle('payment')),
    preview: vi.fn(async (): Promise<ActionPreview> => ({
      feeStroops: config.network.baseFeeStroops,
      ok: true,
    })),
    quoteSwap: vi.fn(async () => ({
      ok: true,
      amountIn: config.soroswap.defaultAmountXlm,
      amountOut: '0.1125',
      minAmountOut: '0.111937',
      amountInStroops: '10000000',
      amountOutStroops: '1125000',
      feeStroops: config.network.baseFeeStroops,
    })),
    swap: vi.fn(async () => fakeHandle('swap')),
    getLedger: async () => ({ sequence: 1, closedAt: '2026-01-01T00:00:00Z' }),
    networkStatus: async () => ({ reachable: true, latencyMs: 10 }),
  };
}

interface FakeUi extends ActionUiPort {
  readonly screen: { value: ScreenId };
  readonly action: { value: unknown };
  readonly openAction: ReturnType<typeof vi.fn<(request: ActionRequestLike) => void>>;
  readonly navigate: ReturnType<typeof vi.fn<(screen: ScreenId) => void>>;
  readonly showLearningMoment: ReturnType<
    typeof vi.fn<(id: string, detail?: LearningCardDetailLike) => boolean>
  >;
}

function makeUi(): FakeUi {
  return {
    screen: { value: 'game' },
    action: { value: null },
    openAction: vi.fn<(request: ActionRequestLike) => void>(),
    navigate: vi.fn<(screen: ScreenId) => void>(),
    showLearningMoment: vi.fn<(id: string, detail?: LearningCardDetailLike) => boolean>(() => true),
  };
}

function interact(bus: EventBus, id: string): void {
  bus.emit({ type: 'interact', id, verbKey: 'interact.use' });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('workshop action routing', () => {
  it('opens the workshop via the injected hook for the workshop station and contract buildings', async () => {
    const bus = new EventBus();
    const ui = makeUi();
    const openWorkshop = vi.fn<(contractId: string | null) => void>();
    const orchestrator = new ActionOrchestrator({
      service: makeService(),
      ui,
      bus,
      openWorkshop,
    });

    interact(bus, 'workshop');
    await settle();
    expect(openWorkshop).toHaveBeenLastCalledWith(null);
    expect(ui.navigate).not.toHaveBeenCalled();

    const contractId = 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR';
    interact(bus, `contract-${contractId}`);
    await settle();
    expect(openWorkshop).toHaveBeenLastCalledWith(contractId);
    expect(openWorkshop).toHaveBeenCalledTimes(2);

    interact(bus, 'contract-');
    await settle();
    expect(openWorkshop).toHaveBeenCalledTimes(2);
    orchestrator.dispose();
  });

  it('falls back to navigating to the workshop screen when no hook is injected', async () => {
    const bus = new EventBus();
    const ui = makeUi();
    const orchestrator = new ActionOrchestrator({ service: makeService(), ui, bus });

    interact(bus, 'workshop');
    await settle();
    expect(ui.navigate).toHaveBeenLastCalledWith('workshop');

    const contractId = 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR';
    interact(bus, `contract-${contractId}`);
    await settle();
    expect(ui.navigate).toHaveBeenCalledTimes(2);
    expect(ui.navigate).toHaveBeenLastCalledWith('workshop');
    orchestrator.dispose();
  });

  it('ignores interactions outside the game screen', async () => {
    const bus = new EventBus();
    const ui = makeUi();
    ui.screen.value = 'pause';
    const openWorkshop = vi.fn<(contractId: string | null) => void>();
    const orchestrator = new ActionOrchestrator({
      service: makeService(),
      ui,
      bus,
      openWorkshop,
    });
    interact(bus, 'workshop');
    interact(bus, 'contract-CABC');
    await settle();
    expect(openWorkshop).not.toHaveBeenCalled();
    orchestrator.dispose();
  });
});
