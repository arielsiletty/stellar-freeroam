import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { CapsuleBody, CameraCollisionProbe } from '@world/collision';
import { initPhysics, PhysicsWorld } from '@world/physics';
import { OrbitCamera } from '@player/camera';
import type { PlayerController } from '@player/controller';
import { createInputFrame, type InputFrame } from '@player/input';

const STEP = 1 / 60;
const DEG_TO_RAD = Math.PI / 180;
const REST_Y = config.movement.capsuleHeight / 2 + config.physics.controllerOffset;

interface FakeControllerState {
  currentX: number;
  currentY: number;
  currentZ: number;
  horizontalSpeed: number;
  previousX: number;
  previousY: number;
  previousZ: number;
  yaw: number;
  previousYaw: number;
}

function makeController(overrides: Partial<FakeControllerState> = {}): FakeControllerState {
  return {
    currentX: 0,
    currentY: REST_Y,
    currentZ: 0,
    horizontalSpeed: 0,
    previousX: 0,
    previousY: REST_Y,
    previousZ: 0,
    yaw: 0,
    previousYaw: 0,
    ...overrides,
  };
}

function asController(state: FakeControllerState): PlayerController {
  return state as unknown as PlayerController;
}

function makeInput(overrides: Partial<InputFrame> = {}): InputFrame {
  return { ...createInputFrame(), ...overrides };
}

function makeCamera(): PerspectiveCamera {
  return new PerspectiveCamera(config.camera.baseFovDeg, 16 / 9, 0.1, 500);
}

const worlds: PhysicsWorld[] = [];

afterEach(() => {
  while (worlds.length > 0) worlds.pop()?.dispose();
});

beforeAll(async () => {
  await initPhysics();
}, 30_000);

