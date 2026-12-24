// World vegetation: ez-tree instanced forests, decimated photogrammetry rocks,
// instanced grass field, wildflowers, reeds and a near-camera detailed grass
// ring. Everything is deterministic and updated allocation-free.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Scene,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';

type TreeJson = Parameters<Tree['loadFromJson']>[0];
type PresetName = keyof typeof TreePreset;
const PRESETS: Record<string, TreeJson> = TreePreset as unknown as Record<string, TreeJson>;
import { config } from '@core/config';
import { hash2, lerp, mulberry32 } from './noise';
import { decimateByClustering } from './decimate';
import type { ScatterSpot, ScatterSpots } from './scatter';
import { WATER_Y, heightAt, inCityFootprint, slopeAt } from './terrain';

const L = config.landscape;
const MODEL_BASE = `${import.meta.env.BASE_URL || '/'}models/world/`;

export interface WindUniform {
  value: number;
}

export interface VegetationOptions {
  readonly scatter: ScatterSpots;
  readonly high: boolean;
  readonly shadows: boolean;
  readonly wind: WindUniform;
}

interface TreeStyle {
  readonly preset: 'Oak Medium' | 'Ash Medium' | 'Ash Small' | 'Aspen Medium' | 'Pine Medium' | 'Pine Large';
  readonly seed: number;
}

const DECIDUOUS_STYLES: readonly TreeStyle[] = [
  { preset: 'Oak Medium', seed: 4517 },
  { preset: 'Oak Medium', seed: 913 },
  { preset: 'Ash Medium', seed: 2201 },
  { preset: 'Ash Small', seed: 77 },
  { preset: 'Aspen Medium', seed: 340 },
];

const PINE_STYLES: readonly TreeStyle[] = [
  { preset: 'Pine Medium', seed: 118 },
  { preset: 'Pine Medium', seed: 4092 },
  { preset: 'Pine Large', seed: 51 },
];

/** Inject gentle wind sway into a vertex shader (instancing-safe). */
function addWindShader(material: MeshLambertMaterial | MeshStandardMaterial, wind: WindUniform): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uWindTime'] = wind;
    shader.vertexShader = `uniform float uWindTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 wOrigin = vec3(0.0);
      #endif
      float wPhase = wOrigin.x * 0.29 + wOrigin.z * 0.23;
      float wGust = sin(uWindTime * 1.25 + wPhase) * 0.65 + sin(uWindTime * 2.6 + wPhase * 1.9) * 0.35;
      float wBend = wGust * 0.18 * uv.y * uv.y;
      transformed.x += wBend;
      transformed.z += wBend * 0.6;`,
    );
  };
  material.customProgramCacheKey = () => 'wind-sway-v1';
}

interface TreeVariant {
  readonly branchGeo: BufferGeometry;
  readonly leafGeo: BufferGeometry;
  readonly branchMat: MeshStandardMaterial;
  readonly leafMat: MeshStandardMaterial;
  readonly height: number;
}

