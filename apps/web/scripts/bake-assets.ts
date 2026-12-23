/**
 * Bake curated CC0 Avramania medieval models into runtime geometry.
 *
 * Source GLBs come from the official Avramania "Free Low-Poly Medieval
 * Collection - 215 CC0 Models" download. They live in a local cache ignored by
 * git (`.cache/avramania/free-collection/Avramania_Free_Collection/`) and are
 * converted into `apps/web/src/world/assets/city-models.json`:
 *
 * - every triangle is stored flat-shaded (no runtime GLTF loader or textures)
 * - sampled palette texture colours are remapped to the shared 24-colour palette
 *   so the whole city still renders with the three base materials
 * - positions are normalised to metres, centred on X/Z with the base at y = 0
 * - lightweight village houses are composed at bake time from the kit's
 *   modular walls, thatch roof pieces and gable infill to stay inside the
 *   visible triangle budget
 *
 * Run from the repository root after changing the catalog:
 *   node apps/web/scripts/bake-assets.ts
 *
 * The committed baked JSON and manifest mean builds, tests and the running game
 * never need the network or the source GLBs.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..', '..', '..');
const COLLECTION_ROOT = resolve(
  REPO_ROOT,
  '.cache',
  'avramania',
  'free-collection',
  'Avramania_Free_Collection',
);
const BAKED_PATH = resolve(REPO_ROOT, 'apps', 'web', 'src', 'world', 'assets', 'city-models.json');
const MANIFEST_PATH = resolve(REPO_ROOT, 'apps', 'web', 'src', 'world', 'assets', 'manifest.json');

const COLLECTION_PAGE = 'https://avramania.itch.io/free-collection';
const COLLECTION_CREATOR = 'https://avramania.com/';
const LICENCE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

type PaletteGroup = 'building' | 'nature' | 'prop' | 'lamp';

interface PaletteEntry {
  readonly key: string;
  readonly hex: string;
}

/**
 * Mirrors `apps/web/src/world/palette.ts` (sRGB hex values for colour
 * matching). Base hues are tuned to Avramania's palette swatches.
 */
const PALETTE: readonly PaletteEntry[] = [
  { key: 'ground', hex: '5f7a4a' },
  { key: 'road', hex: '6a6257' },
  { key: 'plazaTile', hex: '9a8f7c' },
  { key: 'buildingCream', hex: 'd9d2c4' },
  { key: 'buildingSand', hex: 'b99a63' },
  { key: 'buildingClay', hex: 'a8794e' },
  { key: 'buildingSlate', hex: '7b7268' },
  { key: 'buildingMist', hex: 'c2c0ba' },
  { key: 'buildingPlum', hex: '6b4a62' },
  { key: 'roofDark', hex: '4a3524' },
  { key: 'roofWarm', hex: 'a8402e' },
  { key: 'trunk', hex: '5b3a22' },
  { key: 'leaf', hex: '56893f' },
  { key: 'metal', hex: '8f959a' },
  { key: 'wood', hex: '8c6440' },
  { key: 'lampGlow', hex: 'ffd36b' },
  { key: 'player', hex: '6fb7e8' },
  { key: 'accentWallet', hex: '3fa89a' },
  { key: 'accentFriendbot', hex: '4aa8d8' },
  { key: 'accentLedger', hex: 'e8c23a' },
  { key: 'accentPost', hex: 'c44a45' },
  { key: 'accentWorkshop', hex: 'd2762a' },
  { key: 'accentObservatory', hex: '8a5fd6' },
  { key: 'accentSoroswap', hex: 'c85a8f' },
];

