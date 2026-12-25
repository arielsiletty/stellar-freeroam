import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { setup, flush } from './fixtures';

describe('UI shell router and accessibility', () => {
  it('starts on the title screen with a transition frame and design tokens', async () => {
    const ui = setup();
    await flush();
    const root = ui.container.querySelector<HTMLElement>('.ui-root');
    expect(root).not.toBeNull();
    expect(root?.dataset['screen']).toBe('title');
    expect(root?.classList.contains('screen-frame')).toBe(false);
    expect(root?.style.getPropertyValue('--ui-transition-ms')).toBe(`${config.ui.transitionMs}ms`);
    const layer = ui.container.querySelector('.screen-layer[data-active="true"]');
    expect(layer?.getAttribute('data-screen')).toBe('title');
    const frame = ui.container.querySelector('.screen-frame[data-screen="title"]');
    expect(frame).not.toBeNull();
    expect(ui.container.querySelector('[data-screen="title"].title-screen')).not.toBeNull();
    expect(root?.textContent).toContain('Stellar Freeroam');
    expect(root?.textContent).toContain('Explore the testnet city.');
    expect(document.documentElement.lang).toBe('en');
    expect(config.ui.transitionMs).toBeGreaterThanOrEqual(150);
    expect(config.ui.transitionMs).toBeLessThanOrEqual(200);
  });

  it('navigates title -> settings -> back and emits screen events', async () => {
    const seenScreens: string[] = [];
    const ui = setup({ onScreenChange: (screen) => seenScreens.push(screen) });
    const emitted: string[] = [];
    ui.bus.on('screen', (event) => emitted.push(event.screen));

    const settingsButton = Array.from(ui.container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Settings',
    );
    expect(settingsButton).toBeDefined();
    settingsButton?.click();
    await flush();
    expect(ui.controller.screen.value).toBe('settings');
    expect(ui.container.querySelector('.screen-frame[data-screen="settings"]')).not.toBeNull();
    expect(ui.container.querySelector('.settings-screen')).not.toBeNull();

    ui.controller.back();
    await flush();
    expect(ui.controller.screen.value).toBe('title');
    expect(seeEmitted(emitted)).toEqual(['settings', 'title']);
    expect(seenScreens).toEqual(['settings', 'title']);
  });

  it('Esc backs out one step from each screen and pauses from game', async () => {
    const ui = setup();
    ui.controller.goToRoot('game');
    await flush();
    expect(ui.controller.screen.value).toBe('game');

    ui.controller.navigate('journal');
    expect(ui.controller.screen.value).toBe('journal');
    ui.controller.navigate('glossary');
    expect(ui.controller.screen.value).toBe('glossary');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('journal');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('game');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('pause');
    expect(ui.container.querySelector('.pause-screen')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('game');
  });

  it('opens journal, map and pause from gameplay key bindings', async () => {
    const ui = setup();
    ui.controller.goToRoot('game');
    await flush();

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('journal');
    ui.controller.back();
    await flush();

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', key: 'm', bubbles: true }));
    await flush();
    expect(ui.controller.screen.value).toBe('map');
    ui.controller.back();
    await flush();

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }));
    expect(ui.controller.screen.value).toBe('game');
  });

  it('applies accessibility classes and text scale from settings', async () => {
    const ui = setup();
    ui.store.patchSettings({ accessibility: { textScale: 1.5, reduceMotion: true, highContrast: true } });
    await flush();
    const root = ui.container.querySelector<HTMLElement>('.ui-root');
    expect(root?.classList.contains('reduce-motion')).toBe(true);
    expect(root?.classList.contains('high-contrast')).toBe(true);
    expect(root?.classList.contains('text-scale-1-5')).toBe(true);
    expect(root?.style.getPropertyValue('--ui-base-font')).toBe(`${config.ui.baseFontSize}px`);
    expect(config.ui.baseFontSize).toBeGreaterThanOrEqual(16);
  });

  it('invokes the title attract hook when entering and leaving the title screen', () => {
    const events: boolean[] = [];
    const ui = setup({ onTitleAttract: (active) => events.push(active) });
    expect(events).toEqual([true]);
    ui.controller.navigate('settings');
    expect(events).toEqual([true, false]);
    ui.controller.goToRoot('title');
    expect(events).toEqual([true, false, true]);
    ui.unmount();
    expect(events).toEqual([true, false, true, false]);
  });

  it('uses a focusable primary control and focuses the primary action or first control on screen entry', async () => {
    const ui = setup();
    await flush();
    const primary = ui.container.querySelector<HTMLElement>('.screen-frame button.button--primary');
    expect(primary).not.toBeNull();
    expect(document.activeElement).toBe(primary);
    ui.controller.navigate('about');
    await flush();
    const aboutFirst = ui.container.querySelector<HTMLElement>('.about-screen button');
    expect(document.activeElement).toBe(aboutFirst);
  });

  it('renders the boot screen and workshop placeholder routes', () => {
    const boot = setup({ initialScreen: 'boot' });
    expect(boot.container.querySelector('.boot-screen')).not.toBeNull();
    boot.unmount();
    const workshop = setup({ initialScreen: 'workshop' });
    expect(workshop.container.querySelector('.workshop-screen')).not.toBeNull();
    expect(workshop.container.textContent).toContain('en:workshop.title');
  });

  it('mounts without errors under the default gamepad-free test shell', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setup();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

function seeEmitted(emitted: string[]): string[] {
  return emitted;
}
