/**
 * Single source of truth for every tuning value in the game.
 *
 * Rule: no module may hard-code a movement, camera, render, or network number.
 * If a value needs tuning, it lives here and is exported through `config`.
 *
 * Values marked "PRD" come verbatim from the product spec tables. Values marked
 * "derived" are computed from PRD values. Values marked "policy" are engineering
 * decisions recorded in docs/DECISIONS.md (ADR-0006).
 */

export const DEG2RAD = Math.PI / 180;

/** Fixed simulation step: 60 Hz. PRD rule 1. */
export const FIXED_STEP_SECONDS = 1 / 60;

export interface MovementConfig {
  /** Capsule total height in metres. */
  readonly capsuleHeight: number;
  /** Capsule radius in metres. */
  readonly capsuleRadius: number;
  readonly walkSpeed: number;
  readonly runSpeed: number;
  /** Seconds to reach target speed on the ground. */
  readonly accelTime: number;
  /** Seconds to stop on the ground. */
  readonly stopTime: number;
  /** Fraction of ground acceleration available in the air. */
  readonly airControl: number;
  /** Maximum body yaw rate in rad/s. */
  readonly turnRate: number;
  /** Downward acceleration in m/s². */
  readonly gravity: number;
  /** Gravity multiplier applied while falling. */
  readonly fallGravityMultiplier: number;
  /** Peak jump height in metres. */
  readonly jumpHeight: number;
  /** Upward launch speed in m/s (≈ sqrt(2 * g * jumpHeight)). */
  readonly jumpVelocity: number;
  /** Fraction of upward speed removed when jump is released early. */
  readonly jumpReleaseCut: number;
  /** Grace window after leaving ground in seconds. */
  readonly coyoteTime: number;
  /** Early jump input window in seconds. */
  readonly jumpBuffer: number;
  /** Terminal fall speed in m/s. */
  readonly maxFallSpeed: number;
  /** Maximum step height auto-climbed in metres. */
  readonly stepHeight: number;
  /** Maximum walkable slope in radians. */
  readonly maxSlopeRad: number;
  /** Downward snap distance to keep feet on slopes in metres. */
  readonly groundSnap: number;
  /** Below this world height the player is respawned. */
  readonly killPlaneY: number;
  /** Collision skin width in metres. */
  readonly skinWidth: number;
}

export interface CameraConfig {
  /** Pivot height above the feet in metres. */
  readonly pivotHeight: number;
  readonly distance: number;
  readonly minDistance: number;
  readonly maxDistance: number;
  /** Zoom step per wheel notch in metres. */
  readonly zoomStep: number;
  readonly baseFovDeg: number;
  readonly runFovDeg: number;
  /** Seconds to blend base FOV to run FOV. */
  readonly fovTransition: number;
  readonly minPitchDeg: number;
  readonly maxPitchDeg: number;
  /** Radians of yaw per pixel of mouse movement. */
  readonly sensitivity: number;
  /** Critically damped position smoothing time constant in seconds. */
  readonly positionTau: number;
  /** Collision sphere radius in metres. */
  readonly collisionRadius: number;
  /** How far in front of an obstruction the camera stops, in metres. */
  readonly collisionPullback: number;
  /** Gamepad look speed in rad/s. */
  readonly gamepadLookSpeed: number;
}

export interface InteractionConfig {
  /** Maximum interaction distance in metres. */
  readonly radius: number;
  /** Maximum angle from facing in degrees. */
  readonly facingHalfAngleDeg: number;
  /** Hold duration required for transaction-triggering actions in seconds. */
  readonly holdSeconds: number;
  /** How often (seconds) proximity is re-evaluated. */
  readonly scanInterval: number;
}

export interface RenderConfig {
  readonly farPlane: number;
  readonly nearPlane: number;
  /** Default device pixel ratio multiplier cap. */
  readonly maxPixelRatio: number;
  readonly shadowMapSize: number;
  readonly lowShadowMapSize: number;
  /** Distance from the player at which shadow casting is disabled. */
  readonly shadowDistance: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly skyTop: number;
  readonly skyBottom: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly ambientIntensity: number;
  readonly fovDeg: number;
  readonly maxLights: number;
}

export interface AdaptiveResolutionConfig {
  /** Mean frame time above this starts degradation (ms). */
  readonly slowFrameMs: number;
  /** Mean frame time below this allows recovery (ms). */
  readonly fastFrameMs: number;
  /** Window length in seconds. */
  readonly windowSeconds: number;
  /** Pixel ratio change per adjustment. */
  readonly step: number;
  readonly minPixelRatio: number;
  /** Seconds the frame must stay slow before dropping a step. */
  readonly degradeDelay: number;
  /** Seconds the frame must stay fast before recovering a step. */
  readonly recoverDelay: number;
}

