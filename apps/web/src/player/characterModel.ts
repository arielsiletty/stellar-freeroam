import {
  AnimationMixer,
  Box3,
  Color,
  DoubleSide,
  Group,
  LoopRepeat,
  Mesh,
  MeshLambertMaterial,
  Vector3,
  type AnimationAction,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { config } from '@core/config';
import { GeometryBuilder } from '@core/geometryBuilder';

/** High-level animation state mirrored from the character animator. */
export type CharacterVisualState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'land'
  | 'interact'
  | 'riding'
  | 'flying';

/** Pose parameters written by the animator and read by the model. */
export interface CharacterPose {
  x: number;
  /** Feet height (capsule centre minus half height). */
  y: number;
  z: number;
  yaw: number;
  /** Normalised gait phase in radians for limb swing. */
  swing: number;
  legSwing: number;
  armSwing: number;
  /** Forward raise for both arms while jumping or falling. */
  armRaise: number;
  /** Additional forward raise for the right arm (interaction reach). */
  armRaiseRight: number;
  /** Outward arm spread while falling. */
  armSpread: number;
  /** Outward leg spread while falling. */
  legSpread: number;
  /** Knee bend for legs while airborne or landing. */
  legBend: number;
  /** Vertical body bob in metres. */
  bob: number;
  squashY: number;
  squashXZ: number;
  /** True while seated on the horse mount. */
  mounted: boolean;
  /** Horse gallop phase in radians. */
  horsePhase: number;
  /** Horse limb swing amplitude in radians (0 at rest). */
  horseSwing: number;
  /** Wing spread factor: 0 folded, 1 fully open. */
  wingSpread: number;
  /** Wing flap offset in radians around the spread pose. */
  wingFlap: number;
  /** Continuous wing phase in radians for feather tip follow-through. */
  wingPhase: number;
  /** Forward body pitch in radians (positive leans toward local -Z). */
  pitch: number;
  /** Banking roll in radians into turns (positive banks right). */
  bank: number;
  /** Clip state used by the rigged avatar. */
  visualState: CharacterVisualState;
}

// Construction ratios (not gameplay tuning): proportions within configured sizes.
const HALF = 0.5;
const SLEEVE_FRACTION = 0.44;
const FOREARM_FRACTION = 0.56;
const FOREARM_OVERLAP = 0.72;
const ARM_THIN = 0.85;
const SHOE_HEIGHT_FRACTION = 0.32;
const LEG_DEPTH_FRACTION = 0.85;
const BODY_SHADE = 0.72;
const STRIPE_HEIGHT_FRACTION = 0.18;
const STRIPE_DEPTH = 0.02;
const HEAD_DEPTH_FRACTION = 0.9;
const BODY_PIVOT_FRACTION = 0.62;

// Wing construction ratios and pose constants (visual proportions only).
const WING_TIP_START_FRACTION = 0.32;
const WING_ROOT_HALF_FRACTION = 0.12;
const WING_MID_FRACTION = 0.55;
const WING_SHOULDER_FRACTION = 0.86;
const WING_SHOULDER_WIDTH = 0.52;
const WING_FOLDED_YAW = 1.32;
const WING_OPEN_YAW = 0.1;
const WING_FOLDED_LIFT = -1.04;
const WING_OPEN_LIFT = 0.34;
const WING_TIP_FOLLOW_THRESHOLD = 0.0;
const WING_TIP_FOLLOW_AMOUNT = 0.16;
const WING_EMISSIVE_COLOR = 0xfff0d0;
const WING_EMISSIVE_INTENSITY = 0.42;

/** One feather within a wing mesh; offsets and lengths are span fractions. */
interface WingFeatherSpec {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly length: number;
  readonly widthScale: number;
  readonly tone: number;
  readonly accent?: boolean;
}

// Inner coverts: short, upright feathers near the wing root.
const WING_INNER_FEATHERS: readonly WingFeatherSpec[] = [
  { x: 0.012, y: 0.02, angle: 1.0, length: 0.43, widthScale: 0.88, tone: 0.94 },
  { x: 0.07, y: 0.022, angle: 0.68, length: 0.5, widthScale: 1.0, tone: 0.97 },
  { x: 0.12, y: 0.008, angle: 0.34, length: 0.57, widthScale: 1.0, tone: 1.0 },
  { x: 0.15, y: -0.012, angle: 0.04, length: 0.59, widthScale: 0.92, tone: 0.95 },
  { x: 0.035, y: -0.035, angle: -0.5, length: 0.33, widthScale: 0.74, tone: 1.0, accent: true },
];

// Outer flight feathers: long primaries that fan wide when open.
const WING_OUTER_FEATHERS: readonly WingFeatherSpec[] = [
  { x: 0.0, y: 0.012, angle: -0.08, length: 0.68, widthScale: 0.9, tone: 1.0 },
  { x: -0.012, y: 0.0, angle: -0.34, length: 0.66, widthScale: 0.96, tone: 0.97 },
  { x: -0.028, y: -0.012, angle: -0.6, length: 0.58, widthScale: 0.94, tone: 0.94 },
  { x: -0.04, y: -0.024, angle: -0.86, length: 0.48, widthScale: 0.88, tone: 0.91 },
  { x: -0.046, y: -0.036, angle: -1.1, length: 0.37, widthScale: 0.78, tone: 0.9, accent: true },
];

// GLB drive clip names shipped in the Quaternius Female Casual asset.
const CLIP_IDLE = 'Female_Idle';
const CLIP_WALK = 'Female_Walk';
const CLIP_RUN = 'Female_Run';
const CLIP_JUMP = 'Female_Jump';
const CLIP_SIT = 'Female_Sitting';

interface ClipSpec {
  readonly name: string;
  readonly time: number | null;
}

function clipSpecFor(state: CharacterVisualState): ClipSpec {
  const character = config.character;
  switch (state) {
    case 'walk':
      return { name: CLIP_WALK, time: null };
    case 'run':
      return { name: CLIP_RUN, time: null };
    case 'jump':
      return { name: CLIP_JUMP, time: character.flyClipTime * 0.6 };
    case 'fall':
      return { name: CLIP_JUMP, time: character.fallClipTime };
    case 'flying':
      return { name: CLIP_JUMP, time: character.flyClipTime };
    case 'riding':
      return { name: CLIP_SIT, time: 0 };
    case 'idle':
    case 'land':
    case 'interact':
      return { name: CLIP_IDLE, time: null };
  }
}

interface AvatarMaterial extends Material {
  color?: Color;
  roughness?: number;
  metalness?: number;
  flatShading?: boolean;
}

function disposeObjectTree(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    const material: Material | Material[] = node.material;
    if (Array.isArray(material)) {
      for (const entry of material) materials.add(entry);
    } else {
      materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

// Horse construction ratios (visual proportions, not gameplay tuning).
const HORSE_COAT_SHADE = 0.84;
const HORSE_MUZZLE_SHADE = 0.64;
const NECK_WIDTH_FRACTION = 0.56;
const NECK_TILT = 0.34;
const NECK_NOD = 0.035;
const HEAD_TILT = 0.72;
const HEAD_MUZZLE_OFFSET = 0.95;
const HEAD_MUZZLE_SCALE_X = 0.78;
const HEAD_MUZZLE_SCALE_Y = 0.62;
const HEAD_MUZZLE_DEPTH = 0.35;
const EAR_OFFSET_X = 0.28;
const EAR_WIDTH = 0.06;
const EAR_HEIGHT = 0.14;
const EAR_DEPTH = 0.07;
const TAIL_TILT = 0.55;
const TAIL_SWAY = 0.08;
const TAIL_SWAY_RATE = 0.5;
const LEG_PIVOT_LIFT = 0.15;
const HORSE_LEG_DEPTH_FRACTION = 0.85;
const HOOF_HEIGHT_FRACTION = 0.16;
const HOOF_WIDTH_SCALE = 1.08;
const GALLOP_LEG_OFFSET = 0.35;
const SADDLE_Z_OFFSET = 0.04;
const SADDLE_HEIGHT_FRACTION = 0.5;

/**
 * Player model: an MCP-sourced rigged low-poly avatar (Quaternius Female
 * Casual, CC0) recoloured to the player's chosen body colour, animated with
 * its bundled clips, plus procedural low-poly angel wings that fold on the
 * ground and spread/flap in flight. A rounded fallback figure renders while
 * the GLB loads or if it is unavailable. The procedural horse mount remains.
 * Local forward is -Z; `applyPose` performs no allocations.
 */
export class CharacterModel {
  readonly group = new Group();
  private readonly squashGroup = new Group();
  private readonly tiltGroup = new Group();
  private readonly humanRoot = new Group();
  private readonly fallbackGroup = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly legL = new Group();
  private readonly legR = new Group();

  // Procedural wings: mirrored roots with independently flexing outer feathers.
  private readonly wingL = new Group();
  private readonly wingR = new Group();
  private readonly wingTipL = new Group();
  private readonly wingTipR = new Group();

  // Horse mount parts: four articulated legs, neck/head and tail.
  private readonly horseGroup = new Group();
  private readonly legFrontL = new Group();
  private readonly legFrontR = new Group();
  private readonly legBackL = new Group();
  private readonly legBackR = new Group();
  private readonly horseNeck = new Group();
  private readonly horseTail = new Group();

  private readonly geometries: BufferGeometry[] = [];
  private readonly material: Material;
  private readonly wingMaterial: MeshLambertMaterial;

  // Rigged avatar state (populated asynchronously from the bundled GLB).
  private avatarPivot: Group | null = null;
  private mixer: AnimationMixer | null = null;
  private readonly actions = new Map<string, AnimationAction>();
  private currentClipName = '';
  private pendingVisualState: CharacterVisualState = 'idle';
  private disposed = false;

  constructor(bodyColor: number) {
    const character = config.character;
    const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.material = material;
    this.wingMaterial = new MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      side: DoubleSide,
      emissive: new Color(WING_EMISSIVE_COLOR),
      emissiveIntensity: WING_EMISSIVE_INTENSITY,
    });
    this.group.name = 'player-character';
    this.group.add(this.squashGroup);

    // Tilt pivot around the torso so flight pitch and banking look natural.
    const pivotHeight = character.avatarHeight * BODY_PIVOT_FRACTION;
    this.tiltGroup.position.y = pivotHeight;
    this.humanRoot.position.y = -pivotHeight;
    this.tiltGroup.add(this.humanRoot);
    this.squashGroup.add(this.tiltGroup);

    this.fallbackGroup.name = 'player-fallback';
    this.humanRoot.add(this.fallbackGroup);
    this.buildHorse(material);
    this.group.add(this.horseGroup);

    const body = new Color(bodyColor);
    const bodyShaded = body.clone().multiplyScalar(BODY_SHADE);
    const skin = new Color(character.skinColor);
    const shoe = new Color(character.shoeColor);
    const accent = new Color(character.accentColor);

    const hipY = character.legLength;
    const torsoCenterY = hipY + character.torsoHeight * HALF;

    const torsoBuilder = new GeometryBuilder();
    torsoBuilder.addBox(
      0,
      torsoCenterY,
      0,
      character.torsoWidth,
      character.torsoHeight,
      character.torsoDepth,
      body,
    );
    torsoBuilder.addBox(
      0,
      hipY + character.torsoHeight * (1 - STRIPE_HEIGHT_FRACTION * HALF),
      0,
      character.torsoWidth,
      character.torsoHeight * STRIPE_HEIGHT_FRACTION,
      character.torsoDepth + STRIPE_DEPTH,
      accent,
    );
    const torso = new Mesh(torsoBuilder.build(), material);
    torso.name = 'torso';
    this.register(torso);
    this.fallbackGroup.add(torso);

    const headBuilder = new GeometryBuilder();
    headBuilder.addBox(
      0,
      character.headCenterY,
      0,
      character.headSize,
      character.headSize,
      character.headSize * HEAD_DEPTH_FRACTION,
      skin,
    );
    const head = new Mesh(headBuilder.build(), material);
    head.name = 'head';
    this.register(head);
    this.fallbackGroup.add(head);

    const shoulderY = hipY + character.torsoHeight;
    const armPivotX = character.shoulderSpacing;
    this.buildArm(this.armL, -armPivotX, shoulderY, body, skin, material);
    this.buildArm(this.armR, armPivotX, shoulderY, body, skin, material);
    this.fallbackGroup.add(this.armL, this.armR);

    const hipX = character.hipSpacing;
    this.buildLeg(this.legL, -hipX, hipY, bodyShaded, shoe, material);
    this.buildLeg(this.legR, hipX, hipY, bodyShaded, shoe, material);
    this.fallbackGroup.add(this.legL, this.legR);

    this.buildWings();
    this.loadAvatar(body);
  }

  private loadAvatar(bodyColor: Color): void {
    if (import.meta.env.MODE === 'test') return;
    const loader = new GLTFLoader();
    const base = import.meta.env.BASE_URL || '/';
    const assetUrl = `${base}${config.character.avatarAssetUrl}`;
    const url =
      typeof window !== 'undefined' && typeof window.location !== 'undefined'
        ? new URL(assetUrl, window.location.href).href
        : assetUrl;
    loader.load(
      url,
      (gltf) => {
        if (this.disposed) {
          disposeObjectTree(gltf.scene);
          return;
        }
        this.attachAvatar(gltf, bodyColor);
      },
      undefined,
      (error: unknown) => {
        console.warn('Player avatar GLB unavailable; keeping the procedural fallback.', error);
      },
    );
  }

  private attachAvatar(gltf: GLTF, bodyColor: Color): void {
    const character = config.character;
    const model = gltf.scene;
    model.name = 'player-avatar-model';
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = true;
      node.frustumCulled = false;
      const assign = (material: Material): void => {
        const avatarMaterial = material as AvatarMaterial;
        if (avatarMaterial.name === 'Shirt' && avatarMaterial.color) {
          avatarMaterial.color.copy(bodyColor);
        }
        avatarMaterial.roughness = 0.92;
        avatarMaterial.metalness = 0;
        avatarMaterial.flatShading = true;
        avatarMaterial.needsUpdate = true;
      };
      if (Array.isArray(node.material)) {
        for (const material of node.material) assign(material);
      } else {
        assign(node.material);
      }
    });

    const bounds = new Box3().setFromObject(model);
    const size = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const scale = size.y > 0 ? character.avatarHeight / size.y : 1;

    const pivot = new Group();
    pivot.name = 'player-avatar';
    pivot.rotation.y = Math.PI;
    pivot.scale.setScalar(scale);
    model.position.set(-center.x, -bounds.min.y, -center.z);
    pivot.add(model);
    this.humanRoot.add(pivot);
    this.avatarPivot = pivot;

    this.mixer = new AnimationMixer(model);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setLoop(LoopRepeat, Infinity);
      action.setEffectiveWeight(0);
      action.play();
      this.actions.set(clip.name, action);
    }
    this.fallbackGroup.visible = false;
    this.updateClip(this.pendingVisualState, true);
  }

  private buildWings(): void {
    const character = config.character;
    const span = character.wingSpan;
    const width = character.wingFeatherWidth;
    const tipStart = span * WING_TIP_START_FRACTION;

    this.wingR.name = 'wing-right';
    this.wingL.name = 'wing-left';
    this.wingR.position.set(character.wingShoulderSpacing, character.wingShoulderHeight, character.wingBackOffset);
    this.wingL.position.set(-character.wingShoulderSpacing, character.wingShoulderHeight, character.wingBackOffset);
    this.wingTipR.name = 'wing-right-tip';
    this.wingTipL.name = 'wing-left-tip';
    this.wingTipR.position.set(tipStart, 0, 0);
    this.wingTipL.position.set(-tipStart, 0, 0);

    const innerR = this.buildFeatherMesh(WING_INNER_FEATHERS, false, tipStart, span, width);
    const outerR = this.buildFeatherMesh(WING_OUTER_FEATHERS, true, tipStart, span, width);
    const innerL = this.buildFeatherMesh(WING_INNER_FEATHERS, false, tipStart, span, width, true);
    const outerL = this.buildFeatherMesh(WING_OUTER_FEATHERS, true, tipStart, span, width, true);
    innerR.name = 'wing-inner-right';
    outerR.name = 'wing-outer-right';
    innerL.name = 'wing-inner-left';
    outerL.name = 'wing-outer-left';
    this.wingTipR.add(outerR);
    this.wingTipL.add(outerL);
    this.wingR.add(innerR, this.wingTipR);
    this.wingL.add(innerL, this.wingTipL);
    this.humanRoot.add(this.wingR, this.wingL);
    this.setWingPose(config.animation.wingFoldSpread, 0, 0);
  }

  private buildFeatherMesh(
    feathers: readonly WingFeatherSpec[],
    outer: boolean,
    tipStart: number,
    span: number,
    width: number,
    mirror = false,
  ): Mesh {
    const character = config.character;
    const base = new Color(character.wingColor);
    const tipColor = new Color(character.wingTipColor);
    const accent = new Color(character.wingAccentColor);
    const builder = new GeometryBuilder();
    const originX = outer ? tipStart : 0;

    for (let i = 0; i < feathers.length; i += 1) {
      const feather = feathers[i];
      if (!feather) continue;
      const cos = Math.cos(feather.angle);
      const sin = Math.sin(feather.angle);
      const perpX = -sin;
      const perpY = cos;
      const ox = feather.x * span - originX;
      const oy = feather.y * span;
      const length = feather.length * span;
      const halfWidth = width * feather.widthScale * HALF;
      const halfRoot = width * WING_ROOT_HALF_FRACTION * HALF;
      const midX = ox + cos * length * WING_MID_FRACTION;
      const midY = oy + sin * length * WING_MID_FRACTION;
      const shX = ox + cos * length * WING_SHOULDER_FRACTION;
      const shY = oy + sin * length * WING_SHOULDER_FRACTION;
      const tipX = ox + cos * length;
      const tipY = oy + sin * length;
      const z = (outer ? 0.004 : 0.012) + i * 0.0012;

      const shade = feather.tone;
      const primary = feather.accent ? accent : base;
      const baseColor = primary.clone().multiplyScalar(shade);
      const tipShade = feather.accent ? accent : tipColor;
      const featherTip = tipShade.clone().multiplyScalar(shade);

      // Leaf-shaped feather: narrow root, broad mid, rounded shoulder, short tip.
      const shHalf = halfWidth * WING_SHOULDER_WIDTH;
      const rootL = { x: ox + perpX * halfRoot, y: oy + perpY * halfRoot };
      const rootR = { x: ox - perpX * halfRoot, y: oy - perpY * halfRoot };
      const midL = { x: midX + perpX * halfWidth, y: midY + perpY * halfWidth };
      const midR = { x: midX - perpX * halfWidth, y: midY - perpY * halfWidth };
      const shL = { x: shX + perpX * shHalf, y: shY + perpY * shHalf };
      const shR = { x: shX - perpX * shHalf, y: shY - perpY * shHalf };
      const emit = (a: typeof rootL, b: typeof rootL, c: typeof rootL, color: Color): void => {
        if (mirror) {
          // Mirror positions and swap winding so the left wing keeps outward normals.
          builder.addTriangle(-a.x, a.y, z, -c.x, c.y, z, -b.x, b.y, z, color);
        } else {
          builder.addTriangle(a.x, a.y, z, b.x, b.y, z, c.x, c.y, z, color);
        }
      };
      emit(rootL, rootR, midR, baseColor);
      emit(rootL, midR, midL, baseColor);
      emit(midL, midR, shR, featherTip);
      emit(midL, shR, shL, featherTip);
      emit(shL, shR, { x: tipX, y: tipY }, featherTip);
    }

    const geometry = builder.build();
    this.geometries.push(geometry);
    return new Mesh(geometry, this.wingMaterial);
  }

  /** Advance the skeletal mixer by one fixed step (no-op before GLB loads). */
  advance(dt: number): void {
    if (this.mixer) this.mixer.update(dt);
  }

  private updateClip(state: CharacterVisualState, immediate: boolean): void {
    const mixer = this.mixer;
    if (!mixer) return;
    const spec = clipSpecFor(state);
    const next = this.actions.get(spec.name);
    if (!next) return;

    if (spec.name === this.currentClipName) {
      if (spec.time !== null) next.time = spec.time;
      return;
    }
    const previous = this.currentClipName ? this.actions.get(this.currentClipName) : undefined;
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.setLoop(LoopRepeat, Infinity);
    if (spec.time !== null) {
      next.clampWhenFinished = true;
      next.play();
      next.time = spec.time;
      next.paused = true;
    } else {
      next.clampWhenFinished = false;
      next.paused = false;
      next.play();
    }
    if (previous && previous !== next) {
      if (immediate) {
        previous.stop();
        previous.setEffectiveWeight(0);
      } else {
        previous.fadeOut(config.animation.blendTime);
        next.fadeIn(config.animation.blendTime);
      }
    }
    this.currentClipName = spec.name;
    mixer.update(0);
  }

  private setWingPose(spread: number, flap: number, phase: number): void {
    const anim = config.animation;
    const clamped = spread < 0 ? 0 : spread > 1 ? 1 : spread;
    const lift = WING_FOLDED_LIFT + (WING_OPEN_LIFT - WING_FOLDED_LIFT) * clamped + flap;
    const yaw = WING_FOLDED_YAW + (WING_OPEN_YAW - WING_FOLDED_YAW) * clamped;
    this.wingR.rotation.set(0, -yaw, lift);
    this.wingL.rotation.set(0, yaw, -lift);

    const follow =
      Math.sin(phase - WING_TIP_FOLLOW_THRESHOLD) * WING_TIP_FOLLOW_AMOUNT * clamped +
      flap * WING_TIP_FOLLOW_AMOUNT;
    const tipBend = -(1 - clamped) * anim.wingTipFoldBend + follow;
    this.wingTipR.rotation.z = tipBend;
    this.wingTipL.rotation.z = -tipBend;
  }

  private buildHorse(material: Material): void {
    const mount = config.mount;
    const coat = new Color(mount.coatColor);
    const coatShaded = coat.clone().multiplyScalar(HORSE_COAT_SHADE);
    const coatDark = coat.clone().multiplyScalar(HORSE_MUZZLE_SHADE);
    const mane = new Color(mount.maneColor);
    const hoof = new Color(mount.hoofColor);
    const saddle = new Color(mount.saddleColor);

    this.horseGroup.name = 'player-horse';
    this.horseGroup.visible = false;

    const bodyBottom = mount.bodyCenterY - mount.bodyHeight * HALF;
    const bodyTop = mount.bodyCenterY + mount.bodyHeight * HALF;

    const bodyBuilder = new GeometryBuilder();
    bodyBuilder.addBox(
      0,
      mount.bodyCenterY,
      0,
      mount.bodyWidth,
      mount.bodyHeight,
      mount.bodyLength,
      coat,
    );
    bodyBuilder.addBox(
      0,
      bodyTop + mount.saddleHeightDelta * SADDLE_HEIGHT_FRACTION,
      SADDLE_Z_OFFSET,
      mount.saddleWidth,
      mount.saddleHeightDelta,
      mount.saddleLength,
      saddle,
    );
    const body = new Mesh(bodyBuilder.build(), material);
    body.name = 'horse-body';
    this.register(body);
    this.horseGroup.add(body);

    // Neck leans forward from the chest with a dark mane ridge along the back.
    this.horseNeck.name = 'horse-neck';
    this.horseNeck.position.set(
      0,
      bodyTop - mount.neckDepth * 0.25,
      -mount.bodyLength * HALF + mount.neckDepth * HALF,
    );
    this.horseNeck.rotation.x = -NECK_TILT;
    const neckWidth = mount.bodyWidth * NECK_WIDTH_FRACTION;
    const neckBuilder = new GeometryBuilder();
    neckBuilder.addBox(
      0,
      mount.neckHeight * HALF,
      0,
      neckWidth,
      mount.neckHeight,
      mount.neckDepth,
      coatShaded,
    );
    neckBuilder.addBox(
      0,
      mount.neckHeight * 0.42,
      mount.neckDepth * 0.38,
      neckWidth * 1.04,
      mount.neckHeight * 0.8,
      mount.neckDepth * 0.34,
      mane,
    );
    const neck = new Mesh(neckBuilder.build(), material);
    neck.name = 'horse-neck-mesh';
    this.register(neck);
    this.horseNeck.add(neck);

    const headGroup = new Group();
    headGroup.name = 'horse-head';
    headGroup.position.set(0, mount.neckHeight, 0);
    headGroup.rotation.x = HEAD_TILT;
    const headBuilder = new GeometryBuilder();
    headBuilder.addBox(
      0,
      0,
      -mount.headDepth * HALF * 0.75,
      mount.headWidth,
      mount.headHeight,
      mount.headDepth,
      coatShaded,
    );
    headBuilder.addBox(
      0,
      -mount.headHeight * 0.15,
      -mount.headDepth * HEAD_MUZZLE_OFFSET,
      mount.headWidth * HEAD_MUZZLE_SCALE_X,
      mount.headHeight * HEAD_MUZZLE_SCALE_Y,
      mount.headDepth * HEAD_MUZZLE_DEPTH,
      coatDark,
    );
    headBuilder.addBox(
      -mount.headWidth * EAR_OFFSET_X,
      mount.headHeight * HALF + EAR_HEIGHT * HALF,
      0,
      EAR_WIDTH,
      EAR_HEIGHT,
      EAR_DEPTH,
      mane,
    );
    headBuilder.addBox(
      mount.headWidth * EAR_OFFSET_X,
      mount.headHeight * HALF + EAR_HEIGHT * HALF,
      0,
      EAR_WIDTH,
      EAR_HEIGHT,
      EAR_DEPTH,
      mane,
    );
    const head = new Mesh(headBuilder.build(), material);
    head.name = 'horse-head-mesh';
    this.register(head);
    headGroup.add(head);
    this.horseNeck.add(headGroup);
    this.horseGroup.add(this.horseNeck);

    // Tail trails from the rump and sways gently with the gallop.
    this.horseTail.name = 'horse-tail';
    this.horseTail.position.set(
      0,
      bodyTop - mount.neckDepth * 0.35,
      mount.bodyLength * HALF - 0.04,
    );
    this.horseTail.rotation.x = TAIL_TILT;
    const tailBuilder = new GeometryBuilder();
    tailBuilder.addBox(
      0,
      -mount.tailLength * HALF,
      mount.tailLength * 0.16,
      mount.legWidth * 0.65,
      mount.tailLength,
      mount.legWidth * 0.75,
      mane,
    );
    const tail = new Mesh(tailBuilder.build(), material);
    tail.name = 'horse-tail-mesh';
    this.register(tail);
    this.horseTail.add(tail);
    this.horseGroup.add(this.horseTail);

    const legPivotY = bodyBottom + mount.legWidth * LEG_PIVOT_LIFT;
    this.buildHorseLeg(this.legFrontL, -mount.legSpacingX, legPivotY, -mount.legSpacingZ, coatShaded, hoof, material);
    this.buildHorseLeg(this.legFrontR, mount.legSpacingX, legPivotY, -mount.legSpacingZ, coatShaded, hoof, material);
    this.buildHorseLeg(this.legBackL, -mount.legSpacingX, legPivotY, mount.legSpacingZ, coatShaded, hoof, material);
    this.buildHorseLeg(this.legBackR, mount.legSpacingX, legPivotY, mount.legSpacingZ, coatShaded, hoof, material);
    this.horseGroup.add(this.legFrontL, this.legFrontR, this.legBackL, this.legBackR);
  }

  private buildHorseLeg(
    pivot: Group,
    x: number,
    y: number,
    z: number,
    coat: Color,
    hoofColor: Color,
    material: Material,
  ): void {
    const mount = config.mount;
    pivot.name = 'horse-leg';
    pivot.position.set(x, y, z);
    const hoofHeight = mount.legLength * HOOF_HEIGHT_FRACTION;
    const builder = new GeometryBuilder();
    builder.addBox(
      0,
      -mount.legLength * HALF,
      0,
      mount.legWidth,
      mount.legLength,
      mount.legWidth * HORSE_LEG_DEPTH_FRACTION,
      coat,
    );
    builder.addBox(
      0,
      -mount.legLength + hoofHeight * HALF,
      -mount.legWidth * 0.08,
      mount.legWidth * HOOF_WIDTH_SCALE,
      hoofHeight,
      mount.legWidth * HORSE_LEG_DEPTH_FRACTION,
      hoofColor,
    );
    const mesh = new Mesh(builder.build(), material);
    mesh.name = 'horse-leg-mesh';
    this.register(mesh);
    pivot.add(mesh);
  }

  private buildArm(
    pivot: Group,
    x: number,
    shoulderY: number,
    sleeve: Color,
    skin: Color,
    material: Material,
  ): void {
    const character = config.character;
    pivot.name = x < 0 ? 'arm-left' : 'arm-right';
    pivot.position.set(x, shoulderY, 0);
    const sleeveLength = character.armLength * SLEEVE_FRACTION;
    const forearmLength = character.armLength * FOREARM_FRACTION;
    const builder = new GeometryBuilder();
    builder.addBox(
      0,
      -sleeveLength * HALF,
      0,
      character.armWidth,
      sleeveLength,
      character.armWidth,
      sleeve,
    );
    builder.addBox(
      0,
      -character.armLength * FOREARM_OVERLAP,
      0,
      character.armWidth * ARM_THIN,
      forearmLength,
      character.armWidth * ARM_THIN,
      skin,
    );
    const mesh = new Mesh(builder.build(), material);
    mesh.name = 'arm-mesh';
    this.register(mesh);
    pivot.add(mesh);
  }

  private buildLeg(
    pivot: Group,
    x: number,
    hipY: number,
    legColor: Color,
    shoeColor: Color,
    material: Material,
  ): void {
    const character = config.character;
    pivot.name = x < 0 ? 'leg-left' : 'leg-right';
    pivot.position.set(x, hipY, 0);
    const shoeHeight = character.legWidth * SHOE_HEIGHT_FRACTION;
    const builder = new GeometryBuilder();
    builder.addBox(
      0,
      -character.legLength * HALF,
      0,
      character.legWidth,
      character.legLength,
      character.legWidth * LEG_DEPTH_FRACTION,
      legColor,
    );
    builder.addBox(
      0,
      -character.legLength + shoeHeight * HALF,
      -character.legWidth * HALF,
      character.legWidth,
      shoeHeight,
      character.legWidth,
      shoeColor,
    );
    const mesh = new Mesh(builder.build(), material);
    mesh.name = 'leg-mesh';
    this.register(mesh);
    pivot.add(mesh);
  }

  private register(mesh: Mesh): void {
    this.geometries.push(mesh.geometry);
  }

  /** Apply a pose to all parts. No allocations. */
  applyPose(pose: CharacterPose): void {
    this.group.position.set(pose.x, pose.y + pose.bob, pose.z);
    this.group.rotation.y = -pose.yaw;
    this.squashGroup.scale.set(pose.squashXZ, pose.squashY, pose.squashXZ);
    this.squashGroup.position.y = pose.mounted ? config.mount.saddleHeight : 0;
    this.tiltGroup.rotation.x = -pose.pitch;
    this.tiltGroup.rotation.z = -pose.bank;

    this.horseGroup.visible = pose.mounted;
    if (pose.mounted) {
      const swing = pose.horseSwing;
      const phase = pose.horsePhase;
      const front = Math.sin(phase) * swing;
      const frontRight = Math.sin(phase + GALLOP_LEG_OFFSET) * swing;
      const back = Math.sin(phase + Math.PI) * swing;
      const backRight = Math.sin(phase + Math.PI + GALLOP_LEG_OFFSET) * swing;
      this.legFrontL.rotation.x = front;
      this.legFrontR.rotation.x = frontRight;
      this.legBackL.rotation.x = back;
      this.legBackR.rotation.x = backRight;
      this.horseTail.rotation.x = TAIL_TILT + Math.sin(phase * TAIL_SWAY_RATE) * TAIL_SWAY;
      this.horseNeck.rotation.x = -NECK_TILT + Math.sin(phase) * NECK_NOD;
    }

    if (this.fallbackGroup.visible) {
      const legSwing = Math.sin(pose.swing) * pose.legSwing;
      const armSwing = Math.sin(pose.swing) * pose.armSwing;
      this.armL.rotation.x = armSwing + pose.armRaise;
      this.armR.rotation.x = -armSwing + pose.armRaise + pose.armRaiseRight;
      this.armL.rotation.z = -pose.armSpread;
      this.armR.rotation.z = pose.armSpread;
      this.legL.rotation.x = -legSwing + pose.legBend;
      this.legR.rotation.x = legSwing + pose.legBend;
      this.legL.rotation.z = -pose.legSpread;
      this.legR.rotation.z = pose.legSpread;
    }

    this.setWingPose(pose.wingSpread, pose.wingFlap, pose.wingPhase);
    this.pendingVisualState = pose.visualState;
    this.updateClip(pose.visualState, false);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    if (this.avatarPivot) {
      this.avatarPivot.removeFromParent();
      disposeObjectTree(this.avatarPivot);
      this.avatarPivot = null;
    }
    for (let i = 0; i < this.geometries.length; i += 1) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;
    this.material.dispose();
    this.wingMaterial.dispose();
    this.group.removeFromParent();
  }
}
