import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, RigidBody, World } from '@dimforge/rapier3d-compat';
import { config, FIXED_STEP_SECONDS } from '@core/config';

/** Category of a static greybox collider (selects the configured friction). */
export type StaticColliderKind = 'ground' | 'building' | 'prop';

/** Axis-aligned static box collider in world space. */
export interface StaticBoxSpec {
  readonly kind: StaticColliderKind;
  /** Centre position (m). */
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /** Half extents (m). */
  readonly hx: number;
  readonly hy: number;
  readonly hz: number;
}

let initPromise: Promise<void> | null = null;
let physicsReady = false;

/**
 * Load and instantiate the Rapier WASM module once. The physics chunk is
 * imported dynamically by the scene after the first frame is on screen, so
 * this promise resolves asynchronously and never blocks rendering.
 */
export function initPhysics(): Promise<void> {
  if (!initPromise) {
    initPromise = RAPIER.init().then(
      () => {
        physicsReady = true;
      },
      (error: unknown) => {
        initPromise = null;
        throw error;
      },
    );
  }
  return initPromise;
}

/** True once `initPhysics()` has resolved in this module instance. */
export function isPhysicsReady(): boolean {
  return physicsReady;
}

const frictionByKind: Readonly<Record<StaticColliderKind, number>> = {
  ground: config.physics.groundFriction,
  building: config.physics.blockFriction,
  prop: config.physics.propFriction,
};

/**
 * Thin wrapper around a Rapier world holding the static greybox colliders.
 * Call `initPhysics()` before constructing.
 */
export class PhysicsWorld {
  readonly world: World;
  private readonly staticBodies: RigidBody[] = [];
  private disposed = false;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -config.movement.gravity, z: 0 });
    this.world.timestep = FIXED_STEP_SECONDS;
  }

  /** Current simulation timestep (s). */
  get timestep(): number {
    return this.world.timestep;
  }

  /** Number of static rigid bodies created through this wrapper. */
  get staticBodyCount(): number {
    return this.staticBodies.length;
  }

  /** Ground slab under the whole city (top surface at y = 0). */
  addGround(halfSize: number = config.world.citySize / 2): Collider {
    const thickness = config.physics.groundHalfThickness;
    return this.addStaticBox({
      kind: 'ground',
      cx: 0,
      cy: -thickness,
      cz: 0,
      hx: halfSize,
      hy: thickness,
      hz: halfSize,
    });
  }

  /** Add the analytic terrain as one fixed trimesh collider. */
  addTerrainMesh(vertices: Float32Array, indices: Uint32Array): Collider {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(
      frictionByKind.ground,
    );
    this.staticBodies.push(body);
    return this.world.createCollider(desc, body);
  }

  /** Add one fixed cuboid collider. */
  addStaticBox(spec: StaticBoxSpec): Collider {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(spec.cx, spec.cy, spec.cz),
    );
    const desc = RAPIER.ColliderDesc.cuboid(spec.hx, spec.hy, spec.hz).setFriction(
      frictionByKind[spec.kind],
    );
    this.staticBodies.push(body);
    return this.world.createCollider(desc, body);
  }

  /** Advance the simulation by one fixed timestep. */
  step(): void {
    if (this.disposed) return;
    this.world.step();
  }

  /** Free the WASM world and every body/collider owned by it. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.staticBodies.length = 0;
    this.world.free();
  }
}