const NON_PLAYER_KEYS = PALETTE.map((entry) => entry.key).filter((key) => key !== 'player');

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
    'trunk',
    'leaf',
    'metal',
    'wood',
    'plazaTile',
    'ground',
  ],
  nature: NON_PLAYER_KEYS,
  prop: NON_PLAYER_KEYS,
  lamp: NON_PLAYER_KEYS,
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
  if (group === 'lamp' && rgb[0] > 200 && rgb[1] > 120 && rgb[2] < 140) {
    const glow = PALETTE_INDEX.get('lampGlow');
    if (glow !== undefined) return glow;
  }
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

// ---------------------------------------------------------------------------
// Source collection index
// ---------------------------------------------------------------------------

const PACK_TITLES: Readonly<Record<string, string>> = {
  Camp_Travel: 'Camp & Travel',
  Castle_Siege: 'Castle & Siege',
  Dungeon_Ruins: 'Dungeon & Ruins',
  Farm_Harvest: 'Farm & Harvest',
  Food_Market: 'Food & Market',
  Graveyard_Crypts: 'Graveyard & Crypts',
  Interiors_Furniture: 'Interiors & Furniture',
  Nature_Terrain: 'Nature & Terrain',
  Props_Tools_Fencing: 'Props, Tools & Fencing',
  Village_Builder: 'Village Builder',
  Weapons_Shields: 'Weapons & Shields',
};

interface SourceModel {
  readonly model: string;
  readonly packFolder: string;
  readonly packTitle: string;
  readonly file: string;
}

let sourceIndex: Map<string, SourceModel> | null = null;

