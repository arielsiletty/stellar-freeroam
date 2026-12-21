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
  private readonly geometries: BufferGeometry[] = [];
  private readonly material: Material;

  constructor(bodyColor: number) {
    const character = config.character;
    const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.material = material;
    this.group.name = 'player-character';
    this.group.add(this.squashGroup);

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
