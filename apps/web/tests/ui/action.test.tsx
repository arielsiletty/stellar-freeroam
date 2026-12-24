import { describe, expect, it, vi } from 'vitest';
import type { TxState } from '@core/events';
import type { ActionRequest, UiTxHandle } from '@ui/index';
import { setup, flush, makeFakeRequestAnimationFrame } from './fixtures';

interface FakeHandle {
  readonly handle: UiTxHandle;
  readonly states: TxState[];
  emit(state: TxState, hash?: string | null): void;
  finish(state: TxState): void;
  readonly cancelSpy: ReturnType<typeof vi.fn>;
}

function makeHandle(runStates: readonly TxState[] = ['preparing']): FakeHandle {
  let hash: string | null = null;
  let state: TxState = runStates[0] ?? 'preparing';
  let listener: ((next: TxState) => void) | null = null;
  let resolveResult: (next: TxState) => void = () => undefined;
  const states: TxState[] = [];
  const result = new Promise<TxState>((resolve) => {
    resolveResult = resolve;
  });
  const cancelSpy = vi.fn();
  const handle: UiTxHandle = {
    get hash() {
      return hash;
    },
    get state() {
      return state;
    },
    kind: 'payment',
    onState(next) {
      listener = next;
      return () => {
        if (listener === next) listener = null;
      };
    },
    result,
    cancel: cancelSpy,
  };
  return {
    handle,
    states,
    cancelSpy,
    emit(next: TxState, nextHash?: string | null) {
      state = next;
      if (nextHash !== undefined) hash = nextHash;
      states.push(next);
      listener?.(next);
    },
    finish(next: TxState) {
      state = next;
      resolveResult(next);
    },
  };
}

function makeRequest(overrides: Partial<ActionRequest> & { readonly run: ActionRequest['run'] }): ActionRequest {
  return {
    kind: 'payment',
    titleKey: 'mission.m2.title',
    effectKey: 'action.effectLabel',
    costKey: 'action.costLabel',
    changeKey: 'action.changeLabel',
    ...overrides,
  };
}

async function setupActionGame(options: { readonly request: ActionRequest }): Promise<ReturnType<typeof setup>> {
  const ui = setup();
  await flush();
  ui.controller.goToRoot('game');
  await flush();
  ui.controller.openAction(options.request);
  await flush();
  return ui;
}

