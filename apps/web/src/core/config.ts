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
  /** Initial orbit pitch (elevation of the camera above the pivot), degrees. */
  readonly initialPitchDeg: number;
  /** Initial orbit yaw in radians. */
  readonly initialYaw: number;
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
  /** Normalised sun direction pointing from the scene toward the sun. */
  readonly sunDirX: number;
  readonly sunDirY: number;
  readonly sunDirZ: number;
  /** Distance of the directional light from its shadow focus point (m). */
  readonly sunDistance: number;
  /** Shadow map depth bias. */
  readonly shadowBias: number;
  /** Shadow map normal bias (m). */
  readonly shadowNormalBias: number;
  /** Extra shadow orthographic padding beyond the focus distance (m). */
  readonly shadowCameraPadding: number;
  /** Near plane of the sun shadow camera (m). */
  readonly shadowNear: number;
  /** Radius of the sky dome mesh in metres (must stay below the far plane). */
  readonly skyDomeRadius: number;
  readonly skyDomeSegments: number;
  readonly skyDomeRings: number;
  /** Exponent shaping the vertical sky gradient (larger = faster transition). */
  readonly skyGradientPower: number;
  /** Exposure used when tone mapping is enabled. */
  readonly toneMappingExposure: number;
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
  /** Maximum retries for a transient read-only request. */
  readonly maxRetries: number;
  /** Maximum concurrent in-flight RPC requests. */
  readonly maxConcurrentRequests: number;
  /** Friendbot starting balance in XLM. */
  readonly friendbotAmountXlm: string;
  /** Classic Stellar base fee per operation, in stroops. */
  readonly baseFeeStroops: string;
  /** Abort deadline for SDK RPC requests in milliseconds. */
  readonly sdkTimeoutMs: number;
  /** Abort deadline for plain HTTP requests in milliseconds. */
  readonly httpTimeoutMs: number;
  /** Fraction of a backoff delay added or removed as random jitter. */
  readonly backoffJitterRatio: number;
  /** Maximum cached read-only contract simulations per ledger. */
  readonly readCacheMaxEntries: number;
  /** Random salt length in bytes for contract deployment identifiers. */
  readonly deploySaltBytes: number;
  /** Decimal places in one XLM expressed in stroops. */
  readonly xlmStroopDecimals: number;
  /** Ledgers added to the latest ledger when signing Soroban auth entries. */
  readonly authEntryValidLedgers: number;
}

export interface MockConfig {
  /** Simulated round-trip latency in milliseconds. */
  readonly latencyMs: number;
  /** Random jitter added to latency in milliseconds. */
  readonly jitterMs: number;
  /** Simulated ledger close interval in seconds. */
  readonly ledgerIntervalSeconds: number;
}

/**
 * Soroswap DEX integration (MVP offline-capable quote and swap flow).
 * Addresses are the official testnet contracts verified by on-chain calls;
 * tuning values are recorded in ADR-0018.
 */
