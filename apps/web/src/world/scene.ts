import {
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { config, qualityProfiles, type QualityProfile, type QualityTier } from '@core/config';
import { bus, type EventBus, type PerformanceMode } from '@core/events';
import { activeProfile } from '@core/quality';
import type { GraphicsSettings, QualityTierSetting } from '@core/store';
import { AdaptiveResolution } from './adaptiveResolution';
import {
  CHUNK_BOUNDING_RADIUS,
  createCity,
  type BuiltCity,
  type CityChunk,
} from './city';
import {
  buildContractParkParts,
  buildFountainBurstGeometry,
  buildTowerOfflineOverlayGeometry,
  buildTowerPulseHaloGeometry,
} from './buildings';
import type { CameraCast, CapsuleBody } from './collision';
import { DistrictWorldState } from './districts/state';
import {
  createContractInteractable,
  createDistrictInteractables,
  DistrictInteractionRuntime,
  InteractableRegistry,
  type WorldInteractionPrompt,
} from './interactables';
import { CITY_LAYOUT, type CityLayout } from './layout';
import type { PhysicsWorld } from './physics';
import { createCapsuleGeometry } from './procedural/primitives';
import { FrameStatsProbe, WorldRenderer } from './renderer';
import { Creatures } from './creatures';
import {
  buildTerrainMaterial,
  getEnvMap,
  makeTextureLoader,
} from './materials';
import { buildScatter, type ScatterSpots } from './scatter';
import { Sky } from './sky';
import { Structures } from './structures';
import {
  buildTerrainColliderData,
  buildTerrainGeometry,
} from './terrain';
import { Vegetation, type WindUniform } from './vegetation';
import { Water } from './water';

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
  /** Freeze player/camera input while a panel or non-game screen is open. */
  setInputLocked?(locked: boolean): void;
  /** Place the player instantly (debug/test seam). */
  teleport?(x: number, y: number, z: number): void;
  readonly focusX: number;
  readonly focusY: number;
  readonly focusZ: number;
  /** Camera orbit yaw in radians clockwise from north. */
  readonly cameraHeading?: number;
  /** Current player travel mode. */
  readonly playerMode?: 'onFoot' | 'riding' | 'flying';
}

/** Creates the player rig; returns null to keep the placeholder preview. */
export type PlayerFactory = (host: PlayerHost) => PlayerAdapter | null;

export interface WorldOptions {
  readonly canvas: HTMLCanvasElement;
  readonly tier?: QualityTier;
  readonly createPlayer?: PlayerFactory;
  /** Event bus override for tests; defaults to the process-wide bus. */
  readonly bus?: EventBus;
  /** Initial interaction prompt listener; can be replaced with `setPromptListener`. */
  readonly onPromptChange?: (prompt: WorldInteractionPrompt | null) => void;
}

/** Listener notified when the focused interactable changes. */
export type PromptListener = (prompt: WorldInteractionPrompt | null) => void;

/** One frustum- and distance-cullable chunk mesh pair. */
interface ChunkEntry {
  readonly primary: Mesh;
  readonly lit: Mesh | null;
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
  /** Triangles submitted by the last render, including the shadow-map pass. */
  readonly triangles: number;
  /** Unique scene-geometry triangles (instances included, shadow pass excluded). */
  readonly sceneTriangles: number;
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
  readonly contractCount: number;
  readonly interactionId: string | null;
  readonly worldOffline: boolean;
  readonly performanceMode: PerformanceMode;
  readonly particleBudget: number;
  readonly shadowsActive: boolean;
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
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WorldRenderer;
  readonly sky: Sky;
  readonly water: Water;

