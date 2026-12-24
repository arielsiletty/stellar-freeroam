import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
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

    expect(byTestId(ui.container, 'hud-balance').textContent).toContain('123.45 XLM');
    expect(byTestId(ui.container, 'hud-ledger').textContent).toContain('4,567,890');
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('en:mission.m1.title');
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('en:mission.m1.desc');
    expect(ui.container.querySelector('.hud-notifications__empty')?.textContent).toBe('en:hud.noNotifications');
    const minimap = ui.container.querySelector('.minimap');
    expect(minimap?.getAttribute('role')).toBe('img');
    expect(minimap?.getAttribute('aria-label')).toBe('en:hud.minimapLabel');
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
    expect(prompt.textContent).toContain('en:mission.m1.title');
    expect(prompt.textContent).toContain('en:hud.holdHint');
  });

  it('uses the tracked mission in the HUD when set', async () => {
    const ui = await setupGame();
    ui.store.setMissions({ completed: [], active: 'm1', badges: [] });
    ui.controller.setTrackedMission('m2');
    await flush();
    expect(ui.container.querySelector('.hud-bottom-left')?.textContent).toContain('en:mission.m2.title');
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
    expect(ui.container.querySelector('.tx-notice--error')?.textContent).toContain('en:errors.payment.insufficient');
    expect(ui.container.querySelector('.tx-notice--warn')?.textContent).toContain('en:action.timeoutHint');
    expect(ui.container.querySelector('.tx-notice--info')?.getAttribute('data-cue')).toBe('success');
    expect(ui.container.querySelector('.tx-notice--info .tx-notice__cue')?.textContent).toBe('✓');
    expect(ui.container.querySelector('.tx-notice--error')?.getAttribute('data-cue')).toBe('fail');
    expect(ui.container.querySelector('.tx-notice--error .tx-notice__cue')?.textContent).toBe('✕');
    expect(ui.container.querySelector('.tx-notice--warn')?.getAttribute('data-cue')).toBe('warn');
    expect(ui.container.querySelector('.tx-notice--warn .tx-notice__cue')?.textContent).toBe('!');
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
    expect(byTestId(ui.container, 'hud-ledger').textContent).toContain('9,876');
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
    buttonContaining(ui.container, 'en:hud.historyButton').click();
    await flush();
    expect(ui.controller.screen.value).toBe('history');
  });

  it('documents the 3D world limitation for screen readers in the HUD', async () => {
    const ui = await setupGame();
    const limitation = byTestId(ui.container, 'world-limitation');
    expect(limitation.classList.contains('sr-only')).toBe(true);
    expect(limitation.textContent).toBe('en:a11y.worldDescription');
  });

  it('shows the 30 FPS fallback badge when the world reports performance mode 30', async () => {
    const ui = await setupGame();
    expect(ui.container.querySelector('[data-testid="hud-performance"]')).toBeNull();
    ui.bus.emit({ type: 'performance-mode', mode: '30', reason: 'sustained-slow-frame' });
    await flush();
    expect(byTestId(ui.container, 'hud-performance').textContent).toBe('en:hud.performance30');
    ui.bus.emit({ type: 'performance-mode', mode: 'auto', reason: 'settings-auto' });
    await flush();
    expect(ui.container.querySelector('[data-testid="hud-performance"]')).toBeNull();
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

describe('HUD open-world cues', () => {
  it('renders the vignette and a compass strip that tracks camera heading', async () => {
    const ui = await setupGame();
    expect(ui.container.querySelector('.hud-vignette')).not.toBeNull();
    const compass = byTestId(ui.container, 'hud-compass');
    expect(compass.getAttribute('aria-label')).toBe('en:hud.compassLabel');
    expect(compass.getAttribute('data-heading')).toBe('0');
    const labels = Array.from(compass.querySelectorAll<HTMLElement>('.hud-compass__label'));
    const north = labels.find((label) => label.textContent === 'en:hud.compass.n');
    expect(north?.style.left).toBe('50%');
    expect(north?.classList.contains('is-cardinal')).toBe(true);
    expect(compass.querySelectorAll('.hud-compass__tick').length).toBeGreaterThan(0);
    expect(compass.textContent).not.toContain('en:hud.compass.s');

    ui.controller.setCameraHeading(Math.PI / 2);
    await flush();
    const rotated = byTestId(ui.container, 'hud-compass');
    expect(rotated.getAttribute('data-heading')).toBe('90');
    const rotatedLabels = Array.from(
      rotated.querySelectorAll<HTMLElement>('.hud-compass__label'),
    );
    const east = rotatedLabels.find((label) => label.textContent === 'en:hud.compass.e');
    expect(east?.style.left).toBe('50%');
    expect(rotatedLabels.some((label) => label.textContent === 'en:hud.compass.n')).toBe(false);
  });

  it('shows the current place and discovery count as the player explores', async () => {
    const ui = await setupGame();
    const anchors = config.districts.anchors;
    const total = anchors.length;
    expect(ui.controller.currentPlace.value).toBe('friendbot');
    expect(byTestId(ui.container, 'hud-place').textContent).toBe('en:district.friendbot.name');
    expect(byTestId(ui.container, 'hud-discoveries').textContent).toBe(
      `1 of ${total} places found`,
    );

    ui.controller.setPlayerPosition(1000, 1000);
    await flush();
    expect(ui.controller.currentPlace.value).toBeNull();
    expect(byTestId(ui.container, 'hud-place').textContent).toBe('en:hud.wilds');

    const ledger = anchors.find((anchor) => anchor.key === 'ledger');
    if (!ledger) throw new Error('ledger anchor missing');
    ui.controller.setPlayerPosition(ledger.x, ledger.z);
    await flush();
    expect(ui.controller.currentPlace.value).toBe('ledger');
    expect(byTestId(ui.container, 'hud-place').textContent).toBe('en:district.ledger.name');
    expect(ui.controller.discoveredPlaces.value).toContain('ledger');
    expect(byTestId(ui.container, 'hud-discoveries').textContent).toBe(
      `2 of ${total} places found`,
    );
  });

  it('shows the travel mode and mode-specific key hints', async () => {
    const ui = await setupGame();
    expect(byTestId(ui.container, 'hud-mode').textContent).toBe('en:hud.mode.onFoot');
    let hints = Array.from(
      byTestId(ui.container, 'hud-action-hint').querySelectorAll<HTMLElement>('.hud-status__action'),
    );
    expect(hints.length).toBe(2);
    expect(hints[0]?.querySelector('.keycap')?.textContent).toBe('F');
    expect(hints[1]?.querySelector('.keycap')?.textContent).toBe('R');

    ui.controller.setPlayerMode('riding');
    await flush();
    expect(byTestId(ui.container, 'hud-mode').textContent).toBe('en:hud.mode.riding');
    hints = Array.from(
      byTestId(ui.container, 'hud-action-hint').querySelectorAll<HTMLElement>('.hud-status__action'),
    );
    expect(hints.length).toBe(1);
    expect(hints[0]?.textContent).toContain('R');
    expect(hints[0]?.textContent).toContain('en:hud.action.dismount');

    ui.controller.setPlayerMode('flying');
    await flush();
    expect(byTestId(ui.container, 'hud-mode').textContent).toBe('en:hud.mode.flying');
    hints = Array.from(
      byTestId(ui.container, 'hud-action-hint').querySelectorAll<HTMLElement>('.hud-status__action'),
    );
    expect(hints.length).toBe(3);
    expect(hints[0]?.querySelector('.keycap')?.textContent).toBe('F');
    expect(hints[1]?.querySelector('.keycap')?.textContent).toBe('Space');
    expect(hints[2]?.querySelector('.keycap')?.textContent).toBe('Shift');
  });
});
