import { afterEach, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import {
  applyRadialDeadZone,
  createGamepadSnapshot,
  DEFAULT_BINDINGS,
  InputManager,
  readStandardGamepad,
  type BindingMap,
  type GamepadLike,
  type GamepadSnapshot,
  type StickValues,
} from '@core/input';
import { createStore, type Settings } from '@core/store';
import { createInputFrame, InputSampler } from '@player/input';

const SENSITIVITY = config.camera.sensitivity;
const LOOK_SPEED = config.camera.gamepadLookSpeed;
const WHEEL_STEP = config.input.wheelStepPx;
const DEAD_ZONE = config.input.moveDeadZone;
const LOOK_DEAD_ZONE = config.input.lookDeadZone;
const TRIGGER = config.input.triggerThreshold;

interface PadInit {
  connected?: boolean;
  axes?: number[];
  buttons?: { value?: number; pressed?: boolean }[];
}

function makePad(init: PadInit = {}): GamepadLike {
  const axes = init.axes ?? [0, 0, 0, 0];
  const sourceButtons = init.buttons ?? [];
  const buttons: { value: number; pressed: boolean }[] = [];
  for (let i = 0; i < 16; i += 1) {
    const b = sourceButtons[i];
    buttons.push({
      value: b?.value ?? (b?.pressed ? 1 : 0),
      pressed: b?.pressed ?? false,
    });
  }
  return { connected: init.connected ?? true, axes, buttons };
}

function pressButton(pad: GamepadLike, index: number): void {
  const b = pad.buttons[index];
  if (b) {
    (b as { value: number }).value = 1;
    (b as { pressed: boolean }).pressed = true;
  }
}

function releaseButton(pad: GamepadLike, index: number): void {
  const b = pad.buttons[index];
  if (b) {
    (b as { value: number }).value = 0;
    (b as { pressed: boolean }).pressed = false;
  }
}

function keyDown(code: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { code, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

function keyUp(code: string): KeyboardEvent {
  const event = new KeyboardEvent('keyup', { code, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

function mouseMove(movementX: number, movementY: number): void {
  const event = new MouseEvent('mousemove');
  Object.defineProperty(event, 'movementX', { value: movementX });
  Object.defineProperty(event, 'movementY', { value: movementY });
  document.dispatchEvent(event);
}

function wheel(deltaY: number, deltaMode = 0): WheelEvent {
  const event = new WheelEvent('wheel', { deltaY, deltaMode, cancelable: true });
  return event;
}

function settingsWith(
  base: Settings,
  controls: Partial<Settings['controls']>,
): Settings {
  return { ...base, controls: { ...base.controls, ...controls } };
}

describe('applyRadialDeadZone', () => {
  it('zeroes input inside the dead zone and at the origin', () => {
    const out: StickValues = { x: 9, y: 9 };
    applyRadialDeadZone(0, 0, DEAD_ZONE, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
    const magnitude = DEAD_ZONE * 0.5;
    applyRadialDeadZone(magnitude, 0, DEAD_ZONE, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });

  it('rescales continuously from zero at the dead-zone edge', () => {
    const out: StickValues = { x: 0, y: 0 };
    applyRadialDeadZone(DEAD_ZONE, 0, DEAD_ZONE, out);
    expect(Math.hypot(out.x, out.y)).toBe(0);
    applyRadialDeadZone(1, 0, DEAD_ZONE, out);
    expect(out.x).toBeCloseTo(1, 10);
    const mid = (DEAD_ZONE + 1) / 2;
    applyRadialDeadZone(mid, 0, DEAD_ZONE, out);
    expect(out.x).toBeCloseTo(0.5, 10);
    expect(out.y).toBe(0);
  });

  it('preserves direction and clamps magnitude to one', () => {
    const out: StickValues = { x: 0, y: 0 };
    applyRadialDeadZone(3, 4, DEAD_ZONE, out);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 10);
    expect(out.x / out.y).toBeCloseTo(3 / 4, 10);
    applyRadialDeadZone(-0.5, -0.5, DEAD_ZONE, out);
    expect(out.x).toBeLessThan(0);
    expect(out.y).toBeLessThan(0);
    expect(Math.abs(out.x)).toBeCloseTo(Math.abs(out.y), 10);
  });
});

describe('readStandardGamepad', () => {
  function read(
    pads: readonly (GamepadLike | null)[] | null | undefined,
  ): GamepadSnapshot {
    const out = createGamepadSnapshot();
    const move = { x: 0, y: 0 };
    const look = { x: 0, y: 0 };
    readStandardGamepad(pads, out, move, look);
    return out;
  }

  it('reports disconnected and clears scratch when no pad is connected', () => {
    const stale = makePad({ connected: false, axes: [1, 0, 1, 0] });
    const out = createGamepadSnapshot();
    const move = { x: 0.7, y: 0.7 };
    const look = { x: 0.7, y: 0.7 };
    readStandardGamepad([null, stale], out, move, look);
    expect(out.connected).toBe(false);
    expect(out.moveX).toBe(0);
    expect(out.moveY).toBe(0);
    expect(out.lookX).toBe(0);
    expect(out.lookY).toBe(0);
    expect(out.buttons.every((b) => !b)).toBe(true);
    expect(move).toEqual({ x: 0, y: 0 });
    expect(look).toEqual({ x: 0, y: 0 });
    expect(read(null).connected).toBe(false);
  });

  it('picks the first connected pad and applies radial dead zones', () => {
    const disconnected = makePad({ connected: false, axes: [1, 0, 0, 0] });
    const inside = makePad({ axes: [DEAD_ZONE * 0.5, 0, LOOK_DEAD_ZONE * 0.5, 0] });
    const active = makePad({ axes: [1, 0, 0, 0.9] });
    const out = createGamepadSnapshot();
    const move = { x: 0, y: 0 };
    const look = { x: 0, y: 0 };
    readStandardGamepad([null, disconnected, active, inside], out, move, look);
    expect(out.connected).toBe(true);
    expect(out.moveX).toBeCloseTo(1, 10);
    expect(out.moveY).toBe(0);
    expect(out.lookX).toBe(0);
    expect(out.lookY).toBeGreaterThan(0.8);

    const out2 = createGamepadSnapshot();
    readStandardGamepad([inside], out2, move, look);
    expect(out2.connected).toBe(true);
    expect(out2.moveX).toBe(0);
    expect(out2.moveY).toBe(0);
    expect(out2.lookX).toBe(0);
    expect(out2.lookY).toBe(0);
  });

  it('maps standard buttons and digital triggers at the threshold', () => {
    const pad = makePad();
    pressButton(pad, 0);
    pressButton(pad, 2);
    pressButton(pad, 3);
    pressButton(pad, 5);
    pressButton(pad, 8);
    pressButton(pad, 9);
    // Analog trigger just below and at the threshold.
    (pad.buttons[7] as { value: number }).value = TRIGGER - 0.01;
    (pad.buttons[6] as { value: number }).value = TRIGGER;
    const out = read([pad]);
    expect(out.jump).toBe(true);
    expect(out.interact).toBe(true);
    expect(out.journal).toBe(true);
    expect(out.run).toBe(true);
    expect(out.map).toBe(true);
    expect(out.pause).toBe(true);
    expect(out.buttons[7]).toBe(false);
    expect(out.buttons[6]).toBe(true);
    expect(out.buttons[1]).toBe(false);
  });

  it('adds the d-pad to the left stick and normalises the result', () => {
    const pad = makePad({ axes: [1, 0, 0, 0] });
    pressButton(pad, 13); // d-pad up
    const out = read([pad]);
    expect(out.moveX).toBeCloseTo(Math.SQRT1_2, 10);
    expect(out.moveY).toBeCloseTo(Math.SQRT1_2, 10);
    expect(Math.hypot(out.moveX, out.moveY)).toBeCloseTo(1, 10);

    const dpadOnly = makePad();
    pressButton(dpadOnly, 14); // d-pad left
    pressButton(dpadOnly, 12); // d-pad down
    const out2 = read([dpadOnly]);
    expect(out2.moveX).toBeCloseTo(-Math.SQRT1_2, 10);
    expect(out2.moveY).toBeCloseTo(-Math.SQRT1_2, 10);
  });
});

describe('InputManager', () => {
  let manager: InputManager | null = null;

  afterEach(() => {
    manager?.dispose();
    manager = null;
    document.dispatchEvent(new Event('pointerlockchange'));
  });

  it('tracks held, pressed and released keyboard edges per action', () => {
    manager = new InputManager(document.createElement('canvas'));
    const down = keyDown('KeyW');
    expect(down.defaultPrevented).toBe(true);
    expect(manager.isActionHeld('forward')).toBe(true);
    expect(manager.isActionPressed('forward')).toBe(true);
    expect(manager.isActionHeld('back')).toBe(false);

    // Auto-repeat does not re-arm the pressed edge once consumed.
    manager.endFrame();
    expect(manager.isActionPressed('forward')).toBe(false);
    expect(manager.isActionHeld('forward')).toBe(true);
    keyDown('KeyW');
    expect(manager.isActionPressed('forward')).toBe(false);

    keyUp('KeyW');
    expect(manager.isActionHeld('forward')).toBe(false);
    expect(manager.isActionReleased('forward')).toBe(true);
    manager.endFrame();
    expect(manager.isActionReleased('forward')).toBe(false);

    const unbound = keyDown('KeyZ');
    expect(unbound.defaultPrevented).toBe(false);
    expect(manager.isCodeHeld('KeyZ')).toBe(true);
    keyUp('KeyZ');
  });

  it('supports remapped bindings through setBindings', () => {
    manager = new InputManager(document.createElement('canvas'));
    const remapped: BindingMap = { ...DEFAULT_BINDINGS, forward: 'KeyI' };
    manager.setBindings(remapped);
    keyDown('KeyW');
    expect(manager.isActionHeld('forward')).toBe(false);
    keyUp('KeyW');
    keyDown('KeyI');
    expect(manager.isActionHeld('forward')).toBe(true);
    expect(manager.isActionPressed('forward')).toBe(true);
    keyUp('KeyI');
    expect(manager.isActionReleased('forward')).toBe(true);
  });

  it('only accumulates mouse movement and wheel zoom while pointer-locked', () => {
    const canvas = document.createElement('canvas');
    manager = new InputManager(canvas);
    const out: StickValues = { x: 0, y: 0 };

    mouseMove(10, 5);
    canvas.dispatchEvent(wheel(WHEEL_STEP));
    manager.takeMouse(out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
    expect(manager.takeWheelSteps()).toBe(0);

    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => canvas,
    });
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(manager.pointerLocked).toBe(true);

    mouseMove(10, 5);
    mouseMove(-4, 3);
    expect(manager.mouseDX).toBe(6);
    expect(manager.mouseDY).toBe(8);
    manager.takeMouse(out);
    expect(out).toEqual({ x: 6, y: 8 });
    manager.takeMouse(out);
    expect(out).toEqual({ x: 0, y: 0 });

    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => null,
    });
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(manager.pointerLocked).toBe(false);
    mouseMove(100, 100);
    expect(manager.mouseDX).toBe(0);
  });

  it('accumulates wheel deltas into steps by delta mode', () => {
    const canvas = document.createElement('canvas');
    manager = new InputManager(canvas);
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => canvas,
    });
    document.dispatchEvent(new Event('pointerlockchange'));

    const first = wheel(WHEEL_STEP - 1);
    canvas.dispatchEvent(first);
    expect(manager.takeWheelSteps()).toBe(0);
    canvas.dispatchEvent(wheel(2));
    expect(manager.takeWheelSteps()).toBe(1);
    expect(manager.takeWheelSteps()).toBe(0);

    canvas.dispatchEvent(wheel(-WHEEL_STEP * 2));
    expect(manager.takeWheelSteps()).toBe(-2);

    // deltaMode 1 (lines) and 2 (pages) get scaled.
    canvas.dispatchEvent(wheel(2, 1));
    expect(manager.takeWheelSteps()).toBe(Math.trunc((2 * 32) / WHEEL_STEP));
    canvas.dispatchEvent(wheel(1, 2));
    expect(manager.takeWheelSteps()).toBe(Math.trunc(400 / WHEEL_STEP));
  });

  it('releases held keys and pointer lock on window blur', () => {
    manager = new InputManager(document.createElement('canvas'));
    keyDown('Space');
    manager.pointerLocked = true;
    window.dispatchEvent(new Event('blur'));
    expect(manager.isActionHeld('jump')).toBe(false);
    expect(manager.isActionReleased('jump')).toBe(true);
    expect(manager.pointerLocked).toBe(false);
  });

  it('leaves UI shortcut keys un-prevented so the DOM UI can handle them', () => {
    manager = new InputManager(document.createElement('canvas'));
    expect(keyDown('Escape').defaultPrevented).toBe(false);
    expect(keyDown('KeyJ').defaultPrevented).toBe(false);
    expect(keyDown('KeyM').defaultPrevented).toBe(false);
    expect(keyDown('KeyW').defaultPrevented).toBe(true);
  });

  it('ignores keyboard events originating from editable controls', () => {
    manager = new InputManager(document.createElement('canvas'));
    const input = document.createElement('input');
    document.body.appendChild(input);
    const event = new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(manager.isActionHeld('forward')).toBe(false);
    input.remove();
  });

  it('stops listening after dispose', () => {
    manager = new InputManager(document.createElement('canvas'));
    manager.dispose();
    keyDown('KeyW');
    expect(manager.isActionHeld('forward')).toBe(false);
    manager.dispose();
  });
});

describe('InputSampler', () => {
  let manager: InputManager | null = null;

  afterEach(() => {
    manager?.dispose();
    manager = null;
  });

  function setup(patch: Partial<Settings['controls']> = {}): {
    sampler: InputSampler;
    canvas: HTMLCanvasElement;
    frame: ReturnType<typeof createInputFrame>;
    settings: Settings;
    step: (
      dt?: number,
      gamepads?: readonly (GamepadLike | null)[] | null,
    ) => ReturnType<typeof createInputFrame>;
  } {
    const store = createStore();
    const settings = settingsWith(store.settings.value, patch);
    const canvas = document.createElement('canvas');
    manager = new InputManager(canvas);
    const sampler = new InputSampler(manager);
    const frame = createInputFrame();
    const step = (
      dt = 1 / 60,
      gamepads: readonly (GamepadLike | null)[] | null = null,
    ): ReturnType<typeof createInputFrame> => {
      sampler.sample(frame, dt, settings, gamepads);
      return frame;
    };
    return { sampler, canvas, frame, settings, step };
  }

  it('builds a normalised camera-relative move vector from keyboard and gamepad', () => {
    const { step } = setup();
    keyDown('KeyW');
    keyDown('KeyD');
    let frame = step();
    expect(frame.moveX).toBeCloseTo(Math.SQRT1_2, 10);
    expect(frame.moveZ).toBeCloseTo(Math.SQRT1_2, 10);
    keyUp('KeyW');
    keyUp('KeyD');

    const pad = makePad({ axes: [1, -1, 0, 0] });
    frame = step(1 / 60, [pad]);
    expect(frame.moveX).toBeCloseTo(Math.SQRT1_2, 10);
    expect(frame.moveZ).toBeCloseTo(Math.SQRT1_2, 10);
    expect(Math.hypot(frame.moveX, frame.moveZ)).toBeCloseTo(1, 10);

    frame = step(1 / 60, [pad]);
    expect(frame.moveX).toBeCloseTo(Math.SQRT1_2, 10);
    keyDown('KeyW');
    frame = step(1 / 60, [pad]);
    expect(Math.hypot(frame.moveX, frame.moveZ)).toBeCloseTo(1, 10);
    keyUp('KeyW');
  });

  it('emits one jump press, keeps jump held, and emits release on key up', () => {
    const { step } = setup();
    let frame = step();
    expect(frame.jumpHeld).toBe(false);
    expect(frame.jumpPressed).toBe(false);

    keyDown('Space');
    frame = step();
    expect(frame.jumpHeld).toBe(true);
    expect(frame.jumpPressed).toBe(true);
    expect(frame.jumpReleased).toBe(false);

    frame = step();
    expect(frame.jumpHeld).toBe(true);
    expect(frame.jumpPressed).toBe(false);
    expect(frame.jumpReleased).toBe(false);

    keyUp('Space');
    frame = step();
    expect(frame.jumpHeld).toBe(false);
    expect(frame.jumpReleased).toBe(true);
    frame = step();
    expect(frame.jumpReleased).toBe(false);
  });

  it('does not emit phantom gamepad edges on the first sample', () => {
    const { step } = setup();
    const pad = makePad();
    pressButton(pad, 0);
    pressButton(pad, 2);
    pressButton(pad, 5);
    let frame = step(1 / 60, [pad]);
    expect(frame.jumpHeld).toBe(true);
    expect(frame.jumpPressed).toBe(false);
    expect(frame.interactPressed).toBe(false);
    expect(frame.runHeld).toBe(true);

    releaseButton(pad, 0);
    frame = step(1 / 60, [pad]);
    expect(frame.jumpReleased).toBe(true);

    pressButton(pad, 0);
    frame = step(1 / 60, [pad]);
    expect(frame.jumpPressed).toBe(true);
    frame = step(1 / 60, [pad]);
    expect(frame.jumpPressed).toBe(false);

    pressButton(pad, 3);
    pressButton(pad, 8);
    pressButton(pad, 9);
    frame = step(1 / 60, [pad]);
    expect(frame.journalPressed).toBe(true);
    expect(frame.mapPressed).toBe(true);
    expect(frame.pausePressed).toBe(true);
    frame = step(1 / 60, [pad]);
    expect(frame.journalPressed).toBe(false);
    expect(frame.mapPressed).toBe(false);
    expect(frame.pausePressed).toBe(false);
  });

  it('latches run in toggle-run mode and resets when disabled', () => {
    const { sampler, step } = setup({ toggleRun: true });
    let frame = step();
    expect(frame.runActive).toBe(false);

    keyDown('ShiftLeft');
    frame = step();
    expect(frame.runHeld).toBe(true);
    expect(frame.runActive).toBe(true);
    expect(sampler.toggleRunLatched).toBe(true);
    keyUp('ShiftLeft');
    frame = step();
    expect(frame.runHeld).toBe(false);
    expect(frame.runActive).toBe(true);

    keyDown('ShiftLeft');
    frame = step();
    expect(frame.runActive).toBe(false);
    keyUp('ShiftLeft');

    const { step: plainStep } = setup();
    keyDown('ShiftLeft');
    expect(plainStep().runActive).toBe(true);
    keyUp('ShiftLeft');
    expect(plainStep().runActive).toBe(false);
  });

  it('applies sensitivity, invert-Y and gamepad look scaling', () => {
    const { step } = setup({ sensitivity: 2, invertY: false });
    manager!.pointerLocked = true;
    manager!.mouseDX = 100;
    manager!.mouseDY = 50;
    let frame = step();
    expect(frame.yawDelta).toBeCloseTo(100 * SENSITIVITY * 2, 8);
    expect(frame.pitchDelta).toBeCloseTo(50 * SENSITIVITY * 2, 8);

    const { step: inverted } = setup({ sensitivity: 1, invertY: true });
    manager!.pointerLocked = true;
    manager!.mouseDY = 50;
    frame = inverted();
    expect(frame.pitchDelta).toBeCloseTo(-50 * SENSITIVITY, 8);

    const dt = 1 / 60;
    const { step: padStep } = setup();
    const pad = makePad({ axes: [0, 0, 0.8, -0.6] });
    frame = padStep(dt, [pad]);
    expect(frame.yawDelta).toBeCloseTo(0.8 * LOOK_SPEED * dt, 8);
    expect(frame.pitchDelta).toBeCloseTo(-0.6 * LOOK_SPEED * dt, 8);
  });

  it('forwards wheel zoom steps and touch capability', () => {
    const { step, canvas } = setup();
    manager!.pointerLocked = true;
    let frame = step();
    expect(frame.zoomDelta).toBe(0);
    expect(frame.touchAvailable).toBe(manager!.touchCapable);

    canvas.dispatchEvent(wheel(WHEEL_STEP * 2));
    frame = step();
    expect(frame.zoomDelta).toBe(2);
    frame = step();
    expect(frame.zoomDelta).toBe(0);

    canvas.dispatchEvent(wheel(-WHEEL_STEP));
    frame = step();
    expect(frame.zoomDelta).toBe(-1);
  });

  it('remaps bindings when the settings bindings object changes', () => {
    const store = createStore();
    const base = store.settings.value;
    manager = new InputManager(document.createElement('canvas'));
    const sampler = new InputSampler(manager);
    const frame = createInputFrame();
    const first = settingsWith(base, {
      bindings: { ...base.controls.bindings, jump: 'KeyK' },
    });
    keyDown('KeyK');
    sampler.sample(frame, 1 / 60, first, null);
    expect(frame.jumpHeld).toBe(true);
    expect(frame.jumpPressed).toBe(true);
    keyUp('KeyK');

    const second = settingsWith(first, {
      bindings: { ...first.controls.bindings, jump: 'KeyL' },
    });
    keyDown('KeyL');
    sampler.sample(frame, 1 / 60, second, null);
    expect(frame.jumpHeld).toBe(true);
    expect(frame.jumpPressed).toBe(true);
    keyUp('KeyL');
  });
});

describe('InputSampler flight and mount bindings', () => {
  let manager: InputManager | null = null;

  afterEach(() => {
    manager?.dispose();
    manager = null;
  });

  it('emits keyboard fly and mount press edges', () => {
    const store = createStore();
    manager = new InputManager(document.createElement('canvas'));
    const sampler = new InputSampler(manager);
    const frame = createInputFrame();
    sampler.sample(frame, 1 / 60, store.settings.value, null);
    expect(frame.flyPressed).toBe(false);
    expect(frame.mountPressed).toBe(false);

    keyDown('KeyF');
    keyDown('KeyR');
    sampler.sample(frame, 1 / 60, store.settings.value, null);
    expect(frame.flyPressed).toBe(true);
    expect(frame.mountPressed).toBe(true);

    sampler.sample(frame, 1 / 60, store.settings.value, null);
    expect(frame.flyPressed).toBe(false);
    expect(frame.mountPressed).toBe(false);

    keyUp('KeyF');
    keyUp('KeyR');
    sampler.sample(frame, 1 / 60, store.settings.value, null);
    keyDown('KeyF');
    sampler.sample(frame, 1 / 60, store.settings.value, null);
    expect(frame.flyPressed).toBe(true);
    keyUp('KeyF');
  });

  it('maps gamepad mount and fly buttons to edge-triggered presses', () => {
    const store = createStore();
    manager = new InputManager(document.createElement('canvas'));
    const sampler = new InputSampler(manager);
    const frame = createInputFrame();
    const pad = makePad();
    pressButton(pad, 1);
    pressButton(pad, 4);
    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);
    expect(frame.mountPressed).toBe(false);
    expect(frame.flyPressed).toBe(false);

    releaseButton(pad, 1);
    releaseButton(pad, 4);
    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);

    pressButton(pad, 1);
    pressButton(pad, 4);
    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);
    expect(frame.mountPressed).toBe(true);
    expect(frame.flyPressed).toBe(true);

    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);
    expect(frame.mountPressed).toBe(false);
    expect(frame.flyPressed).toBe(false);

    releaseButton(pad, 1);
    releaseButton(pad, 4);
    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);
    pressButton(pad, 1);
    sampler.sample(frame, 1 / 60, store.settings.value, [pad]);
    expect(frame.mountPressed).toBe(true);
    expect(frame.flyPressed).toBe(false);
  });
});
