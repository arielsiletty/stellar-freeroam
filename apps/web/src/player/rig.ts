import type { PerspectiveCamera, Scene } from 'three';
import { config } from '@core/config';
import { bus as defaultBus, type EventBus } from '@core/events';
import { InputManager } from '@core/input';
import { store, type Store } from '@core/store';
import { CharacterAnimator } from './animation';
import { OrbitCamera, type CameraCollisionProbe } from './camera';
import { CharacterModel } from './characterModel';
import { PlayerController, type CharacterBody, type PlayerPosition } from './controller';
import { DustSystem } from './dust';
import { createInputFrame, InputSampler } from './input';

/**
 * Structural host provided by the world layer. Keeping this local avoids a
 * player -> world import while still letting the world pass its physics and
 * collision probe to the rig.
 */
export interface PlayerRigHost {
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly physics: { step(): void };
  readonly capsule: CharacterBody;
  readonly cast: CameraCollisionProbe;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Composes input sampling, character movement, orbit camera, procedural
 * animation and dust into one player rig. The world layer owns the physics
 * step; the rig advances input -> controller -> camera -> animation -> dust
 * once per fixed step and only interpolates on render.
 */
export class PlayerRig {
  private readonly host: PlayerRigHost;
  private readonly source: Store;
  private readonly bus: EventBus;
  private readonly manager: InputManager;
  private readonly sampler: InputSampler;
  private readonly frame = createInputFrame();
  private readonly controller: PlayerController;
  private readonly orbit: OrbitCamera;
  private readonly animator = new CharacterAnimator();
  private readonly dust = new DustSystem();
  private readonly position: PlayerPosition = { x: 0, y: 0, z: 0 };
  private model: CharacterModel;
  private modelColor: number;

  private mediaQuery: MediaQueryList | null = null;
  private mediaReduceMotion = false;
  private readonly onMediaChange = (event: MediaQueryListEvent): void => {
    this.mediaReduceMotion = event.matches;
  };

  private disposed = false;
  private locked = false;
  private stepTimer = 0;
  private focusPosX = 0;
  private focusPosY = 0;
  private focusPosZ = 0;

  constructor(host: PlayerRigHost, source: Store = store, bus: EventBus = defaultBus) {
    this.host = host;
    this.source = source;
    this.bus = bus;
    this.manager = new InputManager(host.canvas);
    this.sampler = new InputSampler(this.manager);

    const capsule = host.capsule;
    this.controller = new PlayerController(capsule, () => {
      host.physics.step();
    });
    this.orbit = new OrbitCamera(
      capsule.x,
      capsule.y - config.movement.capsuleHeight * 0.5,
      capsule.z,
    );

    const bodyColor = source.player.value.bodyColor;
    this.modelColor = bodyColor;
    this.model = new CharacterModel(bodyColor);
    host.scene.add(this.model.group);
    host.scene.add(this.dust.mesh);

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
      this.mediaReduceMotion = this.mediaQuery.matches;
      this.mediaQuery.addEventListener('change', this.onMediaChange);
    }
  }

  get focusX(): number {
    return this.focusPosX;
  }

  get focusY(): number {
    return this.focusPosY;
  }

  get focusZ(): number {
    return this.focusPosZ;
  }

  /** Camera orbit yaw in radians, clockwise from north (for HUD compass). */
  get cameraHeading(): number {
    return this.orbit.yaw;
  }

  /** Current travel mode derived from the controller state. */
  get playerMode(): 'onFoot' | 'riding' | 'flying' {
    if (this.controller.flying) return 'flying';
    if (this.controller.mounted) return 'riding';
    return 'onFoot';
  }

  private reducedMotion(): boolean {
    return this.source.settings.value.accessibility.reduceMotion || this.mediaReduceMotion;
  }

  /** Freeze movement and camera input while a panel or non-game screen is open. */
  setInputLocked(locked: boolean): void {
    this.locked = locked;
  }

