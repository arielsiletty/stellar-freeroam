/**
 * Bake the curated CC0 Kenney low-poly models into runtime geometry.
 *
 * The source GLBs are public CC0 models from CodePawl's Kenney repack. They are
 * downloaded once into a local cache (`.cache/kenney-models/`, ignored by git) and
 * converted into `apps/web/src/world/assets/city-models.json`:
 *
 * - every triangle is stored flat-shaded (no runtime GLTF loader or textures)
 * - sampled colormap texture colours are remapped to the shared 24-colour palette
 *   so the whole city still renders with the three base materials
 * - positions are normalised to file units, centred on X/Z with the base at y = 0
 *
 * Run from the repository root after changing the catalog:
 *   node apps/web/scripts/bake-assets.ts
 *
 * The committed baked JSON and manifest mean builds, tests and the running game
 * never need the network or the source GLBs.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..', '..', '..');
const CACHE_MODELS_DIR = resolve(REPO_ROOT, '.cache', 'kenney-models');
const BAKED_PATH = resolve(REPO_ROOT, 'apps', 'web', 'src', 'world', 'assets', 'city-models.json');
const MANIFEST_PATH = resolve(REPO_ROOT, 'apps', 'web', 'src', 'world', 'assets', 'manifest.json');

type PaletteGroup = 'building' | 'nature' | 'prop' | 'lamp';

interface CatalogEntry {
  readonly key: string;
  readonly sourceId: string;
  readonly category: string;
  readonly name: string;
  readonly title: string;
  readonly kit: string;
  readonly page: string;
  readonly group: PaletteGroup;
}

interface PaletteEntry {
  readonly key: string;
  readonly hex: string;
}

/** Mirrors `apps/web/src/world/palette.ts` (sRGB hex values for colour matching). */
const PALETTE: readonly PaletteEntry[] = [
  { key: 'ground', hex: '5d6a4a' },
  { key: 'road', hex: '3a3d46' },
  { key: 'plazaTile', hex: '7d7466' },
  { key: 'buildingCream', hex: 'd9c7a8' },
  { key: 'buildingSand', hex: 'c9a886' },
  { key: 'buildingClay', hex: 'b07a5e' },
  { key: 'buildingSlate', hex: '6e7f96' },
  { key: 'buildingMist', hex: '9aa7b5' },
  { key: 'buildingPlum', hex: '7a5c78' },
  { key: 'roofDark', hex: '4a4e5c' },
  { key: 'roofWarm', hex: '8a5a44' },
  { key: 'trunk', hex: '5a4332' },
  { key: 'leaf', hex: '5f8f4f' },
  { key: 'metal', hex: '8b939c' },
  { key: 'wood', hex: '9a6b3f' },
  { key: 'lampGlow', hex: 'ffe9b0' },
  { key: 'player', hex: '6fb7e8' },
  { key: 'accentWallet', hex: '3fb7a0' },
  { key: 'accentFriendbot', hex: '3b9eff' },
  { key: 'accentLedger', hex: 'f2c14e' },
  { key: 'accentPost', hex: 'e0605a' },
  { key: 'accentWorkshop', hex: 'f08a2e' },
  { key: 'accentObservatory', hex: '8d6fe0' },
  { key: 'accentSoroswap', hex: 'd94f9a' },
];

const GROUP_KEYS: Readonly<Record<PaletteGroup, readonly string[]>> = {
  building: [
    'buildingCream',
    'buildingSand',
    'buildingClay',
    'buildingSlate',
    'buildingMist',
    'buildingPlum',
    'roofDark',
    'roofWarm',
    'wood',
    'metal',
    'plazaTile',
  ],
  nature: ['leaf', 'trunk', 'ground', 'wood', 'buildingCream'],
  prop: PALETTE.map((entry) => entry.key).filter((key) => key !== 'player' && key !== 'lampGlow'),
  lamp: PALETTE.map((entry) => entry.key).filter((key) => key !== 'player'),
};