describe('OrbitCamera (T02.9, T02.10)', () => {
  it('starts at the configured orbit pose and places the camera on the boom', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    expect(orbit.yaw).toBe(config.camera.initialYaw);
    expect(orbit.pitch).toBeCloseTo(config.camera.initialPitchDeg * DEG_TO_RAD, 9);
    expect(orbit.distance).toBe(config.camera.distance);
    expect(orbit.fov).toBe(config.camera.baseFovDeg);

    const camera = makeCamera();
    orbit.fixedUpdate(STEP, makeInput(), asController(makeController()), false);
    orbit.apply(1, camera, null, false);

    expect(orbit.pivotY).toBeCloseTo(config.camera.pivotHeight, 2);
    const pivotY = config.camera.pivotHeight;
    expect(camera.position.x).toBeCloseTo(0, 3);
    expect(camera.position.y).toBeCloseTo(
      pivotY + Math.sin(config.camera.initialPitchDeg * DEG_TO_RAD) * config.camera.distance,
      2,
    );
    expect(camera.position.z).toBeCloseTo(
      Math.cos(config.camera.initialPitchDeg * DEG_TO_RAD) * config.camera.distance,
      3,
    );
    expect(orbit.effectiveDistance).toBe(config.camera.distance);
  });

  it('clamps pitch to [minPitchDeg, maxPitchDeg]', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    for (let i = 0; i < 240; i += 1) {
      orbit.fixedUpdate(STEP, makeInput({ pitchDelta: 1 }), controller, false);
    }
    expect(orbit.pitch).toBeCloseTo(config.camera.maxPitchDeg * DEG_TO_RAD, 9);
    for (let i = 0; i < 480; i += 1) {
      orbit.fixedUpdate(STEP, makeInput({ pitchDelta: -1 }), controller, false);
    }
    expect(orbit.pitch).toBeCloseTo(config.camera.minPitchDeg * DEG_TO_RAD, 9);
  });

  it('clamps zoom distance to [minDistance, maxDistance]', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    for (let i = 0; i < 20; i += 1) {
      orbit.fixedUpdate(STEP, makeInput({ zoomDelta: 1 }), controller, false);
    }
    expect(orbit.distance).toBe(config.camera.maxDistance);
    for (let i = 0; i < 40; i += 1) {
      orbit.fixedUpdate(STEP, makeInput({ zoomDelta: -1 }), controller, false);
    }
    expect(orbit.distance).toBe(config.camera.minDistance);
  });

  it('applies yaw and pitch rotation immediately without smoothing', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    const camera = makeCamera();
    orbit.fixedUpdate(STEP, makeInput({ yawDelta: Math.PI / 2 }), controller, false);
    expect(orbit.yaw).toBeCloseTo(Math.PI / 2, 9);
    orbit.apply(1, camera, null, false);
    const forward = new Vector3();
    camera.getWorldDirection(forward);
    // yaw = +90deg puts the camera on -X looking toward +X.
    expect(orbit.x).toBeCloseTo(-config.camera.distance * Math.cos(orbit.pitch), 5);
    expect(forward.x).toBeCloseTo(Math.cos(orbit.pitch), 5);
    expect(forward.z).toBeCloseTo(0, 5);
  });

  it('eases FOV from base to run over fovTransition while running', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const running = asController(
      makeController({ horizontalSpeed: config.animation.walkRunThreshold + 1 }),
    );
    const input = makeInput({ runActive: true });
    const steps = Math.round(config.camera.fovTransition / STEP);
    for (let i = 0; i < steps / 2; i += 1) {
      orbit.fixedUpdate(STEP, input, running, false);
    }
    expect(orbit.fov).toBeGreaterThan(config.camera.baseFovDeg);
    expect(orbit.fov).toBeLessThan(config.camera.runFovDeg);
    for (let i = 0; i < steps; i += 1) {
      orbit.fixedUpdate(STEP, input, running, false);
    }
    expect(orbit.fov).toBeCloseTo(config.camera.runFovDeg, 6);

    // Releasing run returns to base FOV at the same rate and updates the camera.
    const camera = makeCamera();
    const idle = asController(makeController());
    for (let i = 0; i < steps; i += 1) {
      orbit.fixedUpdate(STEP, makeInput(), idle, false);
    }
    expect(orbit.fov).toBeCloseTo(config.camera.baseFovDeg, 6);
    orbit.apply(1, camera, null, false);
    expect(camera.fov).toBeCloseTo(config.camera.baseFovDeg, 6);
  });

  it('keeps the base FOV with reduced motion even while running', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const running = asController(makeController({ horizontalSpeed: 6.5 }));
    const input = makeInput({ runActive: true });
    for (let i = 0; i < 30; i += 1) {
      orbit.fixedUpdate(STEP, input, running, true);
    }
    expect(orbit.fov).toBe(config.camera.baseFovDeg);
    const camera = makeCamera();
    orbit.apply(1, camera, null, true);
    expect(camera.fov).toBe(config.camera.baseFovDeg);
  });

  it('follows the pivot with a critically damped spring (tau = 0.12 s) without overshoot', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const startPivotY = config.camera.pivotHeight;
    const shift = 10;
    const controller = asController(
      makeController({ currentY: REST_Y + shift, previousY: REST_Y + shift }),
    );
    const target =
      startPivotY + shift + config.physics.controllerOffset;
    let previous = startPivotY;
    const tauSteps = Math.round(config.camera.positionTau / STEP);
    for (let i = 0; i < tauSteps; i += 1) {
      orbit.fixedUpdate(STEP, makeInput(), controller, false);
      expect(orbit.pivotY).toBeGreaterThan(previous);
      expect(orbit.pivotY).toBeLessThanOrEqual(target);
      previous = orbit.pivotY;
    }
    // Critically damped step response at t = tau: 1 - (1 + 1)e^-1.
    const expectedFraction = 1 - 2 * Math.exp(-1);
    expect((orbit.pivotY - startPivotY) / shift).toBeCloseTo(expectedFraction, 1);

    for (let i = 0; i < 180; i += 1) {
      orbit.fixedUpdate(STEP, makeInput(), controller, false);
      expect(orbit.pivotY).toBeLessThanOrEqual(target);
    }
    expect(orbit.pivotY).toBeCloseTo(target, 2);
  });

  it('uses the interpolated pivot between fixed steps', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController({ currentX: 4, previousX: 4 }));
    for (let i = 0; i < 120; i += 1) {
      orbit.fixedUpdate(STEP, makeInput(), controller, false);
    }
    const camera = makeCamera();
    orbit.apply(0, camera, null, false);
    const x0 = orbit.x;
    orbit.apply(0.5, camera, null, false);
    const x1 = orbit.x;
    orbit.apply(1, camera, null, false);
    const x2 = orbit.x;
    expect(x0).toBeLessThan(x1);
    expect(x1).toBeLessThan(x2);
    expect(x2).toBeCloseTo(4, 1);
  });

  it('pulls the boom in front of probe hits with collisionPullback and never inverts', () => {
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    orbit.fixedUpdate(STEP, makeInput(), controller, false);
    const camera = makeCamera();
    const calls: number[][] = [];
    const probe = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number | null => {
      calls.push([ox, oy, oz, dx, dy, dz, max]);
      return 2;
    };

    orbit.apply(1, camera, probe, false);
    expect(calls.length).toBe(1);
    expect(calls[0]?.[6]).toBe(orbit.distance);
    expect(orbit.effectiveDistance).toBeCloseTo(2 - config.camera.collisionPullback, 9);
    expect(camera.position.z).toBeLessThan(
      Math.cos(orbit.pitch) * 2,
    );

    // A hit closer than the pullback collapses the boom to zero, not behind the pivot.
    orbit.apply(1, camera, () => 0.05, false);
    expect(orbit.effectiveDistance).toBe(0);
    expect(camera.position.y).toBeCloseTo(orbit.pivotY, 5);

    // Clear probe keeps the configured distance.
    orbit.apply(1, camera, () => null, false);
    expect(orbit.effectiveDistance).toBe(orbit.distance);
  });

  it('pulls the real Rapier camera cast in front of a wall without penetration', () => {
    const physics = new PhysicsWorld();
    worlds.push(physics);
    physics.addGround(40);
    const capsule = new CapsuleBody(physics, { x: 0, y: REST_Y, z: 0 });
    // Wall whose near face sits at z = 3.
    physics.addStaticBox({
      kind: 'building',
      cx: 0,
      cy: 2,
      cz: 3.5,
      hx: 4,
      hy: 2,
      hz: 0.5,
    });
    physics.step();
    const collisionProbe = new CameraCollisionProbe(physics, capsule.collider);

    // Clear line of sight behind the player ignores the player's own capsule.
    expect(collisionProbe.cast(0, 1.5, 0, -1, 0, 0, 5)).toBeNull();

    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    orbit.fixedUpdate(STEP, makeInput(), controller, false);
    const camera = makeCamera();
    orbit.apply(1, camera, collisionProbe.cast, false);

    expect(orbit.effectiveDistance).toBeLessThan(orbit.distance);
    expect(orbit.effectiveDistance).toBeGreaterThan(0);
    expect(orbit.z).toBeLessThan(3 - config.camera.collisionRadius);
    // The pullback removes the exact sphere hit minus the configured margin.
    const expectedHit =
      (3 - config.camera.collisionRadius) / Math.cos(orbit.pitch);
    expect(orbit.effectiveDistance).toBeCloseTo(
      expectedHit - config.camera.collisionPullback,
      1,
    );

    collisionProbe.dispose();
    capsule.dispose();
  });
});

describe('Third-person camera guard', () => {
  it('keeps a positive orbit boom distance and stays behind the player', () => {
    expect(config.camera.minDistance).toBeGreaterThan(0);
    const orbit = new OrbitCamera(0, 0, 0);
    const controller = asController(makeController());
    const camera = makeCamera();
    for (let i = 0; i < 80; i += 1) {
      orbit.fixedUpdate(STEP, makeInput({ zoomDelta: -1 }), controller, false);
    }
    orbit.apply(1, camera, null, false);
    expect(orbit.effectiveDistance).toBeGreaterThanOrEqual(config.camera.minDistance);
    expect(camera.position.distanceTo(new Vector3(0, config.camera.pivotHeight, 0))).toBeGreaterThan(
      config.camera.minDistance * 0.5,
    );
    expect(camera.position.z).toBeGreaterThan(0);
  });
});
