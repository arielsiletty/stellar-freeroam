import { describe, expect, it, vi } from 'vitest';
import type { ScreenId } from '@core/events';
import { setup, flush, byTestId, buttonContaining } from './fixtures';

async function setupAt(
  screen: ScreenId,
  options: Parameters<typeof setup>[0] = {},
): Promise<ReturnType<typeof setup>> {
  const ui = setup(options);
  await flush();
  if (screen === 'game') ui.controller.goToRoot('game');
  else if (screen !== 'title') ui.controller.goToRoot(screen);
  await flush();
  return ui;
}

describe('Title and onboarding', () => {
  it('starts onboarding from title, validates nickname, saves appearance and enters the game', async () => {
    const onAdventureStart = vi.fn();
    const ui = await setupAt('title', { onAdventureStart });
    buttonContaining(ui.container, 'Mulai').click();
    await flush();
    expect(ui.controller.screen.value).toBe('onboarding');

    const form = ui.container.querySelector<HTMLFormElement>('form');
    const input = ui.container.querySelector<HTMLInputElement>('.text-input');
    if (!form || !input) throw new Error('onboarding form missing');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(ui.container.textContent).toContain('Nama panggilan wajib diisi.');
    expect(ui.controller.screen.value).toBe('onboarding');

    input.value = '  Kirana  ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    const swatches = ui.container.querySelectorAll<HTMLButtonElement>('.color-swatch');
    expect(swatches.length).toBe(6);
    swatches[3]?.click();
    await flush();
    const select = ui.container.querySelector<HTMLSelectElement>('.select-input');
    if (!select) throw new Error('accessory select missing');
    select.value = 'scarf';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(ui.container.textContent).toContain('id:onboarding.walletNotice');

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('game');
    expect(onAdventureStart).toHaveBeenCalledTimes(1);
    expect(ui.store.player.value.nickname).toBe('Kirana');
    expect(ui.store.player.value.accessory).toBe('scarf');
    expect(ui.store.player.value.bodyColor).toBe(0xe0605a);
  });

  it('shows Continue on the title screen once a profile exists', async () => {
    const ui = setup();
    await flush();
    ui.store.setPlayer({ nickname: 'Kirana', bodyColor: 0x4a90d9, accessory: 'none' });
    await flush();
    expect(buttonContaining(ui.container, 'Lanjutkan')).toBeDefined();
    buttonContaining(ui.container, 'Lanjutkan').click();
    await flush();
    expect(ui.controller.screen.value).toBe('game');
  });

  it('backs out of onboarding with common.back', async () => {
    const ui = await setupAt('onboarding');
    buttonContaining(ui.container, 'id:common.back').click();
    await flush();
    expect(ui.controller.screen.value).toBe('title');
  });
});

describe('Pause menu', () => {
  it('offers all pause destinations while keeping the world screen state', async () => {
    const ui = await setupAt('game');
    ui.controller.handleEscape();
    await flush();
    expect(ui.controller.screen.value).toBe('pause');
    expect(ui.container.querySelector('.pause-screen')).not.toBeNull();
    expect(ui.container.querySelector('.pause-backdrop')).not.toBeNull();
    expect(buttonContaining(ui.container, 'Lanjut')).toBeDefined();
    expect(buttonContaining(ui.container, 'id:pause.journal')).toBeDefined();
    expect(buttonContaining(ui.container, 'id:pause.map')).toBeDefined();
    expect(buttonContaining(ui.container, 'id:pause.glossary')).toBeDefined();
    expect(buttonContaining(ui.container, 'id:pause.settings')).toBeDefined();
    expect(buttonContaining(ui.container, 'id:pause.quitToTitle')).toBeDefined();

    buttonContaining(ui.container, 'Lanjut').click();
    await flush();
    expect(ui.controller.screen.value).toBe('game');

    ui.controller.handleEscape();
    await flush();
    buttonContaining(ui.container, 'id:pause.journal').click();
    await flush();
    expect(ui.controller.screen.value).toBe('journal');
    ui.controller.handleEscape();
    await flush();
    expect(ui.controller.screen.value).toBe('pause');
  });
});