describe('Action panel and hold-to-confirm', () => {
  it('shows the preview with effect, cost, change and hold hint', async () => {
    const fake = makeHandle();
    const run = vi.fn(() => fake.handle);
    const ui = await setupActionGame({
      request: makeRequest({ run, values: { seconds: '0.6' } }),
    });
    const panel = ui.container.querySelector<HTMLElement>('.action-panel');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('role')).toBe('dialog');
    expect(panel?.getAttribute('aria-modal')).toBe('true');
    expect(panel?.dataset['actionPhase']).toBe('preview');
    expect(ui.container.textContent).toContain('en:action.effectLabel');
    expect(ui.container.textContent).toContain('en:action.costLabel');
    expect(ui.container.textContent).toContain('en:action.changeLabel');
    expect(ui.container.textContent).toContain('Hold for 0.6 seconds');
    expect(run).not.toHaveBeenCalled();
  });

  it('requires holding for 0.6 s with a visible progress ring before starting', async () => {
    const raf = makeFakeRequestAnimationFrame();
    let now = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const fake = makeHandle();
    const run = vi.fn(() => fake.handle);
    const ui = await setupActionGame({ request: makeRequest({ run }) });
    const hold = ui.container.querySelector<HTMLButtonElement>('.hold-button');
    expect(hold).not.toBeNull();
    if (!hold) throw new Error('hold button missing');

    hold.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    await flush();
    expect(hold.classList.contains('is-holding')).toBe(true);
    expect(hold.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    expect(run).not.toHaveBeenCalled();

    now = 1300;
    raf.run(now);
    await flush();
    expect(hold.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');
    expect(run).not.toHaveBeenCalled();

    now = 1599;
    raf.run(now);
    await flush();
    expect(run).not.toHaveBeenCalled();

    now = 1600;
    raf.run(now);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionPhase']).toBe('running');
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('preparing');
    nowSpy.mockRestore();
    raf.restore();
  });

  it('cancels the hold when the key is released early and resets progress', async () => {
    const raf = makeFakeRequestAnimationFrame();
    let now = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const run = vi.fn(() => makeHandle().handle);
    const ui = await setupActionGame({ request: makeRequest({ run }) });
    const hold = ui.container.querySelector<HTMLButtonElement>('.hold-button');
    if (!hold) throw new Error('hold button missing');
    hold.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    now = 1400;
    raf.run(now);
    await flush();
    expect(hold.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('67');
    hold.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
    await flush();
    expect(hold.classList.contains('is-holding')).toBe(false);
    expect(hold.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    expect(run).not.toHaveBeenCalled();
    expect(raf.pending.size).toBe(0);
    nowSpy.mockRestore();
    raf.restore();
  });

  it('tracks status transitions, exposes hash, and closes with cancel', async () => {
    const fake = makeHandle();
    const run = vi.fn(() => fake.handle);
    const ui = await setupActionGame({ request: makeRequest({ run, amountXlm: '10' }) });
    await ui.controller.startAction();
    await flush();

    fake.emit('signing');
    await flush();
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('signing');
    expect(ui.container.textContent).toContain('en:action.state.signing');

    fake.emit('submitted', 'deadbeef');
    await flush();
    expect(ui.container.textContent).toContain('deadbeef');
    expect(ui.container.querySelector('.hash-row')).not.toBeNull();
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('submitted');

    fake.emit('success', 'deadbeef');
    await flush();
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('success');
    expect(ui.container.textContent).toContain('en:action.successHint');
    const status = ui.container.querySelector<HTMLElement>('.action-status');
    expect(status?.dataset['cue']).toBe('success');
    expect(status?.querySelector('.action-status__icon')?.textContent).toBe('✓');

    const close = Array.from(ui.container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'en:common.close',
    );
    close?.click();
    await flush();
    expect(ui.container.querySelector('.action-panel')).toBeNull();
    expect(fake.cancelSpy).toHaveBeenCalledTimes(1);
    expect(ui.controller.action.value).toBeNull();
  });

  it('offers a hash status re-check after timeout without resending', async () => {
    const fake = makeHandle();
    const run = vi.fn(() => fake.handle);
    const onCheckStatus = vi.fn(() => 'success' as const);
    const ui = await setupActionGame({
      request: makeRequest({ run, onCheckStatus }),
    });
    await ui.controller.startAction();
    fake.emit('timeout', 'hash-timeout');
    await flush();
    const panel = ui.container.querySelector<HTMLElement>('.action-panel');
    expect(panel?.dataset['actionState']).toBe('timeout');
    expect(ui.container.textContent).toContain('en:action.timeoutHint');
    expect(run).toHaveBeenCalledTimes(1);

    const recheck = Array.from(ui.container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'en:action.checkStatus',
    );
    expect(recheck).toBeDefined();
    recheck?.click();
    await flush();
    expect(onCheckStatus).toHaveBeenCalledWith('hash-timeout');
    expect(run).toHaveBeenCalledTimes(1);
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('success');
  });

  it('shows a preview error and disables confirmation', async () => {
    const run = vi.fn(() => makeHandle().handle);
    const ui = await setupActionGame({
      request: makeRequest({ run, previewErrorKey: 'errors.payment.insufficient' }),
    });
    const panel = ui.container.querySelector('.action-panel');
    expect(panel?.textContent).toContain('en:errors.payment.insufficient');
    const hold = ui.container.querySelector<HTMLButtonElement>('.hold-button');
    expect(hold?.disabled).toBe(true);
    await ui.controller.startAction();
    expect(run).not.toHaveBeenCalled();
  });

  it('reports thrown errors as failed and Esc closes the panel one step before pausing', async () => {
    const ui = setup();
    await flush();
    ui.controller.goToRoot('game');
    await flush();
    ui.controller.openAction(
      makeRequest({
        run: () => Promise.reject(new Error('boom')),
      }),
    );
    await flush();
    await ui.controller.startAction();
    await flush();
    expect(ui.container.querySelector<HTMLElement>('.action-panel')?.dataset['actionState']).toBe('failed');
    expect(ui.container.textContent).toContain('en:errors.tx.failed');
    expect(ui.container.querySelector<HTMLElement>('.action-status')?.dataset['cue']).toBe('fail');
    expect(ui.container.querySelector('.action-status__icon')?.textContent).toBe('✕');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.action.value).toBeNull();
    expect(ui.controller.screen.value).toBe('game');

    ui.controller.openAction(makeRequest({ run: () => makeHandle().handle }));
    await flush();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.action.value).toBeNull();
    expect(ui.controller.screen.value).toBe('game');
  });
});
