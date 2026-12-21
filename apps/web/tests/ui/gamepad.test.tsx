import { describe, expect, it } from 'vitest';
import type { GamepadLike } from '@core/input';
import type { ScreenId } from '@core/events';
import { GamepadNavigator } from '@ui/index';
import { setup, flush } from './fixtures';

function makePad(pressed: readonly number[] = [], axes: readonly number[] = [0, 0, 0, 0]): GamepadLike {
  const buttons = Array.from({ length: 16 }, (_, index) => ({
    value: pressed.includes(index) ? 1 : 0,
    pressed: pressed.includes(index),
  }));
  return { connected: true, buttons, axes };
}

async function setupShell(initialScreen?: ScreenId): Promise<ReturnType<typeof setup>> {
  const ui = setup(initialScreen === undefined ? {} : { initialScreen });
  await flush();
  return ui;
}

describe('Gamepad navigation', () => {
  it('uses d-pad and left stick to move focus through the active screen', async () => {
    const ui = await setupShell();
    const navigator = new GamepadNavigator(ui.controller);
    const first = document.activeElement as HTMLElement;
    expect(first.tagName).toBe('BUTTON');

    navigator.poll([null, makePad([13])]);
    expect(document.activeElement).not.toBe(first);
    const second = document.activeElement as HTMLElement;
    navigator.poll([null, null]);
    navigator.poll([null, makePad([12])]);
    expect(document.activeElement).toBe(first);

    navigator.poll([null, null]);
    navigator.poll([null, makePad([], [0, 1, 0, 0])]);
    expect(document.activeElement).toBe(second);
    navigator.poll([null, null]);
    navigator.poll([null, makePad([], [0, -1, 0, 0])]);
    expect(document.activeElement).toBe(first);
  });

  it('activates the focused control with A and backs out with B', async () => {
    const ui = await setupShell();
    const navigator = new GamepadNavigator(ui.controller);
    const first = document.activeElement as HTMLElement;
    navigator.poll([makePad([0])]);
    expect(ui.controller.screen.value).toBe('onboarding');
    expect(first.textContent).toContain('Mulai');

    navigator.poll([makePad([])]);
    navigator.poll([makePad([1])]);
    await flush();
    expect(ui.controller.screen.value).toBe('title');
  });

  it('Start toggles pause in game and B resumes; Y and View open journal/map', async () => {
    const ui = await setupShell('game');
    const navigator = new GamepadNavigator(ui.controller);

    navigator.poll([makePad([9])]);
    await flush();
    expect(ui.controller.screen.value).toBe('pause');
    navigator.poll([makePad([])]);
    navigator.poll([makePad([9])]);
    await flush();
    expect(ui.controller.screen.value).toBe('game');

    navigator.poll([makePad([])]);
    navigator.poll([makePad([3])]);
    await flush();
    expect(ui.controller.screen.value).toBe('journal');
    navigator.poll([makePad([])]);
    navigator.poll([makePad([1])]);
    await flush();
    expect(ui.controller.screen.value).toBe('game');

    navigator.poll([makePad([])]);
    navigator.poll([makePad([8])]);
    await flush();
    expect(ui.controller.screen.value).toBe('map');
  });

  it('only triggers on button edges, not while held, and handles disconnect', async () => {
    const ticks: number[] = [];
    let focusMoves = 0;
    const originalFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function patchedFocus(this: HTMLElement) {
      focusMoves += 1;
      originalFocus.call(this);
    };
    try {
      const ui = await setupShell();
      const navigator = new GamepadNavigator(ui.controller);
      const initial = focusMoves;
      navigator.poll([makePad([13])]);
      navigator.poll([makePad([13])]);
      navigator.poll([makePad([13])]);
      expect(focusMoves - initial).toBe(1);
      ticks.push(ui.controller.screen.value === 'title' ? 1 : 0);

      navigator.poll([null]);
      navigator.poll([makePad([13])]);
      expect(focusMoves - initial).toBe(2);
    } finally {
      HTMLElement.prototype.focus = originalFocus;
    }
    expect(ticks).toEqual([1]);
  });

  it('steps range inputs with left/right and activates role=button custom controls', async () => {
    const ui = await setupShell();
    const navigator = new GamepadNavigator(ui.controller);
    ui.controller.navigate('settings');
    await flush();
    const slider = ui.container.querySelector<HTMLInputElement>('input[name="audio-master"]');
    if (!slider) throw new Error('audio slider missing');
    slider.focus();
    const before = slider.value;
    navigator.poll([makePad([15])]);
    expect(slider.value).not.toBe(before);

    navigator.poll([makePad([])]);
    ui.controller.navigate('onboarding');
    await flush();
    const swatch = ui.container.querySelector<HTMLButtonElement>('.color-swatch');
    if (!swatch) throw new Error('color swatch missing');
    swatch.focus();
    navigator.poll([makePad([0])]);
    await flush();
    expect(swatch.getAttribute('aria-checked')).toBe('true');
  });
});
