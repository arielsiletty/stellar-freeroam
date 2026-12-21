import { describe, expect, it, vi } from 'vitest';
import { createStore } from '@core/store';
import { setup, flush, buttonContaining } from './fixtures';

async function openSettings(options: Parameters<typeof setup>[0] = {}): Promise<ReturnType<typeof setup>> {
  const ui = setup(options);
  await flush();
  ui.controller.navigate('settings');
  await flush();
  return ui;
}

function named<T extends HTMLElement>(root: ParentNode, name: string): T {
  const element = root.querySelector<T>(`[name="${name}"]`);
  if (!element) throw new Error(`Missing control named ${name}`);
  return element;
}

async function choose(root: ParentNode, name: string, value: string): Promise<void> {
  const select = named<HTMLSelectElement>(root, name);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

async function toggle(root: ParentNode, name: string): Promise<void> {
  const input = named<HTMLInputElement>(root, name);
  input.checked = !input.checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

async function range(root: ParentNode, name: string, value: string): Promise<void> {
  const input = named<HTMLInputElement>(root, name);
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

describe('Settings screen and persistence', () => {
  it('updates every settings group and persists to localStorage', async () => {
    const ui = await openSettings();
    const panel = ui.container.querySelector('.settings-panel');
    if (!panel) throw new Error('settings panel missing');

    await choose(panel, 'quality', 'high');
    await choose(panel, 'pixelRatio', '1.5');
    await toggle(panel, 'shadows');
    await toggle(panel, 'showFps');
    await range(panel, 'audio-master', '0.25');
    await range(panel, 'audio-music', '0.4');
    await range(panel, 'audio-sfx', '0.9');
    await range(panel, 'sensitivity', '1.5');
    await toggle(panel, 'invertY');
    await toggle(panel, 'toggleRun');
    await toggle(panel, 'reduceMotion');
    await toggle(panel, 'highContrast');
    await toggle(panel, 'visualSoundCues');

    const scaleButton = buttonContaining(panel, 'id:settings.textScale.125');
    scaleButton.click();
    await flush();
    const langButton = buttonContaining(panel, 'English');
    langButton.click();
    await flush();

    const settings = ui.store.settings.value;
    expect(settings.graphics.quality).toBe('high');
    expect(settings.graphics.pixelRatio).toBe('1.5');
    expect(settings.graphics.shadows).toBe(false);
    expect(settings.graphics.showFps).toBe(false);
    expect(settings.audio).toEqual({ master: 0.25, music: 0.4, sfx: 0.9 });
    expect(settings.controls.sensitivity).toBe(1.5);
    expect(settings.controls.invertY).toBe(true);
    expect(settings.controls.toggleRun).toBe(true);
    expect(settings.accessibility.reduceMotion).toBe(true);
    expect(settings.accessibility.highContrast).toBe(true);
    expect(settings.accessibility.visualSoundCues).toBe(false);
    expect(settings.accessibility.textScale).toBe(1.25);
    expect(settings.locale).toBe('en');

    const stored: unknown = JSON.parse(window.localStorage.getItem('sf:settings:v1') ?? 'null');
    expect(stored).toMatchObject({
      locale: 'en',
      graphics: { quality: 'high', pixelRatio: '1.5', shadows: false, showFps: false },
      accessibility: { textScale: 1.25, reduceMotion: true, highContrast: true },
    });

    const reloaded = createStore();
    expect(reloaded.settings.value.graphics.quality).toBe('high');
    expect(reloaded.settings.value.audio.sfx).toBe(0.9);
    expect(reloaded.settings.value.locale).toBe('en');
    expect(reloaded.settings.value.accessibility.textScale).toBe(1.25);

    const root = ui.container.querySelector<HTMLElement>('.ui-root');
    expect(root?.classList.contains('reduce-motion')).toBe(true);
    expect(root?.classList.contains('high-contrast')).toBe(true);
    expect(root?.classList.contains('text-scale-1-25')).toBe(true);
    expect(root?.style.getPropertyValue('--ui-text-scale')).toBe('1.25');
  });

  it('remaps a key and cancels capture with Escape', async () => {
    const ui = await openSettings();
    const keyButtons = Array.from(ui.container.querySelectorAll<HTMLButtonElement>('.key-button'));
    expect(keyButtons.length).toBe(10);
    const forward = keyButtons[0];
    if (!forward) throw new Error('forward button missing');
    expect(forward.textContent).toBe('W');

    forward.click();
    await flush();
    expect(forward.textContent).toBe('id:settings.pressKey');

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('settings');
    expect(ui.store.settings.value.controls.bindings['forward']).toBe('KeyW');

    forward.click();
    await flush();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't', bubbles: true }));
    await flush();
    expect(ui.store.settings.value.controls.bindings['forward']).toBe('KeyT');
    expect(ui.controller.screen.value).toBe('settings');
    const updated = Array.from(ui.container.querySelectorAll<HTMLButtonElement>('.key-button'))[0];
    expect(updated?.textContent).toBe('T');
  });

  it('switches language live without reload and persists locale', async () => {
    const ui = setup();
    await flush();
    const english = buttonContaining(ui.container, 'English');
    english.click();
    await flush();
    expect(ui.store.settings.value.locale).toBe('en');
    expect(ui.container.textContent).toContain('Explore the testnet city.');
    expect(ui.container.textContent).not.toContain('Jelajahi kota testnet.');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Stellar Freeroam');
    expect(JSON.parse(window.localStorage.getItem('sf:settings:v1') ?? '{}')).toMatchObject({ locale: 'en' });

    const indonesian = buttonContaining(ui.container, 'Bahasa Indonesia');
    indonesian.click();
    await flush();
    expect(ui.store.settings.value.locale).toBe('id');
    expect(ui.container.textContent).toContain('Jelajahi kota testnet.');
    expect(document.documentElement.lang).toBe('id');
  });

  it('shows account address and copies the secret only after confirmation', async () => {
    const getAddress = vi.fn(() => 'GABCDEF123');
    const getSecret = vi.fn(() => 'SABCDEF123');
    const ui = await openSettings({
      account: { getAddress, getSecret },
    });
    const showButton = buttonContaining(ui.container, 'id:settings.showAddress');
    showButton.click();
    await flush();
    expect(ui.container.querySelector('[data-testid="account-address"]')?.textContent).toBe('GABCDEF123');

    const copyButton = buttonContaining(ui.container, 'id:settings.copySecret');
    copyButton.click();
    await flush();
    expect(ui.container.textContent).toContain('Kunci ini hanya untuk testnet.');
    expect(ui.clipboardWrites).toEqual([]);

    const confirm = buttonContaining(ui.container, 'Salin kunci');
    confirm.click();
    await flush();
    expect(ui.clipboardWrites).toEqual(['SABCDEF123']);
    expect(ui.container.textContent).toContain('Kunci rahasia disalin.');
  });

  it('reports copy failure when no secret is available', async () => {
    const ui = await openSettings({ account: { getAddress: () => null, getSecret: () => null } });
    expect(ui.container.textContent).toContain('id:settings.noWallet');
    const copyButton = buttonContaining(ui.container, 'id:settings.copySecret');
    copyButton.click();
    await flush();
    const confirm = buttonContaining(ui.container, 'Salin kunci');
    confirm.click();
    await flush();
    expect(ui.container.textContent).toContain('id:settings.copyFailed');
    expect(ui.clipboardWrites).toEqual([]);
  });

  it('restarts the adventure after confirmation and deletes all data after confirmation', async () => {
    const onRestartAdventure = vi.fn();
    const onDeleteData = vi.fn();
    const ui = await openSettings({ onRestartAdventure, onDeleteData });
    ui.store.setPlayer({ nickname: 'Kirana', bodyColor: 0x3fb7a0, accessory: 'scarf' });
    ui.store.setMissions({ completed: ['m1'], active: 'm2', badges: ['badge-first'] });
    ui.store.setLedger(123);
    ui.storage.setItem('sf:ui:learning-seen:v1', JSON.stringify(['tx']));

    buttonContaining(ui.container, 'id:settings.restartAdventure').click();
    await flush();
    expect(ui.container.textContent).toContain('id:settings.restartConfirm');
    buttonContaining(ui.container, 'id:settings.restartConfirmButton').click();
    await flush();
    expect(onRestartAdventure).toHaveBeenCalledTimes(1);
    expect(ui.store.player.value.nickname).toBe('');
    expect(ui.store.missions.value.completed).toEqual([]);
    expect(ui.store.ledger.value).toBe(0);
    expect(ui.controller.screen.value).toBe('title');

    ui.controller.navigate('settings');
    await flush();
    buttonContaining(ui.container, 'id:settings.deleteData').click();
    await flush();
    expect(ui.container.textContent).toContain('id:settings.deleteConfirm');
    buttonContaining(ui.container, 'id:settings.deleteConfirmButton').click();
    await flush();
    expect(onDeleteData).toHaveBeenCalledTimes(1);
    expect(ui.storage.getItem('sf:ui:learning-seen:v1')).toBeNull();
    expect(ui.controller.screen.value).toBe('title');
  });
});