describe('Mission journal', () => {
  it('lists chapters, completion/lock status, tracks a mission and shows badges', async () => {
    const ui = setup();
    await flush();
    ui.store.setMissions({ completed: ['m1'], active: 'm2', badges: ['badge-first'] });
    await flush();
    ui.controller.navigate('journal');
    await flush();
    expect(ui.container.querySelectorAll('.journal-chapter').length).toBe(2);
    expect(ui.container.querySelector('.journal-chapter')?.textContent).toContain('Bab 0');
    expect(byTestId(ui.container, 'journal-mission-m1').classList.contains('is-completed')).toBe(true);
    expect(byTestId(ui.container, 'journal-mission-m2').classList.contains('is-active')).toBe(true);
    expect(byTestId(ui.container, 'journal-mission-m2').textContent).toContain('id:journal.status.active');
    expect(byTestId(ui.container, 'journal-mission-m3').classList.contains('is-locked')).toBe(true);
    expect(byTestId(ui.container, 'journal-mission-m3').querySelector('button')).toBeNull();
    expect(byTestId(ui.container, 'journal-mission-m1').querySelector('button')).toBeNull();

    const track = buttonContaining(byTestId(ui.container, 'journal-mission-m2'), 'id:journal.track');
    track.click();
    await flush();
    expect(ui.controller.trackedMissionId.value).toBe('m2');
    expect(ui.storage.getItem('sf:ui:tracked-mission:v1')).toBe('m2');
    const active = byTestId(ui.container, 'journal-active');
    expect(active.textContent).toContain('id:mission.m2.title');
    const untrack = buttonContaining(byTestId(ui.container, 'journal-mission-m2'), 'id:journal.untrack');
    expect(untrack.getAttribute('aria-pressed')).toBe('true');
    untrack.click();
    await flush();
    expect(ui.controller.trackedMissionId.value).toBeNull();
    expect(ui.storage.getItem('sf:ui:tracked-mission:v1')).toBeNull();

    const badges = ui.container.querySelectorAll('.badge-tile');
    expect(badges.length).toBe(2);
    const earned = Array.from(badges).find((tile) => tile.getAttribute('data-earned') === 'true');
    expect(earned?.textContent).toContain('id:badge.first.name');
    expect(earned?.textContent).toContain('id:journal.badgeEarned');
  });

  it('shows empty states when no mission catalog is available', async () => {
    const ui = await setupAt('journal', { catalogs: {} });
    expect(ui.container.textContent).toContain('id:journal.empty');
    expect(ui.container.textContent).toContain('id:journal.noBadges');
    expect(ui.container.textContent).toContain('id:journal.noActive');
  });

  it('restores the tracked mission from storage', async () => {
    const ui = setup();
    await flush();
    ui.storage.setItem('sf:ui:tracked-mission:v1', 'm3');
    ui.unmount();
    const next = setup({ storage: ui.storage });
    await flush();
    expect(next.controller.trackedMissionId.value).toBe('m3');
  });
});

describe('Map', () => {
  it('renders district markers, player position, selection and destination controls', async () => {
    const ui = await setupAt('map');
    const markers = ui.container.querySelectorAll<HTMLButtonElement>('.map-marker');
    expect(markers.length).toBe(7);
    const wallet = ui.container.querySelector<HTMLButtonElement>('.map-marker--wallet');
    if (!wallet) throw new Error('wallet marker missing');
    expect(wallet.getAttribute('aria-label')).toContain('id:district.wallet.name');
    wallet.click();
    await flush();
    const card = byTestId(ui.container, 'map-selected');
    expect(card.textContent).toContain('id:district.wallet.name');
    expect(card.textContent).toContain('id:district.wallet.description');

    buttonContaining(card, 'id:map.setDestination').click();
    await flush();
    expect(ui.controller.destination.value).toBe('wallet');
    const destination = byTestId(ui.container, 'map-destination');
    expect(destination.textContent).toContain('id:district.wallet.name');
    expect(ui.container.querySelector('.minimap')).toBeNull();
    expect(ui.container.querySelector('.map-marker--wallet')?.classList.contains('is-destination')).toBe(true);

    buttonContaining(byTestId(ui.container, 'map-selected'), 'id:map.clearDestination').click();
    await flush();
    expect(ui.controller.destination.value).toBeNull();
    expect(byTestId(ui.container, 'map-destination').textContent).toContain('id:map.noDestination');
  });

  it('allows setting the Soroswap market as destination', async () => {
    const ui = await setupAt('map');
    const market = ui.container.querySelector<HTMLButtonElement>('.map-marker--soroswap');
    if (!market) throw new Error('soroswap marker missing');
    expect(market.classList.contains('is-locked')).toBe(false);
    market.click();
    await flush();
    const card = byTestId(ui.container, 'map-selected');
    expect(card.textContent).toContain('id:district.soroswap.description');
    const set = buttonContaining(card, 'id:map.setDestination') as HTMLButtonElement;
    expect(set.disabled).toBe(false);
    set.click();
    await flush();
    expect(ui.controller.destination.value).toBe('soroswap');
  });

  it('tracks the player position in map percentages', async () => {
    const ui = await setupAt('map');
    const before = byTestId(ui.container, 'map-player');
    expect(before.style.left).toBe('50%');
    expect(before.style.top).toBe('50%');
    ui.controller.setPlayerPosition(-86, -86);
    await flush();
    const after = byTestId(ui.container, 'map-player');
    expect(parseFloat(after.style.left)).toBeCloseTo(21.33, 1);
    expect(parseFloat(after.style.top)).toBeCloseTo(21.33, 1);
  });
});

