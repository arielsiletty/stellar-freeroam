import { config } from '@core/config';
import type { GamepadLike } from '@core/input';
import type { ScreenId } from '@core/events';
import type { ReadonlySignal } from '@preact/signals';

export interface GamepadNavigationTarget {
  readonly screen: ReadonlySignal<ScreenId>;
  navigate(screen: ScreenId): void;
  handleEscape(): void;
}

const BUTTON_A = 0;
const BUTTON_B = 1;
const BUTTON_JOURNAL = 3;
const BUTTON_MAP = 8;
const BUTTON_START = 9;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
const BUTTON_COUNT = 16;

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isPressed(pad: GamepadLike, index: number): boolean {
  const button = pad.buttons[index];
  if (button === undefined) return false;
  return button.pressed || button.value >= config.input.triggerThreshold;
}

function focusableElements(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const activeLayer =
    document.querySelector<HTMLElement>('.screen-layer[data-active="true"]') ??
    document.querySelector<HTMLElement>('.ui-root');
  if (!activeLayer) return [];
  return Array.from(activeLayer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute('aria-hidden') !== 'true' && !element.hasAttribute('hidden'),
  );
}

function moveFocus(direction: -1 | 1): void {
  const focusable = focusableElements();
  if (focusable.length === 0) return;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active && active.tagName === 'INPUT') {
    const input = active as HTMLInputElement;
    if (input.type === 'range') {
      const right = direction > 0;
      if (right) input.stepUp();
      else input.stepDown();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }
  const index = active ? focusable.indexOf(active) : -1;
  let next: number;
  if (index === -1) {
    next = direction > 0 ? 0 : focusable.length - 1;
  } else {
    next = (index + direction + focusable.length) % focusable.length;
  }
  focusable[next]?.focus();
}

function activateFocused(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest('.ui-root')) {
    if (active.getAttribute('role') === 'button' || active.matches('button, a, input, select, textarea')) {
      active.click();
      return;
    }
  }
  const focusable = focusableElements();
  if (focusable.length > 0) {
    focusable[0]?.focus();
    focusable[0]?.click();
  }
}

/**
 * Deterministic standard-gamepad navigation for DOM menus.
 *
 * Polled by the shell while mounted; tests call `poll()` directly with a fake
 * gamepad. A activates, B/Start back out or toggle pause, d-pad/stick move
 * focus, Y opens the journal and View opens the map while exploring.
 */
export class GamepadNavigator {
  private readonly prevButtons: boolean[] = new Array<boolean>(BUTTON_COUNT).fill(false);
  private prevAxisDirection = 0;
  private connected = false;

  constructor(private readonly target: GamepadNavigationTarget) {}

  poll(gamepads?: readonly (GamepadLike | null)[] | null): void {
    const pads =
      gamepads ??
      (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? navigator.getGamepads()
        : null);
    let pad: GamepadLike | null = null;
    if (pads) {
      for (let i = 0; i < pads.length; i += 1) {
        const candidate = pads[i];
        if (candidate && candidate.connected) {
          pad = candidate;
          break;
        }
      }
    }
    if (!pad) {
      if (this.connected) {
        this.connected = false;
        this.prevButtons.fill(false);
        this.prevAxisDirection = 0;
      }
      return;
    }
    this.connected = true;

    const pressed: boolean[] = [];
    for (let i = 0; i < BUTTON_COUNT; i += 1) pressed.push(isPressed(pad, i));

    const edge = (index: number): boolean => {
      const down = pressed[index] ?? false;
      const was = this.prevButtons[index] ?? false;
      return down && !was;
    };

    const screen = this.target.screen.value;
    if (edge(BUTTON_A)) activateFocused();
    if (edge(BUTTON_B)) this.target.handleEscape();
    if (edge(BUTTON_START)) this.target.handleEscape();
    if (screen === 'game') {
      if (edge(BUTTON_JOURNAL)) this.target.navigate('journal');
      if (edge(BUTTON_MAP)) this.target.navigate('map');
    }

    const up = edge(DPAD_UP);
    const down = edge(DPAD_DOWN);
    const left = edge(DPAD_LEFT);
    const right = edge(DPAD_RIGHT);
    if (up) moveFocus(-1);
    if (down) moveFocus(1);
    if (left) moveFocus(-1);
    if (right) moveFocus(1);

    const axisX = pad.axes[0] ?? 0;
    const axisY = pad.axes[1] ?? 0;
    const deadZone = config.input.moveDeadZone;
    let direction = 0;
    if (Math.abs(axisX) > deadZone || Math.abs(axisY) > deadZone) {
      if (Math.abs(axisX) >= Math.abs(axisY)) direction = axisX > 0 ? 2 : 1;
      else direction = axisY > 0 ? 3 : 4;
    }
    if (direction !== 0 && direction !== this.prevAxisDirection) {
      if (direction === 1 || direction === 4) moveFocus(-1);
      else moveFocus(1);
    }
    this.prevAxisDirection = direction;

    for (let i = 0; i < BUTTON_COUNT; i += 1) this.prevButtons[i] = pressed[i] ?? false;
  }
}
