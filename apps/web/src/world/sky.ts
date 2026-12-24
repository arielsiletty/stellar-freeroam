// Procedural sky dome, sun/moon lighting, stars, drifting clouds, aurora and
// the day/night cycle. `timeOfDay` runs 0..1 (0 = midnight, 0.5 = noon).

import {
  AdditiveBlending,
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { config, qualityProfiles, type QualityTier } from '@core/config';
import { clamp, hash2, lerp } from './noise';

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w;
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunTint;
  uniform float uStar;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec3 d = normalize(vDir);
    float t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(t, 0.72));

    float sunD = dot(d, uSunDir);
    col += uSunTint * pow(clamp(sunD, 0.0, 1.0), 5.0) * 0.45;
    col += uSunTint * smoothstep(0.9993, 0.9997, sunD) * 2.4;

    float moonD = dot(d, -uSunDir);
    col += vec3(0.82, 0.88, 1.0) * smoothstep(0.99955, 0.99985, moonD) * 1.5 * uStar;
    col += vec3(0.5, 0.6, 0.85) * pow(clamp(moonD, 0.0, 1.0), 60.0) * 0.14 * uStar;

    if (uStar > 0.01 && d.y > 0.0) {
      vec2 sp = d.xz / (d.y + 0.35) * 90.0;
      vec2 cell = floor(sp);
      float h = hash(cell);
      vec2 f = fract(sp) - 0.5;
      float star = smoothstep(0.06, 0.0, length(f + (vec2(h, hash(cell + 7.0)) - 0.5) * 0.6));
      col += vec3(0.9, 0.95, 1.0) * star * step(0.82, h) * uStar * (0.4 + 0.6 * hash(cell + 3.0)) * d.y;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const AURORA_VERT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  void main() {
    vUv = uv;
    vec3 p = position;
    p.x += sin(uv.x * 9.0 + uTime * 0.21) * 34.0 * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const AURORA_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uNight;
  void main() {
    float band = 0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 0.5 + sin(vUv.x * 7.0 + uTime * 0.23) * 3.0);
    band *= 0.6 + 0.4 * sin(vUv.x * 4.0 + uTime * 0.12);
    vec3 col = mix(vec3(0.15, 0.9, 0.55), vec3(0.5, 0.25, 0.9), vUv.x * 0.7 + 0.2 * sin(uTime * 0.1));
    float a = band * pow(1.0 - vUv.y, 1.4) * smoothstep(0.0, 0.1, vUv.y) * uNight * 0.75;
    gl_FragColor = vec4(col, a);
  }
`;

interface PaletteEntry {
  readonly zenith: Color;
  readonly horizon: Color;
  readonly sun: Color;
  readonly fog: Color;
  readonly amb: number;
  readonly sunI: number;
}

const PAL: { readonly day: PaletteEntry; readonly sunset: PaletteEntry; readonly night: PaletteEntry } = {
  day: {
    zenith: new Color('#4a90c8'),
    horizon: new Color('#bcd8e8'),
    sun: new Color('#fff4d6'),
    fog: new Color('#c4d8e4'),
    amb: 0.78,
    sunI: 1.2,
  },
  sunset: {
    zenith: new Color('#3c5a8c'),
    horizon: new Color('#f0a05a'),
    sun: new Color('#ffb066'),
    fog: new Color('#e0a883'),
    amb: 0.46,
    sunI: 0.8,
  },
  night: {
    zenith: new Color('#070c1d'),
    horizon: new Color('#16223c'),
    sun: new Color('#a8c4e8'),
    fog: new Color('#101a2c'),
    amb: 0.13,
    sunI: 0.18,
  },
};

export interface SkyUniforms {
  readonly uSunDir: { value: Vector3 };
  readonly uZenith: { value: Color };
  readonly uHorizon: { value: Color };
  readonly uSunTint: { value: Color };
  readonly uStar: { value: number };
}

export class Sky {
  readonly scene: Scene;
  readonly timeOfDayStart: number;
  readonly dayLength: number;
  timeOfDay: number;
  lockDay = false;
  night = false;
  sunElevation = 0;

  readonly uniforms: SkyUniforms;
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly sunDir = new Vector3(0, 1, 0);
  private tierValue: QualityTier;
  private shadowsEnabled = true;

  private readonly dome: Mesh;
  private readonly domeGeo: SphereGeometry;
  private readonly domeMat: ShaderMaterial;
  private readonly cloudGeo: IcosahedronGeometry;
  private readonly cloudMat: MeshLambertMaterial;
  private readonly clouds: Group;
  private readonly cloudClusters: Object3D[] = [];
  private readonly cloudSpeeds: number[] = [];
  private readonly cloudCount: number;
  private readonly cloudWrap: number;
  private readonly auroraGroup: Group;
  private readonly auroraGeo: PlaneGeometry;
  private readonly auroraMat: ShaderMaterial;
  private readonly auroraUniforms: { readonly uTime: { value: number }; readonly uNight: { value: number } };
  private readonly fog: FogExp2;

  // Scratch colours/vectors reused every frame (no per-frame allocations).
  private readonly cA = new Color();
  private readonly cB = new Color();
  private readonly cC = new Color();
  private readonly cD = new Color();
  private readonly cNightSun = new Color('#8fa8d8');
  private readonly cWhite = new Color('#ffffff');
  private readonly lightDir = new Vector3();

  constructor(scene: Scene, tier: QualityTier = 'medium') {
    this.scene = scene;
    this.timeOfDayStart = config.landscape.skyTimeOfDay;
    this.timeOfDay = this.timeOfDayStart;
    this.dayLength = config.landscape.dayLengthSeconds;
    const r = config.render;

    this.uniforms = {
      uSunDir: { value: new Vector3(0, 1, 0) },
      uZenith: { value: PAL.day.zenith.clone() },
      uHorizon: { value: PAL.day.horizon.clone() },
      uSunTint: { value: PAL.day.sun.clone() },
      uStar: { value: 0 },
    };

    this.domeGeo = new SphereGeometry(1, 32, 16);
    this.domeMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.uniforms as unknown as Record<string, { value: unknown }>,
      side: BackSide,
      depthWrite: false,
      fog: false,
    });
    this.dome = new Mesh(this.domeGeo, this.domeMat);
    this.dome.scale.setScalar(r.skyDomeRadius);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);

    this.tierValue = tier;
    this.sun = new DirectionalLight(0xffffff, 1.1);
    this.sun.castShadow = tier !== 'low';
    const shadow = this.sun.shadow;
    shadow.mapSize.set(qualityProfiles[tier].shadowMapSize, qualityProfiles[tier].shadowMapSize);
    const extent = config.landscape.shadowExtent;
    shadow.camera.left = -extent;
    shadow.camera.right = extent;
    shadow.camera.top = extent;
    shadow.camera.bottom = -extent;
    shadow.camera.near = r.shadowNear;
    shadow.camera.far = r.sunDistance + extent;
    shadow.bias = r.shadowBias;
    shadow.normalBias = r.shadowNormalBias;
    scene.add(this.sun, this.sun.target);

    this.hemi = new HemisphereLight(0xbcd8e8, 0x6d7a62, 0.5);
    scene.add(this.hemi);

    this.fog = new FogExp2(PAL.day.fog.getHex(), config.landscape.fogDensity);
    scene.fog = this.fog;

    this.cloudGeo = new IcosahedronGeometry(1, 1);
    this.cloudMat = new MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      emissive: 0xc2ccd8,
      emissiveIntensity: 0.55,
      fog: false,
    });
    this.clouds = new Group();
    this.cloudCount = config.landscape.cloudCount;
    this.cloudWrap = config.landscape.cloudWrapExtent;
    this.buildClouds();
    scene.add(this.clouds);

    this.auroraUniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
    this.auroraGeo = new PlaneGeometry(2100, 470, 72, 1);
    this.auroraMat = new ShaderMaterial({
      uniforms: this.auroraUniforms as unknown as Record<string, { value: unknown }>,
      vertexShader: AURORA_VERT,
      fragmentShader: AURORA_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      fog: false,
    });
    this.auroraGroup = new Group();
    const ribbonDefs: readonly (readonly [number, number, number])[] = [
      [-1150, 560, 1.0],
      [-950, 460, 0.72],
    ];
    for (let i = 0; i < ribbonDefs.length; i += 1) {
      const def = ribbonDefs[i];
      if (!def) continue;
      const ribbon = new Mesh(this.auroraGeo, this.auroraMat);
      ribbon.position.set(0, def[1], def[0]);
      ribbon.rotation.x = 0.3;
      ribbon.scale.setScalar(def[2]);
      ribbon.frustumCulled = false;
      this.auroraGroup.add(ribbon);
    }
    this.auroraGroup.frustumCulled = false;
    scene.add(this.auroraGroup);

    this.update(0, new Vector3(config.world.spawnX, config.world.spawnY, config.world.spawnZ));
  }

  private buildClouds(): void {
    const minAlt = config.landscape.cloudAltitudeMin;
    const span = config.landscape.cloudAltitudeSpan;
    const spread = 1700;
    for (let i = 0; i < this.cloudCount; i += 1) {
      const cluster = new Group();
      const n = 3 + ((hash2(i, 5) * 4) | 0);
      for (let k = 0; k < n; k += 1) {
        const puff = new Mesh(this.cloudGeo, this.cloudMat);
        puff.position.set(
          (hash2(i, k) - 0.5) * 70,
          (hash2(i, k + 9) - 0.5) * 9,
          (hash2(i, k + 17) - 0.5) * 34,
        );
        puff.scale.set(
          14 + hash2(i, k + 3) * 22,
          7 + hash2(i, k + 4) * 7,
          12 + hash2(i, k + 6) * 14,
        );
        cluster.add(puff);
      }
      cluster.position.set(
        (hash2(i, 40) - 0.5) * spread,
        minAlt + hash2(i, 41) * span,
        (hash2(i, 42) - 0.5) * spread,
      );
      this.cloudClusters.push(cluster);
      this.cloudSpeeds.push(1.4 + hash2(i, 43) * 1.8);
      this.clouds.add(cluster);
    }
  }

  /** Blend a palette channel by sun elevation without allocating. */
  private pick(out: Color, key: 'zenith' | 'horizon' | 'sun' | 'fog', dayW: number, duskW: number): Color {
    out.copy(PAL.night[key]).lerp(PAL.day[key], dayW);
    out.lerp(PAL.sunset[key], duskW * 0.85);
    return out;
  }

  /** Advance sky, sun direction, lighting palette and clouds. Allocation-free. */
  update(dt: number, playerPos: Vector3): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this.lockDay) {
      const d = (0.4 - this.timeOfDay + 1) % 1;
      if (d > 0.0005) this.timeOfDay = (this.timeOfDay + Math.min(d, safeDt * 0.25)) % 1;
    } else {
      this.timeOfDay = (this.timeOfDay + safeDt / this.dayLength) % 1;
    }
    const ang = (this.timeOfDay - 0.25) * Math.PI * 2;
    this.sunDir.set(Math.cos(ang) * 0.55, Math.sin(ang), 0.35).normalize();
    const el = this.sunDir.y;
    this.sunElevation = el;
    const night = el < -0.06;
    this.night = night;

    if (night) {
      this.lightDir.copy(this.sunDir).negate();
    } else {
      this.lightDir.copy(this.sunDir);
    }
    this.sun.position
      .copy(playerPos)
      .addScaledVector(this.lightDir, config.render.sunDistance);
    this.sun.target.position.copy(playerPos);

    const dayW = clamp(el * 3.2, 0, 1);
    const duskW = clamp(1 - Math.abs(el) * 4.5, 0, 1);
    const cZenith = this.pick(this.cA, 'zenith', dayW, duskW);
    const cHorizon = this.pick(this.cB, 'horizon', dayW, duskW);
    const cSun = this.pick(this.cC, 'sun', dayW, duskW);
    const cFog = this.pick(this.cD, 'fog', dayW, duskW);
    const amb = lerp(PAL.night.amb, PAL.day.amb, dayW) + duskW * -0.05;
    const sunI = lerp(PAL.night.sunI, PAL.day.sunI, dayW) * (1 - duskW * 0.25);

    this.uniforms.uSunDir.value.copy(this.sunDir);
    this.uniforms.uZenith.value.copy(cZenith);
    this.uniforms.uHorizon.value.copy(cHorizon);
    this.uniforms.uSunTint.value.copy(cSun);
    this.uniforms.uStar.value = clamp(-el * 6, 0, 1);

    this.sun.intensity = night ? 0.22 : Math.max(0.05, sunI);
    if (night) {
      this.sun.color.copy(this.cNightSun);
    } else {
      this.sun.color.copy(cSun);
    }
    this.hemi.intensity = Math.max(0.1, amb);
    this.hemi.color.copy(cZenith).lerp(this.cWhite, 0.4);
    this.fog.color.copy(cFog);

    this.cloudMat.opacity = night ? 0.35 : 0.82;
    this.cloudMat.color.copy(cHorizon).lerp(this.cWhite, night ? 0.15 : 0.75);
    for (let i = 0; i < this.cloudClusters.length; i += 1) {
      const cluster = this.cloudClusters[i];
      const speed = this.cloudSpeeds[i];
      if (!cluster || speed === undefined) continue;
      cluster.position.x += speed * safeDt;
      if (cluster.position.x > this.cloudWrap) cluster.position.x = -this.cloudWrap;
    }
    this.auroraUniforms.uTime.value += safeDt;
    this.auroraUniforms.uNight.value = clamp(-el * 5, 0, 1);
  }

  /** Apply a new quality tier's shadow-map size without recreating the light. */
  setTier(tier: QualityTier, shadowsEnabled: boolean = this.shadowsEnabled): void {
    this.tierValue = tier;
    this.shadowsEnabled = shadowsEnabled;
    const size = qualityProfiles[tier].shadowMapSize;
    const shadow = this.sun.shadow;
    if (shadow.mapSize.x !== size || shadow.mapSize.y !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.sun.castShadow = shadowsEnabled && tier !== 'low';
  }

  /** Toggle shadow casting for the sun; the renderer also gates the shadow pass. */
  setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.sun.castShadow = enabled && this.tierValue !== 'low';
  }

  /** Dusk/night mood helper exposed for tests and water shading. */
  get horizonColor(): Color {
    return this.uniforms.uHorizon.value;
  }

  dispose(): void {
    this.domeGeo.dispose();
    this.domeMat.dispose();
    this.cloudGeo.dispose();
    this.cloudMat.dispose();
    this.auroraGeo.dispose();
    this.auroraMat.dispose();
    this.sun.shadow.map?.dispose();
    this.sun.dispose();
    this.hemi.dispose();
    this.scene.remove(this.dome, this.sun, this.sun.target, this.hemi, this.clouds, this.auroraGroup);
  }

  /** Dispose any geometry owned by the sky group; used by scene teardown. */
  disposeGeometryList(): BufferGeometry[] {
    return [this.domeGeo, this.cloudGeo, this.auroraGeo];
  }
}

export function isLightMaterial(material: Material): boolean {
  return (material as MeshLambertMaterial).isMeshLambertMaterial === true;
}