export interface SoroswapConfig {
  /** Soroswap router contract on Stellar testnet. */
  readonly routerContractId: string;
  /** Soroswap factory contract on Stellar testnet. */
  readonly factoryContractId: string;
  /** Stellar Asset Contract for native XLM on testnet. */
  readonly xlmSacContractId: string;
  /** Stellar Asset Contract for testnet USDC. */
  readonly usdcSacContractId: string;
  /** Decimal places used by the XLM SAC. */
  readonly xlmDecimals: number;
  /** Decimal places used by the testnet USDC SAC. */
  readonly usdcDecimals: number;
  /** Default XLM input offered in the swap action panel. */
  readonly defaultAmountXlm: string;
  /** Smallest XLM amount the swap action accepts. */
  readonly minAmountXlm: string;
  /** Largest XLM amount the swap action panel offers. */
  readonly maxAmountXlm: string;
  /** Deterministic mock output in USDC per 1 XLM. */
  readonly mockUsdcPerXlm: string;
  /** Maximum slippage tolerance in basis points (100 bps = 1%). */
  readonly slippageBps: number;
  /** Seconds added to the current time for the router deadline argument. */
  readonly deadlineSeconds: number;
  /** Router view function returning output amounts along a path. */
  readonly quoteFunction: string;
  /** Router function swapping an exact input amount along a path. */
  readonly swapFunction: string;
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

/** Landmark anchor in the game's world coordinates (reference z - 210). */
export interface LandscapePoint {
  readonly x: number;
  readonly z: number;
}

/** Tuning for the natural landscape, vegetation, weather and ambient life. */
export interface LandscapeConfig {
  /** Edge length of the playable natural world in metres. */
  readonly worldSize: number;
  /** Soft circular boundary used for scatter placement. */
  readonly worldRadius: number;
  /** Reference source offset applied to z coordinates. */
  readonly refZOffset: number;
  /** Global water surface height in world coordinates. */
  readonly waterY: number;
  /** Vertical shift from reference heights to this world. */
  readonly heightOffset: number;
  /** Segments per side of the rendered terrain mesh. */
  readonly terrainSegments: number;
  readonly terrainSegmentsLow: number;
  /** Segments per side of the physics terrain trimesh. */
  readonly terrainPhysicsSegments: number;
  /** Half-extent of the perfectly flat city floor. */
  readonly cityFlattenInner: number;
  /** Half-extent where terrain blends fully into natural height. */
  readonly cityFlattenOuter: number;
  /** Radius around the spawn plaza kept clear of scenery. */
  readonly plazaClearRadius: number;
  /** Extra clearance around city buildings for scattered scenery. */
  readonly cityScatterMargin: number;
  /** Half-width of city roads that scenery leaves free. */
  readonly roadClearHalfWidth: number;
  /** Start time of day (0 midnight, 0.5 noon). */
  readonly skyTimeOfDay: number;
  /** Seconds for one full day/night cycle. */
  readonly dayLengthSeconds: number;
  /** Exponential fog density. */
  readonly fogDensity: number;
  /** Number of drifting cloud clusters. */
  readonly cloudCount: number;
  /** Vertical fog/cloud world constants. */
  readonly cloudAltitudeMin: number;
  readonly cloudAltitudeSpan: number;
  readonly cloudWrapExtent: number;
  /** Landmark positions in world coordinates. */
  readonly lake: { readonly x: number; readonly z: number; readonly r: number };
  readonly peak: LandscapePoint;
  readonly overlook: LandscapePoint;
  readonly forest: { readonly x: number; readonly z: number; readonly r: number };
  readonly grove: LandscapePoint;
  readonly ruins: LandscapePoint;
  readonly door: LandscapePoint;
  readonly colossus: LandscapePoint;
  readonly bridgeX: number;
  readonly waterfall: { readonly x: number; readonly z: number };
  readonly waystone: LandscapePoint;
  readonly shrine: LandscapePoint;
  /** Scatter counts at high and low quality. */
  readonly treeCount: readonly [number, number];
  readonly pineCount: readonly [number, number];
  readonly rockCount: readonly [number, number];
  readonly grassCount: readonly [number, number];
  readonly flowerCount: readonly [number, number];
  readonly reedCount: readonly [number, number];
  /** Ambient creature counts at high and low quality. */
  readonly birdCount: readonly [number, number];
  readonly deerCount: readonly [number, number];
  readonly butterflyCount: readonly [number, number];
  readonly fishCount: readonly [number, number];
  /** Firefly and pollen particle counts. */
  readonly fireflyCount: number;
  readonly pollenCount: number;
  /** Deer home ranges in world coordinates. */
  readonly deerHomes: readonly LandscapePoint[];
  /** Butterfly swarm centres in world coordinates. */
  readonly butterflySpots: readonly LandscapePoint[];
  /** Grass ring parameters for the realistic grass clump layer. */
  readonly grassRingRadiusHigh: number;
  readonly grassRingRadiusLow: number;
  readonly grassRingCell: number;
  readonly grassRingCapHigh: number;
  readonly grassRingCapLow: number;
  readonly grassRingMoveThreshold: number;
  /** Instance scale range for detailed grass clumps in the near ring. */
  readonly grassRingScaleMin: number;
  readonly grassRingScaleMax: number;
  /** Maximum grade handled before a tree spot is rejected. */
  readonly treeMaxSlope: number;
  /** Keeps a shrub or grass clump clear of the plaza and roads. */
  readonly grassClearMargin: number;
  /** Shadow frustum half-extent for the directional sun. */
  readonly shadowExtent: number;
  /** Alpha cut-off for ez-tree leaf cards. */
  readonly treeLeafAlphaTest: number;
  /** Target height range (m) for scattered deciduous trees. */
  readonly deciduousHeightMin: number;
  readonly deciduousHeightMax: number;
  /** Target height range (m) for scattered conifers. */
  readonly pineHeightMin: number;
  readonly pineHeightMax: number;
  /** Sink (m) applied to tree and rock bases so slopes never show gaps. */
  readonly baseSink: number;
  /** Geometry clustering resolution used to lighten CC0 rock meshes. */
  readonly rockSimplifyResolution: number;
  /** Visual scale range of scattered rock instances. */
  readonly rockScaleMin: number;
  readonly rockScaleMax: number;
  /** Grass field tuft size range (m) and blade count per tuft. */
  readonly grassTuftHeightMin: number;
  readonly grassTuftHeightMax: number;
  readonly grassTuftWidth: number;
  readonly grassBladeCount: number;
  /** Reed height range (m). */
  readonly reedHeightMin: number;
  readonly reedHeightMax: number;
  /** Flower height range (m). */
  readonly flowerHeightMin: number;
  readonly flowerHeightMax: number;
  /** Pointer ring visibility distance and foam/mist particle counts. */
  readonly waterfallMistCount: number;
  readonly waterfallDrop: number;
  readonly fishDepth: number;
  /** Day/night ambient critter parameters. */
  readonly birdFlightHeightMin: number;
  readonly birdFlightHeightMax: number;
  readonly birdFlightRadius: number;
  readonly deerRange: number;
  readonly deerMoveSpeed: number;
  readonly birdOrbitSpeedMin: number;
  readonly birdOrbitSpeedMax: number;
  readonly deerMoveTimeMin: number;
  readonly deerMoveTimeMax: number;
  readonly deerIdleTimeMin: number;
  readonly deerIdleTimeMax: number;
  readonly butterflyRadiusMin: number;
  readonly butterflyRadiusMax: number;
  readonly butterflyHeightMin: number;
  readonly butterflyHeightMax: number;
  readonly fishOrbitSpeedMin: number;
  readonly fishOrbitSpeedMax: number;
  readonly fishRadiusMin: number;
  readonly fishRadiusMax: number;
}

export interface PhysicsConfig {
  /** Half thickness of the ground slab collider in metres. */
  readonly groundHalfThickness: number;
  readonly groundFriction: number;
  readonly blockFriction: number;
  readonly propFriction: number;
  /** Minimum free width the character controller may auto-step over (m). */
  readonly stepMinWidth: number;
  /** Slope angle above which the capsule slides instead of walking (rad). */
  readonly slopeSlideMinRad: number;
  /** Contact offset applied to the character controller (m). */
  readonly controllerOffset: number;
}

/**
 * Greybox city layout and procedural prop tuning (WP01). Every value is a policy
 * decision recorded in ADR-0013; the layout is a placeholder for WP07 districts.
 */
export interface GreyboxConfig {
  /** Deterministic seed string mixed into every hash. */
  readonly seed: string;
  /** Distance from a chunk centre to a sub-cell centre (m). */
  readonly cellCentreOffset: number;
  /** Subdivisions per chunk edge used for building candidate cells. */
  readonly buildingSubCellAxis: number;
  /** Candidate placement attempts per desired building. */
  readonly buildingAttemptsPerTarget: number;
  /** Clearance (m) kept between buildings and fixed obstacles. */
  readonly buildingObstacleMargin: number;
  /** Extra clearance (m) kept between buildings and road strips (m). */
  readonly buildingRoadMargin: number;
  /** Grid subdivisions per chunk edge used for tree candidates. */
  readonly treeGridPerChunk: number;
  /** Half-extent (m) reserved around a tree when checking obstacles. */
  readonly treeClearance: number;
  /** Distance (m) from the plaza fence to the corner lamps. */
  readonly plazaLampInset: number;
  /** Maximum random offset of a building from its cell centre (m). */
  readonly buildingJitter: number;
  readonly minBuildingsPerChunk: number;
  readonly maxBuildingsPerChunk: number;
  readonly minBuildingWidth: number;
  readonly maxBuildingWidth: number;
  readonly minBuildingDepth: number;
  readonly maxBuildingDepth: number;
  readonly minBuildingHeight: number;
  readonly maxBuildingHeight: number;
  /** Fraction of height range removed at the city edge (downtown skew). */
  readonly heightCenterBias: number;
  readonly roofOverhang: number;
  readonly roofThickness: number;
  readonly rooftopUnitChance: number;
  /** Rooftop unit X offset as a fraction of building width. */
  readonly rooftopUnitOffsetFx: number;
  /** Rooftop unit Z offset as a fraction of building depth. */
  readonly rooftopUnitOffsetFz: number;
  readonly rooftopUnitWidth: number;
  readonly rooftopUnitHeight: number;
  readonly rooftopUnitDepth: number;
  readonly rooftopAccentChance: number;
  readonly rooftopAccentWidth: number;
  readonly rooftopAccentHeight: number;
  readonly rooftopAccentDepth: number;
  /** Half-size of the building-free square around the spawn plaza (m). */
  readonly plazaClearHalf: number;
  /** Half-size of the building-free square around a district tile (m). */
  readonly districtClearHalf: number;
  readonly districtTileSize: number;
  readonly districtTileThickness: number;
  readonly districtTileBorderWidth: number;
  readonly districtBeaconBaseWidth: number;
  readonly districtBeaconBaseHeight: number;
  readonly districtBeaconWidth: number;
  readonly districtBeaconHeight: number;
  readonly districtBeaconDepth: number;
  readonly districtBeaconCapWidth: number;
  readonly districtBeaconCapHeight: number;
  /** Offset of the four corner district centres from the city centre (m). */
  readonly districtCornerOffset: number;
  /** X/Z offset of the Ledger Tower district centre from spawn (m). */
  readonly ledgerOffsetX: number;
  readonly ledgerOffsetZ: number;
  readonly ledgerTowerBaseWidth: number;
  readonly ledgerTowerBaseDepth: number;
  readonly ledgerTowerBaseHeight: number;
  readonly ledgerTowerMidWidth: number;
  readonly ledgerTowerMidHeight: number;
  readonly ledgerTowerSpireWidth: number;
  readonly ledgerTowerSpireHeight: number;
  readonly ledgerTowerCapWidth: number;
  readonly ledgerTowerCapHeight: number;
  /** Half width of the road strips laid on chunk seams (m). */
  readonly roadHalfWidth: number;
  readonly roadThickness: number;
  readonly treeChance: number;
  readonly treeJitter: number;
  readonly treeMinScale: number;
  readonly treeMaxScale: number;
  /** Per-instance leaf tint range (multiplier applied to the leaf colour). */
  readonly treeTintMin: number;
  readonly treeTintMax: number;
  readonly treeSides: number;
  readonly treeTrunkHeight: number;
  readonly treeTrunkRadiusBottom: number;
  readonly treeTrunkRadiusTop: number;
  readonly treeCanopyTiers: number;
  readonly treeCanopyHeight: number;
  readonly treeCanopyRadius: number;
  readonly treeCanopyTierScale: number;
  readonly treeCanopyTierRise: number;
  readonly treeCanopyTopHeightScale: number;
  readonly lampPoleHeight: number;
  readonly lampPoleWidth: number;
  readonly lampArmLength: number;
  readonly lampArmThickness: number;
  readonly lampHeadSize: number;
  readonly benchWidth: number;
  readonly benchDepth: number;
  readonly benchSeatHeight: number;
  readonly benchSeatThickness: number;
  readonly benchBackHeight: number;
  readonly benchBackThickness: number;
  readonly benchLegWidth: number;
  /** Bench leg inset as a fraction of bench width. */
  readonly benchLegInsetFraction: number;
  /** Bench leg depth as a fraction of bench depth. */
  readonly benchLegDepthFraction: number;
  readonly benchOffset: number;
  /** Fence segment length along one plaza side (m). */
  readonly fenceLength: number;
  readonly fenceHeight: number;
  readonly fencePostWidth: number;
  readonly fencePostCount: number;
  readonly fenceRailThickness: number;
  readonly fenceRailLow: number;
  readonly fenceRailHigh: number;
  /** Half-width of the gap left in the middle of each fenced plaza side (m). */
  readonly fenceOpeningHalf: number;
  /** Placeholder overview camera used until WP02 provides the player camera. */
  readonly previewCameraX: number;
  readonly previewCameraY: number;
  readonly previewCameraZ: number;
  readonly previewTargetX: number;
  readonly previewTargetY: number;
  readonly previewTargetZ: number;
}

export interface StatsConfig {
  /** Rolling frame-time samples retained for p95 queries. */
  readonly frameSamples: number;
}

/** District zone keys (mirrors `DistrictAccentKey` in `world/palette.ts`). */
export type DistrictKey =
  | 'wallet'
  | 'friendbot'
  | 'ledger'
  | 'post'
  | 'workshop'
  | 'observatory'
  | 'soroswap';

/** One greybox district anchor: accent tile, optional beacon, lock flag. */
export interface DistrictAnchorConfig {
  readonly key: DistrictKey;
  readonly x: number;
  readonly z: number;
  /** Draw an accent beacon column on the tile (skipped on the spawn plaza and tower). */
  readonly beacon: boolean;
  /** Locked districts show a beacon but no access yet. */
  readonly locked: boolean;
}

/** Greybox district placement for Kota Pertama (WP01 placeholder for WP07). */
export interface DistrictsConfig {
  readonly anchors: readonly DistrictAnchorConfig[];
}

/** One deterministic starter guide marker placement (chapter 0). */
export interface WorldPointConfig {
  readonly x: number;
  readonly z: number;
}

/**
 * District landmark layout, interaction anchors and world-effect tuning
 * (WP07). Every procedural builder and runtime module reads its dimensions
 * from this group so no tuning value is embedded in world code.
 */
export interface DistrictWorldConfig {
  /** Characters kept at each end of a Stellar address on the wallet sign. */
  readonly shortAddressChars: number;
  /** Wizard warning key emitted when a blockchain action is used offline. */
  readonly offlineNoticeKey: string;
  /** Offset of each district beacon column from its anchor (m). */
  readonly beaconOffsets: Readonly<Record<DistrictKey, WorldPointConfig>>;
  /** Minimum player travel before the world reports a new minimap position (m). */
  readonly minimapPositionStep: number;