function indexSourceModels(): Map<string, SourceModel> {
  if (sourceIndex) return sourceIndex;
  if (!existsSync(COLLECTION_ROOT)) {
    throw new Error(
      `Avramania collection cache missing at ${COLLECTION_ROOT}. ` +
        'Download the official free CC0 collection from https://avramania.itch.io/free-collection first.',
    );
  }
  const index = new Map<string, SourceModel>();
  for (const entry of readdirSync(COLLECTION_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const gltfDir = resolve(COLLECTION_ROOT, entry.name, 'glTF');
    if (!existsSync(gltfDir)) continue;
    for (const file of readdirSync(gltfDir)) {
      if (!file.endsWith('.glb')) continue;
      const model = file.slice(0, -4);
      const packTitle = PACK_TITLES[entry.name] ?? entry.name;
      index.set(model, {
        model,
        packFolder: entry.name,
        packTitle,
        file: resolve(gltfDir, file),
      });
    }
  }
  if (index.size === 0) throw new Error(`No GLB models found under ${COLLECTION_ROOT}`);
  sourceIndex = index;
  return index;
}

function requireSource(model: string): SourceModel {
  const found = indexSourceModels().get(model);
  if (!found) throw new Error(`Avramania source model not found: ${model}`);
  return found;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

interface SingleCatalogEntry {
  readonly kind: 'single';
  readonly key: string;
  readonly model: string;
  readonly group: PaletteGroup;
  readonly title: string;
}

interface CompositePart {
  readonly model: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly sz?: number;
  readonly group?: PaletteGroup;
}

interface CustomTriangle {
  readonly points: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  readonly colorKey: string;
}

interface CompositeCatalogEntry {
  readonly kind: 'composite';
  readonly key: string;
  readonly title: string;
  readonly group: PaletteGroup;
  readonly parts: readonly CompositePart[];
  readonly customTriangles: readonly CustomTriangle[];
}

type CatalogEntry = SingleCatalogEntry | CompositeCatalogEntry;

function single(key: string, model: string, group: PaletteGroup, title?: string): SingleCatalogEntry {
  return {
    kind: 'single',
    key,
    model,
    group,
    title: title ?? model.replace(/^mdvl_/, '').replace(/_/g, ' '),
  };
}

interface HouseSpec {
  readonly key: string;
  readonly title: string;
  readonly width: number;
  readonly depth: number;
  readonly doorWidth: number;
  readonly windows: readonly ('front-left' | 'front-right' | 'side-left' | 'side-right' | 'back')[];
  readonly beams: number;
  readonly gableColor: string;
}

const WALL_HEIGHT = 2.4;
const DOOR_PIECE = 'mdvl_village_wall_door_01';
const PLAIN_PIECE = 'mdvl_village_wall_plain_01';
const WINDOW_PIECE = 'mdvl_village_wall_window_01';
const BEAM_PIECE = 'mdvl_village_beam_01';
const THATCH_PIECE = 'mdvl_village_thatch_straight_01';
const THATCH_RIDGE = 'mdvl_village_thatch_ridge_01';
const COMPOSITE_GROUP: PaletteGroup = 'building';

/** Build one compact modular house recipe in raw kit coordinates. */
function buildHouse(spec: HouseSpec): CompositeCatalogEntry {
  const { key, title, width: w, depth: d, doorWidth } = spec;
  if (doorWidth <= 0 || doorWidth >= w) throw new Error(`Invalid door width for ${key}`);
  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const sideWidth = (w - doorWidth) * 0.5;
  const has = (flag: string): boolean => spec.windows.includes(flag as never);
  const parts: CompositePart[] = [];

  // Front wall (+Z) split into left, centred door and right segments.
  parts.push({
    model: has('front-left') ? WINDOW_PIECE : PLAIN_PIECE,
    x: -halfW,
    y: 0,
    z: halfD,
    sx: sideWidth * 0.5,
  });
  parts.push({
    model: DOOR_PIECE,
    x: -doorWidth * 0.5,
    y: 0,
    z: halfD,
    sx: doorWidth * 0.5,
  });
  parts.push({
    model: has('front-right') ? WINDOW_PIECE : PLAIN_PIECE,
    x: doorWidth * 0.5,
    y: 0,
    z: halfD,
    sx: sideWidth * 0.5,
  });

  // Right wall (+X): rotate +90 degrees around Y.
  parts.push({
    model: has('side-right') ? WINDOW_PIECE : PLAIN_PIECE,
    x: halfW,
    y: 0,
    z: halfD,
    rotY: Math.PI * 0.5,
    sx: d * 0.5,
  });
  // Left wall (-X): rotate -90 degrees around Y.
  parts.push({
    model: has('side-left') ? WINDOW_PIECE : PLAIN_PIECE,
    x: -halfW,
    y: 0,
    z: -halfD,
    rotY: -Math.PI * 0.5,
    sx: d * 0.5,
  });
  // Back wall (-Z): rotate 180 degrees around Y.
  parts.push({
    model: has('back') ? WINDOW_PIECE : PLAIN_PIECE,
    x: halfW,
    y: 0,
    z: -halfD,
    rotY: Math.PI,
    sx: w * 0.5,
  });

  // Horizontal timber beams across the front facade.
  for (let i = 0; i < spec.beams; i += 1) {
    const y = WALL_HEIGHT - 0.25 - i * 0.75;
    parts.push({
      model: BEAM_PIECE,
      x: -halfW,
      y,
      z: halfD + 0.02,
      sx: w * 0.5,
    });
  }

  // Thatch roof: two mirrored slopes meeting at ridge z = 0, plus ridge cap.
  const slopeScale = halfD / 2.3;
  const roofRise = 2.76 * slopeScale;
  parts.push({
    model: THATCH_PIECE,
    x: -halfW,
    y: WALL_HEIGHT,
    z: halfD,
    sx: w * 0.5,
    sy: slopeScale,
    sz: slopeScale,
  });
  parts.push({
    model: THATCH_PIECE,
    x: halfW,
    y: WALL_HEIGHT,
    z: -halfD,
    rotY: Math.PI,
    sx: w * 0.5,
    sy: slopeScale,
    sz: slopeScale,
  });
  parts.push({
    model: THATCH_RIDGE,
    x: -halfW,
    y: WALL_HEIGHT + roofRise - 0.12,
    z: 0,
    sx: w * 0.5,
    sy: Math.max(0.7, slopeScale),
    sz: 1,
  });

  // Two light gable infill triangles close the roof ends.
  const gableX = halfW
  const ridgeY = WALL_HEIGHT + roofRise;
  const customTriangles: CustomTriangle[] = [
    {
      colorKey: spec.gableColor,
      points: [
        [gableX, WALL_HEIGHT, -halfD],
        [gableX, ridgeY, 0],
        [gableX, WALL_HEIGHT, halfD],
      ],
    },
    {
      colorKey: spec.gableColor,
      points: [
        [-gableX, WALL_HEIGHT, halfD],
        [-gableX, ridgeY, 0],
        [-gableX, WALL_HEIGHT, -halfD],
      ],
    },
  ];

  return { kind: 'composite', key, title, group: COMPOSITE_GROUP, parts, customTriangles };
}

const HOUSE_SPECS: readonly HouseSpec[] = [
  {
    key: 'village-house-thatch-a',
    title: 'village house thatch a',
    width: 5.4,
    depth: 4.4,
    doorWidth: 1.8,
    windows: ['front-right', 'side-left'],
    beams: 1,
    gableColor: 'buildingCream',
  },
  {
    key: 'village-house-thatch-b',
    title: 'village house thatch b',
    width: 6.2,
    depth: 5.0,
    doorWidth: 2.0,
    windows: ['front-left', 'back'],
    beams: 1,
    gableColor: 'buildingSand',
  },
  {
    key: 'village-house-timber-a',
    title: 'village house timber a',
    width: 5.8,
    depth: 4.8,
    doorWidth: 1.8,
    windows: ['front-right', 'side-right'],
    beams: 2,
    gableColor: 'buildingCream',
  },
  {
    key: 'village-house-timber-b',
    title: 'village house timber b',
    width: 6.4,
    depth: 5.2,
    doorWidth: 2.0,
    windows: ['front-left', 'side-left', 'back'],
    beams: 2,
    gableColor: 'buildingClay',
  },
  {
    key: 'village-workshop',
    title: 'village workshop',
    width: 5.4,
    depth: 7.2,
    doorWidth: 1.8,
    windows: ['front-left', 'side-right'],
    beams: 1,
    gableColor: 'buildingCream',
  },
  {
    key: 'village-hut-a',
    title: 'village hut a',
    width: 4.0,
    depth: 3.4,
    doorWidth: 1.6,
    windows: [],
    beams: 0,
    gableColor: 'buildingCream',
  },
  {
    key: 'village-hut-b',
    title: 'village hut b',
    width: 4.6,
    depth: 3.8,
    doorWidth: 1.6,
    windows: ['side-left'],
    beams: 1,
    gableColor: 'buildingClay',
  },
];

const SINGLES: readonly SingleCatalogEntry[] = [
  // Trees and ground cover.
  single('nature-tree-default', 'mdvl_farm_apple_tree_01', 'nature', 'apple tree'),
  single('nature-oak', 'mdvl_nature_oak_01', 'nature', 'oak tree'),
  single('nature-pine', 'mdvl_nature_pine_01', 'nature', 'pine tree'),
  single('nature-deadtree', 'mdvl_nature_deadtree_01', 'nature', 'dead tree'),
  single('nature-bush', 'mdvl_nature_bush_01', 'nature', 'bush'),
  single('nature-fern', 'mdvl_nature_fern_01', 'nature', 'fern'),
  single('nature-flowers', 'mdvl_nature_flowers_01', 'nature', 'wild flowers'),
  single('nature-grass', 'mdvl_nature_grass_01', 'nature', 'grass tuft'),
  single('nature-rocks', 'mdvl_nature_rocks_01', 'nature', 'rocks'),
  single('nature-boulder', 'mdvl_nature_boulder_01', 'nature', 'boulder'),
  single('nature-rock-mossy', 'mdvl_nature_rock_mossy_01', 'nature', 'mossy rock'),
  single('nature-pebbles', 'mdvl_nature_pebbles_01', 'nature', 'pebbles'),
  single('nature-mushrooms', 'mdvl_nature_mushrooms_01', 'nature', 'mushrooms'),
  single('nature-log', 'mdvl_nature_log_01', 'nature', 'fallen log'),
  single('nature-lilypad', 'mdvl_nature_lilypad_01', 'nature', 'lilypad'),

  // Village and market dressing.
  single('village-stall', 'mdvl_village_stall_01', 'prop', 'market stall'),
  single('village-well', 'mdvl_village_well_01', 'prop', 'village well'),
  single('village-sign-inn', 'mdvl_village_sign_inn_01', 'prop', 'inn sign'),
  single('prop-bench', 'mdvl_props_public_bench_01', 'prop', 'public bench'),
  single('prop-signpost', 'mdvl_props_signpost_01', 'prop', 'signpost'),
  single('prop-fence-wood', 'mdvl_props_fence_wood_01', 'prop', 'wooden fence'),
  single('prop-wall-stone', 'mdvl_props_wall_stone_01', 'prop', 'stone wall'),
  single('prop-grave-marker', 'mdvl_props_grave_marker_01', 'prop', 'grave marker'),
  single('prop-tombstone', 'mdvl_props_tombstone_01', 'prop', 'tombstone'),
  single('prop-water-trough', 'mdvl_props_water_trough_01', 'prop', 'water trough'),
  single('interiors-anvil', 'mdvl_interiors_anvil_01', 'prop', 'anvil'),
  single('interiors-workbench', 'mdvl_interiors_workbench_01', 'prop', 'workbench'),
  single('interiors-chest', 'mdvl_interiors_chest_01', 'prop', 'chest'),
  single('interiors-lantern', 'mdvl_interiors_lantern_01', 'lamp', 'lantern'),
  single('interiors-woodpile', 'mdvl_interiors_woodpile_01', 'prop', 'woodpile'),
  single('weapons-rack', 'mdvl_weapons_rack_01', 'prop', 'weapon rack'),

  // Castle and tower kit.
  single('castle-curtain-gate', 'mdvl_castle_curtain_gate_01', 'building', 'castle gatehouse'),
  single('castle-gate-doors', 'mdvl_castle_gate_doors_01', 'building', 'castle gate doors'),
  single('castle-portcullis', 'mdvl_castle_portcullis_01', 'building', 'portcullis'),
  single('castle-tower-base', 'mdvl_castle_tower_round_base_01', 'building', 'round tower base'),
  single('castle-tower-mid', 'mdvl_castle_tower_round_mid_01', 'building', 'round tower mid'),
  single('castle-tower-top', 'mdvl_castle_tower_round_top_01', 'building', 'round tower top'),
  single('castle-tower-roof', 'mdvl_castle_tower_round_roof_01', 'building', 'round tower roof'),
  single('castle-banner', 'mdvl_castle_banner_01', 'prop', 'castle banner'),
  single('castle-brazier', 'mdvl_castle_brazier_01', 'lamp', 'brazier'),

  // Farm, camp and graveyard.
  single('farm-hay-bale', 'mdvl_farm_hay_bale_01', 'prop', 'hay bale'),
  single('farm-scarecrow', 'mdvl_farm_scarecrow_01', 'prop', 'scarecrow'),
  single('farm-chicken-coop', 'mdvl_farm_chicken_coop_01', 'prop', 'chicken coop'),
  single('farm-beehive', 'mdvl_farm_beehive_01', 'prop', 'beehive'),
  single('farm-feed-trough', 'mdvl_farm_feed_trough_01', 'prop', 'feed trough'),
  single('farm-milking-stool', 'mdvl_farm_milking_stool_01', 'prop', 'milking stool'),
  single('farm-furrow', 'mdvl_farm_furrow_01', 'prop', 'field furrow'),
  single('market-produce-crate', 'mdvl_food_produce_crate_01', 'prop', 'produce crate'),
  single('market-scales', 'mdvl_food_scales_01', 'prop', 'market scales'),
  single('market-grain-sack', 'mdvl_food_grain_sack_01', 'prop', 'grain sack'),
  single('market-herb-bundle', 'mdvl_food_herb_bundle_01', 'prop', 'herb bundle'),
  single('market-coin-stack', 'mdvl_food_coin_stack_01', 'prop', 'coin stack'),
  single('camp-tent', 'mdvl_camp_ridge_tent_01', 'prop', 'ridge tent'),
  single('camp-firewood', 'mdvl_camp_pack_load_firewood_01', 'prop', 'firewood load'),
  single('graveyard-headstone', 'mdvl_graveyard_headstone_skull_01', 'prop', 'skull headstone'),
  single('graveyard-leaning-slab', 'mdvl_graveyard_leaning_slab_01', 'prop', 'leaning slab'),
  single('graveyard-railing', 'mdvl_graveyard_railing_straight_01', 'prop', 'graveyard railing'),
  single('graveyard-wall', 'mdvl_graveyard_wall_straight_01', 'prop', 'graveyard wall'),
  single('dungeon-arch', 'mdvl_dungeon_arch_01', 'prop', 'ruined arch'),
  single('dungeon-pillar', 'mdvl_dungeon_pillar_01', 'prop', 'ruined pillar'),
  single('dungeon-rubble', 'mdvl_dungeon_rubble_01', 'prop', 'rubble'),
  single('dungeon-wall-torch', 'mdvl_dungeon_wall_torch_01', 'lamp', 'wall torch'),
];


/** Stepped round tower composed from the castle kit at Ledger Tower metrics. */
const LEDGER_TOWER: CompositeCatalogEntry = {
  kind: 'composite',
  key: 'castle-tower-ledger',
  title: 'ledger round tower',
  group: 'building',
  parts: [
    {
      model: 'mdvl_castle_tower_round_base_01',
      x: 0,
      y: 0,
      z: 0,
      sx: 16 / 4.08,
      sy: 26 / 2.4,
      sz: 16 / 4.08,
    },
    {
      model: 'mdvl_castle_tower_round_mid_01',
      x: 0,
      y: 26,
      z: 0,
      sx: 11 / 3.616,
      sy: 13 / 2.4,
      sz: 11 / 3.616,
    },
    {
      model: 'mdvl_castle_tower_round_roof_01',
      x: 0,
      y: 39,
      z: 0,
      sx: 6 / 4.26,
      sy: 9 / 2.45,
      sz: 6 / 4.26,
    },
  ],
  customTriangles: [],
};

const CATALOG: readonly CatalogEntry[] = [
  ...SINGLES,
  ...HOUSE_SPECS.map((spec) => buildHouse(spec)),
  LEDGER_TOWER,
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

interface RawTriangle {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly color: number;
}

interface RawGeometry {
  readonly vertices: readonly number[];
  readonly triangles: readonly RawTriangle[];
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

/** Decode one GLB into raw world-space triangles with palette-mapped colours. */
function decodeRaw(bytes: Uint8Array, group: PaletteGroup): RawGeometry {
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
  const triangles: RawTriangle[] = [];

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
        const mappedColors = new Map<string, number>();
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
          const rgbKey = `${rgb[0]},${rgb[1]},${rgb[2]}`;
          let color = mappedColors.get(rgbKey);
          if (color === undefined) {
            color = mapColor(rgb, group);
            mappedColors.set(rgbKey, color);
          }
          triangles.push({
            a: baseVertex + i0,
            b: baseVertex + i1,
            c: baseVertex + i2,
            color,
          });
        }
      }
    }
    for (const child of node.children ?? []) visit(child, matrix);
  };
  for (const root of rootNodes) visit(root, IDENTITY);
  return { vertices, triangles };
}

