import { config } from './config';

/** Logical actions that can be bound to keyboard keys or gamepad buttons. */
export type InputAction =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'run'
  | 'interact'
  | 'journal'
  | 'map'
  | 'pause'
  | 'fly'
  | 'mount';

export type BindingMap = Readonly<Record<InputAction, string>>;

const BINDING_ACTION_LIST: readonly InputAction[] = [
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

/** Default keyboard bindings matching the store defaults (WASD + Space/Shift). */
export const DEFAULT_BINDINGS: BindingMap = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  run: 'ShiftLeft',
  interact: 'KeyE',
  journal: 'KeyJ',
  map: 'KeyM',
  pause: 'Escape',
  fly: 'KeyF',
  mount: 'KeyR',
};

/** Structural subset of a standard-mapping gamepad used by the sampler. */
export interface GamepadLike {
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly value: number; readonly pressed: boolean }[];
}

/** Reusable output of radial dead-zone shaping. */
export interface StickValues {
  x: number;
  y: number;
}

/**
 * Apply a radial dead zone with rescaling so output stays continuous at the
 * dead-zone edge. Writes into `out` to stay allocation-free.
 */
export function applyRadialDeadZone(
  x: number,
  y: number,
  deadZone: number,
  out: StickValues,
): void {
  const magnitude = Math.hypot(x, y);
  if (magnitude <= deadZone || magnitude === 0) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const scaled = Math.min(1, (magnitude - deadZone) / (1 - deadZone));
  out.x = (x / magnitude) * scaled;
  out.y = (y / magnitude) * scaled;
}

/** Reusable standard-gamepad snapshot (W3C "standard" mapping). */
export interface GamepadSnapshot {
  connected: boolean;
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  jump: boolean;
  run: boolean;
  interact: boolean;
  journal: boolean;
  map: boolean;
  pause: boolean;
  fly: boolean;
  mount: boolean;
  buttons: boolean[];
}

/** Create a zeroed gamepad snapshot with fixed button storage. */
export function createGamepadSnapshot(): GamepadSnapshot {
  return {
    connected: false,
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    jump: false,
    run: false,
    interact: false,
    journal: false,
    map: false,
    pause: false,
    fly: false,
    mount: false,
    buttons: new Array<boolean>(16).fill(false),
  };
}

const STICK = 0;
const BUTTON_JUMP = 0;
const BUTTON_INTERACT = 2;
const BUTTON_JOURNAL = 3;
const BUTTON_MOUNT = 1;
const BUTTON_FLY = 4;
const BUTTON_RUN = 5;
const BUTTON_MAP = 8;
const BUTTON_PAUSE = 9;
const DPAD_UP = 12;
const DPAD_RIGHT = 15;

/** Read the first connected gamepad into `out` (allocation-free). */
export function readStandardGamepad(
  gamepads: readonly (GamepadLike | null)[] | null | undefined,
  out: GamepadSnapshot,
  moveScratch: StickValues,
  lookScratch: StickValues,
): void {
  let pad: GamepadLike | null = null;
  if (gamepads) {
    for (let i = 0; i < gamepads.length; i += 1) {
      const candidate = gamepads[i];
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }
  }
  if (!pad) {
    out.connected = false;
    out.moveX = 0;
    out.moveY = 0;
    out.lookX = 0;
    out.lookY = 0;
    out.jump = false;
    out.run = false;
    out.interact = false;
    out.journal = false;
    out.map = false;
    out.pause = false;
    out.fly = false;
    out.mount = false;
    out.buttons.fill(false);
    moveScratch.x = 0;
    moveScratch.y = 0;
    lookScratch.x = 0;
    lookScratch.y = 0;
    return;
  }

  const input = config.input;
  const axes = pad.axes;
  applyRadialDeadZone(axes[STICK] ?? 0, axes[STICK + 1] ?? 0, input.moveDeadZone, moveScratch);
  applyRadialDeadZone(axes[2] ?? 0, axes[3] ?? 0, input.lookDeadZone, lookScratch);

  const buttons = pad.buttons;
  for (let i = 0; i < out.buttons.length; i += 1) {
    const button = buttons[i];
    out.buttons[i] =
      button !== undefined && (button.pressed || button.value >= input.triggerThreshold);
  }

  // D-pad adds to the left stick for menu/accessibility navigation.
  let moveX =
    moveScratch.x + (out.buttons[DPAD_RIGHT] ? 1 : 0) - (out.buttons[14] ? 1 : 0);
  let moveY = moveScratch.y + (out.buttons[13] ? 1 : 0) - (out.buttons[DPAD_UP] ? 1 : 0);
  const length = Math.hypot(moveX, moveY);
  if (length > 1) {
    moveX /= length;
    moveY /= length;
  }

  out.connected = true;
  out.moveX = moveX;
  out.moveY = moveY;
  out.lookX = lookScratch.x;
  out.lookY = lookScratch.y;
  out.jump = out.buttons[BUTTON_JUMP] ?? false;
  out.run = out.buttons[BUTTON_RUN] ?? false;
  out.interact = out.buttons[BUTTON_INTERACT] ?? false;
  out.journal = out.buttons[BUTTON_JOURNAL] ?? false;
  out.map = out.buttons[BUTTON_MAP] ?? false;
  out.pause = out.buttons[BUTTON_PAUSE] ?? false;
  out.fly = out.buttons[BUTTON_FLY] ?? false;
  out.mount = out.buttons[BUTTON_MOUNT] ?? false;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable || target.getAttribute('role') === 'textbox';
}