  // Friendbot Fountain (spawn plaza).
  readonly fountainOffsetZ: number;
  readonly fountainBasinRadius: number;
  readonly fountainBasinHeight: number;
  readonly fountainBasinSides: number;
  readonly fountainPedestalRadius: number;
  readonly fountainPedestalHeight: number;
  readonly fountainBowlRadius: number;
  readonly fountainBowlHeight: number;
  readonly fountainWaterRadius: number;
  readonly fountainWaterHeight: number;
  readonly fountainJetRadius: number;
  readonly fountainJetHeight: number;
  readonly fountainBurstDuration: number;
  readonly fountainBurstRadius: number;
  readonly fountainBurstDropSize: number;
  readonly fountainBurstJets: number;
  readonly fountainBurstStartScale: number;
  readonly fountainBurstEndScale: number;
  readonly fountainBurstRotationRadians: number;
  readonly fountainInteractOffsetZ: number;

  // Wallet Home.
  readonly walletHouseOffsetX: number;
  readonly walletHouseOffsetZ: number;
  readonly walletHouseWidth: number;
  readonly walletHouseDepth: number;
  readonly walletHouseHeight: number;
  readonly walletHouseRoofHeight: number;
  readonly walletHouseRoofOverhang: number;
  readonly walletSignOffsetX: number;
  readonly walletSignOffsetZ: number;
  readonly walletSignPostHeight: number;
  readonly walletSignBoardWidth: number;
  readonly walletSignBoardHeight: number;
  readonly walletSignBoardDepth: number;
  readonly walletInteractOffsetX: number;
  readonly walletInteractOffsetZ: number;

  // Post Office and Fee Booth.
  readonly postOfficeOffsetX: number;
  readonly postOfficeOffsetZ: number;
  readonly postOfficeWidth: number;
  readonly postOfficeDepth: number;
  readonly postOfficeHeight: number;
  readonly postOfficeRoofHeight: number;
  readonly postOfficeRoofOverhang: number;
  readonly postCounterOffsetX: number;
  readonly postCounterOffsetZ: number;
  readonly postCounterWidth: number;
  readonly postCounterHeight: number;
  readonly postCounterDepth: number;
  readonly feeBoothOffsetX: number;
  readonly feeBoothOffsetZ: number;
  readonly feeBoothWidth: number;
  readonly feeBoothDepth: number;
  readonly feeBoothHeight: number;
  readonly feeBoothRoofHeight: number;
  readonly feeBoothRoofOverhang: number;
  readonly feeBoothSignWidth: number;
  readonly feeBoothSignHeight: number;
  readonly feeBoothSignDepth: number;
  readonly postInteractOffsetX: number;
  readonly postInteractOffsetZ: number;
  readonly feeBoothInteractOffsetX: number;
  readonly feeBoothInteractOffsetZ: number;

  // Contract Workshop and Contract Park.
  readonly workshopOffsetX: number;
  readonly workshopOffsetZ: number;
  readonly workshopWidth: number;
  readonly workshopDepth: number;
  readonly workshopHeight: number;
  readonly workshopRoofHeight: number;
  readonly workshopRoofOverhang: number;
  readonly workshopShelfWidth: number;
  readonly workshopShelfHeight: number;
  readonly workshopShelfDepth: number;
  readonly workshopShelfOffsetY: number;
  readonly workshopInteractOffsetX: number;
  readonly workshopInteractOffsetZ: number;
  readonly parkColumns: number;
  readonly parkRows: number;
  readonly parkPlotSize: number;
  readonly parkPlotThickness: number;
  readonly parkOriginOffsetX: number;
  readonly parkOriginOffsetZ: number;
  readonly parkSpacingX: number;
  readonly parkSpacingZ: number;

  // Observatory.
  readonly observatoryOffsetX: number;
  readonly observatoryOffsetZ: number;
  readonly observatoryWidth: number;
  readonly observatoryDepth: number;
  readonly observatoryHeight: number;
  readonly observatoryRoofHeight: number;
  readonly observatoryRoofOverhang: number;
  readonly observatoryDomeRadius: number;
  readonly observatoryDomeHeight: number;
  readonly observatoryDomeSides: number;
  readonly observatoryTelescopeLength: number;
  readonly observatoryTelescopeWidth: number;
  readonly observatoryInteractOffsetX: number;
  readonly observatoryInteractOffsetZ: number;

  // Soroswap market gate and board.
  readonly soroswapPillarWidth: number;
  readonly soroswapPillarHeight: number;
  readonly soroswapPillarDepth: number;
  readonly soroswapPillarOffsetX: number;
  readonly soroswapGateBeamWidth: number;
  readonly soroswapGateBeamHeight: number;
  readonly soroswapGateBeamDepth: number;
  readonly soroswapGateBarCount: number;
  readonly soroswapGateBarWidth: number;
  readonly soroswapGateBarHeight: number;
  readonly soroswapGateBarDepth: number;
  readonly soroswapBoardWidth: number;
  readonly soroswapBoardHeight: number;
  readonly soroswapBoardDepth: number;
  readonly soroswapBoardOffsetX: number;
  readonly soroswapBoardOffsetZ: number;
  readonly soroswapBoardPostHeight: number;
  readonly soroswapInteractOffsetX: number;
  readonly soroswapInteractOffsetZ: number;

  // Ledger Tower interaction, sign and pulse.
  readonly ledgerInteractOffsetZ: number;
  readonly ledgerSignHeight: number;
  readonly ledgerSignOffsetZ: number;
  readonly ledgerSignWidth: number;
  readonly ledgerSignBoardHeight: number;
  readonly ledgerSignBoardDepth: number;
  readonly towerPulseDuration: number;
  readonly towerPulseScale: number;
  readonly towerPulseHaloWidth: number;
  readonly towerPulseHaloHeight: number;
  readonly towerPulseHaloDepth: number;
  readonly towerPulseHaloOffsetY: number;
  readonly offlineTowerOverlayScale: number;

  // Starter guide markers.
  readonly markerPositions: readonly WorldPointConfig[];
  readonly markerPostHeight: number;
  readonly markerPostWidth: number;
  readonly markerBoardWidth: number;
  readonly markerBoardHeight: number;
  readonly markerBoardDepth: number;

  // Deployed contract building proportions.
  readonly contractBuildingMinHeight: number;
  readonly contractBuildingMaxHeight: number;
  readonly contractBaseWidth: number;
  readonly contractBaseDepth: number;
  readonly contractTowerTopWidth: number;
  readonly contractTowerTopHeight: number;
  readonly contractGatePillarWidth: number;
  readonly contractGatePillarHeight: number;
  readonly contractGateBeamHeight: number;
  readonly contractBoardWidth: number;
  readonly contractBoardHeight: number;
  readonly contractBoardThickness: number;
  readonly contractGateWidth: number;
  readonly contractBoardPostHeight: number;
  readonly contractTubeRadius: number;
  readonly contractTubeHeight: number;
  readonly contractTubeSides: number;
  readonly contractTubeSpacing: number;
  readonly contractTubeCount: number;
  readonly contractAnnexWidth: number;
  readonly contractAnnexHeight: number;
  readonly contractAnnexDepth: number;
  readonly contractDecorHeight: number;
  readonly contractDecorWidth: number;
  readonly contractDecorDepth: number;

