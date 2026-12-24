import {
  ACESFilmicToneMapping,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
  type Camera,
} from 'three';
import { config, qualityProfiles, type QualityProfile, type QualityTier } from '@core/config';
import type { PixelRatioSetting } from '@core/store';

/** FXAA fullscreen pass constants. */
const FXAA_QUAD_SIZE = 2;
const FXAA_NEAR = 0;
const FXAA_FAR = 1;

const FXAA_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FXAA_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 texelSize;
varying vec2 vUv;

float luma(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 rgbM = texture2D(tDiffuse, vUv).rgb;
  float lumaM = luma(rgbM);
  float lumaN = luma(texture2D(tDiffuse, vUv + vec2(0.0, texelSize.y)).rgb);
  float lumaS = luma(texture2D(tDiffuse, vUv - vec2(0.0, texelSize.y)).rgb);
  float lumaW = luma(texture2D(tDiffuse, vUv - vec2(texelSize.x, 0.0)).rgb);
  float lumaE = luma(texture2D(tDiffuse, vUv + vec2(texelSize.x, 0.0)).rgb);
  float lumaNW = luma(texture2D(tDiffuse, vUv + vec2(-texelSize.x, texelSize.y)).rgb);
  float lumaNE = luma(texture2D(tDiffuse, vUv + vec2(texelSize.x, texelSize.y)).rgb);
  float lumaSW = luma(texture2D(tDiffuse, vUv + vec2(-texelSize.x, -texelSize.y)).rgb);
  float lumaSE = luma(texture2D(tDiffuse, vUv + vec2(texelSize.x, -texelSize.y)).rgb);

  float lumaMin = min(lumaM, min(min(lumaN, lumaS), min(lumaW, lumaE)));
  float lumaMax = max(lumaM, max(max(lumaN, lumaS), max(lumaW, lumaE)));
  float dirX = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  float dirY = (lumaNW + lumaSW) - (lumaNE + lumaSE);
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dirX), abs(dirY)) + dirReduce);
  dirX = clamp(dirX * rcpDirMin, -8.0, 8.0) * texelSize.x;
  dirY = clamp(dirY * rcpDirMin, -8.0, 8.0) * texelSize.y;

  vec3 rgbA = 0.5 * (
    texture2D(tDiffuse, vUv + vec2(dirX, dirY) * (1.0 / 3.0 - 0.5)).rgb +
    texture2D(tDiffuse, vUv + vec2(dirX, dirY) * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture2D(tDiffuse, vUv + vec2(dirX, dirY) * -0.5).rgb +
    texture2D(tDiffuse, vUv + vec2(dirX, dirY) * 0.5).rgb
  );
  float lumaB = luma(rgbB);
  gl_FragColor = vec4((lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB, 1.0);
  #include <colorspace_fragment>
}
`;

export interface DrawingBufferSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Effective pixel ratio: device DPR clamped to `config.render.maxPixelRatio`,
 * scaled by the quality tier and the adaptive-resolution multiplier.
 */
export function computePixelRatio(
  devicePixelRatio: number,
  tierScale: number,
  adaptiveScale: number,
): number {
  const device =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const tier = Number.isFinite(tierScale) && tierScale > 0 ? tierScale : 1;
  const adaptive = Math.min(
    1,
    Math.max(config.adaptive.minPixelRatio, Number.isFinite(adaptiveScale) ? adaptiveScale : 1),
  );
  return Math.min(device, config.render.maxPixelRatio) * tier * adaptive;
}

/** Drawing-buffer size in physical pixels for a CSS size and pixel ratio. */
export function computeDrawingBufferSize(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
): DrawingBufferSize {
  return {
    width: Math.max(1, Math.floor(cssWidth * pixelRatio)),
    height: Math.max(1, Math.floor(cssHeight * pixelRatio)),
  };
}

export interface FrameTimingStats {
  readonly sampleCount: number;
  readonly frameP50Ms: number;
  readonly frameP95Ms: number;
  readonly frameMeanMs: number;
  readonly frameMaxMs: number;
}

/**
 * Ring buffer of raw frame durations. `sample()` is allocation-free; the
 * percentile snapshot is only taken when stats are read (at most once per
 * reporting interval, never inside the render loop).
 */
export class FrameStatsProbe {
  private readonly samples: Float64Array;
  private readonly sorted: Float64Array;
  private readonly capacity: number;
  private cursor = 0;
  private filled = 0;

  constructor(capacity: number = config.stats.frameSamples) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.samples = new Float64Array(this.capacity);
    this.sorted = new Float64Array(this.capacity);
  }

  get sampleCount(): number {
    return this.filled;
  }

  /** Record one rendered frame duration in seconds (non-positive values ignored). */
  sample(frameSeconds: number): void {
    if (!(frameSeconds > 0) || !Number.isFinite(frameSeconds)) return;
    this.samples[this.cursor] = frameSeconds * 1000;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled += 1;
  }

  reset(): void {
    this.cursor = 0;
    this.filled = 0;
  }

  snapshot(): FrameTimingStats {
    const count = this.filled;
    if (count === 0) {
      return { sampleCount: 0, frameP50Ms: 0, frameP95Ms: 0, frameMeanMs: 0, frameMaxMs: 0 };
    }
    const view = this.sorted.subarray(0, count);
    view.set(this.samples.subarray(0, count));
    view.sort();
    let sum = 0;
    for (let i = 0; i < count; i += 1) sum += view[i] ?? 0;
    const p50 = view[percentileIndex(count, 0.5)] ?? 0;
    const p95 = view[percentileIndex(count, 0.95)] ?? 0;
    const max = view[count - 1] ?? 0;
    return {
      sampleCount: count,
      frameP50Ms: p50,
      frameP95Ms: p95,
      frameMeanMs: sum / count,
      frameMaxMs: max,
    };
  }
}

function percentileIndex(count: number, fraction: number): number {
  const index = Math.ceil(count * fraction) - 1;
  return Math.min(count - 1, Math.max(0, index));
}

export interface WorldRendererOptions {
  readonly canvas: HTMLCanvasElement;
  readonly tier?: QualityTier;
  /** Called whenever the CSS viewport size changes (for camera projection). */
  readonly onResize?: (width: number, height: number, aspect: number) => void;
}

/**
 * Owns the WebGL2 renderer, colour management, DPR clamping, resize handling
 * and the FXAA fallback used only when MSAA is unavailable.
 */
export class WorldRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly msaaEnabled: boolean;
  readonly fxaaFallback: boolean;

  private tierValue: QualityTier;
  private profileValue: QualityProfile;
  private pixelRatioOverride: PixelRatioSetting = 'auto';
  private shadowsOverride: boolean | null = null;

  private readonly onResizeCallback: WorldRendererOptions['onResize'];
  private fxaaTarget: WebGLRenderTarget | null = null;
  private readonly fxaaScene: Scene | null = null;
  private readonly fxaaCamera: OrthographicCamera | null = null;
  private readonly fxaaMaterial: ShaderMaterial | null = null;
  private readonly fxaaGeometry: PlaneGeometry | null = null;
  private readonly fxaaTexelSize = new Vector2(1, 1);

  private adaptiveScale = 1;
  private cssWidth = 0;
  private cssHeight = 0;
  private pixelRatioValue = 1;
  private resizeObserver: ResizeObserver | null = null;
  private readonly handleResize = (): void => {
    this.resize();
  };
  private disposed = false;

  constructor(options: WorldRendererOptions) {
    this.canvas = options.canvas;
    this.tierValue = options.tier ?? 'medium';
    this.profileValue = qualityProfiles[this.tierValue];
    this.onResizeCallback = options.onResize;

    this.renderer = new WebGLRenderer({
      canvas: options.canvas,
      antialias: this.profileValue.msaa,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = config.render.toneMappingExposure;
    this.renderer.setClearColor(config.render.skyBottom, 1);
    this.renderer.shadowMap.enabled = this.profileValue.shadowsEnabled;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;

    const attributes = this.renderer.getContextAttributes();
    this.msaaEnabled = this.profileValue.msaa && attributes?.antialias === true;
    this.fxaaFallback = this.profileValue.msaa && !this.msaaEnabled;

    if (this.fxaaFallback) {
      this.fxaaGeometry = new PlaneGeometry(FXAA_QUAD_SIZE, FXAA_QUAD_SIZE);
      this.fxaaMaterial = new ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          texelSize: { value: this.fxaaTexelSize },
        },
        vertexShader: FXAA_VERTEX_SHADER,
        fragmentShader: FXAA_FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false,
      });
      this.fxaaScene = new Scene();
      const quad = new Mesh(this.fxaaGeometry, this.fxaaMaterial);
      quad.frustumCulled = false;
      this.fxaaScene.add(quad);
      this.fxaaCamera = new OrthographicCamera(-1, 1, 1, -1, FXAA_NEAR, FXAA_FAR);
    }

    this.resizeInternal();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(options.canvas);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleResize);
    }
  }

  /** Active quality tier profile. */
  get tier(): QualityTier {
    return this.tierValue;
  }

  get profile(): QualityProfile {
    return this.profileValue;
  }

  /** True when shadows are currently drawn (tier supports them and user enabled). */
  get shadowsActive(): boolean {
    return this.renderer.shadowMap.enabled;
  }

  /** Override tier DPR with a Settings pixel-ratio choice (`auto` uses tier). */
  setPixelRatioOverride(setting: PixelRatioSetting): void {
    if (this.disposed || this.pixelRatioOverride === setting) return;
    this.pixelRatioOverride = setting;
    this.applySize();
  }

  /** Toggle shadow rendering live; disables the light shadow pass when false. */
  setShadowsEnabled(enabled: boolean): void {
    if (this.disposed) return;
    const next = enabled && qualityProfiles[this.tierValue].shadowsEnabled;
    this.shadowsOverride = enabled;
    if (this.renderer.shadowMap.enabled === next) return;
    this.renderer.shadowMap.enabled = next;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Apply a new quality tier without recreating the WebGL context. */
  setTier(tier: QualityTier): void {
    if (this.disposed || this.tierValue === tier) return;
    this.tierValue = tier;
    this.profileValue = qualityProfiles[tier];
    const shadows =
      this.shadowsOverride === null ? this.profileValue.shadowsEnabled : this.shadowsOverride && this.profileValue.shadowsEnabled;
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.applySize();
  }

  /** True when MSAA is active on the WebGL2 default framebuffer. */
  get antialiasActive(): boolean {
    return this.msaaEnabled;
  }

  /** True while the FXAA fallback pass is in use. */
  get fxaaFallbackActive(): boolean {
    return this.fxaaFallback;
  }

  /** Effective pixel ratio currently applied to the drawing buffer. */
  get pixelRatio(): number {
    return this.pixelRatioValue;
  }

  /** Current CSS viewport width. */
  get width(): number {
    return this.cssWidth;
  }

  /** Current CSS viewport height. */
  get height(): number {
    return this.cssHeight;
  }

  /** Update the adaptive-resolution multiplier applied on top of the tier DPR. */
  setAdaptiveScale(scale: number): void {
    if (this.disposed) return;
    const clamped = Math.min(1, Math.max(config.adaptive.minPixelRatio, scale));
    if (clamped === this.adaptiveScale) return;
    this.adaptiveScale = clamped;
    this.applySize();
  }

  /** Re-read the canvas CSS size and update the drawing buffer. */
  resize(): void {
    if (this.disposed) return;
    this.resizeInternal();
  }

  private resizeInternal(): void {
    const fallbackWidth = typeof window !== 'undefined' ? window.innerWidth : 1;
    const fallbackHeight = typeof window !== 'undefined' ? window.innerHeight : 1;
    const width = this.canvas.clientWidth > 0 ? this.canvas.clientWidth : Math.max(1, fallbackWidth);
    const height =
      this.canvas.clientHeight > 0 ? this.canvas.clientHeight : Math.max(1, fallbackHeight);
    const changed = width !== this.cssWidth || height !== this.cssHeight;
    this.cssWidth = width;
    this.cssHeight = height;
    this.applySize();
    if (changed) this.onResizeCallback?.(this.cssWidth, this.cssHeight, this.cssWidth / this.cssHeight);
  }

  private applySize(): void {
    const devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const tierScale =
      this.pixelRatioOverride === 'auto'
        ? this.profileValue.pixelRatio
        : Number(this.pixelRatioOverride);
    const safeTierScale = Number.isFinite(tierScale) && tierScale > 0 ? tierScale : this.profileValue.pixelRatio;
    this.pixelRatioValue = computePixelRatio(devicePixelRatio, safeTierScale, this.adaptiveScale);
    this.renderer.setPixelRatio(this.pixelRatioValue);
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);

    if (this.fxaaFallback && this.fxaaMaterial) {
      const buffer = computeDrawingBufferSize(this.cssWidth, this.cssHeight, this.pixelRatioValue);
      if (!this.fxaaTarget) {
        this.fxaaTarget = new WebGLRenderTarget(buffer.width, buffer.height, {
          minFilter: LinearFilter,
          magFilter: LinearFilter,
          format: RGBAFormat,
          type: UnsignedByteType,
          depthBuffer: true,
          stencilBuffer: false,
        });
        const diffuseUniform = this.fxaaMaterial.uniforms.tDiffuse;
        if (diffuseUniform) diffuseUniform.value = this.fxaaTarget.texture;
      } else {
        this.fxaaTarget.setSize(buffer.width, buffer.height);
      }
      this.fxaaTexelSize.set(1 / buffer.width, 1 / buffer.height);
    }
  }

  /** Render one frame (scene to screen, or scene → FXAA target → quad → screen). */
  render(scene: Scene, camera: Camera): void {
    if (this.disposed) return;
    this.renderer.info.reset();
    if (this.fxaaFallback && this.fxaaTarget && this.fxaaScene && this.fxaaCamera) {
      this.renderer.setRenderTarget(this.fxaaTarget);
      this.renderer.render(scene, camera);
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.fxaaScene, this.fxaaCamera);
    } else {
      this.renderer.render(scene, camera);
    }
  }

  /** Triangles and draw calls submitted in the last rendered frame. */
  get triangles(): number {
    return this.renderer.info.render.triangles;
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    } else if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleResize);
    }
    this.fxaaTarget?.dispose();
    this.fxaaGeometry?.dispose();
    this.fxaaMaterial?.dispose();
    this.renderer.dispose();
  }
}
