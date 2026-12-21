import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  type BufferGeometry,
} from 'three';
import { config, qualityProfiles, type QualityProfile, type QualityTier } from '@core/config';
import { bus } from '@core/events';
import type { QualityTierSetting } from '@core/store';
import { AdaptiveResolution } from './adaptiveResolution';
import {
  CHUNK_BOUNDING_RADIUS,
  createCity,
  type BuiltCity,
  type CityChunk,
} from './city';
import type { CameraCast, CapsuleBody } from './collision';
import { createFog, SkyDome } from './fog';
import { LightingRig } from './lighting';
import type { PhysicsWorld } from './physics';
import {
  buildTreeGeometry,
  createCapsuleGeometry,
  fillInstanceTintColors,
  writeTreeInstance,
} from './procedural/primitives';
import { FrameStatsProbe, WorldRenderer } from './renderer';

/** Unique materials owned by the world: lit + glow + sky (+ FXAA when active). */
export const BASE_MATERIAL_COUNT = 3;
/** Reason string emitted with the 30 FPS `performance-mode` event. */
const FALLBACK_REASON = 'sustained-slow-frame';

/** Structural host passed to the injected player factory once physics is ready. */
export interface PlayerHost {
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly physics: PhysicsWorld;
  readonly capsule: CapsuleBody;
  readonly cast: CameraCast;
}

/** Player rig contract consumed by the world scene (implemented in `@player/rig`). */
export interface PlayerAdapter {
  fixedUpdate(stepSeconds: number): void;
  render(alpha: number): void;
  dispose(): void;
  readonly focusX: number;
  readonly focusY: number;
  readonly focusZ: number;
}

/** Creates the player rig; returns null to keep the placeholder preview. */
export type PlayerFactory = (host: PlayerHost) => PlayerAdapter | null;

export interface WorldOptions {
  readonly canvas: HTMLCanvasElement;
  readonly tier?: QualityTier;
  readonly createPlayer?: PlayerFactory;
}

/** One frustum- and distance-cullable chunk mesh pair. */
interface ChunkEntry {
  readonly primary: Mesh;
  readonly glow: Mesh | null;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
}

/** Snapshot of render, budget and physics metrics for a11y/debug/tests. */
export interface WorldStats {
  readonly tier: QualityTier;
  readonly width: number;
  readonly height: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly uniqueMaterials: number;
  readonly msaaActive: boolean;
  readonly fxaaFallback: boolean;
  readonly pixelRatio: number;
  readonly adaptiveScale: number;
  readonly frameP50Ms: number;
  readonly frameP95Ms: number;
  readonly frameMeanMs: number;
  readonly frameMaxMs: number;
  readonly frameSampleCount: number;
  readonly performanceLocked30: boolean;
  readonly chunkCount: number;
  readonly visibleChunks: number;
  readonly buildingCount: number;
  readonly treeCount: number;
  readonly colliderCount: number;
  readonly staticTriangles: number;
  readonly lightCount: number;
  readonly physicsReady: boolean;
}

/** Map a user-facing quality setting to the tier used for this session. */
export function resolveQualityTier(setting: QualityTierSetting): QualityTier {
  return setting === 'auto' ? 'medium' : setting;
}

/**
 * Linear interpolation between the previous and current simulation state.
 * `alpha` is clamped to [0, 1] so a late or early render never overshoots.
 */
export function interpolate(previous: number, current: number, alpha: number): number {
  const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return previous + (current - previous) * a;
}

/**
 * Composes the scene graph: renderer, camera, two-light rig, linear fog and sky
 * dome, the merged greybox city chunks, instanced trees and the placeholder
 * capsule. Physics (Rapier WASM) is imported lazily after the first frame so the
 * world is visible before physics is ready.
 */
export class GameWorld {
  readonly tier: QualityTier;
  readonly profile: QualityProfile;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WorldRenderer;
  readonly lighting: LightingRig;
  readonly sky: SkyDome;

  private readonly litMaterial: MeshLambertMaterial;
  private readonly glowMaterial: MeshBasicMaterial;
  private readonly capsuleMesh: Mesh;
  private readonly chunkEntries: ChunkEntry[] = [];
  private readonly adaptive: AdaptiveResolution;
  private readonly probe = new FrameStatsProbe();
  private readonly geometries: BufferGeometry[] = [];

  private readonly city: BuiltCity;
  private readonly spawnX = config.world.spawnX;
  private readonly spawnY = config.world.spawnY;
  private readonly spawnZ = config.world.spawnZ;
  private readonly targetOffsetX = config.greybox.previewTargetX - config.world.spawnX;
  private readonly targetOffsetY = config.greybox.previewTargetY - config.world.spawnY;
  private readonly targetOffsetZ = config.greybox.previewTargetZ - config.world.spawnZ;
  private readonly cameraOffsetX =
    config.greybox.previewCameraX - config.greybox.previewTargetX;
  private readonly cameraOffsetY =
    config.greybox.previewCameraY - config.greybox.previewTargetY;
  private readonly cameraOffsetZ =
    config.greybox.previewCameraZ - config.greybox.previewTargetZ;