describe('Glossary', () => {
  it('searches terms, clears, handles empty results and focuses deep-linked terms', async () => {
    const ui = setup();
    await flush();
    ui.controller.goToRoot('game');
    await flush();
    ui.controller.openGlossaryTerm('ledger');
    await flush();
    expect(ui.controller.screen.value).toBe('glossary');
    expect(byTestId(ui.container, 'glossary-term-ledger').classList.contains('is-focused')).toBe(true);
    expect(ui.container.querySelectorAll('.glossary-entry').length).toBe(4);
    expect(byTestId(ui.container, 'glossary-count').textContent).toBe('4 istilah');

    const search = ui.container.querySelector<HTMLInputElement>('input[type="search"]');
    if (!search) throw new Error('search input missing');
    search.value = 'fee';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    expect(ui.container.querySelectorAll('.glossary-entry').length).toBe(1);
    expect(byTestId(ui.container, 'glossary-count').textContent).toBe('1 istilah');
    expect(byTestId(ui.container, 'glossary-term-fee')).not.toBeNull();

    buttonContaining(ui.container, 'id:glossary.clearSearch').click();
    await flush();
    expect(ui.container.querySelectorAll('.glossary-entry').length).toBe(4);

    search.value = 'zzzz';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    expect(byTestId(ui.container, 'glossary-empty')).toBeDefined();
    expect(byTestId(ui.container, 'glossary-count').textContent).toBe('0 istilah');

    buttonContaining(ui.container, 'id:common.close').click();
    await flush();
    expect(ui.controller.screen.value).toBe('game');
    expect(ui.controller.glossaryFocus.value).toBeNull();
  });
});

