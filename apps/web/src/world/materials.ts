// Texture loading, PBR materials, environment map and the terrain splat
// material that blends grass, forest floor, mud, rock and snow procedurally.

import {
  Color,
  DataTexture,
  LinearFilter,
  MeshStandardMaterial,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { config } from '@core/config';
import { FOREST, WATER_Y, WORLD_SIZE, heightAt, riverZ, trailDist } from './terrain';
import { smoothstep } from './noise';

const ASSET_BASE = import.meta.env.BASE_URL || '/';
const TEXTURE_BASE = `${ASSET_BASE}textures/`;

export type TextureFetch = (name: string, options?: { readonly srgb?: boolean }) => Promise<Texture>;

export function makeTextureLoader(renderer: WebGLRenderer): TextureFetch {
  const loader = new TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return async (name, options = {}) => {
    const texture = await loader.loadAsync(`${TEXTURE_BASE}${name}`);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = aniso;
    if (options.srgb) texture.colorSpace = SRGBColorSpace;
    return texture;
  };
}

export async function loadPbrMaterial(
  tex: TextureFetch,
  base: string,
  envMap: Texture,
  envIntensity = 0.3,
): Promise<MeshStandardMaterial> {
  const [map, normalMap, arm] = await Promise.all([
    tex(`${base}_diff_1k.jpg`, { srgb: true }),
    tex(`${base}_nor_1k.jpg`),
    tex(`${base}_arm_1k.jpg`),
  ]);
  const material = new MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap: arm,
    roughness: 1,
    metalness: 0,
    envMap,
    envMapIntensity: envIntensity,
  });
  return material;
}

let cachedEnvMap: Texture | null = null;

/** Shared studio environment map so PBR materials read correctly outdoors. */
export function getEnvMap(renderer: WebGLRenderer): Texture {
  if (!cachedEnvMap) {
    const pmrem = new PMREMGenerator(renderer);
    cachedEnvMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  return cachedEnvMap;
}

/** Bake biome weights into a control texture: R forest, G dirt, B rock, A snow. */
function bakeSplat(size = 512): DataTexture {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const step = WORLD_SIZE / (size - 1);
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const x = (i / (size - 1) - 0.5) * WORLD_SIZE;
      const z = (j / (size - 1) - 0.5) * WORLD_SIZE;
      heights[j * size + i] = heightAt(x, z);
    }
  }
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const idx = j * size + i;
      const x = (i / (size - 1) - 0.5) * WORLD_SIZE;
      const z = (j / (size - 1) - 0.5) * WORLD_SIZE;
      const h = heights[idx] ?? 0;
      const hx =
        (heights[j * size + Math.min(i + 1, size - 1)] ?? 0) -
        (heights[j * size + Math.max(i - 1, 0)] ?? 0);
      const hz =
        (heights[Math.min(j + 1, size - 1) * size + i] ?? 0) -
        (heights[Math.max(j - 1, 0) * size + i] ?? 0);
      const slope = Math.hypot(hx, hz) / (2 * step);
      const hAdj = h - WATER_Y;

      const df = Math.hypot(x - FOREST.x, z - FOREST.z);
      const forest = smoothstep(FOREST.r + 40, FOREST.r - 60, df) * 0.9;

      let dirt = 0;
      const td = trailDist(x, z);
      if (td < 8 && hAdj > 0.6) dirt = smoothstep(5.2, 1.6, td);
      dirt = Math.max(dirt, smoothstep(2.4, 0.3, hAdj));
      dirt = Math.max(
        dirt,
        smoothstep(24, 8, Math.abs(z - riverZ(x))) * smoothstep(3.4, 0.8, hAdj),
      );

      const rock = smoothstep(0.55, 1.0, slope) * 0.95 + smoothstep(38, 60, hAdj) * 0.8;
      const snow = smoothstep(62, 84, hAdj);

      data[idx * 4] = Math.min(255, Math.round(forest * 255));
      data[idx * 4 + 1] = Math.min(255, Math.round(dirt * 255));
      data[idx * 4 + 2] = Math.min(255, Math.round(rock * 255));
      data[idx * 4 + 3] = Math.min(255, Math.round(snow * 255));
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