  private readonly canvas: HTMLCanvasElement;
  private readonly createPlayer: PlayerFactory | null;
  private physics: PhysicsWorld | null = null;
  private capsule: CapsuleBody | null = null;
  private adapter: PlayerAdapter | null = null;
  private cameraProbe: { dispose(): void } | null = null;
  private physicsRequested = false;
  private physicsError: unknown = null;

  // Previous/current fixed-step capsule positions for render interpolation.
  private prevX: number;
  private prevY: number;
  private prevZ: number;
  private currX: number;
  private currY: number;
  private currZ: number;
  private velocityY = 0;

  private cadenceCounter = 0;
  private fallbackEmitted = false;
  private visibleChunks = 0;
  private lastTriangles = 0;
  private lastDrawCalls = 0;
  private disposed = false;

  constructor(options: WorldOptions) {
    this.canvas = options.canvas;
    this.createPlayer = options.createPlayer ?? null;
    this.tier = options.tier ?? 'medium';
    this.profile = qualityProfiles[this.tier];
    this.prevX = this.currX = this.spawnX;
    this.prevY = this.currY = this.spawnY;
    this.prevZ = this.currZ = this.spawnZ;

    this.camera = new PerspectiveCamera(
      config.render.fovDeg,
      1,
      config.render.nearPlane,
      config.render.farPlane,
    );
    this.renderer = new WorldRenderer({
      canvas: options.canvas,
      tier: this.tier,
      onResize: (_width, _height, aspect) => {
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
      },
    });
    this.camera.aspect =
      this.renderer.height > 0 ? this.renderer.width / this.renderer.height : 1;
    this.camera.updateProjectionMatrix();

    this.scene = new Scene();
    this.scene.fog = createFog();

    this.litMaterial = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.glowMaterial = new MeshBasicMaterial({ vertexColors: true });

    this.lighting = new LightingRig(this.tier);
    this.lighting.addTo(this.scene);

    this.sky = new SkyDome();
    this.scene.add(this.sky.mesh);

    this.city = createCity();
    this.addGround(this.city);
    this.addChunks(this.city.chunks);
    this.addTrees(this.city);
    this.capsuleMesh = this.addCapsule();

    this.adaptive = new AdaptiveResolution();
    this.updateCamera(0);
  }

  /** True once the Rapier world and capsule controller are live. */
  get physicsReady(): boolean {
    return this.physics !== null && this.capsule !== null;
  }

  /** Re-read the canvas size and rebuild drawing-buffer state. */
  resize(): void {
    this.renderer.resize();
  }

  /**
   * Advance the fixed-step simulation. Delegates to the player rig when it is
   * attached; otherwise runs the placeholder capsule gravity integration.
   */
  fixedUpdate(stepSeconds: number): void {
    if (this.disposed) return;
    const adapter = this.adapter;
    if (adapter) {
      const dt =
        stepSeconds > 0 ? Math.min(stepSeconds, config.budgets.maxDeltaSeconds) : 0;
      adapter.fixedUpdate(dt);
      return;
    }
    const capsule = this.capsule;
    const physics = this.physics;
    if (!capsule || !physics) return;
    const dt =
      stepSeconds > 0 ? Math.min(stepSeconds, config.budgets.maxDeltaSeconds) : 0;
    const movement = config.movement;

    if (capsule.grounded && this.velocityY <= 0) {
      this.velocityY = 0;
    } else {
      this.velocityY = Math.max(
        -movement.maxFallSpeed,
        this.velocityY - movement.gravity * dt,
      );
    }

    this.prevX = this.currX;
    this.prevY = this.currY;
    this.prevZ = this.currZ;
    capsule.move(0, this.velocityY * dt, 0);
    physics.step();
    this.currX = capsule.x;
    this.currY = capsule.y;
    this.currZ = capsule.z;
  }