/**
 * DOM input collector: keyboard state, pointer-lock mouse deltas, wheel zoom
 * and button edges. The player-level sampler consumes these into an
 * `InputFrame`; this class knows nothing about player movement.
 */
export class InputManager {
  private readonly canvas: HTMLCanvasElement | null;
  private bindings: BindingMap;
  private readonly boundCodes = new Set<string>();
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();
  private readonly wheelStepPx: number;
  private wheelAccum = 0;
  private wheelSteps = 0;
  private disposed = false;

  /** Mouse movement accumulated since the last `takeMouse`. */
  mouseDX = 0;
  mouseDY = 0;
  /** True when the browser granted pointer lock to the game canvas. */
  pointerLocked = false;
  /** Capability flag for the optional touch bonus path. */
  readonly touchCapable: boolean;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    if (isEditableTarget(event.target)) return;
    const code = event.code;
    if (!this.held.has(code)) this.pressed.add(code);
    this.held.add(code);
    // UI shortcuts (pause/journal/map) are handled by the DOM UI layer; keep
    // their default action intact so the UI keydown listener is not skipped.
    if (this.isBound(code) && code !== this.bindings.pause && code !== this.bindings.journal && code !== this.bindings.map) {
      event.preventDefault();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    const code = event.code;
    if (this.held.delete(code)) this.released.add(code);
  };

  private readonly onBlur = (): void => {
    for (const code of this.held) this.released.add(code);
    this.held.clear();
    this.pointerLocked = false;
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (!this.pointerLocked || this.disposed) return;
    this.mouseDX += event.movementX;
    this.mouseDY += event.movementY;
  };

  private readonly onPointerLockChange = (): void => {
    this.pointerLocked =
      this.canvas !== null && document.pointerLockElement === this.canvas;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.pointerLocked || this.disposed) return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 400 : 1;
    this.wheelAccum += event.deltaY * scale;
    const steps = Math.floor(this.wheelAccum / this.wheelStepPx);
    if (steps !== 0) {
      this.wheelSteps += steps;
      this.wheelAccum -= steps * this.wheelStepPx;
    }
  };

  private readonly onClick = (): void => {
    if (!this.pointerLocked) this.requestPointerLock();
  };

  constructor(
    canvas: HTMLCanvasElement | null,
    bindings: BindingMap = DEFAULT_BINDINGS,
  ) {
    this.canvas = canvas;
    this.bindings = bindings;
    this.refreshBoundCodes();
    this.wheelStepPx = config.input.wheelStepPx;
    this.touchCapable =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('mousemove', this.onMouseMove);
      document.addEventListener('pointerlockchange', this.onPointerLockChange);
    }
    if (canvas) {
      canvas.addEventListener('click', this.onClick);
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
    }
  }

  /** Replace key bindings at runtime (settings remap). */
  setBindings(bindings: BindingMap): void {
    this.bindings = bindings;
    this.refreshBoundCodes();
  }

  requestPointerLock(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    if (typeof canvas.requestPointerLock === 'function') {
      try {
        canvas.requestPointerLock();
      } catch {
        // Pointer lock can be rejected without a user gesture; ignore.
      }
    }
  }

  exitPointerLock(): void {
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.pointerLocked = false;
  }

  isActionHeld(action: InputAction): boolean {
    return this.held.has(this.bindings[action]);
  }

  isActionPressed(action: InputAction): boolean {
    return this.pressed.has(this.bindings[action]);
  }

  isActionReleased(action: InputAction): boolean {
    return this.released.has(this.bindings[action]);
  }

  isCodePressed(code: string): boolean {
    return this.pressed.has(code);
  }

  /** True when the given key code is held (for tests and diagnostics). */
  isCodeHeld(code: string): boolean {
    return this.held.has(code);
  }

  /** Consume accumulated mouse deltas without allocating. */
  takeMouse(out: StickValues): void {
    out.x = this.mouseDX;
    out.y = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  /** Consume accumulated wheel steps. Positive means zoom out. */
  takeWheelSteps(): number {
    const steps = this.wheelSteps;
    this.wheelSteps = 0;
    return steps;
  }

  /** Clear one-shot edges after a simulation step has sampled them. */
  endFrame(): void {
    this.pressed.clear();
    this.released.clear();
  }

  /** Connected standard gamepads, or an empty array when unsupported. */
  readGamepads(): readonly (GamepadLike | null)[] | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    return navigator.getGamepads();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    }
    if (this.canvas) {
      this.canvas.removeEventListener('click', this.onClick);
      this.canvas.removeEventListener('wheel', this.onWheel);
    }
    this.held.clear();
    this.pressed.clear();
    this.released.clear();
  }

  private refreshBoundCodes(): void {
    this.boundCodes.clear();
    for (const action of BINDING_ACTION_LIST) {
      const code = this.bindings[action];
      if (code.length > 0) this.boundCodes.add(code);
    }
  }

  private isBound(code: string): boolean {
    return this.boundCodes.has(code);
  }
}
