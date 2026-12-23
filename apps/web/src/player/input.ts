import { config } from '@core/config';
import {
  applyRadialDeadZone,
  createGamepadSnapshot,
  InputManager,
  readStandardGamepad,
  type BindingMap,
  type GamepadLike,
  type InputAction,
  type StickValues,
} from '@core/input';
import type { Settings } from '@core/store';

/** One fixed-step snapshot of player intent, reused every sample. */
export interface InputFrame {
  /** Strafe intent, +1 right. Camera-relative and clamped to unit length. */
  moveX: number;
  /** Forward intent, +1 toward the camera look direction. */
  moveZ: number;
  runHeld: boolean;
  runActive: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  jumpReleased: boolean;
  interactPressed: boolean;
  journalPressed: boolean;
  mapPressed: boolean;
  pausePressed: boolean;
  flyPressed: boolean;
  mountPressed: boolean;
  /** Look yaw delta in radians, positive turns the view right. */
  yawDelta: number;
  /** Pitch delta in radians, positive looks down. */
  pitchDelta: number;
  /** Wheel zoom steps, positive zooms out. */
  zoomDelta: number;
  /** True when the optional touch capability check passed. */
  touchAvailable: boolean;
}

export function createInputFrame(): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    runHeld: false,
    runActive: false,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    interactPressed: false,
    journalPressed: false,
    mapPressed: false,
    pausePressed: false,
    flyPressed: false,
    mountPressed: false,
    yawDelta: 0,
    pitchDelta: 0,
    zoomDelta: 0,
    touchAvailable: false,
  };
}

const BINDING_ACTIONS: readonly InputAction[] = [
  'forward',
  'back',
  'left',
  'right',
  'jump',
  'run',
  'interact',
  'journal',
  'map',
  'pause',
  'fly',
  'mount',
];

function resolveBindings(source: Readonly<Record<string, string>>): BindingMap {
  const result: Record<string, string> = {};
  for (let i = 0; i < BINDING_ACTIONS.length; i += 1) {
    const action = BINDING_ACTIONS[i];
    if (action) {
      const code = source[action];
      if (typeof code === 'string' && code.length > 0) result[action] = code;
    }
  }
  return result as unknown as BindingMap;
}

/**
 * Player-level raw input sampler: merges keyboard, pointer-lock mouse, wheel
 * and standard gamepad into a reusable `InputFrame`. Applies user settings
 * (sensitivity, invert Y, toggle run, remapped bindings) and gamepad dead
 * zones. Allocation-free after the first call for each settings object.
 */
export class InputSampler {
  readonly manager: InputManager;
  private readonly gp = createGamepadSnapshot();
  private readonly gpPrevButtons = new Array<boolean>(16).fill(false);
  private readonly moveScratch: StickValues = { x: 0, y: 0 };
  private readonly lookScratch: StickValues = { x: 0, y: 0 };
  private readonly mouseScratch: StickValues = { x: 0, y: 0 };
  private bindingsSource: Readonly<Record<string, string>> | null = null;
  private prevJumpHeld = false;
  private prevRunHeld = false;
  private toggleRunActive = false;
  private padInitialized = false;

  constructor(manager: InputManager) {
    this.manager = manager;
  }