/** Reduce an ez-tree preset to an open-world triangle budget. */
function buildTreeVariant(style: TreeStyle, wind: WindUniform): TreeVariant | null {
  const raw = TreePreset[style.preset];
  if (!raw) return null;
  const opts = structuredClone(raw) as unknown as TreeJson;
  opts.seed = style.seed;
  const sectionKeys = [0, 1, 2, 3] as const;
  for (const key of sectionKeys) {
    opts.branch.sections[key] = Math.max(1, Math.round(opts.branch.sections[key] * 0.35));
  }
  const segmentKeys = [0, 1, 2, 3] as const;
  for (const key of segmentKeys) {
    opts.branch.segments[key] = Math.max(3, Math.round(opts.branch.segments[key] * 0.45));
  }
  opts.leaves.count = Math.max(2, Math.round(opts.leaves.count * 0.085));
  opts.leaves.size *= 2.1;
  opts.leaves.alphaTest = 0.2;

  const tree = new Tree();
  try {
    tree.loadFromJson(opts);
  } catch (error: unknown) {
    console.warn(`Failed to generate tree preset ${style.preset}`, error);
    return null;
  }
  const branchGeo = tree.branchesMesh.geometry.clone();
  const leafGeo = tree.leavesMesh.geometry.clone();
  const branchPhong = tree.branchesMesh.material as Material & {
    map?: Texture | null;
    normalMap?: Texture | null;
    roughnessMap?: Texture | null;
    aoMap?: Texture | null;
  };
  const leafPhong = tree.leavesMesh.material as Material & { map?: Texture | null };
  const branchMat = new MeshStandardMaterial({
    map: branchPhong.map ?? null,
    normalMap: branchPhong.normalMap ?? null,
    roughnessMap: branchPhong.roughnessMap ?? null,
    aoMap: branchPhong.aoMap ?? null,
    roughness: 1,
    metalness: 0,
  });
  const leafMat = new MeshStandardMaterial({
    map: leafPhong.map ?? null,
    alphaTest: L.treeLeafAlphaTest,
    side: DoubleSide,
    roughness: 0.9,
    metalness: 0,
  });
  addWindShader(leafMat, wind);
  branchGeo.computeBoundingBox();
  const height = branchGeo.boundingBox ? branchGeo.boundingBox.max.y : 50;
  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();
  branchPhong.dispose();
  leafPhong.dispose();
  return { branchGeo, leafGeo, branchMat, leafMat, height: Math.max(1, height) };
}

interface TreeStats {
  readonly group: Group;
  readonly geometries: BufferGeometry[];
  readonly materials: Material[];
  readonly count: number;
}

function buildTreeSet(
  styles: readonly TreeStyle[],
  spots: readonly ScatterSpot[],
  wind: WindUniform,
  shadows: boolean,
  minHeight: number,
  maxHeight: number,
  salt: number,
): TreeStats {
  const group = new Group();
  group.name = 'trees';
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const variants: TreeVariant[] = [];
  for (const style of styles) {
    const variant = buildTreeVariant(style, wind);
    if (variant) variants.push(variant);
  }
  if (variants.length === 0 || spots.length === 0) {
    return { group, geometries, materials, count: 0 };
  }
  const variantCount = variants.length;
  const counts = new Array<number>(variantCount).fill(0);
  const assignment = new Uint16Array(spots.length);
  for (let i = 0; i < spots.length; i += 1) {
    const v = i % variantCount;
    assignment[i] = v;
    counts[v] = (counts[v] ?? 0) + 1;
  }
  const branchMeshes: InstancedMesh[] = [];
  const leafMeshes: InstancedMesh[] = [];
  for (let v = 0; v < variantCount; v += 1) {
    const variant = variants[v];
    const count = counts[v] ?? 0;
    if (!variant || count === 0) continue;
    const branches = new InstancedMesh(variant.branchGeo, variant.branchMat, count);
    branches.name = 'tree-branches';
    branches.castShadow = shadows;
    branches.receiveShadow = shadows;
    const leaves = new InstancedMesh(variant.leafGeo, variant.leafMat, count);
    leaves.name = 'tree-leaves';
    leaves.castShadow = false;
    leaves.receiveShadow = shadows;
    branches.frustumCulled = false;
    leaves.frustumCulled = false;
    branchMeshes.push(branches);
    leafMeshes.push(leaves);
    geometries.push(variant.branchGeo, variant.leafGeo);
    materials.push(variant.branchMat, variant.leafMat);
    group.add(branches, leaves);
  }
  const cursors = new Array<number>(variantCount).fill(0);
  const rand = mulberry32(imulSalt(salt));
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scaleVec = new Vector3();
  const color = new Color();
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    const v = assignment[i] ?? 0;
    const variant = variants[v];
    if (!spot || !variant) continue;
    const cursor = cursors[v] ?? 0;
    const branches = branchMeshes[v];
    const leaves = leafMeshes[v];
    if (!branches || !leaves) continue;
    const targetHeight = lerp(minHeight, maxHeight, rand());
    const scale = targetHeight / variant.height;
    position.set(spot.x, spot.h - L.baseSink, spot.z);
    euler.set(0, rand() * Math.PI * 2, 0);
    quaternion.setFromEuler(euler);
    scaleVec.setScalar(scale);
    matrix.compose(position, quaternion, scaleVec);
    branches.setMatrixAt(cursor, matrix);
    leaves.setMatrixAt(cursor, matrix);
    const tint = 0.78 + rand() * 0.34;
    color.setRGB(tint, tint * (0.94 + rand() * 0.12), tint * 0.9);
    leaves.setColorAt(cursor, color);
    cursors[v] = cursor + 1;
  }
  for (let v = 0; v < variantCount; v += 1) {
    const branches = branchMeshes[v];
    const leaves = leafMeshes[v];
    if (branches) {
      branches.instanceMatrix.needsUpdate = true;
      if (branches.instanceColor) branches.instanceColor.needsUpdate = true;
    }
    if (leaves) {
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    }
  }
  return { group, geometries, materials, count: spots.length };
}

