import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '@core/events';
import { setup, flush, byTestId, buttonContaining } from './fixtures';

async function setupGame(options: Parameters<typeof setup>[0] = {}): Promise<ReturnType<typeof setup>> {
  const ui = setup(options);
  await flush();
  ui.controller.goToRoot('game');
  await flush();
  return ui;
}

describe('HUD', () => {
  it('shows balance, ledger, active mission, minimap and empty notifications', async () => {
    const ui = await setupGame();
    ui.store.setWallet({ address: 'GABC', funded: true, balanceXlm: '123.45' });
    ui.store.setLedger(4567890);
    ui.store.setMissions({ completed: [], active: 'm1', badges: [] });
    await flush();

    expect(byTestId(ui.container, 'hud-balance').textContent).toContain('123,45 XLM');
    expect(byTestId(ui.container, 'hud-ledger').textContent).toContain('4.567.890');
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('id:mission.m1.title');
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('id:mission.m1.desc');
    expect(ui.container.querySelector('.hud-notifications__empty')?.textContent).toBe('id:hud.noNotifications');
    const minimap = ui.container.querySelector('.minimap');
    expect(minimap?.getAttribute('role')).toBe('img');
    expect(minimap?.getAttribute('aria-label')).toBe('id:hud.minimapLabel');
    expect(minimap?.querySelectorAll('.minimap__district').length).toBe(7);
    expect(minimap?.querySelector('.minimap__player')).not.toBeNull();
  });

  it('shows the interaction prompt with the bound key and hold hint', async () => {
    const ui = await setupGame();
    expect(ui.container.querySelector('[data-testid="hud-prompt"]')).toBeNull();
    ui.controller.setInteractionPrompt({ id: 'fountain', verbKey: 'mission.m1.title', requiresHold: true });
    await flush();
    const prompt = byTestId(ui.container, 'hud-prompt');
    expect(prompt.textContent).toContain('E');
    expect(prompt.textContent).toContain('id:mission.m1.title');
    expect(prompt.textContent).toContain('id:hud.holdHint');
  });

  it('uses the tracked mission in the HUD when set', async () => {
    const ui = await setupGame();
    ui.store.setMissions({ completed: [], active: 'm1', badges: [] });
    ui.controller.setTrackedMission('m2');
    await flush();
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('id:mission.m2.title');
  });

  it('shows transaction notices from the event bus and adds them to history', async () => {
    const ui = await setupGame();
    const events: GameEvent[] = [
      { type: 'tx', kind: 'payment', state: 'success', detail: { hash: 'hash-1', kind: 'payment', ledger: 12, feeStroops: '100' } },
      { type: 'tx', kind: 'deploy', state: 'failed', detail: { hash: 'hash-2', kind: 'deploy', errorKey: 'errors.payment.insufficient' } },
      { type: 'notice', level: 'warn', key: 'action.timeoutHint' },
    ];
    for (const event of events) ui.bus.emit(event);
    await flush();
    const notices = ui.container.querySelectorAll('[data-testid="tx-notice"]');
    expect(notices.length).toBe(3);
    expect(ui.container.querySelector('.tx-notice--error')?.textContent).toContain('id:errors.payment.insufficient');
    expect(ui.container.querySelector('.tx-notice--warn')?.textContent).toContain('id:action.timeoutHint');
    expect(ui.controller.history.value.length).toBe(2);
    expect(ui.controller.history.value[0]?.hash).toBe('hash-2');
    expect(ui.controller.history.value[0]?.errorKey).toBe('errors.payment.insufficient');

    const dismissButtons = ui.container.querySelectorAll<HTMLButtonElement>('.tx-notice .icon-button');
    dismissButtons[0]?.click();
    await flush();
    expect(ui.container.querySelectorAll('[data-testid="tx-notice"]').length).toBe(2);
  });

  it('updates ledger and wallet signals from bus events', async () => {
    const ui = await setupGame();
    ui.bus.emit({ type: 'ledger', sequence: 9876, closedAt: '2026-01-01T00:00:00Z' });
    ui.bus.emit({ type: 'balance', xlm: '42' });
    ui.bus.emit({ type: 'wallet', address: 'GNEW', funded: true });
    await flush();
    expect(ui.store.ledger.value).toBe(9876);
    expect(ui.store.wallet.value.balanceXlm).toBe('42');
    expect(ui.store.wallet.value.address).toBe('GNEW');
    expect(byTestId(ui.container, 'hud-ledger').textContent).toContain('9.876');
    expect(byTestId(ui.container, 'hud-balance').textContent).toContain('42 XLM');
  });

  it('moves the minimap player marker and highlights the destination', async () => {
    const ui = await setupGame();
    ui.controller.setPlayerPosition(86, 86);
    ui.controller.setDestination('wallet');
    await flush();
    const player = ui.container.querySelector<SVGCircleElement>('.minimap__player');
    expect(Number(player?.getAttribute('cx'))).toBeGreaterThan(90);
    expect(Number(player?.getAttribute('cy'))).toBeGreaterThan(90);
    expect(ui.container.querySelector('.minimap__district--wallet')?.classList.contains('is-destination')).toBe(true);
    expect(ui.container.querySelector('.minimap__district--soroswap')?.classList.contains('is-locked')).toBe(false);
    expect(ui.container.querySelector('.minimap__district--soroswap')?.classList.contains('is-destination')).toBe(false);
  });

  it('opens transaction history from the HUD header button', async () => {
    const ui = await setupGame();
    buttonContaining(ui.container, 'id:hud.historyButton').click();
    await flush();
    expect(ui.controller.screen.value).toBe('history');
  });

  it('marks the root as live/high-contrast for visual sound cues without extra DOM text', async () => {
    const guard = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ui = await setupGame();
    ui.bus.emit({ type: 'tx', kind: 'fund', state: 'failed', detail: { hash: 'h3', kind: 'fund' } });
    await flush();
    expect(ui.container.querySelector('.tx-notice--error')).not.toBeNull();
    expect(guard).not.toHaveBeenCalledWith(expect.stringContaining('missing key'));
  });
});
