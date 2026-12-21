import RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { CapsuleBody } from '@world/collision';
import { initPhysics, PhysicsWorld } from '@world/physics';
import { PlayerController } from '@player/controller';
import { createInputFrame, type InputFrame } from '@player/input';

const STEP = 1 / 60;
const RADIUS = config.movement.capsuleRadius;
/** Cylindrical half-length of the capsule collider (caps span the rest). */
const HALF_HEIGHT = config.movement.capsuleHeight / 2 - RADIUS;
/**
 * Capsule centre height above a horizontal surface it rests on. The Rapier
 * character controller keeps `controllerOffset` of clearance.
 */
const REST_Y = config.movement.capsuleHeight / 2 + config.physics.controllerOffset;

const worlds: PhysicsWorld[] = [];

function makeWorld(): PhysicsWorld {
  const physics = new PhysicsWorld();
  worlds.push(physics);
  return physics;
}

function makeInput(overrides: Partial<InputFrame> = {}): InputFrame {
  return { ...createInputFrame(), ...overrides };
}

function makePlayer(
  physics: PhysicsWorld,
  spawn: { x: number; y: number; z: number },
): { body: CapsuleBody; controller: PlayerController } {
  const body = new CapsuleBody(physics, spawn);
  const controller = new PlayerController(body, () => physics.step());
  return { body, controller };
}

/** Add a rotated slope rising toward +X whose top surface passes through y = 0 at x = 0. */
function addRamp(physics: PhysicsWorld, angleRad: number, length = 24, width = 8): void {
  const thickness = 0.3;
  const q = { x: 0, y: 0, z: Math.sin(angleRad / 2), w: Math.cos(angleRad / 2) };
  // Rotate the box top-face centre (origin) down by half a thickness along the normal.
  const cx = (Math.sin(angleRad) * thickness) / 2;
  const cy = (-Math.cos(angleRad) * thickness) / 2;
  const body = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, 0).setRotation(q),
  );
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(length / 2, thickness / 2, width / 2).setFriction(
      config.physics.groundFriction,
    ),
    body,
  );
}

/**
 * Vertical centre height of a vertical capsule resting on a slope of
 * `angleRad`: the perpendicular support distance is `HALF_HEIGHT * cos + R`,
 * divided by `cos` for the vertical height above the surface.
 */
function restAboveSlope(angleRad: number): number {
  return HALF_HEIGHT + (RADIUS + config.physics.controllerOffset) / Math.cos(angleRad);
}

afterEach(() => {
  while (worlds.length > 0) {
    const world = worlds.pop();
    world?.dispose();
  }
});

beforeAll(async () => {
  await initPhysics();
}, 30_000);