  /** Sample one fixed step into `frame`; consumes one-shot edges and deltas. */
  sample(
    frame: InputFrame,
    dt: number,
    settings: Settings,
    gamepads: readonly (GamepadLike | null)[] | null = this.manager.readGamepads(),
  ): void {
    const controls = settings.controls;
    if (this.bindingsSource !== controls.bindings) {
      this.bindingsSource = controls.bindings;
      this.manager.setBindings(resolveBindings(controls.bindings));
    }

    readStandardGamepad(gamepads, this.gp, this.moveScratch, this.lookScratch);
    if (!this.padInitialized) {
      this.padInitialized = true;
      for (let i = 0; i < this.gpPrevButtons.length; i += 1) {
        this.gpPrevButtons[i] = this.gp.buttons[i] ?? false;
      }
    }

    const kbForward = this.manager.isActionHeld('forward') ? 1 : 0;
    const kbBack = this.manager.isActionHeld('back') ? 1 : 0;
    const kbRight = this.manager.isActionHeld('right') ? 1 : 0;
    const kbLeft = this.manager.isActionHeld('left') ? 1 : 0;

    let moveX = kbRight - kbLeft + this.gp.moveX;
    let moveZ = kbForward - kbBack - this.gp.moveY;
    const moveLength = Math.hypot(moveX, moveZ);
    if (moveLength > 1) {
      moveX /= moveLength;
      moveZ /= moveLength;
    }
    frame.moveX = moveX;
    frame.moveZ = moveZ;

    const gpJump = this.gp.connected && this.gp.jump;
    const gpRun = this.gp.connected && this.gp.run;
    const jumpHeld = this.manager.isActionHeld('jump') || gpJump;
    const runHeld = this.manager.isActionHeld('run') || gpRun;
    const gpJumpPressed = gpJump && !this.gpPrevButtons[0];
    const gpRunPressed = gpRun && !this.gpPrevButtons[5];
    const gpFly = this.gp.connected && this.gp.fly;
    const gpMount = this.gp.connected && this.gp.mount;
    const gpFlyPressed = gpFly && !this.gpPrevButtons[4];
    const gpMountPressed = gpMount && !this.gpPrevButtons[1];
    const runPressed = this.manager.isActionPressed('run') || gpRunPressed;

    if (controls.toggleRun) {
      if (runPressed) this.toggleRunActive = !this.toggleRunActive;
    } else {
      this.toggleRunActive = false;
    }

    frame.runHeld = runHeld;
    frame.runActive = controls.toggleRun ? this.toggleRunActive : runHeld;
    frame.jumpHeld = jumpHeld;
    frame.jumpPressed =
      this.manager.isActionPressed('jump') || gpJumpPressed;
    frame.jumpReleased = this.prevJumpHeld && !jumpHeld;
    frame.interactPressed =
      this.manager.isActionPressed('interact') ||
      (this.gp.connected && this.gp.interact && !this.gpPrevButtons[2]);
    frame.journalPressed =
      this.manager.isActionPressed('journal') ||
      (this.gp.connected && this.gp.journal && !this.gpPrevButtons[3]);
    frame.mapPressed =
      this.manager.isActionPressed('map') ||
      (this.gp.connected && this.gp.map && !this.gpPrevButtons[8]);
    frame.pausePressed =
      this.manager.isActionPressed('pause') ||
      (this.gp.connected && this.gp.pause && !this.gpPrevButtons[9]);
    frame.flyPressed = this.manager.isActionPressed('fly') || gpFlyPressed;
    frame.mountPressed = this.manager.isActionPressed('mount') || gpMountPressed;

    this.manager.takeMouse(this.mouseScratch);
    const sensitivity = config.camera.sensitivity * controls.sensitivity;
    const invert = controls.invertY ? -1 : 1;
    const gpLookScale = config.camera.gamepadLookSpeed * dt;
    frame.yawDelta =
      this.mouseScratch.x * sensitivity + this.lookScratch.x * gpLookScale;
    frame.pitchDelta =
      invert *
      (this.mouseScratch.y * sensitivity + this.lookScratch.y * gpLookScale);
    frame.zoomDelta = this.manager.takeWheelSteps();
    frame.touchAvailable = this.manager.touchCapable;

    this.prevJumpHeld = jumpHeld;
    this.prevRunHeld = runHeld;
    for (let i = 0; i < this.gpPrevButtons.length; i += 1) {
      this.gpPrevButtons[i] = this.gp.buttons[i] ?? false;
    }
    this.manager.endFrame();
  }

  /** Expose the raw gamepad snapshot for diagnostics (not for hot paths). */
  get gamepadConnected(): boolean {
    return this.gp.connected;
  }

  get toggleRunLatched(): boolean {
    return this.toggleRunActive;
  }

  get lastRunHeld(): boolean {
    return this.prevRunHeld;
  }
}

/** Re-exported for tests that exercise dead-zone shaping directly. */
export { applyRadialDeadZone };
