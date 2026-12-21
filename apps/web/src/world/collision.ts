import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d-compat';
import { config } from '@core/config';
import type { PhysicsWorld, StaticBoxSpec } from './physics';

export interface CapsuleSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Build the ground slab and every static greybox collider in the physics world. */
export function buildStaticColliders(physics: PhysicsWorld, specs: readonly StaticBoxSpec[]): number {
  physics.addGround();
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    if (spec) physics.addStaticBox(spec);
  }
  return specs.length + 1;
}

/**
 * Placeholder player capsule (T01.11): a kinematic position-based body with a
 * capsule collider plus a Rapier kinematic character controller so the capsule
 * rests on the ground and slides along building blocks. WP02 drives it.
 */
export class CapsuleBody {
  readonly body: RigidBody;
  readonly collider: Collider;
  readonly controller: KinematicCharacterController;

  /** World-space capsule centre after the last `move()` or `teleport()`. */
  x: number;
  y: number;
  z: number;
  /** True when the controller reported ground contact on the last `move()`. */
  grounded = false;

  private readonly physics: PhysicsWorld;
  private readonly scratchTranslation = { x: 0, y: 0, z: 0 };
  private readonly scratchMovement = { x: 0, y: 0, z: 0 };
  private disposed = false;

  constructor(physics: PhysicsWorld, spawn: CapsuleSpawn = {
    x: config.world.spawnX,
    y: config.world.spawnY,
    z: config.world.spawnZ,
  }) {
    this.physics = physics;
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;

    const radius = config.movement.capsuleRadius;
    const halfHeight = Math.max(0, config.movement.capsuleHeight / 2 - radius);

    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.x, this.y, this.z),
    );
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setFriction(config.physics.propFriction),
      this.body,
    );

    const controller = physics.world.createCharacterController(config.physics.controllerOffset);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setApplyImpulsesToDynamicBodies(false);
    controller.setSlideEnabled(true);
    controller.enableAutostep(config.movement.stepHeight, config.physics.stepMinWidth, false);
    controller.setMaxSlopeClimbAngle(config.movement.maxSlopeRad);
    controller.setMinSlopeSlideAngle(config.physics.slopeSlideMinRad);
    controller.enableSnapToGround(config.movement.groundSnap);
    this.controller = controller;
  }

  /** Capsule centre position as a fresh object (use outside the frame loop). */
  get position(): { x: number; y: number; z: number } {
    return { x: this.x, y: this.y, z: this.z };
  }

  /** Move the capsule instantly (teleport), waking nothing. */
  teleport(x: number, y: number, z: number): void {
    if (this.disposed) return;
    this.x = x;
    this.y = y;
    this.z = z;
    this.scratchTranslation.x = x;
    this.scratchTranslation.y = y;
    this.scratchTranslation.z = z;
    this.body.setTranslation(this.scratchTranslation, true);
    this.body.setNextKinematicTranslation(this.scratchTranslation);
  }

  /**
   * Request a desired translation delta (m) for this fixed step. The character
   * controller resolves collisions and the resulting movement is applied as
   * the next kinematic position. Allocation-free.
   */
  move(dx: number, dy: number, dz: number): void {
    if (this.disposed) return;
    this.scratchTranslation.x = dx;
    this.scratchTranslation.y = dy;
    this.scratchTranslation.z = dz;
    this.controller.computeColliderMovement(this.collider, this.scratchTranslation);
    const movement = this.controller.computedMovement(this.scratchMovement);
    this.grounded = this.controller.computedGrounded();
    this.x += movement.x;
    this.y += movement.y;
    this.z += movement.z;
    this.scratchTranslation.x = this.x;
    this.scratchTranslation.y = this.y;
    this.scratchTranslation.z = this.z;
    this.body.setNextKinematicTranslation(this.scratchTranslation);
  }

  /** Remove the controller and body from the physics world. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeRigidBody(this.body);
  }
}

/** Result of a camera boom sphere cast: obstruction distance, or null. */
export type CameraCast = (
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
) => number | null;

/**
 * Sphere cast along the camera boom direction (T02.11). The cast sphere has
 * radius `camera.collisionRadius` and ignores the player's own capsule
 * collider so the camera pivots inside the character without self-hits.
 * Scratch vectors are reused; the only allocation is Rapier's internal hit
 * object per cast.
 */
export class CameraCollisionProbe {
  /** Bound alloc-free cast function; safe to pass around once at startup. */
  readonly cast: CameraCast;

  private readonly physics: PhysicsWorld;
  private readonly exclude: Collider;
  private readonly sphere: RAPIER.Ball;
  private readonly origin = { x: 0, y: 0, z: 0 };
  private readonly direction = { x: 0, y: 0, z: 0 };
  private readonly rotation = { x: 0, y: 0, z: 0, w: 1 };
  private disposed = false;

  constructor(physics: PhysicsWorld, exclude: Collider) {
    this.physics = physics;
    this.exclude = exclude;
    this.sphere = new RAPIER.Ball(config.camera.collisionRadius);
    this.cast = (originX, originY, originZ, dirX, dirY, dirZ, maxDistance) => {
      if (this.disposed || maxDistance <= 0) return null;
      const length = Math.hypot(dirX, dirY, dirZ);
      if (length < 1e-6) return null;
      this.origin.x = originX;
      this.origin.y = originY;
      this.origin.z = originZ;
      this.direction.x = dirX / length;
      this.direction.y = dirY / length;
      this.direction.z = dirZ / length;
      const hit = this.physics.world.castShape(
        this.origin,
        this.rotation,
        this.direction,
        this.sphere,
        0,
        maxDistance,
        true,
        undefined,
        undefined,
        this.exclude,
      );
      return hit ? hit.time_of_impact : null;
    };
  }

  dispose(): void {
    this.disposed = true;
  }
}