describe('PlayerController + Rapier capsule integration (T02.6)', () => {
  it('sets the configured capsule and controller parameters', () => {
    const physics = makeWorld();
    const { body } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    physics.addGround(20);
    physics.step();
    expect(config.movement.capsuleHeight).toBe(1.7);
    expect(config.movement.capsuleRadius).toBe(0.35);
    expect(body.collider.halfHeight()).toBeCloseTo(HALF_HEIGHT, 6);
    expect(body.collider.radius()).toBeCloseTo(RADIUS, 6);
    expect(body.controller.autostepMaxHeight() ?? -1).toBeCloseTo(config.movement.stepHeight, 6);
    expect(body.controller.maxSlopeClimbAngle()).toBeCloseTo(config.movement.maxSlopeRad, 6);
  });

  it('stands on the ground and walks at 4.0 m/s over two seconds', () => {
    const physics = makeWorld();
    physics.addGround(40);
    physics.step();
    const { body, controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 10; i += 1) controller.update(STEP, createInputFrame(), 0);
    expect(controller.grounded).toBe(true);
    expect(controller.currentY).toBeCloseTo(REST_Y, 2);

    const input = makeInput({ moveZ: 1 });
    const startZ = controller.currentZ;
    const frames = 120;
    for (let i = 0; i < frames; i += 1) controller.update(STEP, input, 0);
    // Forward at yaw 0 is -Z.
    const expectedDistance = -4.0 * (frames * STEP - config.movement.accelTime / 2);
    expect(Math.abs(controller.currentZ - startZ - expectedDistance)).toBeLessThan(0.1);
    expect(controller.horizontalSpeed).toBeCloseTo(4.0, 4);
    expect(controller.grounded).toBe(true);
    expect(controller.currentY).toBeCloseTo(REST_Y, 2);
    // Forward at yaw 0 is -Z.
    expect(controller.currentZ).toBeLessThan(startZ);
    expect(Math.abs(controller.currentX)).toBeLessThan(1e-3);
    expect(body.x).toBe(controller.currentX);
  });

  it('runs at 6.5 m/s when run is active and stays grounded', () => {
    const physics = makeWorld();
    physics.addGround(60);
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 10; i += 1) controller.update(STEP, createInputFrame(), 0);
    const input = makeInput({ moveZ: 1, runActive: true });
    const startZ = controller.currentZ;
    const frames = 120;
    for (let i = 0; i < frames; i += 1) controller.update(STEP, input, 0);
    const expectedDistance = -6.5 * (frames * STEP - config.movement.accelTime / 2);
    expect(Math.abs(controller.currentZ - startZ - expectedDistance)).toBeLessThan(0.1);
    expect(controller.horizontalSpeed).toBeCloseTo(6.5, 4);
    expect(controller.grounded).toBe(true);
  });

  it('steps up a 0.30 m ledge within the 0.35 m autostep height', () => {
    const physics = makeWorld();
    physics.addGround(40);
    const ledgeHeight = 0.3;
    physics.addStaticBox({
      kind: 'prop',
      cx: 8,
      cy: ledgeHeight / 2,
      cz: 0,
      hx: 6,
      hy: ledgeHeight / 2,
      hz: 2,
    });
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 6; i += 1) controller.update(STEP, createInputFrame(), 0);

    const input = makeInput({ moveX: 1 });
    for (let i = 0; i < 120; i += 1) controller.update(STEP, input, 0);
    expect(controller.currentY).toBeCloseTo(REST_Y + ledgeHeight, 2);
    expect(controller.currentX).toBeGreaterThan(2.6);
    expect(controller.grounded).toBe(true);
  });

  it('is blocked by a 0.55 m wall above the 0.35 m autostep height', () => {
    const physics = makeWorld();
    physics.addGround(40);
    const wallHeight = 0.55;
    physics.addStaticBox({
      kind: 'building',
      cx: 2.5,
      cy: wallHeight / 2,
      cz: 0,
      hx: 0.5,
      hy: wallHeight / 2,
      hz: 2,
    });
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 6; i += 1) controller.update(STEP, createInputFrame(), 0);
    const input = makeInput({ moveX: 1 });
    for (let i = 0; i < 120; i += 1) controller.update(STEP, input, 0);
    // Wall front face at x = 2; the capsule cannot pass closer than its radius.
    expect(controller.currentX).toBeLessThanOrEqual(2 - RADIUS + 0.02);
    expect(controller.currentY).toBeCloseTo(REST_Y, 2);
  });

  it('climbs a 30-degree ramp up to the 45-degree limit', () => {
    const physics = makeWorld();
    const angle = (30 * Math.PI) / 180;
    addRamp(physics, angle);
    physics.step();
    const startX = -4;
    const startY = startX * Math.tan(angle) + restAboveSlope(angle);
    const { controller } = makePlayer(physics, { x: startX, y: startY + 0.1, z: 0 });
    for (let i = 0; i < 12; i += 1) controller.update(STEP, createInputFrame(), 0);
    const settledY = controller.currentY;
    expect(settledY).toBeCloseTo(startY, 1);
    expect(controller.grounded).toBe(true);

    const input = makeInput({ moveX: 1 });
    for (let i = 0; i < 120; i += 1) controller.update(STEP, input, 0);
    expect(controller.currentX).toBeGreaterThan(startX + 3);
    const expectedY = controller.currentX * Math.tan(angle) + restAboveSlope(angle);
    expect(controller.currentY).toBeCloseTo(expectedY, 1);
    expect(controller.currentY).toBeGreaterThan(settledY + 1.5);
    expect(controller.grounded).toBe(true);
  });

  it('cannot climb a 60-degree ramp steeper than the 45-degree limit', () => {
    const physics = makeWorld();
    const angle = (60 * Math.PI) / 180;
    addRamp(physics, angle);
    physics.step();
    const startX = -3;
    const startY = startX * Math.tan(angle) + restAboveSlope(angle);
    const { controller } = makePlayer(physics, { x: startX, y: startY + 0.1, z: 0 });
    for (let i = 0; i < 12; i += 1) controller.update(STEP, createInputFrame(), 0);
    const settledY = controller.currentY;
    expect(controller.grounded).toBe(true);

    const input = makeInput({ moveX: 1 });
    let maxY = controller.currentY;
    for (let i = 0; i < 120; i += 1) {
      controller.update(STEP, input, 0);
      if (controller.currentY > maxY) maxY = controller.currentY;
    }
    // A 60-degree face is not climbable: no sustained climb up the slope.
    expect(maxY - settledY).toBeLessThan(0.4);
    expect(controller.currentX).toBeLessThan(startX + 1.5);
  });

  it('snaps down a 0.2 m drop while walking without going airborne', () => {
    const physics = makeWorld();
    // Upper platform top y = 0 for x in [-6, 2]; lower floor top y = -0.2 for x in [2, 12].
    physics.addStaticBox({ kind: 'ground', cx: -2, cy: -0.5, cz: 0, hx: 4, hy: 0.5, hz: 4 });
    physics.addStaticBox({ kind: 'ground', cx: 7, cy: -0.7, cz: 0, hx: 5, hy: 0.5, hz: 4 });
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 6; i += 1) controller.update(STEP, createInputFrame(), 0);
    expect(controller.grounded).toBe(true);

    const input = makeInput({ moveX: 1 });
    let airedPastEdge = false;
    for (let i = 0; i < 90; i += 1) {
      controller.update(STEP, input, 0);
      if (!controller.grounded && controller.currentX > 2.4) airedPastEdge = true;
    }
    expect(controller.currentX).toBeGreaterThan(3.5);
    expect(controller.currentY).toBeCloseTo(REST_Y - 0.2, 2);
    expect(controller.grounded).toBe(true);
    expect(airedPastEdge).toBe(false);
  });

  it('jumps and lands back on the ground at ~1.1 m apex', () => {
    const physics = makeWorld();
    physics.addGround(40);
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 6; i += 1) controller.update(STEP, createInputFrame(), 0);
    expect(controller.grounded).toBe(true);

    let peak = controller.currentY;
    let landed = false;
    for (let i = 0; i < 90; i += 1) {
      const input = createInputFrame();
      if (i === 0) input.jumpPressed = true;
      if (i < 60) input.jumpHeld = true;
      controller.update(STEP, input, 0);
      if (controller.currentY > peak) peak = controller.currentY;
      if (controller.consumeLanded()) landed = true;
    }
    // Discrete apex ~1.04 m (see controller.test.ts note).
    expect(peak - REST_Y).toBeGreaterThan(0.95);
    expect(peak - REST_Y).toBeLessThan(1.2);
    expect(landed).toBe(true);
    expect(controller.grounded).toBe(true);
    expect(controller.currentY).toBeCloseTo(REST_Y, 2);
  });

  it('never falls through the floor or tunnels through a wall during a stress run', () => {
    const physics = makeWorld();
    physics.addGround(50);
    // Wide, 4 m tall wall at z = -6; the player starts at z = 0 walking forward (-Z).
    physics.addStaticBox({ kind: 'building', cx: 0, cy: 2, cz: -6, hx: 20, hy: 2, hz: 0.5 });
    physics.step();
    const { controller } = makePlayer(physics, { x: 0, y: REST_Y, z: 0 });
    for (let i = 0; i < 6; i += 1) controller.update(STEP, createInputFrame(), 0);

    for (let i = 0; i < 720; i += 1) {
      const input = createInputFrame();
      input.moveZ = 1;
      input.moveX = Math.sin(i * 0.07) > 0 ? 1 : -1;
      input.runActive = true;
      input.jumpPressed = i % 80 === 0;
      input.jumpHeld = i % 80 < 12;
      controller.update(STEP, input, 0);
      expect(controller.currentY).toBeGreaterThan(REST_Y - 0.05);
      expect(Number.isFinite(controller.currentX)).toBe(true);
      expect(Number.isFinite(controller.currentY)).toBe(true);
      expect(Number.isFinite(controller.currentZ)).toBe(true);
    }
    expect(controller.grounded).toBe(true);
    // Wall near face at z = -5.5; capsule centre cannot get closer than its radius.
    expect(controller.currentZ).toBeGreaterThan(-5.5 + RADIUS - 0.05);
  });
});