  /** Place the character instantly and sync render focus (debug/test seam). */
  teleport(x: number, y: number, z: number): void {
    this.controller.teleport(x, y, z);
    this.focusPosX = x;
    this.focusPosY = y - config.movement.capsuleHeight * 0.5;
    this.focusPosZ = z;
  }

  private clearLockedInput(): void {
    const frame = this.frame;
    frame.moveX = 0;
    frame.moveZ = 0;
    frame.runHeld = false;
    frame.runActive = false;
    frame.jumpHeld = false;
    frame.jumpPressed = false;
    frame.jumpReleased = false;
    frame.interactPressed = false;
    frame.journalPressed = false;
    frame.mapPressed = false;
    frame.pausePressed = false;
    frame.flyPressed = false;
    frame.mountPressed = false;
    frame.yawDelta = 0;
    frame.pitchDelta = 0;
    frame.zoomDelta = 0;
  }

  /** Advance one fixed simulation step (call exactly once per step). */
  fixedUpdate(stepSeconds: number): void {
    if (this.disposed) return;
    const dt =
      stepSeconds > 0 ? Math.min(stepSeconds, config.budgets.maxDeltaSeconds) : 0;
    const settings = this.source.settings.value;

    this.syncBodyColor();

    this.sampler.sample(this.frame, dt, settings);
    if (this.locked) this.clearLockedInput();
    this.controller.update(dt, this.frame, this.orbit.yaw);

    const reduceMotion = settings.accessibility.reduceMotion || this.mediaReduceMotion;
    const feetY = this.controller.currentY - config.movement.capsuleHeight * 0.5;

    if (this.controller.consumeJumped()) {
      this.bus.emit({ type: 'sfx', name: 'jump' });
      this.stepTimer = 0;
    }
    if (this.controller.consumeLanded()) {
      if (!reduceMotion) {
        this.dust.burst(this.controller.currentX, feetY, this.controller.currentZ);
      }
      this.animator.triggerLand();
      this.bus.emit({ type: 'sfx', name: 'land' });
      this.stepTimer = 0;
    }
    if (this.frame.interactPressed) {
      this.animator.triggerInteract();
    }
    if (this.controller.grounded && this.controller.horizontalSpeed > 0.5) {
      const cadence = this.frame.runActive
        ? config.audio.runStepSeconds
        : config.audio.walkStepSeconds;
      this.stepTimer += dt;
      if (this.stepTimer >= cadence) {
        this.stepTimer = 0;
        this.bus.emit({ type: 'sfx', name: 'step' });
      }
    } else {
      this.stepTimer = 0;
    }

    this.orbit.fixedUpdate(dt, this.frame, this.controller, reduceMotion);
    this.animator.update(dt, this.controller, this.frame.runActive, reduceMotion);
    this.model.advance(dt);
    this.dust.step(
      dt,
      this.controller.grounded,
      this.controller.horizontalSpeed,
      this.controller.currentX,
      feetY,
      this.controller.currentZ,
      reduceMotion,
    );
  }

  /** Render once, using the interpolation alpha between fixed steps. */
  render(alpha: number): void {
    if (this.disposed) return;
    const reduceMotion = this.reducedMotion();
    this.controller.interpolate(alpha, this.position);
    this.focusPosX = this.position.x;
    this.focusPosY = this.position.y - config.movement.capsuleHeight * 0.5;
    this.focusPosZ = this.position.z;
    this.animator.apply(alpha, this.controller, this.model);
    this.orbit.apply(alpha, this.host.camera, this.host.cast, reduceMotion);
  }

  private syncBodyColor(): void {
    const color = this.source.player.value.bodyColor;
    if (color === this.modelColor) return;
    this.modelColor = color;
    this.model.dispose();
    this.model = new CharacterModel(color);
    this.host.scene.add(this.model.group);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.onMediaChange);
      this.mediaQuery = null;
    }
    this.manager.dispose();
    this.model.dispose();
    this.dust.dispose();
  }
}

/** Factory passed to the world layer to construct the rig after physics is ready. */
export function createPlayerRig(host: PlayerRigHost, source: Store = store): PlayerRig {
  return new PlayerRig(host, source);
}