  /**
   * Render one frame. Allocation-free: interpolates the capsule between the
   * last two fixed steps, follows it with the placeholder preview camera and
   * shadow focus, culls distant chunks, then submits the scene.
   */
  render(alpha: number, frameSeconds: number): void {
    if (this.disposed) return;

    if (this.adaptive.sample(frameSeconds)) {
      this.renderer.setAdaptiveScale(this.adaptive.scale);
      if (this.adaptive.isLocked30 && !this.fallbackEmitted) {
        this.fallbackEmitted = true;
        bus.emit({ type: 'performance-mode', mode: '30', reason: FALLBACK_REASON });
      }
    }

    // 30 FPS fallback cadence: keep simulating at 60 Hz, draw every Nth frame.
    const divisor = this.adaptive.cadenceDivisor;
    this.cadenceCounter += 1;
    if (divisor > 1 && this.cadenceCounter % divisor !== 0) return;

    const adapter = this.adapter;
    if (adapter) {
      adapter.render(alpha);
      this.sky.update(this.camera.position);
      this.lighting.updateShadowFocus(adapter.focusX, adapter.focusY, adapter.focusZ);
    } else {
      this.updateCamera(alpha);
    }
    this.cullChunks(this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);

    this.probe.sample(frameSeconds);
    this.lastTriangles = this.renderer.triangles;
    this.lastDrawCalls = this.renderer.drawCalls;

    if (!this.physicsRequested) {
      this.physicsRequested = true;
      void this.loadPhysics();
    }
  }

  /** Budget / perf diagnostics snapshot. Allocates; call on demand only. */
  getStats(): WorldStats {
    const timing = this.probe.snapshot();
    return {
      tier: this.tier,
      width: this.renderer.width,
      height: this.renderer.height,
      triangles: this.lastTriangles,
      drawCalls: this.lastDrawCalls,
      uniqueMaterials: BASE_MATERIAL_COUNT + (this.renderer.fxaaFallbackActive ? 1 : 0),
      msaaActive: this.renderer.antialiasActive,
      fxaaFallback: this.renderer.fxaaFallbackActive,
      pixelRatio: this.renderer.pixelRatio,
      adaptiveScale: this.adaptive.scale,
      frameP50Ms: timing.frameP50Ms,
      frameP95Ms: timing.frameP95Ms,
      frameMeanMs: timing.frameMeanMs,
      frameMaxMs: timing.frameMaxMs,
      frameSampleCount: timing.sampleCount,
      performanceLocked30: this.adaptive.isLocked30,
      chunkCount: this.chunkEntries.length,
      visibleChunks: this.visibleChunks,
      buildingCount: this.city.buildingCount,
      treeCount: this.city.trees.length,
      colliderCount: this.city.colliders.length + 1,
      staticTriangles: this.countStaticTriangles(),
      lightCount: this.lighting.lightCount,
      physicsReady: this.physicsReady,
    };
  }

  /** Error thrown while lazily loading Rapier, if any (for diagnostics/tests). */
  get physicsLoadError(): unknown {
    return this.physicsError;
  }

  private disposePlayer(): void {
    const adapter = this.adapter;
    this.adapter = null;
    if (adapter) {
      try {
        adapter.dispose();
      } catch (error: unknown) {
        console.warn('Failed to dispose the player rig cleanly.', error);
      }
    }
    this.cameraProbe?.dispose();
    this.cameraProbe = null;
    if (this.capsuleMesh) this.capsuleMesh.visible = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposePlayer();
    this.capsule?.dispose();
    this.physics?.dispose();
    this.capsule = null;
    this.physics = null;
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;
    this.litMaterial.dispose();
    this.glowMaterial.dispose();
    this.sky.dispose();
    this.lighting.dispose();
    this.renderer.dispose();
    this.scene.clear();
  }