  // World label projection.
  readonly districtLabelMaxDistance: number;
  readonly signLabelMaxDistance: number;
  readonly districtLabelHeightOffset: number;
  readonly labelUpdateSeconds: number;
}

/** Flight mode tuning (toggle with the fly action). */
export interface FlightConfig {
  /** Horizontal cruise speed while flying in m/s. */
  readonly speed: number;
  /** Target vertical speed while rising or descending in m/s. */
  readonly verticalSpeed: number;
  /** Seconds to reach target horizontal or vertical speed. */
  readonly accelTime: number;
  /** Maximum body yaw rate while flying in rad/s. */
  readonly turnRate: number;
  /** Initial upward velocity applied when taking off in m/s. */
  readonly takeoffVelocity: number;
  /** Soft ceiling above ground in metres. */
  readonly maxAltitude: number;
}

/** Horse mount tuning and procedural model proportions. */
export interface MountConfig {
  /** Ground movement speed multiplier while mounted. */
  readonly speedMultiplier: number;
  /** Rider origin offset above the ground in metres. */
  readonly saddleHeight: number;
  readonly bodyLength: number;
  readonly bodyHeight: number;
  readonly bodyWidth: number;
  readonly bodyCenterY: number;
  readonly legLength: number;
  readonly legWidth: number;
  readonly legSpacingX: number;
  readonly legSpacingZ: number;
  readonly neckHeight: number;
  readonly neckDepth: number;
  readonly headWidth: number;
  readonly headHeight: number;
  readonly headDepth: number;
  readonly tailLength: number;
  readonly saddleWidth: number;
  readonly saddleLength: number;
  readonly saddleHeightDelta: number;
  readonly coatColor: number;
  readonly maneColor: number;
  readonly hoofColor: number;
  readonly saddleColor: number;
  /** Phase rate of the horse gallop cycle while moving. */
  readonly gallopRate: number;
  /** Limb swing amplitude for the horse legs in radians. */
  readonly gallopSwing: number;
}

/** Discovery tracking and compass presentation tuning. */
export interface ExplorationConfig {
  /** Distance in metres from a district anchor that marks it discovered. */
  readonly discoverRadius: number;
  /** Half-width of the visible compass window in degrees. */
  readonly compassWindowDeg: number;
  /** Angular spacing of compass ticks in degrees. */
  readonly compassTickDeg: number;
  /** Minimum heading delta before the HUD heading signal updates. */
  readonly headingEpsilon: number;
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

/** Raw input thresholds and capability defaults (WP02 policy). */
export interface InputConfig {
  /** Radial dead zone applied to the left gamepad stick. */
  readonly moveDeadZone: number;
  /** Radial dead zone applied to the right gamepad stick. */
  readonly lookDeadZone: number;
  /** Button value above which a gamepad trigger counts as pressed. */
  readonly triggerThreshold: number;
  /** Accumulated wheel pixels that equal one zoom step. */
  readonly wheelStepPx: number;
}

/** Procedural body animation parameters (WP02 policy). */
export interface AnimationConfig {
  /** Cross-fade time between body animation states in seconds. */
  readonly blendTime: number;
  /** Horizontal speed below which the body is idle in m/s. */
  readonly idleSpeedThreshold: number;
  /** Horizontal speed above which locomotion uses the run cycle in m/s. */
  readonly walkRunThreshold: number;
  /** Full walk stride cycles per second. */
  readonly walkStrideRate: number;
  /** Full run stride cycles per second. */
  readonly runStrideRate: number;
  /** Arm swing amplitude for walking in radians. */
  readonly walkArmSwing: number;
  /** Arm swing amplitude for running in radians. */
  readonly runArmSwing: number;
  /** Leg swing amplitude for walking in radians. */
  readonly walkLegSwing: number;
  /** Leg swing amplitude for running in radians. */
  readonly runLegSwing: number;
  /** Arm raise while rising in radians. */
  readonly jumpArmRaise: number;
  /** Leg bend while rising in radians. */
  readonly jumpLegBend: number;
  /** Arm raise while falling in radians. */
  readonly fallArmRaise: number;
  /** Leg spread while falling in radians. */
  readonly fallLegSpread: number;
  /** Land squash hold duration in seconds. */
  readonly landDuration: number;
  /** Vertical scale applied at the start of a landing squash. */
  readonly landSquashY: number;
  /** Horizontal scale applied to preserve volume during a landing squash. */
  readonly landSquashXZ: number;
  /** Arm raise during the interact gesture in radians. */
  readonly interactArmRaise: number;
  /** Interact gesture duration in seconds. */
  readonly interactDuration: number;
  /** Walk head-bob amplitude in metres. */
  readonly walkBob: number;
  /** Run head-bob amplitude in metres. */
  readonly runBob: number;
  /** Steps per second used to phase the vertical bob. */
  readonly bobRateWalk: number;
  readonly bobRateRun: number;
  /** Arm outward spread while flying in radians. */
  readonly flyArmSpread: number;
  /** Arm forward raise while flying in radians. */
  readonly flyArmRaise: number;
  /** Leg bend while flying in radians. */
  readonly flyLegBend: number;
  /** Gentle hover bob while flying in metres. */
  readonly flyBob: number;
  /** Phase rate for the flight hover bob in rad/s. */
  readonly flyBobRate: number;
  /** Vertical bob amplitude of the rider while the horse gallops in metres. */
  readonly rideBob: number;
  /** Arm forward raise while riding in radians. */
  readonly rideArmRaise: number;
  /** Leg bend while seated on the horse in radians. */
  readonly rideLegBend: number;
  /** Leg outward spread while seated on the horse in radians. */
  readonly rideLegSpread: number;
  /** Forward body pitch in flight at hovering speed, in radians. */
  readonly flyPitchMin: number;
  /** Forward body pitch in flight at full cruise speed, in radians. */
  readonly flyPitchMax: number;
  /** Maximum banking roll while turning in flight, in radians. */
  readonly flyBankMax: number;
  /** Wing spread factor while folded on the ground (0 folded, 1 open). */
  readonly wingFoldSpread: number;
  /** Wing spread factor while airborne on foot (0 folded, 1 open). */
  readonly wingAirSpread: number;
  /** Wing spread factor while flying (0 folded, 1 open). */
  readonly wingFlightSpread: number;
  /** Exponential smoothing rate for wing spread in 1/s. */
  readonly wingSpreadRate: number;
  /** Wing flap phase rate during powered flight in rad/s. */
  readonly wingFlapRate: number;
  /** Wing flap phase rate while gliding in rad/s. */
  readonly wingGlideRate: number;
  /** Wing flap amplitude during powered flight in radians. */
  readonly wingFlapAmplitude: number;
  /** Wing flap amplitude while gliding in radians. */
  readonly wingGlideAmplitude: number;
  /** Wing flap amplitude during jumps and falls in radians. */
  readonly wingFallAmplitude: number;
  /** Idle wing sway amplitude on the ground in radians. */
  readonly wingIdleAmplitude: number;
  /** Extra downward bend of the outer wing feathers at fold in radians. */
  readonly wingTipFoldBend: number;
}

/** Low-poly character model dimensions and palette (WP02 policy). */
export interface CharacterConfig {
  readonly torsoWidth: number;
  readonly torsoHeight: number;
  readonly torsoDepth: number;
  readonly headSize: number;
  readonly armLength: number;
  readonly armWidth: number;
  readonly legLength: number;
  readonly legWidth: number;
  readonly hipSpacing: number;
  readonly shoulderSpacing: number;
  readonly skinColor: number;
  readonly shoeColor: number;
  readonly accentColor: number;
  /** Height of the head centre above the feet in metres. */
  readonly headCenterY: number;
  /** Bundled rigged avatar model path relative to the web root. */
  readonly avatarAssetUrl: string;
  /** Target standing height of the rigged avatar in metres. */
  readonly avatarHeight: number;
  /** Clip time (seconds) used to hold a flight pose from the jump clip. */
  readonly flyClipTime: number;
  /** Clip time (seconds) used to hold a falling pose from the jump clip. */
  readonly fallClipTime: number;
  /** Shoulder-blade height for the wing roots above the feet in metres. */
  readonly wingShoulderHeight: number;
  /** Distance behind the torso centre where the wing roots sit in metres. */
  readonly wingBackOffset: number;
  /** Lateral spacing of the left and right wing roots in metres. */
  readonly wingShoulderSpacing: number;
  /** Open half-span of one wing in metres. */
  readonly wingSpan: number;
  /** Maximum width of one feather in metres. */
  readonly wingFeatherWidth: number;
  /** Primary feather colour (white/cream). */
  readonly wingColor: number;
  /** Secondary feather tip colour (warm gold). */
  readonly wingTipColor: number;
  /** Outer flight feather accent colour. */
  readonly wingAccentColor: number;
}

/** Landing and footstep dust pool parameters (WP02 policy). */
export interface DustConfig {
  readonly maxParticles: number;
  readonly lifetime: number;
  readonly walkInterval: number;
  readonly runInterval: number;
  readonly landBurst: number;
  readonly landSpeed: number;
  readonly footSpeed: number;
  readonly riseSpeed: number;
  readonly spread: number;
  readonly size: number;
  readonly gravity: number;
  readonly opacity: number;
  readonly color: number;
}

/** Mission and action flow tuning (WP08 policy). */
export interface MissionsConfig {
  /** Recipient resident used by the chapter 2 Post Office payment. */
  readonly paymentRecipient: string;
  /** Amount sent by the chapter 2 payment, in XLM. */
  readonly paymentAmountXlm: string;
  /** Characters kept at each end when displaying the recipient address. */
  readonly paymentRecipientDisplayChars: number;
  /** Distance in metres at which the HUD expands short hints into full copy. */
  readonly hintNearDistance: number;
}

/** Local audio assets, gesture-gated playback and volume mixing. */
export interface AudioConfig {
  /** Looping ambient music track served from `public/audio/`. */
  readonly ambientUrl: string;
  /** One-shot sound effects keyed by `SfxName`. */
  readonly sfxUrls: Readonly<Record<string, string>>;
  /** Music volume multiplier while a learning card is open. */
  readonly duckFactor: number;
  /** Maximum total committed audio asset size in bytes (3 MB). */
  readonly maxAssetBytes: number;
  /** Step cadence while walking in seconds. */
  readonly walkStepSeconds: number;
  /** Step cadence while running in seconds. */
  readonly runStepSeconds: number;
  /** Maximum overlapping voices per sound effect. */
  readonly sfxVoices: number;
}

/** Boot loading screen timing and progress targets. */
export interface LoadingConfig {
  /** Target time to first interactive frame in milliseconds. */
  readonly targetMs: number;
  /** Number of content JSON files requested by the loader. */
  readonly contentFileCount: number;
  /** Minimum visible time for the cached-assets notice in milliseconds. */
  readonly cachedNoticeMs: number;
}

/** Photosensitivity limits: slow pulses and bounded flashes. */
export interface SafetyConfig {
  /** Maximum visual flashes per second. */
  readonly maxFlashesPerSecond: number;
  /** Minimum seconds between two tower pulses. */
  readonly minPulseIntervalSeconds: number;
  /** Maximum fireworks bursts shown per transaction. */
  readonly maxFireworksPerTx: number;
}

export interface Config {
  readonly movement: MovementConfig;
  readonly flight: FlightConfig;
  readonly mount: MountConfig;
  readonly exploration: ExplorationConfig;
  readonly camera: CameraConfig;
  readonly input: InputConfig;
  readonly animation: AnimationConfig;
  readonly character: CharacterConfig;
  readonly dust: DustConfig;
  readonly interaction: InteractionConfig;
  readonly render: RenderConfig;
  readonly adaptive: AdaptiveResolutionConfig;
  readonly fallback: FallbackConfig;
  readonly network: NetworkConfig;
  readonly mock: MockConfig;
  readonly soroswap: SoroswapConfig;
  readonly budgets: PerformanceBudgets;
  readonly world: WorldConfig;
  readonly landscape: LandscapeConfig;
  readonly physics: PhysicsConfig;
  readonly greybox: GreyboxConfig;
  readonly districts: DistrictsConfig;
  readonly districtWorld: DistrictWorldConfig;
  readonly missions: MissionsConfig;
  readonly stats: StatsConfig;
  readonly ui: UiConfig;
  readonly audio: AudioConfig;
  readonly loading: LoadingConfig;
  readonly safety: SafetyConfig;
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
  flight: {
    speed: 9.5, // policy: faster than running, comfortable over the city
    verticalSpeed: 6.0, // policy
    accelTime: 0.3, // policy
    turnRate: 10, // policy rad/s
    takeoffVelocity: 3.5, // policy
    maxAltitude: 95, // policy
  },
  mount: {
    speedMultiplier: 1.75, // policy: horse is clearly faster than running
    saddleHeight: 0.64, // policy m
    bodyLength: 1.35, // policy m
    bodyHeight: 0.52, // policy m
    bodyWidth: 0.5, // policy m
    bodyCenterY: 1.02, // policy m
    legLength: 0.76, // policy m (reaches the ground under the horse body)
    legWidth: 0.16, // policy m
    legSpacingX: 0.2, // policy m
    legSpacingZ: 0.44, // policy m
    neckHeight: 0.72, // policy m
    neckDepth: 0.3, // policy m
    headWidth: 0.26, // policy m
    headHeight: 0.32, // policy m
    headDepth: 0.58, // policy m
    tailLength: 0.55, // policy m
    saddleWidth: 0.58, // policy m
    saddleLength: 0.62, // policy m
    saddleHeightDelta: 0.08, // policy m
    coatColor: 0x8b5a38, // policy palette
    maneColor: 0x33231a, // policy palette
    hoofColor: 0x2b2723, // policy palette
    saddleColor: 0xd9b45a, // policy palette
    gallopRate: 0.9, // policy
    gallopSwing: 0.85, // policy rad
  },
  exploration: {
    discoverRadius: 30, // policy m around district anchors
    compassWindowDeg: 75, // policy: visible half-window of compass strip
    compassTickDeg: 15, // policy
    headingEpsilon: 0.02, // policy rad (~1.1 degrees)
  },
  camera: {
    pivotHeight: 1.5, // PRD
    distance: 5.0, // PRD
    minDistance: 2.5, // PRD
    maxDistance: 8.0, // PRD
    zoomStep: 0.5, // policy
    baseFovDeg: 70, // open-world framing
    runFovDeg: 76, // PRD
    fovTransition: 0.2, // PRD
    minPitchDeg: -35, // PRD
    maxPitchDeg: 65, // PRD
    sensitivity: 0.0022, // PRD rad/px
    positionTau: 0.12, // PRD
    collisionRadius: 0.25, // PRD
    collisionPullback: 0.2, // PRD
    gamepadLookSpeed: 2.6, // policy rad/s at full stick
    initialPitchDeg: 15, // policy: slightly above the pivot looking down
    initialYaw: 0, // policy: behind the player looking toward -Z
  },
  input: {
    moveDeadZone: 0.18, // policy: standard radial dead zone
    lookDeadZone: 0.15, // policy
    triggerThreshold: 0.5, // policy
    wheelStepPx: 48, // policy: one wheel notch
  },
  animation: {
    blendTime: 0.15, // PRD
    idleSpeedThreshold: 0.15, // policy
    walkRunThreshold: 4.8, // policy: between walk 4.0 and run 6.5
    walkStrideRate: 1.6, // policy
    runStrideRate: 2.3, // policy
    walkArmSwing: 0.5, // policy rad
    runArmSwing: 0.85, // policy rad
    walkLegSwing: 0.6, // policy rad
    runLegSwing: 0.95, // policy rad
    jumpArmRaise: 0.35, // policy rad
    jumpLegBend: 0.35, // policy rad
    fallArmRaise: 0.6, // policy rad
    fallLegSpread: 0.25, // policy rad
    landDuration: 0.1, // PRD
    landSquashY: 0.9, // PRD
    landSquashXZ: 1.04, // policy: volume-preserving counter scale
    interactArmRaise: 1.0, // policy rad
    interactDuration: 0.25, // policy
    walkBob: 0.025, // policy m
    runBob: 0.045, // policy m
    bobRateWalk: 3.2, // policy
    bobRateRun: 4.6, // policy
    flyArmSpread: 1.15, // policy rad
    flyArmRaise: 0.25, // policy rad
    flyLegBend: 0.3, // policy rad
    flyBob: 0.08, // policy m
    flyBobRate: 2.4, // policy rad/s
    rideBob: 0.035, // policy m
    rideArmRaise: 0.65, // policy rad
    rideLegBend: 0.95, // policy rad
    rideLegSpread: 0.34, // policy rad
    flyPitchMin: 0.34, // policy rad: hovering upright-leaning flight
    flyPitchMax: 1.02, // policy rad: forward cruise lean
    flyBankMax: 0.46, // policy rad: banking roll into turns
    wingFoldSpread: 0.16, // policy: tucked on the back
    wingAirSpread: 0.74, // policy: open during jumps and falls
    wingFlightSpread: 1, // policy: fully spread in flight
    wingSpreadRate: 9, // policy 1/s
    wingFlapRate: 8.2, // policy rad/s
    wingGlideRate: 2.6, // policy rad/s
    wingFlapAmplitude: 0.62, // policy rad
    wingGlideAmplitude: 0.14, // policy rad
    wingFallAmplitude: 0.34, // policy rad
    wingIdleAmplitude: 0.025, // policy rad
    wingTipFoldBend: 0.52, // policy rad
  },
  character: {
    torsoWidth: 0.48, // policy m
    torsoHeight: 0.56, // policy m
    torsoDepth: 0.26, // policy m
    headSize: 0.32, // policy m
    armLength: 0.58, // policy m
    armWidth: 0.14, // policy m
    legLength: 0.68, // policy m
    legWidth: 0.17, // policy m
    hipSpacing: 0.13, // policy m
    shoulderSpacing: 0.32, // policy m
    skinColor: 0xf1c27d, // policy palette
    shoeColor: 0x2c3340, // policy palette
    accentColor: 0xffffff, // policy palette
    headCenterY: 1.28, // policy m above feet
    avatarAssetUrl: 'models/player.glb', // MCP asset: Quaternius Female Casual (CC0)
    avatarHeight: 1.58, // policy m
    flyClipTime: 0.34, // policy s into the jump clip for the flight pose
    fallClipTime: 0.64, // policy s into the jump clip for the falling pose
    wingShoulderHeight: 1.12, // policy m above feet
    wingBackOffset: 0.17, // policy m behind torso centre
    wingShoulderSpacing: 0.12, // policy m
    wingSpan: 0.92, // policy m per wing
    wingFeatherWidth: 0.16, // policy m
    wingColor: 0xfff9ec, // policy palette
    wingTipColor: 0xffd889, // policy palette
    wingAccentColor: 0x7fe3d4, // policy palette
  },
  dust: {
    maxParticles: 12, // PRD
    lifetime: 0.4, // PRD s
    walkInterval: 0.28, // policy s
    runInterval: 0.16, // policy s
    landBurst: 4, // policy
    landSpeed: 2.2, // policy m/s
    footSpeed: 1.1, // policy m/s
    riseSpeed: 0.6, // policy m/s
    spread: 0.9, // policy m/s
    size: 0.16, // policy m
    gravity: 1.5, // policy m/s²
    opacity: 0.55, // policy
    color: 0xd9c9a8, // policy palette
  },
  interaction: {
    radius: 2.5, // PRD
    facingHalfAngleDeg: 70, // PRD
    holdSeconds: 0.6, // PRD
    scanInterval: 0.1, // policy: 10 Hz proximity scan
  },
  render: {
    farPlane: 2400, // policy: mountain ring and sky dome stay in view
    nearPlane: 0.1, // policy
    maxPixelRatio: 2, // policy: cap DPR for cost
    shadowMapSize: 2048, // PRD
    lowShadowMapSize: 1024, // PRD
    shadowDistance: 40, // policy: legacy focus distance
    fogNear: 60, // policy: legacy linear fog value
    fogFar: 300, // policy: legacy linear fog value
    skyTop: 0x4a90c8, // policy palette
    skyBottom: 0xbcd8e8, // policy palette
    sunColor: 0xfff4d6, // policy palette
    sunIntensity: 1.35, // policy
    hemiSky: 0xbcd8e8, // policy palette
    hemiGround: 0x5a6b4a, // policy palette
    hemiIntensity: 0.5, // policy
    ambientIntensity: 0.05, // policy
    fovDeg: 70, // matches camera baseFovDeg
    maxLights: 2, // policy: one sun + one hemisphere
    sunDirX: -0.42, // policy: warm sun from the west
    sunDirY: 0.72, // policy
    sunDirZ: 0.55, // policy
    sunDistance: 220, // policy: light distance from shadow focus
    shadowBias: -0.0006, // policy
    shadowNormalBias: 1.5, // policy
    shadowCameraPadding: 2, // policy
    shadowNear: 10, // policy
    skyDomeRadius: 2000, // policy: inside the 2400 m far plane
    skyDomeSegments: 32, // policy
    skyDomeRings: 16, // policy
    skyGradientPower: 0.72, // policy
    toneMappingExposure: 1.08, // policy: ACES filmic exposure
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
    maxRetries: 3, // policy
    maxConcurrentRequests: 4, // policy
    friendbotAmountXlm: '10000', // policy: standard testnet funding
    baseFeeStroops: '100', // protocol: Stellar base fee per operation
    sdkTimeoutMs: 30_000, // policy: RPC request ceiling
    httpTimeoutMs: 10_000, // policy: Horizon/Friendbot request ceiling
    backoffJitterRatio: 0.2, // policy: decorrelate retry storms
    readCacheMaxEntries: 64, // policy: bound per-ledger read cache
    deploySaltBytes: 32, // protocol: contract deployment salt length
    xlmStroopDecimals: 7, // protocol: stroops per XLM
    authEntryValidLedgers: 60, // policy: auth entry valid for ~5 minutes of ledgers
  },
  mock: {
    latencyMs: 400, // policy
    jitterMs: 150, // policy
    ledgerIntervalSeconds: 5, // PRD
  },
  soroswap: {
    routerContractId: 'CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD', // verified testnet router
    factoryContractId: 'CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY', // verified testnet factory
    xlmSacContractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', // native XLM SAC
    usdcSacContractId: 'CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F', // verified testnet USDC SAC
    xlmDecimals: 7, // protocol: XLM SAC uses stroops
    usdcDecimals: 7, // verified on-chain USDC SAC decimals
    defaultAmountXlm: '1', // policy: small, safe learning amount
    minAmountXlm: '0.1', // policy
    maxAmountXlm: '100', // policy: keeps a single quote within testnet liquidity
    mockUsdcPerXlm: '0.1125', // policy: deterministic offline quote
    slippageBps: 50, // policy: 0.5% minimum receive protection
    deadlineSeconds: 300, // policy: 5 minute deadline on swap calls
    quoteFunction: 'router_get_amounts_out', // router view method
    swapFunction: 'swap_exact_tokens_for_tokens', // router swap method
  },
  budgets: {
    maxTriangles: 2_400_000, // realistic open-world scenery budget
    maxDrawCalls: 400, // instanced scenery + city chunks + shadows
    maxMaterials: 40, // terrain splat, PBR set and generated foliage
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
    districtCount: 7, // PRD six districts + Soroswap market
  },
  landscape: {
    worldSize: 1000,
    worldRadius: 468,
    refZOffset: 210,
    waterY: -5.5,
    heightOffset: -5.5,
    terrainSegments: 240,
    terrainSegmentsLow: 120,
    terrainPhysicsSegments: 180,
    cityFlattenInner: 150,
    cityFlattenOuter: 195,
    plazaClearRadius: 17,
    cityScatterMargin: 2.5,
    roadClearHalfWidth: 4.5,
    skyTimeOfDay: 0.6,
    dayLengthSeconds: 480,
    fogDensity: 0.0021,
    cloudCount: 14,
    cloudAltitudeMin: 190,
    cloudAltitudeSpan: 90,
    cloudWrapExtent: 900,
    lake: { x: 285, z: -240, r: 105 },
    peak: { x: -60, z: -640 },
    overlook: { x: -48, z: -528 },
    forest: { x: -215, z: -305, r: 195 },
    grove: { x: -330, z: -445 },
    ruins: { x: 205, z: 45 },
    door: { x: 96, z: -205 },
    colossus: { x: -210, z: -55 },
    bridgeX: -30,
    waterfall: { x: 398, z: -240 },
    waystone: { x: 28, z: -182 },
    shrine: { x: 210, z: -160 },
    treeCount: [470, 190],
    pineCount: [150, 55],
    rockCount: [220, 90],
    grassCount: [32000, 10000],
    flowerCount: [2400, 900],
    reedCount: [420, 180],
    birdCount: [14, 7],
    deerCount: [8, 4],
    butterflyCount: [48, 20],
    fishCount: [26, 12],
    fireflyCount: 140,
    pollenCount: 90,
    deerHomes: [
      { x: -190, z: 55 },
      { x: 95, z: 178 },
      { x: -185, z: -205 },
      { x: -80, z: 188 },
    ],
    butterflySpots: [
      { x: 22, z: 26 },
      { x: -42, z: -26 },
      { x: 100, z: 150 },
      { x: -320, z: -430 },
    ],
    grassRingRadiusHigh: 80,
    grassRingRadiusLow: 55,
    grassRingCell: 40,
    grassRingCapHigh: 210,
    grassRingCapLow: 70,
    grassRingMoveThreshold: 9,
    grassRingScaleMin: 1.2,
    grassRingScaleMax: 2.4,
    treeMaxSlope: 0.85,
    grassClearMargin: 0.3,
    shadowExtent: 110,
    treeLeafAlphaTest: 0.2,
    deciduousHeightMin: 9,
    deciduousHeightMax: 16,
    pineHeightMin: 10,
    pineHeightMax: 17,
    baseSink: 0.28,
    rockSimplifyResolution: 4,
    rockScaleMin: 0.8,
    rockScaleMax: 2.4,
    grassTuftHeightMin: 0.38,
    grassTuftHeightMax: 0.78,
    grassTuftWidth: 0.32,
    grassBladeCount: 5,
    reedHeightMin: 1.2,
    reedHeightMax: 2.2,
    flowerHeightMin: 0.22,
    flowerHeightMax: 0.48,
    waterfallMistCount: 90,
    waterfallDrop: 22,
    fishDepth: 0.35,
    birdFlightHeightMin: 24,
    birdFlightHeightMax: 62,
    birdFlightRadius: 110,
    deerRange: 26,
    deerMoveSpeed: 1.35,
    birdOrbitSpeedMin: 0.05,
    birdOrbitSpeedMax: 0.11,
    deerMoveTimeMin: 2.5,
    deerMoveTimeMax: 6,
    deerIdleTimeMin: 1.5,
    deerIdleTimeMax: 5,
    butterflyRadiusMin: 1.5,
    butterflyRadiusMax: 5.5,
    butterflyHeightMin: 0.7,
    butterflyHeightMax: 2.4,
    fishOrbitSpeedMin: 0.08,
    fishOrbitSpeedMax: 0.2,
    fishRadiusMin: 12,
    fishRadiusMax: 82,
  },
  physics: {
    groundHalfThickness: 1.0, // policy: thick slab avoids tunnelling
    groundFriction: 0.9, // policy
    blockFriction: 0.7, // policy
    propFriction: 0.7, // policy
    stepMinWidth: 0.2, // policy
    slopeSlideMinRad: 45 * DEG2RAD, // matches movement.maxSlopeRad
    controllerOffset: 0.01, // policy: same as movement.skinWidth
  },
  greybox: {
    seed: 'kota-pertama', // policy
    cellCentreOffset: 11, // derived: (chunkSize - 2 * roadHalfWidth) / 4
    buildingSubCellAxis: 2, // policy
    buildingAttemptsPerTarget: 6, // policy
    buildingObstacleMargin: 1, // policy
    buildingRoadMargin: 1.5, // policy
    treeGridPerChunk: 3, // policy
    treeClearance: 1, // policy
    plazaLampInset: 1, // policy
    buildingJitter: 1.5, // policy
    minBuildingsPerChunk: 1, // policy
    maxBuildingsPerChunk: 1, // policy: sparse medieval town
    minBuildingWidth: 8, // policy
    maxBuildingWidth: 16, // policy
    minBuildingDepth: 8, // policy
    maxBuildingDepth: 16, // policy
    minBuildingHeight: 5, // policy
    maxBuildingHeight: 22, // policy
    heightCenterBias: 0.6, // policy: taller near city centre
    roofOverhang: 0.35, // policy
    roofThickness: 0.35, // policy
    rooftopUnitChance: 0.45, // policy
    rooftopUnitOffsetFx: 0.18, // policy
    rooftopUnitOffsetFz: -0.12, // policy
    rooftopUnitWidth: 3.2, // policy
    rooftopUnitHeight: 1.4, // policy
    rooftopUnitDepth: 2.2, // policy
    rooftopAccentChance: 0.35, // policy
    rooftopAccentWidth: 1.8, // policy
    rooftopAccentHeight: 0.5, // policy
    rooftopAccentDepth: 0.5, // policy
    plazaClearHalf: 16, // policy: plaza tile (11) + breathing room
    districtClearHalf: 13, // derived: districtTileSize / 2 + 2
    districtTileSize: 22, // policy: one sub-cell
    districtTileThickness: 0.06, // policy
    districtTileBorderWidth: 0.9, // policy: accent inlay border width (m)
    districtBeaconBaseWidth: 1.7, // policy: stone plinth footprint (m)
    districtBeaconBaseHeight: 1.1, // policy: stone plinth height (m)
    districtBeaconWidth: 0.55, // policy: slender accent shaft width (m)
    districtBeaconHeight: 7.2, // policy: shaft height above plinth (m)
    districtBeaconDepth: 0.55, // policy: slender accent shaft depth (m)
    districtBeaconCapWidth: 0.95, // policy: glowing lantern cap width (m)
    districtBeaconCapHeight: 0.45, // policy: glowing lantern cap height (m)
    districtCornerOffset: 86, // policy: sub-cell centre of corner chunk
    ledgerOffsetX: 0, // policy: north of the spawn plaza
    ledgerOffsetZ: -36, // policy: sub-cell centre of the chunk north of spawn
    ledgerTowerBaseWidth: 16, // policy
    ledgerTowerBaseDepth: 16, // policy
    ledgerTowerBaseHeight: 26, // policy
    ledgerTowerMidWidth: 11, // policy
    ledgerTowerMidHeight: 13, // policy
    ledgerTowerSpireWidth: 6, // policy
    ledgerTowerSpireHeight: 9, // policy
    ledgerTowerCapWidth: 6, // policy
    ledgerTowerCapHeight: 0.6, // policy
    roadHalfWidth: 3, // policy: 6 m streets on chunk seams
    roadThickness: 0.02, // policy
    treeChance: 0.12, // policy
    treeJitter: 5, // policy
    treeMinScale: 0.85, // policy: baked Avramania apple tree (4.4 m) -> ~4.1-6.2 m
    treeMaxScale: 1.4, // policy
    treeTintMin: 0.82, // policy
    treeTintMax: 1.12, // policy
    treeSides: 7, // policy: keeps trees in the 80–150 tri band
    treeTrunkHeight: 1.6, // policy
    treeTrunkRadiusBottom: 0.24, // policy
    treeTrunkRadiusTop: 0.16, // policy
    treeCanopyTiers: 3, // policy
    treeCanopyHeight: 1.9, // policy
    treeCanopyRadius: 1.5, // policy
    treeCanopyTierScale: 0.72, // policy
    treeCanopyTierRise: 1.1, // policy
    treeCanopyTopHeightScale: 1.15, // policy
    lampPoleHeight: 4.6, // policy
    lampPoleWidth: 0.22, // policy
    lampArmLength: 1.0, // policy
    lampArmThickness: 0.14, // policy
    lampHeadSize: 0.5, // policy
    benchWidth: 1.8, // policy
    benchDepth: 0.55, // policy
    benchSeatHeight: 0.45, // policy
    benchSeatThickness: 0.12, // policy
    benchBackHeight: 0.55, // policy
    benchBackThickness: 0.1, // policy
    benchLegWidth: 0.12, // policy
    benchLegInsetFraction: 0.1, // policy
    benchLegDepthFraction: 0.8, // policy
    benchOffset: 8, // policy: distance from plaza / district centre
    fenceLength: 8, // derived: districtTileSize / 2 - fenceOpeningHalf
    fenceHeight: 1.0, // policy
    fencePostWidth: 0.16, // policy
    fencePostCount: 4, // policy
    fenceRailThickness: 0.08, // policy
    fenceRailLow: 0.45, // policy
    fenceRailHigh: 0.85, // policy
    fenceOpeningHalf: 3, // policy
    previewCameraX: 64, // policy
    previewCameraY: 44, // policy
    previewCameraZ: 88, // policy
    previewTargetX: 0, // policy
    previewTargetY: 8, // policy
    previewTargetZ: -12, // policy
  },
  districts: {
    anchors: [
      { key: 'friendbot', x: 0, z: 0, beacon: false, locked: false }, // spawn plaza
      { key: 'ledger', x: 0, z: -36, beacon: false, locked: false }, // Ledger Tower lot
      { key: 'wallet', x: -86, z: 86, beacon: true, locked: false }, // corner SW
      { key: 'post', x: 86, z: 86, beacon: true, locked: false }, // corner SE
      { key: 'workshop', x: 86, z: -86, beacon: true, locked: false }, // corner NE
      { key: 'observatory', x: -86, z: -86, beacon: true, locked: false }, // corner NW
      { key: 'soroswap', x: 0, z: 86, beacon: true, locked: false }, // open market gate, south road
    ],
  },
  districtWorld: {
    shortAddressChars: 4, // policy: 4 + ellipsis + 4 characters
    offlineNoticeKey: 'errors.network.unreachable', // content key
    beaconOffsets: {
      friendbot: { x: 0, z: 0 }, // no beacon on the spawn plaza
      ledger: { x: 0, z: 0 }, // no beacon on the tower lot
      wallet: { x: -8, z: -7 }, // policy: south-west corner of the tile
      post: { x: 8.5, z: -8 }, // policy: south-east corner of the tile
      workshop: { x: -5.5, z: 9.5 }, // policy: north-west corner of the tile
      observatory: { x: -8.5, z: -6 }, // policy: south-east corner of the tile
      soroswap: { x: -7.5, z: -6 }, // policy: west of the Soroswap market gate
    }, // policy: keeps beacon columns clear of landmarks
    minimapPositionStep: 0.25, // policy m

    fountainOffsetZ: -10, // policy: north of the spawn point inside the plaza
    fountainBasinRadius: 2.2, // policy m
    fountainBasinHeight: 0.55, // policy m
    fountainBasinSides: 10, // policy
    fountainPedestalRadius: 0.65, // policy m
    fountainPedestalHeight: 1.3, // policy m
    fountainBowlRadius: 1.35, // policy m
    fountainBowlHeight: 0.25, // policy m
    fountainWaterRadius: 1.1, // policy m
    fountainWaterHeight: 0.06, // policy m
    fountainJetRadius: 0.16, // policy m
    fountainJetHeight: 1.8, // policy m
    fountainBurstDuration: 1.4, // policy s
    fountainBurstRadius: 1.5, // policy m
    fountainBurstDropSize: 0.24, // policy m
    fountainBurstJets: 8, // policy
    fountainBurstStartScale: 0.45, // policy
    fountainBurstEndScale: 1.25, // policy
    fountainBurstRotationRadians: 1.2, // policy rad over the burst
    fountainInteractOffsetZ: 3.0, // policy: south rim facing spawn

    walletHouseOffsetX: 0, // policy
    walletHouseOffsetZ: 4, // policy: back of the district tile
    walletHouseWidth: 6.6, // policy m
    walletHouseDepth: 5.6, // policy m
    walletHouseHeight: 4.2, // policy m
    walletHouseRoofHeight: 1.8, // policy m
    walletHouseRoofOverhang: 0.5, // policy m
    walletSignOffsetX: 0, // policy
    walletSignOffsetZ: 0.2, // policy: in front of the house
    walletSignPostHeight: 2.0, // policy m
    walletSignBoardWidth: 4.2, // policy m
    walletSignBoardHeight: 1.2, // policy m
    walletSignBoardDepth: 0.18, // policy m
    walletInteractOffsetX: 0, // policy
    walletInteractOffsetZ: -0.6, // policy: safe standing spot by the sign

    postOfficeOffsetX: -4, // policy
    postOfficeOffsetZ: 4.5, // policy
    postOfficeWidth: 6.4, // policy m
    postOfficeDepth: 5.2, // policy m
    postOfficeHeight: 4.6, // policy m
    postOfficeRoofHeight: 1.4, // policy m
    postOfficeRoofOverhang: 0.4, // policy m
    postCounterOffsetX: -4, // policy
    postCounterOffsetZ: 0.4, // policy
    postCounterWidth: 3.4, // policy m
    postCounterHeight: 1.1, // policy m
    postCounterDepth: 0.5, // policy m
    feeBoothOffsetX: 5, // policy
    feeBoothOffsetZ: 3.5, // policy
    feeBoothWidth: 3.2, // policy m
    feeBoothDepth: 2.8, // policy m
    feeBoothHeight: 2.9, // policy m
    feeBoothRoofHeight: 0.8, // policy m
    feeBoothRoofOverhang: 0.3, // policy m
    feeBoothSignWidth: 2.7, // policy m
    feeBoothSignHeight: 0.7, // policy m
    feeBoothSignDepth: 0.12, // policy m
    postInteractOffsetX: -4, // policy
    postInteractOffsetZ: 0, // policy
    feeBoothInteractOffsetX: 5, // policy
    feeBoothInteractOffsetZ: 0.5, // policy

    workshopOffsetX: -5.5, // policy
    workshopOffsetZ: 0, // policy
    workshopWidth: 5.4, // policy m
    workshopDepth: 7.2, // policy m
    workshopHeight: 4.8, // policy m
    workshopRoofHeight: 1.5, // policy m
    workshopRoofOverhang: 0.4, // policy m
    workshopShelfWidth: 3.6, // policy m
    workshopShelfHeight: 0.5, // policy m
    workshopShelfDepth: 0.9, // policy m
    workshopShelfOffsetY: 2.0, // policy m
    workshopInteractOffsetX: -5.5, // policy
    workshopInteractOffsetZ: 4.6, // policy
    parkColumns: 2, // policy
    parkRows: 3, // policy: six contract plots
    parkPlotSize: 3.8, // policy m
    parkPlotThickness: 0.12, // policy m
    parkOriginOffsetX: 2.8, // policy
    parkOriginOffsetZ: -5.6, // policy
    parkSpacingX: 5.0, // policy m
    parkSpacingZ: 5.5, // policy m

    observatoryOffsetX: 0, // policy
    observatoryOffsetZ: 4, // policy
    observatoryWidth: 7.2, // policy m
    observatoryDepth: 6.0, // policy m
    observatoryHeight: 4.2, // policy m
    observatoryRoofHeight: 0.8, // policy m
    observatoryRoofOverhang: 0.4, // policy m
    observatoryDomeRadius: 2.4, // policy m
    observatoryDomeHeight: 2.1, // policy m
    observatoryDomeSides: 10, // policy
    observatoryTelescopeLength: 2.4, // policy m
    observatoryTelescopeWidth: 0.45, // policy m
    observatoryInteractOffsetX: 0, // policy
    observatoryInteractOffsetZ: 8.0, // policy: 1 m in front of the doors

    soroswapPillarWidth: 1.5, // policy m
    soroswapPillarHeight: 5.8, // policy m
    soroswapPillarDepth: 1.5, // policy m
    soroswapPillarOffsetX: 3.2, // policy m
    soroswapGateBeamWidth: 8.0, // policy m
    soroswapGateBeamHeight: 0.9, // policy m
    soroswapGateBeamDepth: 1.4, // policy m
    soroswapGateBarCount: 5, // policy
    soroswapGateBarWidth: 0.22, // policy m
    soroswapGateBarHeight: 4.8, // policy m
    soroswapGateBarDepth: 0.22, // policy m
    soroswapBoardWidth: 4.4, // policy m
    soroswapBoardHeight: 1.8, // policy m
    soroswapBoardDepth: 0.18, // policy m
    soroswapBoardOffsetX: 5.8, // policy
    soroswapBoardOffsetZ: -0.6, // policy
    soroswapBoardPostHeight: 2.2, // policy m
    soroswapInteractOffsetX: 0, // policy
    soroswapInteractOffsetZ: -4.0, // policy: north of the closed gate

    ledgerInteractOffsetZ: 10.5, // policy: 2.5 m south of the tower base
    ledgerSignHeight: 14, // policy m: mid-body display height
    ledgerSignOffsetZ: 8.3, // policy: just in front of the south face
    ledgerSignWidth: 5.6, // policy m
    ledgerSignBoardHeight: 1.5, // policy m
    ledgerSignBoardDepth: 0.16, // policy m
    towerPulseDuration: 1.6, // policy s: at most one pulse per ledger
    towerPulseScale: 1.55, // policy
    towerPulseHaloWidth: 7.2, // policy m
    towerPulseHaloHeight: 0.7, // policy m
    towerPulseHaloDepth: 7.2, // policy m
    towerPulseHaloOffsetY: 48.9, // policy m: just above the spire cap
    offlineTowerOverlayScale: 1.004, // policy: covers the live tower without z-fighting

    markerPositions: [
      { x: -5, z: -4 },
      { x: 0, z: -22 },
      { x: 0, z: 22 },
    ], // policy: three guide markers along the first route
    markerPostHeight: 1.9, // policy m
    markerPostWidth: 0.18, // policy m
    markerBoardWidth: 1.5, // policy m
    markerBoardHeight: 0.85, // policy m
    markerBoardDepth: 0.12, // policy m

    contractBuildingMinHeight: 2.8, // policy m
    contractBuildingMaxHeight: 4.4, // policy m
    contractBaseWidth: 2.4, // policy m
    contractBaseDepth: 2.4, // policy m
    contractTowerTopWidth: 1.3, // policy m
    contractTowerTopHeight: 1.1, // policy m
    contractGatePillarWidth: 0.7, // policy m
    contractGatePillarHeight: 2.8, // policy m
    contractGateBeamHeight: 0.6, // policy m
    contractBoardWidth: 2.2, // policy m
    contractBoardHeight: 1.2, // policy m
    contractBoardThickness: 0.18, // policy m
    contractGateWidth: 2.4, // policy m
    contractBoardPostHeight: 0.9, // policy m
    contractTubeRadius: 0.36, // policy m
    contractTubeHeight: 2.7, // policy m
    contractTubeSides: 8, // policy
    contractTubeSpacing: 1.0, // policy m
    contractTubeCount: 3, // policy
    contractAnnexWidth: 1.0, // policy m
    contractAnnexHeight: 1.4, // policy m
    contractAnnexDepth: 1.0, // policy m
    contractDecorHeight: 0.35, // policy m
    contractDecorWidth: 0.7, // policy m
    contractDecorDepth: 0.7, // policy m

    districtLabelMaxDistance: 80, // policy m
    signLabelMaxDistance: 24, // policy m
    districtLabelHeightOffset: 1.6, // policy m above landmark top
    labelUpdateSeconds: 0.05, // policy: 20 Hz DOM projection
  },
  missions: {
    paymentRecipient: 'GBDTU7CBYVF7FMINOOEGWAY5N6HAZHESLUSXRCMQXRG6PUI7HJNLGQ6H',
    paymentAmountXlm: '1',
    paymentRecipientDisplayChars: 4,
    hintNearDistance: 10,
  },
  stats: {
    frameSamples: 300, // policy: ~5 s of frames at 60 FPS
  },
  ui: {
    transitionMs: 180, // PRD (150–200 ms)
    baseFontSize: 16, // PRD (≥ 16 px)
    toastMs: 4000, // policy
    contractReadRadius: 30, // PRD (≤ 30 m)
  },
  audio: {
    ambientUrl: '/audio/ambient.ogg',
    sfxUrls: {
      step: '/audio/step.ogg',
      jump: '/audio/jump.ogg',
      land: '/audio/land.ogg',
      interact: '/audio/interact.ogg',
      click: '/audio/click.ogg',
      txSubmitted: '/audio/tx-submitted.ogg',
      success: '/audio/success.ogg',
      fail: '/audio/fail.ogg',
      badge: '/audio/badge.ogg',
    },
    duckFactor: 0.35, // policy: music drops to 35% under learning cards
    maxAssetBytes: 3 * 1024 * 1024, // PRD ≤ 3 MB
    walkStepSeconds: 0.42, // policy
    runStepSeconds: 0.26, // policy
    sfxVoices: 3, // policy: bounded polyphony
  },
  loading: {
    targetMs: 5000, // PRD: loading screen target
    contentFileCount: 7, // policy: id, en, errors, glossary, missions, cards, credits
    cachedNoticeMs: 450, // policy: visible cached-asset notice without delaying fresh loads
  },
  safety: {
    maxFlashesPerSecond: 3, // WCAG 2.3.1 general flash threshold
    minPulseIntervalSeconds: 0.5, // policy
    maxFireworksPerTx: 1, // policy: one burst per funding tx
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
    drawDistance: 460,
    particleBudget: 24,
    msaa: false,
  },
  medium: {
    pixelRatio: 1,
    shadowMapSize: config.render.shadowMapSize,
    shadowsEnabled: true,
    drawDistance: 900,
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
