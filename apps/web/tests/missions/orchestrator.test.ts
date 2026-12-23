import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { EventBus, type ScreenId } from '@core/events';
import { ActionOrchestrator } from '@actions/orchestrator';
import type {
  ActionPreview,
  ActionRequestLike,
  ActionServicePort,
  ActionUiPort,
  ActionTxHandle,
} from '@actions/types';

function fakeHandle(kind: ActionRequestLike['kind']): ActionTxHandle {
  return {
    hash: 'hash-orchestrator',
    state: 'success',
    kind,
    onState: () => () => undefined,
    result: Promise.resolve('success'),
  };
}

function makeService(overrides: Partial<ActionServicePort> = {}): ActionServicePort {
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
    checkTransaction: async () => undefined,
    ...overrides,
  };
}

interface FakeUi extends ActionUiPort {
  readonly screen: { value: ScreenId };
  readonly action: { value: unknown };
  readonly openAction: ReturnType<typeof vi.fn<(request: ActionRequestLike) => void>>;
  readonly navigate: ReturnType<typeof vi.fn<(screen: ScreenId) => void>>;
  readonly showLearningMoment: ReturnType<
    typeof vi.fn<(id: string, detail?: unknown) => boolean>
  >;
}

function makeUi(screen: ScreenId = 'game'): FakeUi {
  const openAction = vi.fn<(request: ActionRequestLike) => void>();
  return {
    screen: { value: screen },
    action: { value: null },
    openAction,
    navigate: vi.fn<(screen: ScreenId) => void>(),
    showLearningMoment: vi.fn<(id: string, detail?: unknown) => boolean>(() => true),
  };
}

function setupOrchestrator(options: {
  readonly screen?: ScreenId;
  readonly service?: ActionServicePort;
} = {}): {
  bus: EventBus;
  ui: FakeUi;
  service: ActionServicePort;
  orchestrator: ActionOrchestrator;
} {
  const bus = new EventBus();
  const ui = makeUi(options.screen);
  const service = options.service ?? makeService();
  const orchestrator = new ActionOrchestrator({ service, ui, bus });
  return { bus, ui, service, orchestrator };
}