  private readonly litMaterial: MeshLambertMaterial;
  private readonly glowMaterial: MeshBasicMaterial;
  private readonly capsuleMesh: Mesh;
  private readonly chunkEntries: ChunkEntry[] = [];
  private readonly adaptive: AdaptiveResolution;
  private readonly probe = new FrameStatsProbe();
  private readonly geometries: BufferGeometry[] = [];
  private readonly extraGeometries: BufferGeometry[] = [];
  private readonly extraMaterials: Material[] = [];
  private readonly extraTextures: Texture[] = [];
  private tierValue: QualityTier;
  private profileValue: QualityProfile;
  private performanceModeValue: PerformanceMode = 'auto';
  private readonly terrainMesh: Mesh;
  private readonly terrainFallbackMaterial: MeshLambertMaterial;
  private terrainMaterial: Material | null = null;
  private readonly terrainTriangles: number;
  private readonly scatter: ScatterSpots;
  private readonly structures: Structures;
  private vegetation: Vegetation | null = null;
  private creatures: Creatures | null = null;
  private readonly wind: WindUniform = { value: 0 };
  private windTime = 0;
  private readonly focusScratch = new Vector3();

  private readonly bus: EventBus;
  private readonly layout: CityLayout = CITY_LAYOUT;
  private readonly state: DistrictWorldState;
  private readonly interactionRuntime: DistrictInteractionRuntime;
  private readonly forwardScratch = new Vector3();
  private promptListener: PromptListener | null;

  private readonly fountainBurstMesh: Mesh;
  private readonly towerHaloMesh: Mesh;
  private readonly towerOfflineMesh: Mesh;
  private contractLitMesh: Mesh | null = null;
  private contractGlowMesh: Mesh | null = null;
  private contractLitGeometry: BufferGeometry | null = null;
  private contractGlowGeometry: BufferGeometry | null = null;
  private lastPlayerX: number;
  private lastPlayerZ: number;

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
  private inputLocked = false;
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
    this.tierValue = options.tier ?? 'medium';
    this.profileValue = qualityProfiles[this.tierValue];
    this.bus = options.bus ?? bus;
    this.promptListener = options.onPromptChange ?? null;
    this.prevX = this.currX = this.spawnX;
    this.prevY = this.currY = this.spawnY;
    this.prevZ = this.currZ = this.spawnZ;
    this.lastPlayerX = this.spawnX;
    this.lastPlayerZ = this.spawnZ;

    this.camera = new PerspectiveCamera(
      config.render.fovDeg,
      1,
      config.render.nearPlane,
      config.render.farPlane,
    );
    this.renderer = new WorldRenderer({
      canvas: options.canvas,
      tier: this.tierValue,
      onResize: (_width, _height, aspect) => {
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
      },
    });
    this.camera.aspect =
      this.renderer.height > 0 ? this.renderer.width / this.renderer.height : 1;
    this.camera.updateProjectionMatrix();

    this.scene = new Scene();

    this.litMaterial = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.glowMaterial = new MeshBasicMaterial({ vertexColors: true });

    this.sky = new Sky(this.scene, this.tierValue);
    this.water = new Water(this.scene);

    this.city = createCity();
    this.addChunks(this.city.chunks);

    const terrainSegments =
      this.tierValue === 'low'
        ? config.landscape.terrainSegmentsLow
        : config.landscape.terrainSegments;
    const terrainGeometry = buildTerrainGeometry(terrainSegments);
    this.extraGeometries.push(terrainGeometry);
    this.terrainTriangles = terrainSegments * terrainSegments * 2;
    this.terrainFallbackMaterial = new MeshLambertMaterial({ vertexColors: true });
    const terrainMesh = new Mesh(terrainGeometry, this.terrainFallbackMaterial);
    terrainMesh.name = 'terrain';
    terrainMesh.castShadow = false;
    terrainMesh.receiveShadow = this.profileValue.shadowsEnabled;
    terrainMesh.frustumCulled = false;
    this.terrainMesh = terrainMesh;
    this.scene.add(terrainMesh);

    this.scatter = buildScatter({
      cityColliders: this.city.colliders,
      high: this.tierValue !== 'low',
    });
    this.structures = new Structures({
      scene: this.scene,
      wind: this.wind,
      particleBudget: this.profileValue.particleBudget,
    });
    this.capsuleMesh = this.addCapsule();