export interface FallbackConfig {
  /** Seconds over budget at the pixel-ratio floor before locking to 30 Hz. */
  readonly triggerDelay: number;
  /** Render cadence divisor applied in 30 FPS mode. */
  readonly frameDivisor: number;
}

export interface NetworkConfig {
  /** Ledger polling interval in seconds. */
  readonly ledgerPollSeconds: number;
  /** Transaction status polling interval in seconds. */
  readonly txPollSeconds: number;
  /** Hard timeout for a submitted transaction in seconds. */
  readonly txTimeoutSeconds: number;
  /** Transaction time bounds in seconds. */
  readonly txTimeBoundsSeconds: number;
  /** Ledger count to extend contract storage TTL by. */
  readonly contractTtlLedgers: number;
  /** Base delay for exponential backoff in milliseconds. */
  readonly backoffBaseMs: number;
  /** Maximum backoff delay in milliseconds. */
  readonly backoffMaxMs: number;
  /** Maximum concurrent in-flight RPC requests. */
  readonly maxConcurrentRequests: number;
  /** Friendbot starting balance in XLM. */
  readonly friendbotAmountXlm: string;
}

export interface MockConfig {
  /** Simulated round-trip latency in milliseconds. */
  readonly latencyMs: number;
  /** Random jitter added to latency in milliseconds. */
  readonly jitterMs: number;
  /** Simulated ledger close interval in seconds. */
  readonly ledgerIntervalSeconds: number;
}

export interface PerformanceBudgets {
  readonly maxTriangles: number;
  readonly maxDrawCalls: number;
  readonly maxMaterials: number;
  /** p95 frame budget at Medium quality in milliseconds. */
  readonly frameBudgetMs: number;
  /** Target frame rate. */
  readonly targetFps: number;
  /** Fallback frame rate for low-end hardware. */
  readonly fallbackFps: number;
  /** Maximum catch-up simulation steps per rendered frame. */
  readonly maxCatchUpSteps: number;
  /** Maximum delta accepted per frame in seconds. */
  readonly maxDeltaSeconds: number;
}

export interface WorldConfig {
  /** City footprint edge length in metres. */
  readonly citySize: number;
  /** Size of one cullable chunk in metres. */
  readonly chunkSize: number;
  /** Spawn point for a new player. */
  readonly spawnX: number;
  readonly spawnY: number;
  readonly spawnZ: number;
  /** Number of districts in Kota Pertama. */
  readonly districtCount: number;
}

export interface UiConfig {
  /** Screen transition duration in milliseconds. */
  readonly transitionMs: number;
  /** Base font size in pixels. */
  readonly baseFontSize: number;
  /** Toast display duration in milliseconds. */
  readonly toastMs: number;
  /** Distance in metres at which contract values are read for display. */
  readonly contractReadRadius: number;
}

export interface Config {
  readonly movement: MovementConfig;
  readonly camera: CameraConfig;
  readonly interaction: InteractionConfig;
  readonly render: RenderConfig;
  readonly adaptive: AdaptiveResolutionConfig;
  readonly fallback: FallbackConfig;
  readonly network: NetworkConfig;
  readonly mock: MockConfig;
  readonly budgets: PerformanceBudgets;
  readonly world: WorldConfig;
  readonly ui: UiConfig;
}

/** Gravity used by the character controller (PRD: 24 m/s²). */
const GRAVITY = 24;

/** Jump height (PRD: 1.1 m). */
const JUMP_HEIGHT = 1.1;