function hexToRgb(hex: string): readonly [number, number, number] {
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

interface Lab {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

function rgbToLab(rgb: readonly [number, number, number]): Lab {
  const linear = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const x = (linear[0] * 0.4124 + linear[1] * 0.3576 + linear[2] * 0.1805) / 0.95047;
  const y = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  const z = (linear[0] * 0.0193 + linear[1] * 0.1192 + linear[2] * 0.9505) / 1.08883;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

const PALETTE_INDEX = new Map(PALETTE.map((entry, index) => [entry.key, index]));
const PALETTE_LAB = PALETTE.map((entry) => ({ key: entry.key, lab: rgbToLab(hexToRgb(entry.hex)) }));

/** Nearest palette index for a sampled sRGB colour within one palette group. */
function mapColor(rgb: readonly [number, number, number], group: PaletteGroup): number {
  const lab = rgbToLab(rgb);
  const allowed = new Set(GROUP_KEYS[group]);
  let bestKey: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of PALETTE_LAB) {
    if (!allowed.has(candidate.key)) continue;
    const dl = lab.l - candidate.lab.l;
    const da = lab.a - candidate.lab.a;
    const db = lab.b - candidate.lab.b;
    const distance = dl * dl + da * da + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestKey = candidate.key;
    }
  }
  const index = bestKey !== undefined ? PALETTE_INDEX.get(bestKey) : undefined;
  if (index === undefined) throw new Error(`No palette colour mapped for ${rgb.join(',')}`);
  return index;
}

const KITS = [
  { category: 'city-kit-commercial', name: 'City Kit Commercial', prefix: 'commercial' },
  { category: 'city-kit-suburban', name: 'City Kit Suburban', prefix: 'suburban' },
  { category: 'city-kit-industrial', name: 'City Kit Industrial', prefix: 'industrial' },
  { category: 'nature-kit', name: 'Nature Kit', prefix: 'nature' },
  { category: 'retro-urban-kit', name: 'Retro Urban Kit', prefix: 'retro' },
  { category: 'city-kit-roads', name: 'City Kit Roads', prefix: 'roads' },
] as const;

function entry(
  kit: string,
  name: string,
  opts: { readonly key: string; readonly group: PaletteGroup },
): CatalogEntry {
  const kitInfo = KITS.find((item) => item.category === kit);
  if (!kitInfo) throw new Error(`Unknown kit ${kit}`);
  return {
    key: opts.key,
    sourceId: `kenney-glb:${kit}/${name}`,
    category: kit,
    name,
    title: name.replace(/[-_]/g, ' '),
    kit: kitInfo.name,
    page: `https://kenney.nl/assets/${kit}`,
    group: opts.group,
  };
}

const COMMERCIAL = 'city-kit-commercial';
const SUBURBAN = 'city-kit-suburban';
const INDUSTRIAL = 'city-kit-industrial';
const NATURE = 'nature-kit';
const RETRO = 'retro-urban-kit';
const ROADS = 'city-kit-roads';

const CATALOG: readonly CatalogEntry[] = [
  // Detailed commercial buildings near the city centre.
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((letter) =>
    entry(COMMERCIAL, `building-${letter}`, {
      key: `commercial-building-${letter}`,
      group: 'building',
    }),
  ),
  ...['a', 'b', 'c', 'd'].map((letter) =>
    entry(COMMERCIAL, `building-skyscraper-${letter}`, {
      key: `commercial-skyscraper-${letter}`,
      group: 'building',
    }),
  ),
  // Lightweight outer blocks.
  ...['a', 'b', 'c', 'd', 'e', 'f', 'h'].map((letter) =>
    entry(COMMERCIAL, `low-detail-building-${letter}`, {
      key: `commercial-low-${letter}`,
      group: 'building',
    }),
  ),
  entry(COMMERCIAL, 'low-detail-building-wide-a', {
    key: 'commercial-low-wide-a',
    group: 'building',
  }),
  entry(COMMERCIAL, 'low-detail-building-wide-b', {
    key: 'commercial-low-wide-b',
    group: 'building',
  }),
  // Residential outskirts.
  ...['g', 'h', 'i', 'j', 'k', 'p', 'q'].map((letter) =>
    entry(SUBURBAN, `building-type-${letter}`, {
      key: `suburban-house-${letter}`,
      group: 'building',
    }),
  ),
  // Industrial blocks and landmark props.
  ...['h', 'i', 'j', 'k', 'o', 's'].map((letter) =>
    entry(INDUSTRIAL, `building-${letter}`, {
      key: `industrial-building-${letter}`,
      group: 'building',
    }),
  ),
  entry(INDUSTRIAL, 'water-tower', { key: 'industrial-water-tower', group: 'building' }),
  entry(INDUSTRIAL, 'shipping-container-a', {
    key: 'industrial-container-a',
    group: 'prop',
  }),
  // Nature.
  entry(NATURE, 'tree_default', { key: 'nature-tree-default', group: 'nature' }),
  entry(NATURE, 'tree_oak', { key: 'nature-tree-oak', group: 'nature' }),
  entry(NATURE, 'tree_cone', { key: 'nature-tree-cone', group: 'nature' }),
  entry(NATURE, 'plant_bush', { key: 'nature-bush', group: 'nature' }),
  entry(NATURE, 'plant_bushLarge', { key: 'nature-bush-large', group: 'nature' }),
  entry(NATURE, 'grass_leafs', { key: 'nature-grass', group: 'nature' }),
  // Street furniture and market dressing.
  entry(RETRO, 'detail-bench', { key: 'retro-bench', group: 'prop' }),
  entry(RETRO, 'detail-light-single', { key: 'retro-light-single', group: 'lamp' }),
  entry(RETRO, 'detail-light-double', { key: 'retro-light-double', group: 'lamp' }),
  entry(RETRO, 'detail-dumpster-closed', { key: 'retro-dumpster', group: 'prop' }),
  entry(RETRO, 'detail-barrier-type-a', { key: 'retro-barrier', group: 'prop' }),
  entry(ROADS, 'road-sign-stop', { key: 'roads-sign-stop', group: 'prop' }),
  entry(COMMERCIAL, 'detail-parasol-a', { key: 'commercial-parasol-a', group: 'prop' }),
  entry(COMMERCIAL, 'detail-parasol-b', { key: 'commercial-parasol-b', group: 'prop' }),
  entry(SUBURBAN, 'planter', { key: 'suburban-planter', group: 'prop' }),
];

// ---------------------------------------------------------------------------
// Minimal GLB + PNG decoding (no external dependencies)
// ---------------------------------------------------------------------------

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

interface GltfAccessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
}