/** Centre on X/Z, rest base at y = 0, dedupe vertices and keep triangle colours. */
function normalizeGeometry(raw: RawGeometry): BakedModel {
  const { vertices, triangles } = raw;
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

function bakeSingle(bytes: Uint8Array, group: PaletteGroup): BakedModel {
  return normalizeGeometry(decodeRaw(bytes, group));
}

function appendTransformed(
  outVertices: number[],
  outTriangles: RawTriangle[],
  raw: RawGeometry,
  part: CompositePart,
): void {
  const sx = part.sx ?? 1;
  const sy = part.sy ?? 1;
  const sz = part.sz ?? 1;
  const rotY = part.rotY ?? 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const base = outVertices.length / 3;
  for (let i = 0; i < raw.vertices.length; i += 3) {
    const x = (raw.vertices[i] ?? 0) * sx;
    const y = (raw.vertices[i + 1] ?? 0) * sy;
    const z = (raw.vertices[i + 2] ?? 0) * sz;
    outVertices.push(x * cos + z * sin + part.x, y + part.y, -x * sin + z * cos + part.z);
  }
  for (const triangle of raw.triangles) {
    outTriangles.push({
      a: base + triangle.a,
      b: base + triangle.b,
      c: base + triangle.c,
      color: triangle.color,
    });
  }
}

function bakeComposite(
  entry: CompositeCatalogEntry,
  fileCache: ReadonlyMap<string, Uint8Array>,
): { baked: BakedModel; sources: readonly SourceModel[] } {
  const vertices: number[] = [];
  const triangles: RawTriangle[] = [];
  const sources: SourceModel[] = [];
  const seenSource = new Set<string>();
  for (const part of entry.parts) {
    const source = requireSource(part.model);
    if (!seenSource.has(part.model)) {
      seenSource.add(part.model);
      sources.push(source);
    }
    const bytes = fileCache.get(part.model);
    if (!bytes) throw new Error(`Missing cached GLB bytes for ${part.model}`);
    const raw = decodeRaw(bytes, part.group ?? entry.group);
    appendTransformed(vertices, triangles, raw, part);
  }
  for (const custom of entry.customTriangles) {
    const color = PALETTE_INDEX.get(custom.colorKey);
    if (color === undefined) throw new Error(`Unknown custom triangle colour ${custom.colorKey}`);
    const base = vertices.length / 3;
    for (const point of custom.points) vertices.push(point[0], point[1], point[2]);
    triangles.push({ a: base, b: base + 1, c: base + 2, color });
  }
  return { baked: normalizeGeometry({ vertices, triangles }), sources };
}

function sourcePage(packFolder: string): string {
  return `${COLLECTION_PAGE}#${packFolder.toLowerCase().replace(/_/g, '-')}`;
}

function titleFor(entry: CatalogEntry): string {
  if (entry.kind === 'single') {
    return `${entry.title} (${requireSource(entry.model).model}.glb)`;
  }
  return entry.title;
}

function creditLine(entry: CatalogEntry, packTitle: string): string {
  return `${titleFor(entry)} from ${packTitle} by Avramania, CC0 1.0.`;
}

async function main(): Promise<void> {
  await mkdir(dirname(BAKED_PATH), { recursive: true });
  const models: Record<string, BakedModel> = {};
  const manifestModels: Record<string, unknown>[] = [];
  const fileCache = new Map<string, Uint8Array>();
  let totalBytes = 0;
  let totalTriangles = 0;

  for (const entry of CATALOG) {
    let baked: BakedModel;
    let sourceModels: SourceModel[];
    if (entry.kind === 'single') {
      const source = requireSource(entry.model);
      if (!fileCache.has(entry.model)) {
        fileCache.set(entry.model, new Uint8Array(await readFile(source.file)));
      }
      const bytes = fileCache.get(entry.model) ?? new Uint8Array();
      baked = bakeSingle(bytes, entry.group);
      sourceModels = [source];
      totalBytes += sourceModels.reduce(
        (sum, item) => sum + (fileCache.get(item.model)?.byteLength ?? 0),
        0,
      );
    } else {
      for (const part of entry.parts) {
        if (!fileCache.has(part.model)) {
          fileCache.set(part.model, new Uint8Array(await readFile(requireSource(part.model).file)));
        }
      }
      const composite = bakeComposite(entry, fileCache);
      baked = composite.baked;
      sourceModels = composite.sources;
      totalBytes += sourceModels.reduce((sum, item) => {
        const bytes = fileCache.get(item.model);
        return sum + (bytes?.byteLength ?? 0);
      }, 0);
    }
    const primary = sourceModels[0];
    if (!primary) throw new Error(`No source models for ${entry.key}`);
    const packTitle = [...new Set(sourceModels.map((item) => item.packTitle))].join(' + ');
    const digest = createHash('sha256');
    for (const item of sourceModels) {
      const bytes = fileCache.get(item.model);
      if (bytes) digest.update(bytes);
    }
    const sha256 = digest.digest('hex');
    const bytes = sourceModels.reduce(
      (sum, item) => sum + (fileCache.get(item.model)?.byteLength ?? 0),
      0,
    );
    models[entry.key] = baked;
    totalTriangles += baked.triangles;
    const paletteKeys = [...new Set(baked.colors.map((index) => PALETTE[index]?.key ?? '?'))].sort();
    manifestModels.push({
      key: entry.key,
      sourceId:
        entry.kind === 'single'
          ? `avramania:${primary.packFolder}/${primary.model}`
          : `avramania-composite:${sourceModels.map((item) => item.model).join('+')}`,
      title: entry.kind === 'single' ? primary.model : entry.key,
      kit: packTitle,
      author: 'Avramania',
      licence: 'CC0-1.0',
      licenceUrl: LICENCE_URL,
      sourceUrl: COLLECTION_PAGE,
      page: sourcePage(primary.packFolder),
      creatorUrl: COLLECTION_CREATOR,
      credit: creditLine(entry, packTitle),
      file: `src/world/assets/city-models.json#${entry.key}`,
      sources:
        entry.kind === 'single'
          ? [`${primary.packFolder}/glTF/${primary.model}.glb`]
          : sourceModels.map((item) => `${item.packFolder}/glTF/${item.model}.glb`),
      composite: entry.kind === 'composite',
      sha256,
      bytes,
      triangles: baked.triangles,
      dimensions: { width: baked.width, height: baked.height, depth: baked.depth },
      palette: paletteKeys,
    });
    console.info(
      `${entry.key}: ${baked.triangles} tris, ${baked.width}x${baked.depth}x${baked.height}, palette=${paletteKeys.join(',')}`,
    );
  }

  await writeFile(BAKED_PATH, JSON.stringify({ version: 1, models }));
  await writeFile(
    MANIFEST_PATH,
    JSON.stringify(
      {
        version: 1,
        generator: 'apps/web/scripts/bake-assets.ts',
        source:
          'Official Avramania Free Low-Poly Medieval Collection (215 CC0 Models), ' +
          'downloaded from https://avramania.itch.io/free-collection',
        licence: 'CC0-1.0',
        licenceUrl: LICENCE_URL,
        creatorUrl: COLLECTION_CREATOR,
        modelCount: manifestModels.length,
        totalTriangles,
        models: manifestModels,
      },
      null,
      2,
    ) + '\n',
  );
  console.info(
    `baked ${manifestModels.length} models, ${totalTriangles} triangles, ` +
      `${manifestModels.filter((model) => model.composite === true).length} composites, ` +
      `${(totalBytes / 1024).toFixed(1)} KiB referenced source GLBs`,
  );
}

await main();