function imulSalt(salt: number): number {
  return (Math.imul(salt, 0x9e3779b1) ^ 0x85ebca6b) | 0;
}

/** Build a simple tuft of tapered grass blades (unit height, ~0.5 width). */
function buildTuftGeometry(bladeCount: number): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const blades = Math.max(1, bladeCount);
  for (let i = 0; i < blades; i += 1) {
    const angle = (i / blades) * Math.PI * 2 + (i % 2) * 0.35;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const px = -dz;
    const pz = dx;
    const radius = 0.06 + (i % 3) * 0.05;
    const halfWidth = 0.09 + (i % 2) * 0.025;
    const height = 0.72 + (i % 3) * 0.14;
    const lean = 0.18 + (i % 2) * 0.12;
    const base = positions.length / 3;
    positions.push(
      dx * radius - px * halfWidth,
      0,
      dz * radius - pz * halfWidth,
      dx * radius + px * halfWidth,
      0,
      dz * radius + pz * halfWidth,
      dx * (radius + lean),
      height,
      dz * (radius + lean),
    );
    uvs.push(0, 0, 1, 0, 0.5, 1);
    indices.push(base, base + 1, base + 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a flower: crossed stem and petals with vertex colour. */
function buildFlowerGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const addQuad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, r: number, g: number, b: number): void => {
    const base = positions.length / 3;
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    colors.push(r, g, b, r, g, b, r, g, b, r, g, b);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // Stem: two crossed thin quads from 0 to 0.7.
  addQuad(-0.04, 0, 0, 0.04, 0, 0, 0.04, 0.7, 0, -0.04, 0.7, 0, 0.27, 0.5, 0.22);
  addQuad(0, 0, -0.04, 0, 0, 0.04, 0, 0.7, 0.04, 0, 0.7, -0.04, 0.27, 0.5, 0.22);
  // Blossom: crossed diamond-ish quads near the tip.
  addQuad(-0.17, 0.66, 0, 0.17, 0.66, 0, 0.08, 1.0, 0, -0.08, 1.0, 0, 1, 1, 1);
  addQuad(0, 0.66, -0.17, 0, 0.66, 0.17, 0, 1.0, 0.08, 0, 1.0, -0.08, 1, 1, 1);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface InstancedStats {
  readonly mesh: InstancedMesh | null;
  readonly geometry: BufferGeometry | null;
  readonly material: Material | null;
  readonly count: number;
}

function buildGrassField(scatter: ScatterSpots, wind: WindUniform, shadows: boolean): InstancedStats {
  const spots = scatter.grass;
  if (spots.length === 0) return { mesh: null, geometry: null, material: null, count: 0 };
  const geometry = buildTuftGeometry(L.grassBladeCount);
  const material = new MeshLambertMaterial({ color: 0xffffff, side: DoubleSide });
  addWindShader(material, wind);
  const mesh = new InstancedMesh(geometry, material, spots.length);
  mesh.name = 'grass-field';
  mesh.castShadow = false;
  mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scaleVec = new Vector3();
  const color = new Color();
  const rand = mulberry32(imulSalt(71));
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    if (!spot) continue;
    const height = lerp(L.grassTuftHeightMin, L.grassTuftHeightMax, rand());
    const width = L.grassTuftWidth * (0.8 + rand() * 0.5);
    position.set(spot.x, spot.h - 0.02, spot.z);
    euler.set(0, rand() * Math.PI * 2, 0);
    quaternion.setFromEuler(euler);
    scaleVec.set(width, height, width);
    matrix.compose(position, quaternion, scaleVec);
    mesh.setMatrixAt(i, matrix);
    const hue = 0.23 + rand() * 0.06;
    const sat = 0.34 + rand() * 0.2;
    const light = 0.28 + rand() * 0.13;
    color.setHSL(hue, sat, light);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, geometry, material, count: spots.length };
}

function buildFlowers(scatter: ScatterSpots, wind: WindUniform, shadows: boolean): InstancedStats {
  const spots = scatter.flowers;
  if (spots.length === 0) return { mesh: null, geometry: null, material: null, count: 0 };
  const geometry = buildFlowerGeometry();
  const material = new MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: DoubleSide });
  addWindShader(material, wind);
  const mesh = new InstancedMesh(geometry, material, spots.length);
  mesh.name = 'wildflowers';
  mesh.castShadow = false;
  mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scaleVec = new Vector3();
  const color = new Color();
  const palette = [0xfff3c4, 0xffd86e, 0xf29ac0, 0xb79cf2, 0xf5f0e6, 0xff9f5a] as const;
  const rand = mulberry32(imulSalt(91));
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    if (!spot) continue;
    const height = lerp(L.flowerHeightMin, L.flowerHeightMax, rand());
    position.set(spot.x, spot.h - 0.02, spot.z);
    euler.set(0, rand() * Math.PI * 2, 0);
    quaternion.setFromEuler(euler);
    scaleVec.setScalar(height);
    matrix.compose(position, quaternion, scaleVec);
    mesh.setMatrixAt(i, matrix);
    const swatch = palette[Math.floor(rand() * palette.length) % palette.length] ?? 0xffffff;
    color.setHex(swatch);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, geometry, material, count: spots.length };
}