interface GltfBufferView {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

interface GltfNode {
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly matrix?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
}

interface GltfPrimitive {
  readonly attributes: Readonly<Record<string, number>>;
  readonly indices?: number;
  readonly mode?: number;
  readonly material?: number;
}

interface GltfTextureInfo {
  readonly index: number;
}

interface GltfMesh {
  readonly primitives: readonly GltfPrimitive[];
}

interface GltfMaterial {
  readonly pbrMetallicRoughness?: {
    readonly baseColorTexture?: GltfTextureInfo;
    readonly baseColorFactor?: readonly number[];
  };
}

interface GltfImage {
  readonly bufferView?: number;
  readonly mimeType?: string;
}

interface Gltf {
  readonly accessors?: readonly GltfAccessor[];
  readonly bufferViews?: readonly GltfBufferView[];
  readonly buffers?: readonly { readonly byteLength: number }[];
  readonly materials?: readonly GltfMaterial[];
  readonly textures?: readonly { readonly source?: number }[];
  readonly images?: readonly GltfImage[];
  readonly meshes?: readonly GltfMesh[];
  readonly nodes?: readonly GltfNode[];
  readonly scenes?: readonly { readonly nodes?: readonly number[] }[];
  readonly scene?: number;
}

interface GlbData {
  readonly json: Gltf;
  readonly bin: Uint8Array;
}

function parseGlb(bytes: Uint8Array): GlbData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('Not a GLB file');
  let offset = 12;
  let json: Gltf | null = null;
  let bin: Uint8Array | null = null;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(body)) as Gltf;
    else if (type === CHUNK_BIN) bin = body;
    offset += 8 + length;
  }
  if (!json || !bin) throw new Error('GLB is missing JSON or BIN chunk');
  return { json, bin };
}

