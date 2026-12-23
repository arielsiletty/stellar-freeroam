import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { byTestId, buttonContaining, flush, setup } from '../ui/fixtures';

async function setupGame(options: Parameters<typeof setup>[0] = {}): Promise<ReturnType<typeof setup>> {
  const ui = setup(options);
  await flush();
  ui.controller.goToRoot('game');
  await flush();
  ui.store.setMissions({ completed: [], active: 'm1', badges: [] });
  await flush();
  return ui;
}

describe('mission HUD surfaces', () => {
  it('shows a directional marker, a short hint when far and the full brief when near', async () => {
    const ui = await setupGame();
    ui.controller.setMissionHint({
      x: 10,
      z: 10,
      labelKey: 'mission.m1.title',
      shortHintKey: 'mission.m1.desc',
    });
    ui.controller.setPlayerPosition(-100, -100);
    await flush();

    const marker = byTestId(ui.container, 'mission-hint-marker');
    expect(marker.textContent).toContain('en:mission.m1.title');
    expect(byTestId(ui.container, 'mission-short-hint').textContent).toBe('en:mission.m1.desc');
    expect(marker.querySelector('.hud-hint-target__arrow svg')).not.toBeNull();
    expect(ui.container.querySelector('.hud-mission__hint')).toBeNull();

    // Within the near distance the full mission brief replaces the short hint.
    ui.controller.setPlayerPosition(10 - config.missions.hintNearDistance + 1, 10);
    await flush();
    expect(ui.container.querySelector('.hud-mission__hint')?.textContent).toBe(
      'en:mission.m1.desc',
    );
    expect(ui.controller.isInputLocked()).toBe(false);
  });

  it('renders badge celebrations and lets the player dismiss them', async () => {
    const ui = await setupGame();
    ui.controller.showBadgeCelebration('badge-first');
    await flush();
    const celebration = byTestId(ui.container, 'badge-celebration');
    expect(celebration.textContent).toContain('en:badge.first.name');

    celebration.querySelector<HTMLButtonElement>('.icon-button')?.click();
    await flush();
    expect(ui.container.querySelector('[data-testid="badge-celebration"]')).toBeNull();
  });

  it('shows the testnet reset offer as a modal and honours both choices', async () => {
    const onRestartAdventure = vi.fn();
    const ui = await setupGame({ onRestartAdventure });
    ui.controller.offerTestnetReset();
    await flush();

    const offer = byTestId(ui.container, 'testnet-reset-offer');
    expect(offer.querySelector('[role="alertdialog"]')?.getAttribute('aria-modal')).toBe('true');
    expect(offer.textContent).toContain('en:reset.title');
    expect(offer.textContent).toContain('en:reset.body');
    expect(ui.controller.isInputLocked()).toBe(true);

    buttonContaining(offer, 'en:reset.dismiss').click();
    await flush();
    expect(ui.container.querySelector('[data-testid="testnet-reset-offer"]')).toBeNull();
    expect(ui.controller.testnetResetOffer.value).toBe(false);
    expect(ui.controller.isInputLocked()).toBe(false);
    expect(onRestartAdventure).not.toHaveBeenCalled();

    ui.controller.offerTestnetReset();
    await flush();
    buttonContaining(byTestId(ui.container, 'testnet-reset-offer'), 'en:reset.newAdventure').click();
    await flush();
    expect(onRestartAdventure).toHaveBeenCalledTimes(1);
    expect(ui.controller.testnetResetOffer.value).toBe(false);
    expect(ui.controller.screen.value).toBe('title');
  });

  it('emits tx-detail-opened when a history row expands', async () => {
    const ui = await setupGame();
    const opened: Array<string | undefined> = [];
    ui.bus.on('tx-detail-opened', (event) => opened.push(event.kind));
    ui.bus.emit({
      type: 'tx',
      kind: 'payment',
      state: 'success',
      detail: { hash: 'hash-payment', kind: 'payment', ledger: 12, feeStroops: '100' },
    });
    await flush();
    expect(ui.controller.history.value).toHaveLength(1);

    ui.controller.navigate('history');
    await flush();
    const toggle = ui.container.querySelector<HTMLButtonElement>('.history-row__details-toggle button');
    expect(toggle).not.toBeNull();
    toggle?.click();
    await flush();
    expect(opened).toEqual(['payment']);
  });
});