function interact(bus: EventBus, id: string): void {
  bus.emit({ type: 'interact', id, verbKey: 'interact.use' });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('action orchestrator', () => {
  it('routes read-only stations to learning cards and screens', async () => {
    const { bus, ui, orchestrator } = setupOrchestrator();

    interact(bus, 'wallet-sign');
    expect(ui.showLearningMoment).toHaveBeenCalledWith('lm.keypair');
    expect(ui.openAction).not.toHaveBeenCalled();

    interact(bus, 'fee-booth');
    expect(ui.showLearningMoment).toHaveBeenCalledWith('lm.fee', {
      feeStroops: config.network.baseFeeStroops,
    });

    interact(bus, 'observatory');
    expect(ui.showLearningMoment).toHaveBeenCalledWith('lm.explorer');

    interact(bus, 'ledger-tower');
    expect(ui.navigate).toHaveBeenCalledWith('history');

    interact(bus, 'workshop');
    expect(ui.navigate).toHaveBeenCalledWith('workshop');
    orchestrator.dispose();
  });

  it('opens the fund action panel for the Friendbot Fountain', async () => {
    const { bus, ui, orchestrator } = setupOrchestrator();
    interact(bus, 'friendbot-fountain');
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    const request = ui.openAction.mock.calls[0]?.[0];
    expect(request?.kind).toBe('fund');
    expect(request?.values).toEqual({ amount: config.network.friendbotAmountXlm });
    expect(typeof request?.onCheckStatus).toBe('function');
    await expect(request?.run()).resolves.toMatchObject({ kind: 'fund' });
    orchestrator.dispose();
  });

  it('opens the payment action panel after preflighting with preview', async () => {
    const { bus, ui, orchestrator } = setupOrchestrator();
    interact(bus, 'post-office');
    await settle();
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    const request = ui.openAction.mock.calls[0]?.[0];
    expect(request?.kind).toBe('payment');
    expect(request?.amountXlm).toBe(config.missions.paymentAmountXlm);
    expect(request?.previewErrorKey).toBeUndefined();
    expect(request?.values?.['amount']).toBe(config.missions.paymentAmountXlm);
    orchestrator.dispose();
  });

  it('still opens the payment panel with a cause when preview fails', async () => {
    const service = makeService({
      preview: vi.fn(async (): Promise<ActionPreview> => ({
        feeStroops: null,
        ok: false,
        errorKey: 'errors.simulation.failed',
      })),
    });
    const { bus, ui, orchestrator } = setupOrchestrator({ service });
    interact(bus, 'post-office');
    await settle();
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    expect(ui.openAction.mock.calls[0]?.[0]?.previewErrorKey).toBe('errors.simulation.failed');
    orchestrator.dispose();
  });

  it('opens the swap panel at Soroswap after quoting the router', async () => {
    const service = makeService();
    const { bus, ui, orchestrator } = setupOrchestrator({ service });
    interact(bus, 'soroswap-gate');
    await settle();
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    const request = ui.openAction.mock.calls[0]?.[0];
    expect(request?.kind).toBe('swap');
    expect(request?.values).toMatchObject({ amount: config.soroswap.defaultAmountXlm });
    expect(request?.previewErrorKey).toBeUndefined();
    expect(service.quoteSwap).toHaveBeenCalledWith(config.soroswap.defaultAmountXlm);
    await expect(request?.run()).resolves.toMatchObject({ kind: 'swap' });
    orchestrator.dispose();
  });

  it('still opens the swap panel with a cause when quoting throws', async () => {
    const service = makeService({
      quoteSwap: vi.fn(async () => {
        throw new Error('quote exploded');
      }),
    });
    const { bus, ui, orchestrator } = setupOrchestrator({ service });
    interact(bus, 'soroswap-gate');
    await settle();
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    const request = ui.openAction.mock.calls[0]?.[0];
    expect(request?.kind).toBe('swap');
    expect(request?.previewErrorKey).toBe('errors.swap.failed');
    orchestrator.dispose();
  });

  it('drops a stale swap panel when another interaction arrives first', async () => {
    const resolvers: Array<(quote: Awaited<ReturnType<ActionServicePort['quoteSwap']>>) => void> = [];
    const quoteSwap = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<ActionServicePort['quoteSwap']>>>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const service = makeService({ quoteSwap });
    const { ui, orchestrator } = setupOrchestrator({ service });
    const quote = {
      ok: true,
      amountIn: config.soroswap.defaultAmountXlm,
      amountOut: '0.1125',
      minAmountOut: '0.111937',
      amountInStroops: '10000000',
      amountOutStroops: '1125000',
      feeStroops: config.network.baseFeeStroops,
    };

    const first = orchestrator.handleInteract('soroswap-gate');
    const second = orchestrator.handleInteract('friendbot-fountain');
    await Promise.resolve();
    expect(resolvers).toHaveLength(1);
    resolvers[0]?.(quote);
    await first;
    // The Friendbot interaction won the race and opened its own panel.
    await second;
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    expect(ui.openAction.mock.calls[0]?.[0]?.kind).toBe('fund');
    // A fresh swap request after a panel opens is ignored while busy.
    ui.action.value = { kind: 'fund' };
    await orchestrator.handleInteract('soroswap-gate');
    expect(quoteSwap).toHaveBeenCalledTimes(1);
    orchestrator.dispose();
  });

  it('ignores interactions outside gameplay or while a panel is already open', async () => {
    const onTitle = setupOrchestrator({ screen: 'title' });
    interact(onTitle.bus, 'friendbot-fountain');
    interact(onTitle.bus, 'wallet-sign');
    expect(onTitle.ui.openAction).not.toHaveBeenCalled();
    expect(onTitle.ui.showLearningMoment).not.toHaveBeenCalled();
    onTitle.orchestrator.dispose();

    const busy = setupOrchestrator();
    busy.ui.action.value = { kind: 'fund' };
    interact(busy.bus, 'post-office');
    interact(busy.bus, 'friendbot-fountain');
    await settle();
    expect(busy.ui.openAction).not.toHaveBeenCalled();
    busy.orchestrator.dispose();
  });

  it('ignores unknown interactables and markers', async () => {
    const { bus, ui, orchestrator } = setupOrchestrator();
    interact(bus, 'marker-1');
    interact(bus, 'nothing-here');
    await settle();
    expect(ui.openAction).not.toHaveBeenCalled();
    expect(ui.navigate).not.toHaveBeenCalled();
    expect(ui.showLearningMoment).not.toHaveBeenCalled();
    orchestrator.dispose();
  });

  it('only opens the latest payment panel when requests overlap', async () => {
    const resolvers: ((preview: ActionPreview) => void)[] = [];
    const preview = vi.fn(
      () =>
        new Promise<ActionPreview>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const service = makeService({ preview });
    const { ui, orchestrator } = setupOrchestrator({ service });

    const first = orchestrator.handleInteract('post-office');
    const second = orchestrator.handleInteract('post-office');
    await Promise.resolve();
    expect(resolvers).toHaveLength(2);

    // Resolve the stale request first: it must not open a panel.
    resolvers[0]?.({ feeStroops: '100', ok: true });
    await first;
    expect(ui.openAction).not.toHaveBeenCalled();

    resolvers[1]?.({ feeStroops: '100', ok: true });
    await second;
    expect(ui.openAction).toHaveBeenCalledTimes(1);
    orchestrator.dispose();
  });

  it('drops a pending payment request if a panel opens or the orchestrator disposes', async () => {
    const resolvers: ((preview: ActionPreview) => void)[] = [];
    const service = makeService({
      preview: vi.fn(
        () =>
          new Promise<ActionPreview>((resolve) => {
            resolvers.push(resolve);
          }),
      ),
    });
    const { ui, orchestrator } = setupOrchestrator({ service });

    const pending = orchestrator.handleInteract('post-office');
    await Promise.resolve();
    ui.action.value = { kind: 'fund' };
    resolvers[0]?.({ feeStroops: '100', ok: true });
    await pending;
    expect(ui.openAction).not.toHaveBeenCalled();

    ui.action.value = null;
    const disposing = orchestrator.handleInteract('post-office');
    await Promise.resolve();
    orchestrator.dispose();
    resolvers[1]?.({ feeStroops: '100', ok: true });
    await disposing;
    expect(ui.openAction).not.toHaveBeenCalled();
  });

  it('stops handling bus interactions after dispose', async () => {
    const { bus, ui, orchestrator } = setupOrchestrator();
    orchestrator.dispose();
    interact(bus, 'friendbot-fountain');
    await settle();
    expect(ui.openAction).not.toHaveBeenCalled();
    await orchestrator.handleInteract('wallet-sign');
    expect(ui.showLearningMoment).not.toHaveBeenCalled();
  });
});