function buildReeds(scatter: ScatterSpots, wind: WindUniform, shadows: boolean): InstancedStats {
  const spots = scatter.reeds;
  if (spots.length === 0) return { mesh: null, geometry: null, material: null, count: 0 };
  const geometry = buildTuftGeometry(Math.max(3, L.grassBladeCount + 2));
  const material = new MeshLambertMaterial({ color: 0xffffff, side: DoubleSide });
  addWindShader(material, wind);
  const mesh = new InstancedMesh(geometry, material, spots.length);
  mesh.name = 'reeds';
  mesh.castShadow = false;
  mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scaleVec = new Vector3();
  const color = new Color();
  const rand = mulberry32(imulSalt(111));
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    if (!spot) continue;
    const height = lerp(L.reedHeightMin, L.reedHeightMax, rand());
    position.set(spot.x, spot.h - 0.08, spot.z);
    euler.set(0, rand() * Math.PI * 2, 0);
    quaternion.setFromEuler(euler);
    scaleVec.set(height * 0.34, height, height * 0.34);
    matrix.compose(position, quaternion, scaleVec);
    mesh.setMatrixAt(i, matrix);
    color.setHSL(0.19 + rand() * 0.05, 0.34 + rand() * 0.14, 0.27 + rand() * 0.1);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, geometry, material, count: spots.length };
}

interface RockVariant {
  readonly geo: BufferGeometry;
  readonly mat: Material;
}

interface LoadedRockFile {
  readonly file: string;
  readonly picks: readonly number[];
}