  private addGround(city: BuiltCity): void {
    const geometry = city.ground.build();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.litMaterial);
    mesh.name = 'ground';
    mesh.receiveShadow = this.profile.shadowsEnabled;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private addChunks(chunks: readonly CityChunk[]): void {
    const shadows = this.profile.shadowsEnabled;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (!chunk) continue;
      let litMesh: Mesh | null = null;
      let glowMesh: Mesh | null = null;
      if (!chunk.lit.isEmpty) {
        const geometry = chunk.lit.build();
        this.geometries.push(geometry);
        litMesh = new Mesh(geometry, this.litMaterial);
        litMesh.castShadow = shadows;
        litMesh.receiveShadow = shadows;
        litMesh.name = `chunk-lit-${chunk.col}-${chunk.row}`;
        this.scene.add(litMesh);
      }
      if (!chunk.glow.isEmpty) {
        const geometry = chunk.glow.build();
        this.geometries.push(geometry);
        glowMesh = new Mesh(geometry, this.glowMaterial);
        glowMesh.castShadow = false;
        glowMesh.receiveShadow = false;
        glowMesh.name = `chunk-glow-${chunk.col}-${chunk.row}`;
        this.scene.add(glowMesh);
      }
      const primary = litMesh ?? glowMesh;
      if (!primary) continue;
      this.chunkEntries.push({
        primary,
        glow: litMesh ? glowMesh : null,
        centerX: chunk.centerX,
        centerZ: chunk.centerZ,
        radius: CHUNK_BOUNDING_RADIUS,
      });
    }
  }

  private addTrees(city: BuiltCity): void {
    const count = city.trees.length;
    if (count === 0) return;
    const geometry = buildTreeGeometry();
    this.geometries.push(geometry);
    const mesh = new InstancedMesh(geometry, this.litMaterial, count);
    mesh.name = 'trees';
    mesh.castShadow = this.profile.shadowsEnabled;
    mesh.receiveShadow = false;
    const matrix = new Matrix4();
    const color = new Color(1, 1, 1);
    const hashes: number[] = [];
    for (let i = 0; i < count; i++) {
      const tree = city.trees[i];
      if (!tree) continue;
      hashes.push(tree.hash);
      writeTreeInstance(tree.hash, tree.x, 0, tree.z, matrix, color);
      mesh.setMatrixAt(i, matrix);
    }
    const tints = new Float32Array(count * 3);
    fillInstanceTintColors(hashes, tints);
    mesh.instanceColor = new InstancedBufferAttribute(tints, 3);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.scene.add(mesh);
  }

  private addCapsule(): Mesh {
    const geometry = createCapsuleGeometry();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.litMaterial);
    mesh.name = 'player-capsule';
    mesh.position.set(this.spawnX, this.spawnY, this.spawnZ);
    mesh.castShadow = this.profile.shadowsEnabled;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * Interpolate the capsule, place the placeholder preview camera relative to
   * it, keep the sky dome centred on the camera and snap the shadow focus.
   */
  private updateCamera(alpha: number): void {
    const ix = interpolate(this.prevX, this.currX, alpha);
    const iy = interpolate(this.prevY, this.currY, alpha);
    const iz = interpolate(this.prevZ, this.currZ, alpha);

    this.capsuleMesh.position.set(ix, iy, iz);
    const tx = ix + this.targetOffsetX;
    const ty = iy + this.targetOffsetY;
    const tz = iz + this.targetOffsetZ;
    this.camera.position.set(
      tx + this.cameraOffsetX,
      ty + this.cameraOffsetY,
      tz + this.cameraOffsetZ,
    );
    this.camera.lookAt(tx, ty, tz);
    this.sky.update(this.camera.position);
    this.lighting.updateShadowFocus(ix, iy, iz);
  }

  private cullChunks(cameraX: number, cameraZ: number): void {
    const limit = this.profile.drawDistance;
    let visible = 0;
    for (let i = 0; i < this.chunkEntries.length; i++) {
      const entry = this.chunkEntries[i];
      if (!entry) continue;
      const dx = entry.centerX - cameraX;
      const dz = entry.centerZ - cameraZ;
      const reach = limit + entry.radius;
      const show = dx * dx + dz * dz <= reach * reach;
      entry.primary.visible = show;
      if (entry.glow) entry.glow.visible = show;
      if (show) visible += 1;
    }
    this.visibleChunks = visible;
  }

  private countStaticTriangles(): number {
    let total = 0;
    const city = this.city;
    for (let i = 0; i < city.chunks.length; i++) {
      const chunk = city.chunks[i];
      if (!chunk) continue;
      total += chunk.lit.triangleCount + chunk.glow.triangleCount;
    }
    return total + city.ground.triangleCount;
  }

  /** Load Rapier and create the static colliders + capsule once, after first paint. */
  private async loadPhysics(): Promise<void> {
    try {
      const physicsModule = await import('./physics');
      await physicsModule.initPhysics();
      if (this.disposed) return;
      const collisionModule = await import('./collision');
      if (this.disposed) return;

      const physics = new physicsModule.PhysicsWorld();
      const capsule = new collisionModule.CapsuleBody(physics);
      collisionModule.buildStaticColliders(physics, this.city.colliders);

      if (this.disposed) {
        capsule.dispose();
        physics.dispose();
        return;
      }
      this.physics = physics;
      this.capsule = capsule;
      this.velocityY = 0;
      this.prevX = this.currX = capsule.x;
      this.prevY = this.currY = capsule.y;
      this.prevZ = this.currZ = capsule.z;

      const probe = new collisionModule.CameraCollisionProbe(physics, capsule.collider);
      this.cameraProbe = probe;
      if (this.createPlayer) {
        try {
          const adapter = this.createPlayer({
            canvas: this.canvas,
            scene: this.scene,
            camera: this.camera,
            physics,
            capsule,
            cast: probe.cast,
          });
          if (adapter && !this.disposed) {
            this.adapter = adapter;
            this.capsuleMesh.visible = false;
          }
        } catch (error: unknown) {
          this.physicsError = error;
          console.error('Failed to initialise the player rig; using the preview camera.', error);
        }
      }
    } catch (error: unknown) {
      this.physicsError = error;
      console.error('Failed to initialise physics; the capsule stays at spawn.', error);
    }
  }
}