interface DecodedImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(data: Uint8Array): DecodedImage {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i += 1) {
    if (data[i] !== signature[i]) throw new Error('Invalid PNG signature');
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Uint8Array[] = [];
  while (offset + 8 <= data.byteLength) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      data[offset + 4] ?? 0,
      data[offset + 5] ?? 0,
      data[offset + 6] ?? 0,
      data[offset + 7] ?? 0,
    );
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8, false);
      height = view.getUint32(offset + 12, false);
      bitDepth = body[8] ?? 0;
      colorType = body[9] ?? 0;
    } else if (type === 'IDAT') {
      idatParts.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format depth=${bitDepth} type=${colorType}`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const total = idatParts.reduce((sum, part) => sum + part.byteLength, 0);
  const compressed = new Uint8Array(total);
  let cursor = 0;
  for (const part of idatParts) {
    compressed.set(part, cursor);
    cursor += part.byteLength;
  }
  const raw = inflateSync(compressed);
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * channels);
  let previous = new Uint8Array(stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos] ?? 0;
    pos += 1;
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const out = new Uint8Array(stride);
    for (let x = 0; x < stride; x += 1) {
      const value = line[x] ?? 0;
      const left = x >= channels ? (out[x - channels] ?? 0) : 0;
      const up = previous[x] ?? 0;
      const upLeft = x >= channels ? (previous[x - channels] ?? 0) : 0;
      let decoded = value;
      if (filter === 1) decoded = value + left;
      else if (filter === 2) decoded = value + up;
      else if (filter === 3) decoded = value + Math.floor((left + up) / 2);
      else if (filter === 4) decoded = value + paeth(left, up, upLeft);
      out[x] = decoded & 0xff;
    }
    pixels.set(out, y * stride);
    previous = out;
  }
  return { width, height, rgba: pixels };
}

interface AccessorData {
  readonly count: number;
  readonly components: number;
  readonly values: Float64Array | Uint32Array;
}

function readAccessor(gltf: Gltf, bin: Uint8Array, accessorIndex: number): AccessorData {
  const accessor = gltf.accessors?.[accessorIndex];
  const bufferView =
    accessor?.bufferView !== undefined ? gltf.bufferViews?.[accessor.bufferView] : undefined;
  if (!accessor || !bufferView) throw new Error(`Invalid accessor ${accessorIndex}`);
  const components =
    accessor.type === 'SCALAR' ? 1 : accessor.type === 'VEC2' ? 2 : accessor.type === 'VEC3' ? 3 : 4;
  const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  if (accessor.componentType === 5126) {
    const values = new Float64Array(accessor.count * components);
    for (let i = 0; i < accessor.count; i += 1) {
      const base = start + i * (bufferView.byteStride ?? components * 4);
      for (let c = 0; c < components; c += 1) {
        const view = new DataView(bin.buffer, bin.byteOffset + base + c * 4, 4);
        values[i * components + c] = view.getFloat32(0, true);
      }
    }
    return { count: accessor.count, components, values };
  }
  const size = accessor.componentType === 5121 ? 1 : accessor.componentType === 5123 ? 2 : 4;
  const values = new Uint32Array(accessor.count * components);
  const stride = bufferView.byteStride ?? components * size;
  for (let i = 0; i < accessor.count; i += 1) {
    const base = start + i * stride;
    for (let c = 0; c < components; c += 1) {
      const at = base + c * size;
      const value =
        size === 1
          ? (bin[at] ?? 0)
          : size === 2
            ? new DataView(bin.buffer, bin.byteOffset + at, 2).getUint16(0, true)
            : new DataView(bin.buffer, bin.byteOffset + at, 4).getUint32(0, true);
      values[i * components + c] = value;
    }
  }
  return { count: accessor.count, components, values };
}

type Matrix = readonly number[];

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a: Matrix, b: Matrix): number[] {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += (a[k * 4 + row] ?? 0) * (b[col * 4 + k] ?? 0);
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function nodeMatrix(node: GltfNode): Matrix {
  if (node.matrix && node.matrix.length === 16) return node.matrix;
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? [];
  const [qx = 0, qy = 0, qz = 0, qw = 1] = node.rotation ?? [];
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? [];
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function transformPoint(matrix: Matrix, x: number, y: number, z: number): [number, number, number] {
  const w = (matrix[3] ?? 0) * x + (matrix[7] ?? 0) * y + (matrix[11] ?? 0) * z + (matrix[15] ?? 1);
  const inv = w !== 0 ? 1 / w : 1;
  return [
    ((matrix[0] ?? 1) * x + (matrix[4] ?? 0) * y + (matrix[8] ?? 0) * z + (matrix[12] ?? 0)) * inv,
    ((matrix[1] ?? 0) * x + (matrix[5] ?? 1) * y + (matrix[9] ?? 0) * z + (matrix[13] ?? 0)) * inv,
    ((matrix[2] ?? 0) * x + (matrix[6] ?? 0) * y + (matrix[10] ?? 1) * z + (matrix[14] ?? 0)) * inv,
  ];
}

interface BakedModel {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly triangles: number;
  readonly vertices: readonly number[];
  readonly indices: readonly number[];
  readonly colors: readonly number[];
}

interface Triangle {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly color: number;
}

function bakeModel(bytes: Uint8Array, group: PaletteGroup): BakedModel {
  const { json, bin } = parseGlb(bytes);
  const images = (json.images ?? []).map((image) => {
    if (image.bufferView === undefined) throw new Error('Image without embedded bufferView');
    const view = json.bufferViews?.[image.bufferView];
    if (!view) throw new Error('Image bufferView missing');
    const start = view.byteOffset ?? 0;
    return decodePng(bin.subarray(start, start + view.byteLength));
  });

  const nodes = json.nodes ?? [];
  const rootNodes = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, index) => index);
  const vertices: number[] = [];
  const triangles: Triangle[] = [];

  const visit = (nodeIndex: number, parentMatrix: Matrix): void => {
    const node = nodes[nodeIndex];
    if (!node) return;
    const matrix = multiply(parentMatrix, nodeMatrix(node));
    if (node.mesh !== undefined) {
      const mesh = json.meshes?.[node.mesh];
      if (!mesh) throw new Error(`Missing mesh ${node.mesh}`);
      for (const primitive of mesh.primitives) {
        if ((primitive.mode ?? 4) !== 4) continue;
        const positionAccessor = primitive.attributes['POSITION'];
        if (positionAccessor === undefined) continue;
        const pos = readAccessor(json, bin, positionAccessor);
        const uvAccessor = primitive.attributes['TEXCOORD_0'];
        const uv = uvAccessor !== undefined ? readAccessor(json, bin, uvAccessor) : null;
        const indexAccessor =
          primitive.indices !== undefined ? readAccessor(json, bin, primitive.indices) : null;
        const material =
          primitive.material !== undefined ? json.materials?.[primitive.material] : undefined;
        const textureIndex = material?.pbrMetallicRoughness?.baseColorTexture?.index;
        const sourceImage =
          textureIndex !== undefined ? images[json.textures?.[textureIndex]?.source ?? -1] : undefined;
        const factor = material?.pbrMetallicRoughness?.baseColorFactor;
        const fallbackRgb: readonly [number, number, number] = [
          Math.round((factor?.[0] ?? 0.75) * 255),
          Math.round((factor?.[1] ?? 0.75) * 255),
          Math.round((factor?.[2] ?? 0.75) * 255),
        ];
        const baseVertex = vertices.length / 3;
        for (let i = 0; i < pos.count; i += 1) {
          const [x, y, z] = transformPoint(
            matrix,
            Number(pos.values[i * 3]),
            Number(pos.values[i * 3 + 1]),
            Number(pos.values[i * 3 + 2]),
          );
          vertices.push(x, y, z);
        }
        const indexValues = indexAccessor?.values;
        const triCount = indexAccessor
          ? Math.floor(indexAccessor.count / 3)
          : Math.floor(pos.count / 3);
        for (let t = 0; t < triCount; t += 1) {
          const i0 = indexValues ? Number(indexValues[t * 3]) : t * 3;
          const i1 = indexValues ? Number(indexValues[t * 3 + 1]) : t * 3 + 1;
          const i2 = indexValues ? Number(indexValues[t * 3 + 2]) : t * 3 + 2;
          let rgb = fallbackRgb;
          if (sourceImage && uv) {
            const u =
              ((uv.values[i0 * 2] ?? 0) + (uv.values[i1 * 2] ?? 0) + (uv.values[i2 * 2] ?? 0)) / 3;
            const v =
              ((uv.values[i0 * 2 + 1] ?? 0) +
                (uv.values[i1 * 2 + 1] ?? 0) +
                (uv.values[i2 * 2 + 1] ?? 0)) /
              3;
            const wrappedU = ((u % 1) + 1) % 1;
            const wrappedV = ((v % 1) + 1) % 1;
            const px = Math.min(sourceImage.width - 1, Math.floor(wrappedU * sourceImage.width));
            const py = Math.min(sourceImage.height - 1, Math.floor(wrappedV * sourceImage.height));
            const channels = sourceImage.rgba.length / (sourceImage.width * sourceImage.height);
            const at = (py * sourceImage.width + px) * channels;
            rgb = [
              sourceImage.rgba[at] ?? 0,
              sourceImage.rgba[at + 1] ?? 0,
              sourceImage.rgba[at + 2] ?? 0,
            ];
          }
          triangles.push({
            a: baseVertex + i0,
            b: baseVertex + i1,
            c: baseVertex + i2,
            color: mapColor(rgb, group),
          });
        }
      }
    }
    for (const child of node.children ?? []) visit(child, matrix);
  };
  for (const root of rootNodes) visit(root, IDENTITY);

  // Compute bounds, centre X/Z and rest the base on y = 0.
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i] ?? 0;
    const y = vertices[i + 1] ?? 0;
    const z = vertices[i + 2] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const round = (value: number): number => Math.round(value * 10000) / 10000;

  const deduped: number[] = [];
  const dedupe = new Map<string, number>();
  const remap = new Int32Array(vertices.length / 3);
  for (let i = 0; i < vertices.length / 3; i += 1) {
    const x = round((vertices[i * 3] ?? 0) - centerX);
    const y = round((vertices[i * 3 + 1] ?? 0) - minY);
    const z = round((vertices[i * 3 + 2] ?? 0) - centerZ);
    const key = `${x},${y},${z}`;
    let index = dedupe.get(key);
    if (index === undefined) {
      index = deduped.length / 3;
      deduped.push(x, y, z);
      dedupe.set(key, index);
    }
    remap[i] = index;
  }
  const indices: number[] = [];
  const colors: number[] = [];
  for (const triangle of triangles) {
    indices.push(remap[triangle.a] ?? 0, remap[triangle.b] ?? 0, remap[triangle.c] ?? 0);
    colors.push(triangle.color);
  }
  return {
    width: round(maxX - minX),
    depth: round(maxZ - minZ),
    height: round(maxY - minY),
    triangles: triangles.length,
    vertices: deduped,
    indices,
    colors,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function sourceUrl(catalog: CatalogEntry): string {
  const path = `${catalog.category}%2F${catalog.name}`;
  return `https://assets.codepawl.com/f/kenney-glb/${path}/engine.glb`;
}