export const config: Config = {
  movement: {
    capsuleHeight: 1.7, // PRD
    capsuleRadius: 0.35, // PRD
    walkSpeed: 4.0, // PRD
    runSpeed: 6.5, // PRD
    accelTime: 0.12, // PRD
    stopTime: 0.10, // PRD
    airControl: 0.35, // PRD
    turnRate: 14, // PRD rad/s
    gravity: GRAVITY, // PRD
    fallGravityMultiplier: 1.4, // PRD
    jumpHeight: JUMP_HEIGHT, // PRD
    jumpVelocity: Math.sqrt(2 * GRAVITY * JUMP_HEIGHT), // derived ≈ 7.27
    jumpReleaseCut: 0.5, // PRD
    coyoteTime: 0.10, // PRD
    jumpBuffer: 0.12, // PRD
    maxFallSpeed: 25, // PRD
    stepHeight: 0.35, // PRD
    maxSlopeRad: 45 * DEG2RAD, // PRD
    groundSnap: 0.3, // PRD
    killPlaneY: -20, // PRD
    skinWidth: 0.01, // derived: 1 cm contact offset
  },
  camera: {
    pivotHeight: 1.5, // PRD
    distance: 5.0, // PRD
    minDistance: 2.5, // PRD
    maxDistance: 8.0, // PRD
    zoomStep: 0.5, // policy
    baseFovDeg: 60, // PRD
    runFovDeg: 66, // PRD
    fovTransition: 0.2, // PRD
    minPitchDeg: -35, // PRD
    maxPitchDeg: 65, // PRD
    sensitivity: 0.0022, // PRD rad/px
    positionTau: 0.12, // PRD
    collisionRadius: 0.25, // PRD
    collisionPullback: 0.2, // PRD
    gamepadLookSpeed: 2.6, // policy rad/s at full stick
  },
  interaction: {
    radius: 2.5, // PRD
    facingHalfAngleDeg: 70, // PRD
    holdSeconds: 0.6, // PRD
    scanInterval: 0.1, // policy: 10 Hz proximity scan
  },
  render: {
    farPlane: 300, // PRD
    nearPlane: 0.1, // policy
    maxPixelRatio: 2, // policy: cap DPR for cost
    shadowMapSize: 2048, // PRD
    lowShadowMapSize: 1024, // PRD
    shadowDistance: 40, // policy: follow player within 40 m
    fogNear: 60, // policy
    fogFar: 300, // PRD far plane
    skyTop: 0x2a3a5c, // policy palette
    skyBottom: 0xe8a87c, // policy palette
    sunColor: 0xffd9a0, // policy palette
    sunIntensity: 2.2, // policy
    hemiSky: 0x9db8e0, // policy palette
    hemiGround: 0x4a4030, // policy palette
    hemiIntensity: 0.55, // policy
    ambientIntensity: 0.25, // policy
    fovDeg: 60, // PRD (matches camera base)
    maxLights: 2, // policy: one sun + one hemisphere
  },
  adaptive: {
    slowFrameMs: 20, // PRD rule 6
    fastFrameMs: 17.0, // policy: below 60 FPS budget
    windowSeconds: 2, // PRD rule 6
    step: 0.25, // PRD rule 6
    minPixelRatio: 0.75, // PRD rule 6
    degradeDelay: 2.0, // PRD rule 6
    recoverDelay: 4.0, // policy: hysteresis
  },
  fallback: {
    triggerDelay: 3.0, // policy (ADR-0006)
    frameDivisor: 2, // policy: 60 Hz sim, 30 Hz presentation
  },
  network: {
    ledgerPollSeconds: 5, // PRD
    txPollSeconds: 1, // PRD
    txTimeoutSeconds: 30, // PRD
    txTimeBoundsSeconds: 60, // PRD
    contractTtlLedgers: 50_000, // policy: keep storage alive ~3 days
    backoffBaseMs: 500, // policy
    backoffMaxMs: 30_000, // policy
    maxConcurrentRequests: 4, // policy
    friendbotAmountXlm: '10000', // policy: standard testnet funding
  },
  mock: {
    latencyMs: 400, // policy
    jitterMs: 150, // policy
    ledgerIntervalSeconds: 5, // PRD
  },
  budgets: {
    maxTriangles: 150_000, // PRD
    maxDrawCalls: 150, // PRD
    maxMaterials: 8, // PRD
    frameBudgetMs: 16.6, // PRD
    targetFps: 60, // PRD
    fallbackFps: 30, // policy (ADR-0006)
    maxCatchUpSteps: 5, // PRD rule 1
    maxDeltaSeconds: 0.1, // PRD rule 2
  },
  world: {
    citySize: 300, // policy
    chunkSize: 50, // policy
    spawnX: 0, // policy
    spawnY: 1.0, // policy
    spawnZ: 0, // policy
    districtCount: 6, // PRD
  },
  ui: {
    transitionMs: 180, // PRD (150–200 ms)
    baseFontSize: 16, // PRD (≥ 16 px)
    toastMs: 4000, // policy
    contractReadRadius: 30, // PRD (≤ 30 m)
  },
} as const;

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityProfile {
  readonly pixelRatio: number;
  readonly shadowMapSize: number;
  readonly shadowsEnabled: boolean;
  readonly drawDistance: number;
  readonly particleBudget: number;
  readonly msaa: boolean;
}

export const qualityProfiles: Readonly<Record<QualityTier, QualityProfile>> = {
  low: {
    pixelRatio: 0.75,
    shadowMapSize: config.render.lowShadowMapSize,
    shadowsEnabled: false,
    drawDistance: 180,
    particleBudget: 24,
    msaa: false,
  },
  medium: {
    pixelRatio: 1,
    shadowMapSize: config.render.shadowMapSize,
    shadowsEnabled: true,
    drawDistance: 240,
    particleBudget: 60,
    msaa: true,
  },
  high: {
    pixelRatio: 1.5,
    shadowMapSize: config.render.shadowMapSize,
    shadowsEnabled: true,
    drawDistance: config.render.farPlane,
    particleBudget: 120,
    msaa: true,
  },
} as const;