const ROCK_FILES: readonly LoadedRockFile[] = [
  { file: 'boulder_01/boulder_01_1k.gltf', picks: [0] },
  { file: 'namaqualand_boulder_02/namaqualand_boulder_02_1k.gltf', picks: [0] },
  { file: 'rock_moss_set_01/rock_moss_set_01_1k.gltf', picks: [0, 2] },
  { file: 'rock_moss_set_02/rock_moss_set_02_1k.gltf', picks: [0, 2] },
];

function meshList(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh) meshes.push(object as Mesh);
  });
  return meshes;
}

/** Centre a geometry on X/Z with its base at y = 0. */
function groundCentre(geometry: BufferGeometry): BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) {
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    geometry.translate(-cx, -box.min.y, -cz);
  }
  return geometry;
}

async function loadRockVariants(loader: GLTFLoader, envIntensity: number): Promise<RockVariant[]> {
  const variants: RockVariant[] = [];
  for (const entry of ROCK_FILES) {
    try {
      const gltf = await loader.loadAsync(`${MODEL_BASE}${entry.file}`);
      const meshes = meshList(gltf.scene);
      for (const pick of entry.picks) {
        const mesh = meshes[pick];
        if (!mesh) continue;
        const raw = mesh.geometry.clone();
        groundCentre(raw);
        const geo = decimateByClustering(raw, L.rockSimplifyResolution);
        raw.dispose();
        const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const mat = source ? (source.clone() as MeshStandardMaterial) : new MeshStandardMaterial({ color: 0x8d8577, roughness: 0.95 });
        mat.envMapIntensity = envIntensity;
        variants.push({ geo, mat });
      }
    } catch (error: unknown) {
      console.warn(`Failed to load rock model ${entry.file}`, error);
    }
  }
  return variants;
}

function buildRockSet(
  variants: readonly RockVariant[],
  spots: readonly ScatterSpot[],
  shadows: boolean,
): TreeStats {
  const group = new Group();
  group.name = 'rocks';
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  if (variants.length === 0 || spots.length === 0) {
    return { group, geometries, materials, count: 0 };
  }
  const variantCount = variants.length;
  const counts = new Array<number>(variantCount).fill(0);
  const assignment = new Uint16Array(spots.length);
  for (let i = 0; i < spots.length; i += 1) {
    const v = i % variantCount;
    assignment[i] = v;
    counts[v] = (counts[v] ?? 0) + 1;
  }
  const meshes: InstancedMesh[] = [];
  for (let v = 0; v < variantCount; v += 1) {
    const variant = variants[v];
    const count = counts[v] ?? 0;
    if (!variant || count === 0) continue;
    const mesh = new InstancedMesh(variant.geo, variant.mat, count);
    mesh.name = 'rock';
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.frustumCulled = false;
    meshes.push(mesh);
    geometries.push(variant.geo);
    materials.push(variant.mat);
    group.add(mesh);
  }
  const cursors = new Array<number>(variantCount).fill(0);
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scaleVec = new Vector3();
  const rand = mulberry32(imulSalt(51));
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    const v = assignment[i] ?? 0;
    const mesh = meshes[v];
    if (!spot || !mesh) continue;
    const cursor = cursors[v] ?? 0;
    const scale = lerp(L.rockScaleMin, L.rockScaleMax, Math.pow(rand(), 1.6));
    position.set(spot.x, spot.h - L.baseSink * scale, spot.z);
    euler.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
    quaternion.setFromEuler(euler);
    scaleVec.setScalar(scale);
    matrix.compose(position, quaternion, scaleVec);
    mesh.setMatrixAt(cursor, matrix);
    cursors[v] = cursor + 1;
  }
  for (const mesh of meshes) {
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { group, geometries, materials, count: spots.length };
}

interface RingPlacement {
  readonly x: number;
  readonly z: number;
  readonly h: number;
  readonly rot: number;
  readonly scale: number;
}