function creditLine(catalog: CatalogEntry): string {
  return `${catalog.title} from ${catalog.kit} by Kenney (kenney.nl), CC0. Repacked as GLB by CodePawl.`;
}

async function loadOrDownload(catalog: CatalogEntry, target: string): Promise<Uint8Array> {
  if (existsSync(target)) return readFile(target);
  const url = sourceUrl(catalog);
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      await writeFile(target, bytes);
      console.info(`downloaded ${catalog.key} (${bytes.byteLength} bytes)`);
      return bytes;
    } catch (error: unknown) {
      lastError = error;
    }
  }
  throw new Error(`Could not download ${url}: ${String(lastError)}`);
}

async function main(): Promise<void> {
  await mkdir(CACHE_MODELS_DIR, { recursive: true });
  await mkdir(dirname(BAKED_PATH), { recursive: true });
  const models: Record<string, BakedModel> = {};
  const manifestModels: Record<string, unknown>[] = [];
  let totalBytes = 0;
  let totalTriangles = 0;

  for (const catalog of CATALOG) {
    const target = resolve(CACHE_MODELS_DIR, `${catalog.key}.glb`);
    const bytes = await loadOrDownload(catalog, target);
    const baked = bakeModel(bytes, catalog.group);
    models[catalog.key] = baked;
    totalBytes += bytes.byteLength;
    totalTriangles += baked.triangles;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const paletteKeys = [...new Set(baked.colors.map((index) => PALETTE[index]?.key ?? '?'))].sort();
    manifestModels.push({
      key: catalog.key,
      sourceId: catalog.sourceId,
      title: catalog.title,
      kit: catalog.kit,
      author: 'Kenney',
      licence: 'CC0-1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      sourceUrl: sourceUrl(catalog),
      page: catalog.page,
      credit: creditLine(catalog),
      file: `src/world/assets/city-models.json#${catalog.key}`,
      sha256,
      bytes: bytes.byteLength,
      triangles: baked.triangles,
      dimensions: { width: baked.width, height: baked.height, depth: baked.depth },
      palette: paletteKeys,
    });
    console.info(
      `${catalog.key}: ${baked.triangles} tris, ${baked.width}x${baked.depth}x${baked.height}, palette=${paletteKeys.join(',')}`,
    );
  }

  await writeFile(
    BAKED_PATH,
    JSON.stringify({ version: 1, models }),
  );
  await writeFile(
    MANIFEST_PATH,
    JSON.stringify(
      {
        version: 1,
        generator: 'apps/web/scripts/bake-assets.ts',
        source: 'CodePawl Kenney GLB repack (https://assets.codepawl.com), original models by Kenney (kenney.nl)',
        licence: 'CC0-1.0',
        modelCount: manifestModels.length,
        totalTriangles,
        models: manifestModels,
      },
      null,
      2,
    ) + '\n',
  );
  console.info(
    `baked ${manifestModels.length} models, ${totalTriangles} triangles, ${(totalBytes / 1024).toFixed(1)} KiB source GLBs`,
  );
}

await main();