interface ShaderLike {
  uniforms: Record<string, { value: unknown }>;
  vertexShader: string;
  fragmentShader: string;
}

export async function buildTerrainMaterial(
  tex: TextureFetch,
  envMap: Texture,
): Promise<MeshStandardMaterial> {
  const [
    grassD,
    grassN,
    forestD,
    forestN,
    dirtD,
    dirtN,
    rockD,
    rockN,
  ] = await Promise.all([
    tex('leafy_grass_diff_1k.jpg', { srgb: true }),
    tex('leafy_grass_nor_1k.jpg'),
    tex('forrest_ground_01_diff_1k.jpg', { srgb: true }),
    tex('forrest_ground_01_nor_1k.jpg'),
    tex('brown_mud_diff_1k.jpg', { srgb: true }),
    tex('brown_mud_nor_1k.jpg'),
    tex('rock_face_diff_1k.jpg', { srgb: true }),
    tex('rock_face_nor_1k.jpg'),
  ]);
  const splat = bakeSplat();
  const material = new MeshStandardMaterial({
    roughness: 0.96,
    metalness: 0,
    envMap,
    envMapIntensity: 0.2,
  });
  const compile = (shader: ShaderLike): void => {
    Object.assign(shader.uniforms, {
      uSplat: { value: splat },
      uGrassD: { value: grassD },
      uGrassN: { value: grassN },
      uForestD: { value: forestD },
      uForestN: { value: forestN },
      uDirtD: { value: dirtD },
      uDirtN: { value: dirtN },
      uRockD: { value: rockD },
      uRockN: { value: rockN },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uSplat, uGrassD, uGrassN, uForestD, uForestN, uDirtD, uDirtN, uRockD, uRockN;
        varying vec3 vWPos;`,
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wuv = vWPos.xz / ${WORLD_SIZE.toFixed(1)} + 0.5;
        vec4 splat = texture2D(uSplat, wuv);
        float slopeW = smoothstep(0.72, 0.45, normalize(vNormal).y);
        float rockW = clamp(max(splat.b, slopeW) - splat.a, 0.0, 1.0);
        vec2 tuv = vWPos.xz * 0.16;
        vec3 col = mix(texture2D(uGrassD, tuv).rgb, texture2D(uGrassD, vWPos.xz * 0.029).rgb, 0.32);
        col *= vec3(0.78, 1.02, 0.66);
        col = mix(col, texture2D(uForestD, tuv * 0.8).rgb, splat.r);
        col = mix(col, texture2D(uDirtD, tuv * 0.7).rgb, splat.g);
        col = mix(col, texture2D(uRockD, vWPos.xz * 0.045).rgb, rockW);
        col = mix(col, vec3(0.92, 0.94, 0.97), splat.a);
        diffuseColor.rgb *= col;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        vec3 tn = texture2D(uGrassN, tuv).xyz;
        tn = mix(tn, texture2D(uForestN, tuv * 0.8).xyz, splat.r);
        tn = mix(tn, texture2D(uDirtN, tuv * 0.7).xyz, splat.g);
        tn = mix(tn, texture2D(uRockN, vWPos.xz * 0.045).xyz, rockW);
        tn = tn * 2.0 - 1.0;
        normal = normalize(vec3(normal.x + tn.x * 0.55, normal.y, normal.z + tn.y * 0.55));`,
      );
  };
  material.onBeforeCompile = compile as unknown as MeshStandardMaterial['onBeforeCompile'];
  material.userData['textures'] = [splat, grassD, grassN, forestD, forestN, dirtD, dirtN, rockD, rockN];
  return material;
}

/** Material colour helper shared by scene elements. */
export function colorFromHex(hex: string): Color {
  return new Color(hex);
}

export const MATERIAL_BASE = ASSET_BASE;
export const LANDSCAPE_TUNING = config.landscape;