/** Detailed grass clumps scattered on a deterministic grid that follows the player. */
class GrassRing {
  readonly mesh: InstancedMesh;
  private readonly radius: number;
  private readonly cap: number;
  private readonly spacing: number;
  private readonly clear: ScatterSpots['clearOfCity'];
  private readonly placements: RingPlacement[] = [];
  private lastX = Number.NaN;
  private lastZ = Number.NaN;

  constructor(scene: Scene, scatter: ScatterSpots, geometry: BufferGeometry, material: MeshStandardMaterial, high: boolean) {
    this.radius = high ? L.grassRingRadiusHigh : L.grassRingRadiusLow;
    this.cap = Math.max(1, high ? L.grassRingCapHigh : L.grassRingCapLow);
    this.spacing = Math.sqrt((Math.PI * this.radius * this.radius) / this.cap) * 1.08;
    this.clear = scatter.clearOfCity;
    this.mesh = new InstancedMesh(geometry, material, this.cap);
    this.mesh.name = 'grass-ring';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = config.landscape.shadowExtent > 0;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  update(playerX: number, playerZ: number): void {
    if (Number.isFinite(this.lastX)) {
      const dx = playerX - this.lastX;
      const dz = playerZ - this.lastZ;
      if (dx * dx + dz * dz < L.grassRingMoveThreshold * L.grassRingMoveThreshold) return;
    }
    this.lastX = playerX;
    this.lastZ = playerZ;
    const placements = this.placements;
    placements.length = 0;
    const spacing = this.spacing;
    const radius = this.radius;
    const maxCells = Math.ceil(radius / spacing) + 1;
    const gx0 = Math.floor(playerX / spacing);
    const gz0 = Math.floor(playerZ / spacing);
    const rand = mulberry32(imulSalt(131 + gx0 * 31 + gz0 * 17));
    for (let gz = gz0 - maxCells; gz <= gz0 + maxCells; gz += 1) {
      for (let gx = gx0 - maxCells; gx <= gx0 + maxCells; gx += 1) {
        if (placements.length >= this.cap) break;
        const x = (gx + 0.15 + hash2(gx, gz) * 0.7) * spacing;
        const z = (gz + 0.15 + hash2(gx + 53, gz - 17) * 0.7) * spacing;
        const dx = x - playerX;
        const dz = z - playerZ;
        if (dx * dx + dz * dz > radius * radius) continue;
        if (!this.clear(x, z, L.grassClearMargin)) continue;
        const h = heightAt(x, z);
        if (h < WATER_Y + 0.45) continue;
        if (slopeAt(x, z) > 0.8) continue;
        placements.push({
          x,
          z,
          h,
          rot: rand() * Math.PI * 2,
          scale: lerp(L.grassRingScaleMin, L.grassRingScaleMax, rand()),
        });
      }
      if (placements.length >= this.cap) break;
    }
    const matrix = new Matrix4();
    const position = new Vector3();
    const quaternion = new Quaternion();
    const euler = new Euler();
    const scaleVec = new Vector3();
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      if (!p) continue;
      position.set(p.x, p.h - 0.02, p.z);
      euler.set(0, p.rot, 0);
      quaternion.setFromEuler(euler);
      scaleVec.setScalar(p.scale);
      matrix.compose(position, quaternion, scaleVec);
      this.mesh.setMatrixAt(i, matrix);
    }
    this.mesh.count = placements.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
  }
}

