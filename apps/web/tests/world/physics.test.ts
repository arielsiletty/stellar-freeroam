import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { buildStaticColliders, CapsuleBody } from '@world/collision';
import { initPhysics, isPhysicsReady, PhysicsWorld } from '@world/physics';

const RESTING_Y = config.movement.capsuleHeight / 2; // capsule centre when standing on y = 0
const STEP = 1 / 60;

describe('physics + collision (T01.11)', () => {
  beforeAll(async () => {
    await initPhysics();
  }, 30_000);

  it('initialises Rapier once and reports readiness', () => {
    expect(isPhysicsReady()).toBe(true);
  });

  it('creates a physics world with the fixed timestep and gravity', () => {
    const physics = new PhysicsWorld();
    // Rapier stores the timestep in float32, so compare with float32 precision.
    expect(physics.timestep).toBeCloseTo(STEP, 5);
    expect(physics.world.gravity.y).toBeCloseTo(-config.movement.gravity, 6);
    physics.dispose();
  });

  it('builds the ground slab plus every static box collider', () => {
    const physics = new PhysicsWorld();
    const specs = [
      { kind: 'building' as const, cx: 10, cy: 5, cz: 0, hx: 2, hy: 5, hz: 2 },
      { kind: 'prop' as const, cx: -5, cy: 0.5, cz: 3, hx: 0.5, hy: 0.5, hz: 0.5 },
    ];
    const count = buildStaticColliders(physics, specs);
    expect(count).toBe(specs.length + 1);
    expect(physics.staticBodyCount).toBe(specs.length + 1);
    expect(physics.world.bodies.len()).toBe(specs.length + 1);
    physics.dispose();
    // Disposing twice is a no-op.
    physics.dispose();
  });

  it('lets the capsule fall onto the ground and report grounded', () => {
    const physics = new PhysicsWorld();
    physics.addGround();
    const capsule = new CapsuleBody(physics, { x: 0, y: config.world.spawnY, z: 0 });
    for (let i = 0; i < 60; i += 1) {
      capsule.move(0, -0.1, 0);
      physics.step();
    }
    expect(capsule.grounded).toBe(true);
    expect(capsule.y).toBeGreaterThan(RESTING_Y - 0.06);
    expect(capsule.y).toBeLessThan(RESTING_Y + 0.06);
    expect(capsule.x).toBeCloseTo(0, 5);
    expect(capsule.z).toBeCloseTo(0, 5);
    capsule.dispose();
    physics.dispose();
  });

  it('blocks the capsule against a static box and never tunnels through it', () => {
    const physics = new PhysicsWorld();
    physics.addGround();
    // Wall spans x in [1.5, 2.5], z in [-2, 2], y in [0, 2].
    physics.addStaticBox({ kind: 'building', cx: 2, cy: 1, cz: 0, hx: 0.5, hy: 1, hz: 2 });
    const capsule = new CapsuleBody(physics, { x: 0, y: RESTING_Y, z: 0 });
    const maxX = capsule.x;
    let blockedX = maxX;
    for (let i = 0; i < 40; i += 1) {
      capsule.move(0.2, -0.05, 0);
      physics.step();
      blockedX = capsule.x;
    }
    // Without the wall the capsule would reach x = 8. With it, it stops at the face.
    expect(blockedX).toBeLessThan(1.5 - config.movement.capsuleRadius + 0.15);
    expect(blockedX).toBeGreaterThan(1.0);
    expect(capsule.grounded).toBe(true);
    capsule.dispose();
    physics.dispose();
  });

  it('slides along a wall while moving diagonally into it', () => {
    const physics = new PhysicsWorld();
    physics.addGround();
    physics.addStaticBox({ kind: 'building', cx: 2, cy: 1, cz: 0, hx: 0.5, hy: 1, hz: 4 });
    const capsule = new CapsuleBody(physics, { x: 0, y: RESTING_Y, z: -1 });
    const startZ = capsule.z;
    for (let i = 0; i < 30; i += 1) {
      capsule.move(0.2, -0.05, 0.1);
      physics.step();
    }
    expect(capsule.z).toBeGreaterThan(startZ + 1.5);
    expect(capsule.x).toBeLessThan(1.3);
    capsule.dispose();
    physics.dispose();
  });

  it('teleports the capsule and ignores moves after dispose', () => {
    const physics = new PhysicsWorld();
    physics.addGround();
    const capsule = new CapsuleBody(physics, { x: 0, y: RESTING_Y, z: 0 });
    capsule.teleport(4, RESTING_Y, -3);
    expect(capsule.position).toEqual({ x: 4, y: RESTING_Y, z: -3 });
    capsule.dispose();
    capsule.move(1, 0, 0);
    expect(capsule.position).toEqual({ x: 4, y: RESTING_Y, z: -3 });
    physics.dispose();
  }, 20_000);

  afterAll(() => {
    // Nothing global to tear down: each test owns and disposes its world.
  });
});