describe('Transaction history', () => {
  it('shows entries with time, kind, amount, hash, copy and explorer link', async () => {
    const ui = await setupAt('game');
    const handle = {
      hash: 'txhash123',
      state: 'success' as const,
      kind: 'payment' as const,
      onState: () => () => undefined,
      result: Promise.resolve('success' as const),
    };
    ui.controller.openAction({
      kind: 'payment',
      titleKey: 'mission.m2.title',
      effectKey: 'action.effectLabel',
      costKey: 'action.costLabel',
      changeKey: 'action.changeLabel',
      amountXlm: '10',
      run: () => handle,
    });
    await flush();
    await ui.controller.startAction();
    await flush();
    ui.bus.emit({
      type: 'tx',
      kind: 'payment',
      state: 'success',
      detail: { hash: 'txhash123', kind: 'payment', ledger: 9, feeStroops: '100' },
    });
    await flush();
    ui.controller.closeAction();
    ui.controller.navigate('history');
    await flush();

    const row = ui.container.querySelector('[data-testid="history-row"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain('id:tx.kind.payment');
    expect(row?.textContent).toContain('id:action.state.success');
    expect(row?.textContent).toContain('10 XLM');
    expect(byTestId(ui.container, 'history-hash').textContent).toBe('txhash123');
    const link = ui.container.querySelector<HTMLAnchorElement>('a[target="_blank"]');
    expect(link?.href).toContain('https://stellar.expert/explorer/testnet/tx/txhash123');
    expect(link?.rel).toBe('noopener noreferrer');

    const copy = ui.container.querySelector<HTMLButtonElement>('.history-row__hash .icon-button');
    copy?.click();
    await flush();
    expect(ui.clipboardWrites).toEqual(['txhash123']);
    expect(ui.container.textContent).toContain('Disalin');
  });

  it('shows empty state and clears history on request', async () => {
    const ui = await setupAt('history');
    expect(byTestId(ui.container, 'history-empty').textContent).toBe('id:history.empty');
    ui.bus.emit({ type: 'tx', kind: 'payment', state: 'success', detail: { hash: 'only-hash', kind: 'payment' } });
    await flush();
    expect(ui.container.querySelectorAll('[data-testid="history-row"]').length).toBe(1);
    buttonContaining(ui.container, 'id:history.clear').click();
    await flush();
    expect(ui.controller.history.value).toEqual([]);
    expect(byTestId(ui.container, 'history-empty')).toBeDefined();
  });

  it('shows error details and handles entries without a hash', async () => {
    const ui = await setupAt('history');
    ui.bus.emit({
      type: 'tx',
      kind: 'invoke',
      state: 'failed',
      detail: { hash: '', kind: 'invoke', errorKey: 'errors.tx.failed' },
    });
    await flush();
    const row = ui.container.querySelector('[data-testid="history-row"]');
    expect(row?.textContent).toContain('id:errors.tx.failed');
    expect(row?.textContent).toContain('id:history.noHash');
    expect(ui.container.querySelector('.history-row__hash')).toBeNull();
  });
});

describe('About', () => {
  it('renders description, controls, data note and credits', async () => {
    const ui = await setupAt('about');
    expect(ui.container.textContent).toContain('id:about.whatTitle');
    expect(ui.container.textContent).toContain('id:about.testnetTitle');
    expect(ui.container.querySelectorAll('.about-controls__row').length).toBe(10);
    expect(ui.container.querySelectorAll('.credit-row').length).toBe(2);
    const links = ui.container.querySelectorAll<HTMLAnchorElement>('.credit-row__link');
    expect(links.length).toBe(1);
    expect(links[0]?.rel).toBe('noopener noreferrer');
    expect(ui.container.textContent).toContain('Low-poly kit');
    expect(ui.container.textContent).toContain('CC0');
  });

  it('shows the empty credits message when no credits exist', async () => {
    const ui = await setupAt('about', { catalogs: {} });
    expect(ui.container.textContent).toContain('id:about.creditsEmpty');
  });
});

describe('Offline and error screen', () => {
  it('shows problem explanation, status, retry checking state and succeeds', async () => {
    let resolveRetry: (value: boolean) => void = () => undefined;
    const retry = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveRetry = resolve;
        }),
    );
    const ui = await setupAt('game', { onRetryNetwork: retry });
    ui.controller.openOffline();
    await flush();
    expect(ui.controller.screen.value).toBe('offline');
    expect(ui.store.offline.value).toBe(true);
    expect(ui.container.textContent).toContain('id:offline.title');
    expect(ui.container.textContent).toContain('id:offline.description');
    expect(byTestId(ui.container, 'offline-status').textContent).toBe('Luring');

    const retryButton = buttonContaining(ui.container, 'Coba lagi') as HTMLButtonElement;
    retryButton.click();
    await flush();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retryButton.disabled).toBe(true);
    expect(retryButton.textContent).toBe('id:offline.retrying');
    expect(byTestId(ui.container, 'offline-status').textContent).toBe('Memeriksa jaringan');

    resolveRetry(true);
    await flush();
    expect(ui.controller.screen.value).toBe('game');
    expect(ui.store.offline.value).toBe(false);
  });

  it('keeps the offline screen on failed retry and continues offline on request', async () => {
    const ui = await setupAt('game', { onRetryNetwork: () => false });
    ui.controller.openOffline();
    await flush();
    await ui.controller.retryNetwork();
    await flush();
    expect(ui.controller.screen.value).toBe('offline');
    expect(ui.container.textContent).toContain('id:errors.network.unreachable');

    buttonContaining(ui.container, 'Lanjut tanpa jaringan').click();
    await flush();
    expect(ui.controller.screen.value).toBe('game');
    expect(ui.store.offline.value).toBe(false);
  });

  it('opens on browser offline events while in game and ignores them on the title', async () => {
    const ui = setup();
    await flush();
    window.dispatchEvent(new Event('offline'));
    await flush();
    expect(ui.controller.screen.value).toBe('title');
    ui.controller.goToRoot('game');
    await flush();
    window.dispatchEvent(new Event('offline'));
    await flush();
    expect(ui.controller.screen.value).toBe('offline');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('game');
  });
});