    const registry = new InteractableRegistry(createDistrictInteractables(this.layout));
    this.interactionRuntime = new DistrictInteractionRuntime(registry, {
      bus: this.bus,
      isOffline: () => this.state.ledger.isOffline,
      onPromptChange: (prompt) => this.emitPrompt(prompt),
    });
    this.state = new DistrictWorldState({
      bus: this.bus,
      plots: this.layout.contractPlots,
      onContractDeployed: (entry) => {
        const plot = this.layout.contractPlots[entry.plotIndex];
        if (plot) {
          this.interactionRuntime.addInteractable(
            createContractInteractable(entry.contractId, plot),
          );
        }
        this.rebuildContractPark();
      },
    });

    this.fountainBurstMesh = this.addFountainBurst();
    this.towerHaloMesh = this.addTowerHalo();
    this.towerOfflineMesh = this.addTowerOfflineOverlay();

    this.adaptive = new AdaptiveResolution();
    this.updateCamera(0);
    void this.loadScenery();
  }

  /** Resolved quality tier currently applied to the scene. */
  get tier(): QualityTier {
    return this.tierValue;
  }

  /** Active quality profile including live shadow and pixel-ratio overrides. */
  get profile(): QualityProfile {
    return this.profileValue;
  }

  /** Active performance mode from Settings (auto / 60 / 30). */
  get performanceMode(): PerformanceMode {
    return this.performanceModeValue;
  }

  /**
   * Apply persisted graphics settings live: quality tier (renderer, sky shadow
   * map, draw distance, particle budget, shadow flags), pixel-ratio override and
   * the shadow toggle. MSAA is fixed by the WebGL context at startup.
   */
  applyGraphics(settings: GraphicsSettings): void {
    if (this.disposed) return;
    const tier = resolveQualityTier(settings.quality);
    const profile = activeProfile(tier, settings);
    const changedTier = tier !== this.tierValue;
    this.tierValue = tier;
    this.profileValue = profile;
    this.renderer.setTier(tier);
    this.renderer.setShadowsEnabled(settings.shadows);
    this.renderer.setPixelRatioOverride(settings.pixelRatio);
    this.sky.setTier(tier, profile.shadowsEnabled);
    this.sky.setShadowsEnabled(profile.shadowsEnabled);
    const shadows = profile.shadowsEnabled;
    for (let i = 0; i < this.chunkEntries.length; i += 1) {
      const entry = this.chunkEntries[i];
      if (!entry) continue;
      if (entry.lit) {
        entry.lit.castShadow = shadows;
        entry.lit.receiveShadow = shadows;
      }
    }
    this.terrainMesh.receiveShadow = shadows;
    if (this.contractLitMesh) {
      this.contractLitMesh.castShadow = shadows;
      this.contractLitMesh.receiveShadow = shadows;
    }
    this.capsuleMesh.castShadow = shadows;
    this.structures.setParticleBudget(profile.particleBudget);
    if (changedTier) {
      this.bus.emit({ type: 'quality-changed', tier });
    }
  }

  /**
   * Apply the Settings performance mode:
   * - `auto`: adaptive DPR + 30 FPS fallback after 3 s at the floor
   * - `60`: adaptive DPR but fallback lock disabled
   * - `30`: immediate 30 FPS cadence lock (battery saver)
   */
  setPerformanceMode(mode: PerformanceMode): void {
    if (this.disposed || this.performanceModeValue === mode) return;
    this.performanceModeValue = mode;
    if (mode === '30') {
      this.adaptive.setLockEnabled(true);
      this.adaptive.forceLock();
      this.renderer.setAdaptiveScale(this.adaptive.scale);
      this.fallbackEmitted = true;
      this.bus.emit({ type: 'performance-mode', mode: '30', reason: 'settings-30' });
    } else if (mode === '60') {
      this.adaptive.setLockEnabled(false);
      this.adaptive.unlock();
      this.adaptive.setScale(1);
      this.renderer.setAdaptiveScale(this.adaptive.scale);
      this.fallbackEmitted = false;
      this.bus.emit({ type: 'performance-mode', mode: '60', reason: 'settings-60' });
    } else {
      this.adaptive.setLockEnabled(true);
      this.adaptive.unlock();
      this.adaptive.setScale(1);
      this.renderer.setAdaptiveScale(this.adaptive.scale);
      this.fallbackEmitted = false;
      this.bus.emit({ type: 'performance-mode', mode: 'auto', reason: 'settings-auto' });
    }
  }

  /** Focused interactable prompt, or null when nothing is in reach. */
  get interactionPrompt(): WorldInteractionPrompt | null {
    return this.interactionRuntime.currentPrompt;
  }

  /** Interpolated player X from the most recent rendered frame (for HUD/minimap). */
  get playerX(): number {
    return this.lastPlayerX;
  }

  /** Interpolated player Z from the most recent rendered frame (for HUD/minimap). */
  get playerZ(): number {
    return this.lastPlayerZ;
  }

  /** Camera orbit yaw in radians for the HUD compass. */
  get playerCameraHeading(): number {
    return this.adapter?.cameraHeading ?? 0;
  }

  /** Current player travel mode for the HUD status display. */
  get playerMode(): 'onFoot' | 'riding' | 'flying' {
    return this.adapter?.playerMode ?? 'onFoot';
  }

  /** True while the world is showing the offline state (grey tower). */
  get worldOffline(): boolean {
    return this.state.ledger.isOffline;
  }

  /** Event-derived world state (signs, tower, contracts, bursts). Read-only use. */
  get worldState(): DistrictWorldState {
    return this.state;
  }

  /** Replace the prompt listener and immediately sync it with the current prompt. */
  setPromptListener(listener: PromptListener | null): void {
    this.promptListener = listener;
    if (listener) listener(this.interactionRuntime.currentPrompt);
  }

  /** Freeze player/camera input and ignore interactions while a panel is open. */
  setInputLocked(locked: boolean): void {
    this.inputLocked = locked;
    this.adapter?.setInputLocked?.(locked);
  }

  /** Trigger the focused interactable (emits `interact` or an offline notice). */
  triggerInteraction(): void {
    if (this.inputLocked) return;
    this.interactionRuntime.trigger();
  }

  /** Toggle the offline world presentation and disable blockchain actions. */
  setWorldOffline(offline: boolean): void {
    this.state.setOffline(offline);
    this.updateDistrictVisuals();
  }

  /**
   * Move the player onto an interactable and focus its prompt immediately.
   * Debug/test seam for deterministic E2E runs; not used by gameplay code.
   */
  debugTeleportToInteractable(id: string): boolean {
    if (this.disposed) return false;
    const item = this.interactionRuntime.registry.get(id);
    if (!item) return false;
    // Stand just south of the target so the default north-facing camera looks
    // straight at it, staying inside the interaction radius and outside most
    // landmark colliders.
    const standOff = Math.min(1.5, item.radius * 0.6);
    const x = item.position.x;
    const y = config.world.spawnY;
    const z = item.position.z + standOff;
    if (this.adapter?.teleport) {
      this.adapter.teleport(x, y, z);
    } else {
      this.capsule?.teleport(x, y, z);
      this.prevX = this.currX = x;
      this.prevY = this.currY = y;
      this.prevZ = this.currZ = z;
      this.velocityY = 0;
    }
    this.lastPlayerX = x;
    this.lastPlayerZ = z;
    this.interactionRuntime.scanNow(x, z, 0, -1);
    return true;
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
    const dt =
      stepSeconds > 0 ? Math.min(stepSeconds, config.budgets.maxDeltaSeconds) : 0;
    this.state.tick(dt);
    const adapter = this.adapter;
    if (adapter) {
      adapter.fixedUpdate(dt);
      return;
    }
    const capsule = this.capsule;
    const physics = this.physics;
    if (!capsule || !physics) return;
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
        this.bus.emit({ type: 'performance-mode', mode: '30', reason: FALLBACK_REASON });
      }
    }

    // 30 FPS fallback cadence: keep simulating at 60 Hz, draw every Nth frame.
    const divisor = this.adaptive.cadenceDivisor;
    this.cadenceCounter += 1;
    if (divisor > 1 && this.cadenceCounter % divisor !== 0) return;

    const frameDt =
      Number.isFinite(frameSeconds) && frameSeconds > 0
        ? Math.min(frameSeconds, config.budgets.maxDeltaSeconds)
        : 0;
    const adapter = this.adapter;
    let focusX: number;
    let focusY: number;
    let focusZ: number;
    if (adapter) {
      adapter.render(alpha);
      this.lastPlayerX = adapter.focusX;
      this.lastPlayerZ = adapter.focusZ;
      focusX = adapter.focusX;
      focusY = adapter.focusY;
      focusZ = adapter.focusZ;
      this.focusScratch.set(focusX, focusY, focusZ);
    } else {
      this.updateCamera(alpha);
      focusX = this.lastPlayerX;
      focusY = this.capsuleMesh.position.y;
      focusZ = this.lastPlayerZ;
      this.focusScratch.set(focusX, focusY, focusZ);
    }
    this.windTime += frameDt;
    this.wind.value = this.windTime;
    this.sky.update(frameDt, this.focusScratch);
    this.water.update(frameDt, this.sky, this.camera);
    this.vegetation?.update(focusX, focusZ);
    this.structures.update(frameDt, this.camera.position, this.focusScratch, this.sky.night);
    this.creatures?.update(frameDt);
    this.updateDistrictVisuals();
    this.camera.getWorldDirection(this.forwardScratch);
    const scanDt =
      Number.isFinite(frameSeconds) && frameSeconds > 0
        ? Math.min(frameSeconds, config.budgets.maxDeltaSeconds)
        : 0;
    this.interactionRuntime.update(
      scanDt,
      this.lastPlayerX,
      this.lastPlayerZ,
      this.forwardScratch.x,
      this.forwardScratch.z,
    );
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
      sceneTriangles: this.countSceneTriangles(),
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
      treeCount: this.scatter.trees.length + this.scatter.pines.length,
      colliderCount: this.city.colliders.length + 1,
      staticTriangles: this.countStaticTriangles(),
      lightCount: 2,
      physicsReady: this.physicsReady,
      contractCount: this.state.contracts.length,
      interactionId: this.interactionRuntime.current?.id ?? null,
      worldOffline: this.state.ledger.isOffline,
      performanceMode: this.performanceModeValue,
      particleBudget: this.profileValue.particleBudget,
      shadowsActive: this.renderer.shadowsActive,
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
    this.state.dispose();
    this.contractLitGeometry?.dispose();
    this.contractGlowGeometry?.dispose();
    this.contractLitGeometry = null;
    this.contractGlowGeometry = null;
    this.contractLitMesh = null;
    this.contractGlowMesh = null;
    this.promptListener = null;
    this.capsule?.dispose();
    this.physics?.dispose();
    this.capsule = null;
    this.physics = null;
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;
    this.vegetation?.dispose();
    this.vegetation = null;
    this.creatures?.dispose();
    this.creatures = null;
    this.structures.dispose();
    this.water.dispose();
    this.sky.dispose();
    this.terrainMesh.removeFromParent();
    this.terrainFallbackMaterial.dispose();
    this.terrainMaterial?.dispose();
    this.terrainMaterial = null;
    for (const geo of this.extraGeometries) geo.dispose();
    for (const mat of this.extraMaterials) mat.dispose();
    for (const tex of this.extraTextures) tex.dispose();
    this.extraGeometries.length = 0;
    this.extraMaterials.length = 0;
    this.extraTextures.length = 0;
    this.litMaterial.dispose();
    this.glowMaterial.dispose();
    this.renderer.dispose();
    this.scene.clear();
  }


  private addChunks(chunks: readonly CityChunk[]): void {
    const shadows = this.profileValue.shadowsEnabled;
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
        lit: litMesh,
        glow: litMesh ? glowMesh : null,
        centerX: chunk.centerX,
        centerZ: chunk.centerZ,
        radius: CHUNK_BOUNDING_RADIUS,
      });
    }
  }


  private addCapsule(): Mesh {
    const geometry = createCapsuleGeometry();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.litMaterial);
    mesh.name = 'player-capsule';
    mesh.position.set(this.spawnX, this.spawnY, this.spawnZ);
    mesh.castShadow = this.profileValue.shadowsEnabled;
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
    this.lastPlayerX = ix;
    this.lastPlayerZ = iz;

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
  }

  private emitPrompt(prompt: WorldInteractionPrompt | null): void {
    const listener = this.promptListener;
    if (listener) listener(prompt);
  }

  private addFountainBurst(): Mesh {
    const geometry = buildFountainBurstGeometry();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.glowMaterial);
    mesh.name = 'fountain-burst';
    mesh.position.set(this.layout.fountain.x, 0, this.layout.fountain.z);
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    return mesh;
  }

  private addTowerHalo(): Mesh {
    const geometry = buildTowerPulseHaloGeometry();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.glowMaterial);
    mesh.name = 'tower-pulse-halo';
    mesh.position.set(
      this.layout.ledger.x,
      config.districtWorld.towerPulseHaloOffsetY,
      this.layout.ledger.z,
    );
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    return mesh;
  }

  private addTowerOfflineOverlay(): Mesh {
    const geometry = buildTowerOfflineOverlayGeometry();
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, this.litMaterial);
    mesh.name = 'tower-offline-overlay';
    mesh.position.set(this.layout.ledger.x, 0, this.layout.ledger.z);
    mesh.scale.setScalar(config.districtWorld.offlineTowerOverlayScale);
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    return mesh;
  }

  private rebuildContractPark(): void {
    if (this.contractLitMesh) {
      this.scene.remove(this.contractLitMesh);
      this.contractLitMesh = null;
    }
    if (this.contractGlowMesh) {
      this.scene.remove(this.contractGlowMesh);
      this.contractGlowMesh = null;
    }
    this.contractLitGeometry?.dispose();
    this.contractGlowGeometry?.dispose();
    this.contractLitGeometry = null;
    this.contractGlowGeometry = null;
    if (this.state.contracts.length === 0) return;

    const parts = buildContractParkParts(this.state.contracts, this.layout.contractPlots);
    if (!parts.lit.isEmpty) {
      const geometry = parts.lit.build();
      this.contractLitGeometry = geometry;
      const mesh = new Mesh(geometry, this.litMaterial);
      mesh.name = 'contract-park-lit';
      mesh.castShadow = this.profileValue.shadowsEnabled;
      mesh.receiveShadow = this.profileValue.shadowsEnabled;
      this.contractLitMesh = mesh;
      this.scene.add(mesh);
    }
    if (!parts.glow.isEmpty) {
      const geometry = parts.glow.build();
      this.contractGlowGeometry = geometry;
      const mesh = new Mesh(geometry, this.glowMaterial);
      mesh.name = 'contract-park-glow';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.contractGlowMesh = mesh;
      this.scene.add(mesh);
    }
  }

  /** Derive fountain burst, tower pulse halo and offline grey from world state. */
  private updateDistrictVisuals(): void {
    const state = this.state;
    const d = config.districtWorld;

    const burst = this.fountainBurstMesh;
    if (state.fountainBurstActive) {
      const progress = state.fountainBurstProgress;
      burst.visible = true;
      burst.scale.setScalar(
        d.fountainBurstStartScale +
          (d.fountainBurstEndScale - d.fountainBurstStartScale) * progress,
      );
      burst.rotation.y = progress * d.fountainBurstRotationRadians;
    } else if (burst.visible) {
      burst.visible = false;
    }

    const ledger = state.ledger;
    const offline = ledger.isOffline;
    if (this.towerOfflineMesh.visible !== offline) {
      this.towerOfflineMesh.visible = offline;
    }
    const halo = this.towerHaloMesh;
    const haloVisible = !offline && ledger.pulseActive;
    if (halo.visible !== haloVisible) halo.visible = haloVisible;
    if (haloVisible) halo.scale.setScalar(ledger.pulseScale);
  }

  private cullChunks(cameraX: number, cameraZ: number): void {
    const limit = this.profileValue.drawDistance;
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

  /** Budget metric: visible scene geometry with instancing, excluding shadow-map duplicates. */
  private countSceneTriangles(): number {
    let total = 0;
    this.scene.traverse((object) => {
      const mesh = object as Mesh & { readonly isInstancedMesh?: boolean; readonly count?: number };
      if (mesh.isMesh !== true || mesh.visible !== true) return;
      const geometry = mesh.geometry;
      const position = geometry.getAttribute('position');
      if (!position) return;
      const index = geometry.getIndex();
      const triangles = (index ? index.count : position.count) / 3;
      const instances = mesh.isInstancedMesh === true ? mesh.count ?? 1 : 1;
      total += triangles * instances;
    });
    return Math.round(total);
  }

  private countStaticTriangles(): number {
    let total = 0;
    const city = this.city;
    for (let i = 0; i < city.chunks.length; i++) {
      const chunk = city.chunks[i];
      if (!chunk) continue;
      total += chunk.lit.triangleCount + chunk.glow.triangleCount;
    }
    return total + this.terrainTriangles;
  }

  /** Load PBR textures, instanced vegetation and creatures asynchronously. */
  private async loadScenery(): Promise<void> {
    const renderer = this.renderer.renderer;
    try {
      const envMap = getEnvMap(renderer);
      const tex = makeTextureLoader(renderer);
      void tex('waternormals.jpg')
        .then((normal) => {
          if (this.disposed) {
            normal.dispose();
            return;
          }
          this.extraTextures.push(normal);
          this.water.setNormalTexture(normal);
        })
        .catch((error: unknown) => {
          console.warn('Failed to load water normal texture', error);
        });
      const material = await buildTerrainMaterial(tex, envMap);
      if (this.disposed) {
        material.dispose();
        this.trackMaterialTextures(material);
        return;
      }
      this.terrainMaterial = material;
      this.terrainMesh.material = material;
      this.terrainFallbackMaterial.dispose();
      this.trackMaterialTextures(material);
    } catch (error: unknown) {
      console.warn('Failed to load terrain PBR materials', error);
    }
    if (this.disposed) return;
    try {
      const vegetation = await Vegetation.create(this.scene, {
        scatter: this.scatter,
        high: this.tierValue !== 'low',
        shadows: this.profileValue.shadowsEnabled,
        wind: this.wind,
      });
      if (this.disposed) {
        vegetation.dispose();
        return;
      }
      this.vegetation = vegetation;
    } catch (error: unknown) {
      console.warn('Failed to build vegetation', error);
    }
    if (this.disposed) return;
    try {
      const creatures = await Creatures.create({
        scene: this.scene,
        high: this.tierValue !== 'low',
      });
      if (this.disposed) {
        creatures.dispose();
        return;
      }
      this.creatures = creatures;
    } catch (error: unknown) {
      console.warn('Failed to create creatures', error);
    }
  }

  private trackMaterialTextures(material: Material): void {
    const list = material.userData['textures'];
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (item instanceof Object && 'dispose' in item) {
        const texture = item as Texture;
        if (!this.extraTextures.includes(texture)) this.extraTextures.push(texture);
      }
    }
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
      const terrain = buildTerrainColliderData();
      physics.addTerrainMesh(terrain.vertices, terrain.indices);
      for (let i = 0; i < this.city.colliders.length; i += 1) {
        const spec = this.city.colliders[i];
        if (spec) physics.addStaticBox(spec);
      }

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
            adapter.setInputLocked?.(this.inputLocked);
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