async function loadGrassRingGeometry(loader: GLTFLoader): Promise<{ geometry: BufferGeometry; material: MeshStandardMaterial } | null> {
  try {
    const gltf = await loader.loadAsync(`${MODEL_BASE}grass_medium_01/grass_medium_01_1k.gltf`);
    const meshes = meshList(gltf.scene);
    const scored = meshes
      .map((mesh) => {
        const geo = mesh.geometry;
        const count = geo.index ? geo.index.count / 3 : geo.getAttribute('position').count / 3;
        return { mesh, count };
      })
      .filter((entry) => entry.count >= 300 && entry.count <= 360)
      .sort((a, b) => a.count - b.count)
      .slice(-1);
    if (scored.length === 0) return null;
    const geos: BufferGeometry[] = [];
    for (const entry of scored) {
      const geo = entry.mesh.geometry.clone();
      groundCentre(geo);
      geos.push(geo);
    }
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    for (const geo of geos) {
      if (geo !== merged) geo.dispose();
    }
    if (!merged) return null;
    const first = scored[0]?.mesh;
    const source = first ? (Array.isArray(first.material) ? first.material[0] : first.material) : undefined;
    const material = source ? (source.clone() as MeshStandardMaterial) : new MeshStandardMaterial({ color: 0x6f9b4b, roughness: 1 });
    material.transparent = false;
    material.alphaTest = 0.35;
    material.depthWrite = true;
    material.side = DoubleSide;
    material.roughness = 1;
    material.metalness = 0;
    material.needsUpdate = true;
    return { geometry: merged, material };
  } catch (error: unknown) {
    console.warn('Failed to load grass ring model', error);
    return null;
  }
}

export class Vegetation {
  private readonly ring: GrassRing | null;
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  readonly treeCount: number;
  readonly rockCount: number;
  readonly grassCount: number;

  private constructor(
    ring: GrassRing | null,
    geometries: BufferGeometry[],
    materials: Material[],
    treeCount: number,
    rockCount: number,
    grassCount: number,
  ) {
    this.ring = ring;
    this.geometries = geometries;
    this.materials = materials;
    this.treeCount = treeCount;
    this.rockCount = rockCount;
    this.grassCount = grassCount;
  }

  static async create(scene: Scene, options: VegetationOptions): Promise<Vegetation> {
    const { scatter, high, shadows, wind } = options;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const envIntensity = config.render.hemiIntensity * 0.6;
    const geometries: BufferGeometry[] = [];
    const materials: Material[] = [];
    let treeCount = 0;
    let rockCount = 0;
    let grassCount = 0;

    // Trees (generated synchronously; no network work after module load).
    const trees = buildTreeSet(
      DECIDUOUS_STYLES,
      scatter.trees,
      wind,
      shadows,
      L.deciduousHeightMin,
      L.deciduousHeightMax,
      317,
    );
    scene.add(trees.group);
    geometries.push(...trees.geometries);
    materials.push(...trees.materials);
    treeCount += trees.count;

    const pines = buildTreeSet(
      PINE_STYLES,
      scatter.pines,
      wind,
      shadows,
      L.pineHeightMin,
      L.pineHeightMax,
      733,
    );
    scene.add(pines.group);
    geometries.push(...pines.geometries);
    materials.push(...pines.materials);
    treeCount += pines.count;

    // Ground cover.
    const grassField = buildGrassField(scatter, wind, shadows);
    if (grassField.mesh) scene.add(grassField.mesh);
    if (grassField.geometry) geometries.push(grassField.geometry);
    if (grassField.material) materials.push(grassField.material);
    grassCount += grassField.count;

    const flowers = buildFlowers(scatter, wind, shadows);
    if (flowers.mesh) scene.add(flowers.mesh);
    if (flowers.geometry) geometries.push(flowers.geometry);
    if (flowers.material) materials.push(flowers.material);

    const reeds = buildReeds(scatter, wind, shadows);
    if (reeds.mesh) scene.add(reeds.mesh);
    if (reeds.geometry) geometries.push(reeds.geometry);
    if (reeds.material) materials.push(reeds.material);
    grassCount += reeds.count;

    // Photogrammetry rocks (decimated) and detailed grass ring load in parallel.
    const [rockVariants, ringAsset] = await Promise.all([
      loadRockVariants(loader, envIntensity),
      loadGrassRingGeometry(loader),
    ]);
    const rocks = buildRockSet(rockVariants, scatter.rocks, shadows);
    scene.add(rocks.group);
    geometries.push(...rocks.geometries);
    materials.push(...rocks.materials);
    rockCount += rocks.count;

    let ring: GrassRing | null = null;
    if (ringAsset) {
      const ringMat = ringAsset.material;
      ringMat.envMapIntensity = envIntensity * 0.5;
      addWindShader(ringMat, wind);
      ring = new GrassRing(scene, scatter, ringAsset.geometry, ringMat, high);
      geometries.push(ringAsset.geometry);
      materials.push(ringMat);
    }
    return new Vegetation(ring, geometries, materials, treeCount, rockCount, grassCount);
  }

