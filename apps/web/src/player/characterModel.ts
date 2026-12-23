import { Color, Group, Mesh, MeshLambertMaterial, type BufferGeometry, type Material } from 'three';
import { config } from '@core/config';
import { GeometryBuilder } from '@core/geometryBuilder';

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
 * Procedural articulated player model: separate torso, head, arm and leg
 * meshes with vertex colours and one shared flat-shaded material. Meshes are
 * driven by `applyPose` with no per-frame allocations. Local forward is -Z.
 */
export class CharacterModel {
  readonly group = new Group();
  private readonly squashGroup = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly legL = new Group();
  private readonly legR = new Group();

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

  constructor(bodyColor: number) {
    const character = config.character;
    const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.material = material;
    this.group.name = 'player-character';
    this.group.add(this.squashGroup);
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
    this.squashGroup.add(torso);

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
    this.squashGroup.add(head);

    const shoulderY = hipY + character.torsoHeight;
    const armPivotX = character.shoulderSpacing;
    this.buildArm(this.armL, -armPivotX, shoulderY, body, skin, material);
    this.buildArm(this.armR, armPivotX, shoulderY, body, skin, material);
    this.squashGroup.add(this.armL, this.armR);

    const hipX = character.hipSpacing;
    this.buildLeg(this.legL, -hipX, hipY, bodyShaded, shoe, material);
    this.buildLeg(this.legR, hipX, hipY, bodyShaded, shoe, material);
    this.squashGroup.add(this.legL, this.legR);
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

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    for (let i = 0; i < this.geometries.length; i += 1) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;
    this.material.dispose();
    this.group.removeFromParent();
  }
}
