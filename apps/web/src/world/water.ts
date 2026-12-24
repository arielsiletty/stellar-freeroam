// Stylised PBR water: gentle vertex swell, procedural ripple normals plus a
// scrolling normal map, fresnel sky reflection and a moving sun glint. One
// plane covers the carved river and lake basins.

import {
  Color,
  DataTexture,
  DoubleSide,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
  type Scene,
  type Texture,
} from 'three';
import { WATER_Y, WORLD_SIZE } from './terrain';

const VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  void main() {
    vec3 p = position;
    float w1 = sin(p.x * 0.06 + uTime * 0.9) * cos(p.y * 0.05 + uTime * 0.7);
    float w2 = sin(p.x * 0.021 - uTime * 0.5 + p.y * 0.03);
    p.z += w1 * 0.14 + w2 * 0.22;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(vec3(-w1 * 0.012, 1.0, -w2 * 0.012));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSkyColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSunTint;
  uniform vec3 uCamPos;
  uniform sampler2D uNormalTex;
  uniform float uTexN;
  varying vec3 vWorld;
  varying vec3 vNormalW;

  vec3 rippleNormal(vec2 p, float t) {
    float n1 = sin(p.x * 0.35 + t * 1.6) * cos(p.y * 0.3 + t * 1.1);
    float n2 = sin(p.x * 0.13 - t * 0.8 + p.y * 0.17);
    float n3 = sin((p.x + p.y) * 0.55 + t * 2.3);
    return normalize(vec3(n1 * 0.045 + n3 * 0.018, 1.0, n2 * 0.045 - n3 * 0.018));
  }

  vec3 texNormal(vec2 p, float t) {
    vec3 a = texture2D(uNormalTex, p * 0.050 + vec2(t * 0.017, t * 0.011)).xyz * 2.0 - 1.0;
    vec3 b = texture2D(uNormalTex, p * 0.011 - vec2(t * 0.009, t * 0.006)).xyz * 2.0 - 1.0;
    vec2 xy = a.xy * 0.55 + b.xy * 0.4;
    return normalize(vec3(xy.x * 0.42, 1.0, xy.y * 0.42));
  }

  void main() {
    vec3 ripple = mix(rippleNormal(vWorld.xz, uTime), texNormal(vWorld.xz, uTime), uTexN);
    vec3 N = normalize(vNormalW + ripple - vec3(0.0, 1.0, 0.0));
    vec3 V = normalize(uCamPos - vWorld);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    fresnel = mix(0.12, 0.9, fresnel);

    vec3 col = mix(uDeepColor, uSkyColor, fresnel);

    vec3 R = reflect(-V, N);
    float glint = pow(max(dot(R, uSunDir), 0.0), 220.0);
    col += uSunTint * glint * 2.0;
    col += uSunTint * pow(max(dot(R, uSunDir), 0.0), 8.0) * 0.12;

    gl_FragColor = vec4(col, 0.88);
  }
`;

function neutralNormal(): DataTexture {
  const t = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export class Water {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly uniforms: {
    readonly uTime: { value: number };
    readonly uSunDir: { value: Vector3 };
    readonly uSkyColor: { value: Color };
    readonly uDeepColor: { value: Color };
    readonly uSunTint: { value: Color };
    readonly uCamPos: { value: Vector3 };
    readonly uNormalTex: { value: Texture };
    readonly uTexN: { value: number };
  };

  private readonly geometry: PlaneGeometry;
  private readonly material: ShaderMaterial;
  private readonly fallbackNormal: DataTexture;
  private readonly deepBase = new Color('#1d4e5e');

  constructor(scene: Scene) {
    this.fallbackNormal = neutralNormal();
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSkyColor: { value: new Color('#a8cce0') },
      uDeepColor: { value: new Color('#1d4e5e') },
      uSunTint: { value: new Color('#fff4d6') },
      uCamPos: { value: new Vector3() },
      uNormalTex: { value: this.fallbackNormal },
      uTexN: { value: 0 },
    };
    this.geometry = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 96, 96);
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms as unknown as Record<string, { value: unknown }>,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = WATER_Y;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'water';
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Swap the scrolling water normal map once its JPEG has loaded. */
  setNormalTexture(texture: Texture): void {
    this.uniforms.uNormalTex.value = texture;
    this.uniforms.uTexN.value = 1;
  }

  update(
    dt: number,
    sky: {
      readonly uniforms: { readonly uSunDir: { value: Vector3 }; readonly uHorizon: { value: Color }; readonly uZenith: { value: Color }; readonly uSunTint: { value: Color } };
      readonly hemi: { readonly intensity: number };
    },
    camera: Camera,
  ): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.uniforms.uTime.value += safeDt;
    this.uniforms.uSunDir.value.copy(sky.uniforms.uSunDir.value);
    this.uniforms.uCamPos.value.copy(camera.position);
    this.uniforms.uSkyColor.value
      .copy(sky.uniforms.uHorizon.value)
      .lerp(sky.uniforms.uZenith.value, 0.45);
    this.uniforms.uDeepColor.value
      .copy(this.deepBase)
      .multiplyScalar(Math.max(0.25, sky.hemi.intensity * 1.6));
    this.uniforms.uSunTint.value.copy(sky.uniforms.uSunTint.value);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.fallbackNormal.dispose();
  }
}

export const WATER_LEVEL = WATER_Y;