  /** Advance the player-following grass ring; other sway runs in shaders. */
  update(playerX: number, playerZ: number): void {
    this.ring?.update(playerX, playerZ);
  }

  dispose(): void {
    this.ring?.dispose();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}

/** Build one hero tree mesh (ancient forest heart) without instancing. */
export function createHeroTree(
  presetName: PresetName,
  seed: number,
  targetHeight: number,
  wind: WindUniform,
  leafTint: number,
  leafEmissive: number,
): { readonly object: Group | null; readonly dispose: () => void } {
  const preset = PRESETS[presetName];
  if (!preset) return { object: null, dispose: () => {} };
  const opts = structuredClone(preset) as unknown as TreeJson;
  opts.seed = seed;
  const sectionKeys = [0, 1, 2, 3] as const;
  for (const key of sectionKeys) {
    opts.branch.sections[key] = Math.max(2, Math.round(opts.branch.sections[key] * 0.58));
  }
  const segmentKeys = [0, 1, 2, 3] as const;
  for (const key of segmentKeys) {
    opts.branch.segments[key] = Math.max(3, Math.round(opts.branch.segments[key] * 0.68));
  }
  opts.leaves.count = Math.max(4, Math.round(opts.leaves.count * 0.3));
  opts.leaves.size *= 1.5;
  opts.leaves.alphaTest = L.treeLeafAlphaTest;
  const tree = new Tree();
  try {
    tree.loadFromJson(opts);
  } catch (error: unknown) {
    console.warn(`Failed to generate hero tree ${presetName}`, error);
    return { object: null, dispose: () => {} };
  }
  const branchGeo = tree.branchesMesh.geometry.clone();
  const leafGeo = tree.leavesMesh.geometry.clone();
  const branchPhong = tree.branchesMesh.material as Material & {
    map?: Texture | null;
    normalMap?: Texture | null;
    roughnessMap?: Texture | null;
  };
  const leafPhong = tree.leavesMesh.material as Material & { map?: Texture | null };
  const branchMat = new MeshStandardMaterial({
    map: branchPhong.map ?? null,
    normalMap: branchPhong.normalMap ?? null,
    roughnessMap: branchPhong.roughnessMap ?? null,
    roughness: 1,
    metalness: 0,
  });
  const leafMat = new MeshStandardMaterial({
    map: leafPhong.map ?? null,
    color: leafTint,
    emissive: leafEmissive,
    emissiveIntensity: 0.35,
    alphaTest: L.treeLeafAlphaTest,
    side: DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });
  addWindShader(leafMat, wind);
  branchGeo.computeBoundingBox();
  const rawHeight = branchGeo.boundingBox ? branchGeo.boundingBox.max.y : 50;
  const scale = targetHeight / Math.max(1, rawHeight);
  const group = new Group();
  const branches = new Mesh(branchGeo, branchMat);
  branches.castShadow = true;
  branches.receiveShadow = true;
  const leaves = new Mesh(leafGeo, leafMat);
  leaves.receiveShadow = true;
  group.add(branches, leaves);
  group.scale.setScalar(scale);
  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();
  branchPhong.dispose();
  leafPhong.dispose();
  return {
    object: group,
    dispose: () => {
      branchGeo.dispose();
      leafGeo.dispose();
      branchMat.dispose();
      leafMat.dispose();
    },
  };
}

/** Exposed for tests: verify grass ring cell placement excludes the city. */
export function ringClear(scatter: ScatterSpots, x: number, z: number): boolean {
  return !inCityFootprint(x, z, 0) || scatter.clearOfCity(x, z, L.grassClearMargin);
}
