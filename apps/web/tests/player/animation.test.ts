import { afterEach, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { CharacterAnimator } from '@player/animation';
import { CharacterModel, type CharacterPose } from '@player/characterModel';
import type { PlayerController } from '@player/controller';

const REST_Y = config.movement.capsuleHeight / 2 + config.physics.controllerOffset;

interface FakeControllerState {
  currentX: number;
  currentY: number;
  currentZ: number;
  previousX: number;
  previousY: number;
  previousZ: number;
  horizontalSpeed: number;
  velocityY: number;
  grounded: boolean;
  yaw: number;
  previousYaw: number;
  flying: boolean;
  mounted: boolean;
}

function makeController(overrides: Partial<FakeControllerState> = {}): FakeControllerState {
  return {
    currentX: 0,
    currentY: REST_Y,
    currentZ: 0,
    previousX: 0,
    previousY: REST_Y,
    previousZ: 0,
    horizontalSpeed: 0,
    velocityY: 0,
    grounded: true,
    yaw: 0,
    previousYaw: 0,
    flying: false,
    mounted: false,
    ...overrides,
  };
}

function asController(state: FakeControllerState): PlayerController {
  return state as unknown as PlayerController;
}

function makePose(overrides: Partial<CharacterPose> = {}): CharacterPose {
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    swing: 0,
    legSwing: 0,
    armSwing: 0,
    armRaise: 0,
    armRaiseRight: 0,
    armSpread: 0,
    legSpread: 0,
    legBend: 0,
    bob: 0,
    squashY: 1,
    squashXZ: 1,
    mounted: false,
    horsePhase: 0,
    horseSwing: 0,
    wingSpread: 0.16,
    wingFlap: 0,
    wingPhase: 0,
    pitch: 0,
    bank: 0,
    visualState: 'idle',
    ...overrides,
  };
}

const anim = config.animation;

describe('CharacterAnimator state machine (T02.13)', () => {
  it('selects idle, walk, run and falls back to walk when run is not active', () => {
    const animator = new CharacterAnimator();
    const idle = asController(makeController({ horizontalSpeed: 0 }));
    animator.update(0.05, idle, false);
    expect(animator.state).toBe('idle');

    const walking = asController(makeController({ horizontalSpeed: anim.idleSpeedThreshold + 0.5 }));
    animator.update(0.05, walking, false);
    expect(animator.state).toBe('walk');

    const running = asController(makeController({ horizontalSpeed: 6.5 }));
    animator.update(0.05, running, true);
    expect(animator.state).toBe('run');

    animator.update(0.05, running, false);
    expect(animator.state).toBe('walk');
  });

  it('distinguishes jump from fall by vertical velocity sign', () => {
    const animator = new CharacterAnimator();
    const rising = asController(makeController({ grounded: false, velocityY: 4 }));
    animator.update(0.05, rising, false);
    expect(animator.state).toBe('jump');

    const falling = asController(makeController({ grounded: false, velocityY: -2 }));
    animator.update(0.05, falling, false);
    expect(animator.state).toBe('fall');
  });

  it('applies the landing squash for landDuration then restores the pose', () => {
    const animator = new CharacterAnimator();
    const controller = asController(makeController());
    animator.triggerLand();
    animator.update(1 / 60, controller, false);
    expect(animator.state).toBe('land');
    expect(animator.pose.squashY).toBe(anim.landSquashY);
    expect(animator.pose.squashXZ).toBe(anim.landSquashXZ);

    const landSteps = Math.ceil(anim.landDuration / (1 / 60)) + 1;
    for (let i = 0; i < landSteps; i += 1) {
      animator.update(1 / 60, controller, false);
    }
    expect(animator.pose.squashY).toBe(1);
    expect(animator.pose.squashXZ).toBe(1);
    expect(animator.state).toBe('idle');
  });

  it('gives interact priority over land and expires after interactDuration', () => {
    const animator = new CharacterAnimator();
    const controller = asController(makeController());
    animator.triggerLand();
    animator.triggerInteract();
    animator.update(1 / 60, controller, false);
    expect(animator.state).toBe('interact');

    const blendSteps = Math.ceil(anim.blendTime * 60) - 1;
    for (let i = 0; i < blendSteps; i += 1) animator.update(1 / 60, controller, false);
    expect(animator.state).toBe('interact');
    expect(animator.pose.armRaiseRight).toBeCloseTo(anim.interactArmRaise, 6);

    const interactSteps = Math.ceil((anim.interactDuration + anim.blendTime) * 60) + 2;
    for (let i = 0; i < interactSteps; i += 1) animator.update(1 / 60, controller, false);
    expect(animator.state).toBe('idle');
    expect(animator.pose.armRaiseRight).toBeCloseTo(0, 6);
  });

  it('crossfades limb swing over blendTime (0.15 s)', () => {
    const animator = new CharacterAnimator();
    const controller = asController(
      makeController({ horizontalSpeed: anim.idleSpeedThreshold + 2 }),
    );
    // First update transitions idle -> walk with blend weight 0.
    animator.update(0.05, controller, false);
    expect(animator.state).toBe('walk');
    expect(animator.pose.legSwing).toBe(0);

    animator.update(0.05, controller, false);
    expect(animator.pose.legSwing).toBeCloseTo(anim.walkLegSwing * (0.05 / anim.blendTime), 6);

    animator.update(0.05, controller, false);
    expect(animator.pose.legSwing).toBeCloseTo(anim.walkLegSwing * (0.1 / anim.blendTime), 6);

    animator.update(0.05, controller, false);
    expect(animator.pose.legSwing).toBeCloseTo(anim.walkLegSwing, 6);
    expect(animator.pose.armSwing).toBeCloseTo(anim.walkArmSwing, 6);
  });

  it('advances the gait phase by speed and stride rate and wraps at 2*PI', () => {
    const animator = new CharacterAnimator();
    const speed = 6.5;
    const controller = asController(makeController({ horizontalSpeed: speed }));
    animator.update(0.01, controller, true);
    const start = animator.pose.swing;
    animator.update(0.01, controller, true);
    expect(animator.pose.swing).toBeCloseTo(
      (start + speed * anim.runStrideRate * 0.01) % (Math.PI * 2),
      6,
    );
    for (let i = 0; i < 100; i += 1) animator.update(0.05, controller, true);
    expect(animator.pose.swing).toBeGreaterThanOrEqual(0);
    expect(animator.pose.swing).toBeLessThan(Math.PI * 2);
  });

  it('disables bob and landing squash when reduced motion is active', () => {
    const animator = new CharacterAnimator();
    const running = asController(makeController({ horizontalSpeed: 6.5 }));
    for (let i = 0; i < 20; i += 1) animator.update(1 / 60, running, true, true);
    expect(animator.pose.bob).toBe(0);

    animator.triggerLand();
    animator.update(1 / 60, asController(makeController()), false, true);
    expect(animator.state).toBe('land');
    expect(animator.pose.squashY).toBe(1);
    expect(animator.pose.squashXZ).toBe(1);
  });

  it('interpolates feet position and yaw along the shortest arc in apply()', () => {
    const animator = new CharacterAnimator();
    const model = new CharacterModel(0x4a90d9);
    const previousYaw = Math.PI - 0.1;
    const yaw = -Math.PI + 0.1;
    const controller = asController(
      makeController({
        previousX: 0,
        currentX: 10,
        previousY: REST_Y + 2,
        currentY: REST_Y + 4,
        previousZ: -4,
        currentZ: 6,
        previousYaw,
        yaw,
      }),
    );
    animator.apply(0.5, controller, model);
    const expectedYaw = wrapYaw(previousYaw + shortestDiff(previousYaw, yaw) * 0.5);
    expect(normalizeAngle(animator.pose.yaw)).toBeCloseTo(normalizeAngle(expectedYaw), 6);
    expect(Math.abs(animator.pose.yaw)).toBeGreaterThan(Math.PI - 0.2);
    expect(animator.pose.x).toBeCloseTo(5, 6);
    expect(animator.pose.y).toBeCloseTo(
      REST_Y + 3 - (config.movement.capsuleHeight * 0.5),
      6,
    );
    expect(animator.pose.z).toBeCloseTo(1, 6);
    expect(model.group.position.x).toBeCloseTo(5, 6);
    expect(model.group.position.y).toBeCloseTo(animator.pose.y, 6);
    expect(model.group.position.z).toBeCloseTo(1, 6);
    expect(model.group.rotation.y).toBeCloseTo(-animator.pose.yaw, 6);

    // Alpha is clamped to [0, 1].
    animator.apply(-1, controller, model);
    expect(animator.pose.x).toBe(0);
    animator.apply(2, controller, model);
    expect(animator.pose.x).toBe(10);
  });
});

function shortestDiff(from: number, to: number): number {
  let diff = to - from;
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function wrapYaw(value: number): number {
  return value;
}

function normalizeAngle(value: number): number {
  let angle = value % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

describe('CharacterModel (T02.12)', () => {
  const models: CharacterModel[] = [];

  afterEach(() => {
    while (models.length > 0) models.pop()?.dispose();
  });

  function makeModel(color = 0x4a90d9): CharacterModel {
    const model = new CharacterModel(color);
    models.push(model);
    return model;
  }

  it('builds separate named torso, head, arm and leg parts', () => {
    const model = makeModel();
    expect(model.group.name).toBe('player-character');
    const squash = model.group.children[0];
    expect(squash).toBeDefined();
    for (const partName of ['torso', 'head', 'arm-left', 'arm-right', 'leg-left', 'leg-right']) {
      expect(model.group.getObjectByName(partName)?.name).toBe(partName);
    }
    for (const partName of ['arm-left', 'arm-right']) {
      const arm = model.group.getObjectByName(partName);
      expect(arm?.children[0]?.name).toBe('arm-mesh');
    }
    for (const partName of ['leg-left', 'leg-right']) {
      const leg = model.group.getObjectByName(partName);
      expect(leg?.children[0]?.name).toBe('leg-mesh');
    }
    expect(model.group.getObjectByName('wing-right')).toBeDefined();
    expect(model.group.getObjectByName('wing-left')).toBeDefined();
  });

  it('applies position, yaw, squash and limb rotations without allocation', () => {
    const model = makeModel();
    const pose = makePose({
      x: 1,
      y: 2,
      z: -3,
      yaw: Math.PI / 3,
      swing: Math.PI / 2,
      legSwing: 0.6,
      armSwing: 0.5,
      armRaise: 0.3,
      armRaiseRight: 0.4,
      armSpread: 0.2,
      legSpread: 0.1,
      legBend: 0.25,
      bob: 0.05,
      squashY: 0.9,
      squashXZ: 1.04,
    });
    model.applyPose(pose);
    expect(model.group.position.x).toBeCloseTo(1, 9);
    expect(model.group.position.y).toBeCloseTo(2.05, 9);
    expect(model.group.position.z).toBeCloseTo(-3, 9);
    expect(model.group.rotation.y).toBeCloseTo(-Math.PI / 3, 9);

    const squash = model.group.children[0];
    expect(squash?.scale.x).toBeCloseTo(1.04, 9);
    expect(squash?.scale.y).toBeCloseTo(0.9, 9);
    expect(squash?.scale.z).toBeCloseTo(1.04, 9);

    const armL = model.group.getObjectByName('arm-left');
    const armR = model.group.getObjectByName('arm-right');
    const legL = model.group.getObjectByName('leg-left');
    const legR = model.group.getObjectByName('leg-right');
    expect(armL?.rotation.x).toBeCloseTo(0.5 + 0.3, 6);
    expect(armR?.rotation.x).toBeCloseTo(-0.5 + 0.3 + 0.4, 6);
    expect(armL?.rotation.z).toBeCloseTo(-0.2, 6);
    expect(armR?.rotation.z).toBeCloseTo(0.2, 6);
    expect(legL?.rotation.x).toBeCloseTo(-0.6 + 0.25, 6);
    expect(legR?.rotation.x).toBeCloseTo(0.6 + 0.25, 6);
    expect(legL?.rotation.z).toBeCloseTo(-0.1, 6);
    expect(legR?.rotation.z).toBeCloseTo(0.1, 6);
  });

  it('toggles visibility and detaches from its parent on dispose', () => {
    const model = makeModel();
    model.setVisible(false);
    expect(model.group.visible).toBe(false);
    model.setVisible(true);
    expect(model.group.visible).toBe(true);
    model.dispose();
    expect(model.group.parent).toBeNull();
  });
});

describe('CharacterAnimator travel modes', () => {
  it('uses the flying state and spread-arm pose with priority over mounting', () => {
    const animator = new CharacterAnimator();
    const flying = asController(
      makeController({ grounded: false, flying: true, mounted: true, velocityY: 1 }),
    );
    let maxBob = 0;
    let minBob = 0;
    for (let i = 0; i < 100; i += 1) {
      animator.update(1 / 60, flying, false);
      maxBob = Math.max(maxBob, animator.pose.bob);
      minBob = Math.min(minBob, animator.pose.bob);
    }
    expect(animator.state).toBe('flying');
    expect(animator.pose.mounted).toBe(false);
    expect(animator.pose.horseSwing).toBe(0);
    expect(animator.pose.armSpread).toBeCloseTo(anim.flyArmSpread, 4);
    expect(animator.pose.armRaise).toBeCloseTo(anim.flyArmRaise, 4);
    expect(animator.pose.legBend).toBeCloseTo(anim.flyLegBend, 4);
    expect(maxBob).toBeGreaterThan(0);
    expect(minBob).toBeLessThan(0);
    expect(Math.max(Math.abs(maxBob), Math.abs(minBob))).toBeLessThanOrEqual(
      anim.flyBob + 1e-9,
    );

    const reduced = new CharacterAnimator();
    for (let i = 0; i < 20; i += 1) reduced.update(1 / 60, flying, false, true);
    expect(reduced.state).toBe('flying');
    expect(reduced.pose.bob).toBe(0);
  });

  it('uses the riding state, seated pose and galloping horse phase', () => {
    const animator = new CharacterAnimator();
    const riding = asController(
      makeController({ grounded: true, mounted: true, horizontalSpeed: 4 }),
    );
    let maxBob = 0;
    for (let i = 0; i < 40; i += 1) {
      animator.update(1 / 60, riding, false);
      maxBob = Math.max(maxBob, animator.pose.bob);
    }
    expect(animator.state).toBe('riding');
    expect(animator.pose.mounted).toBe(true);
    expect(animator.pose.armRaise).toBeCloseTo(anim.rideArmRaise, 4);
    expect(animator.pose.legBend).toBeCloseTo(anim.rideLegBend, 4);
    expect(animator.pose.legSpread).toBeCloseTo(anim.rideLegSpread, 4);
    expect(animator.pose.horsePhase).toBeGreaterThan(0);
    expect(animator.pose.horseSwing).toBeGreaterThan(0);
    expect(animator.pose.horsePhase).toBeLessThan(Math.PI * 2);
    expect(maxBob).toBeGreaterThan(0);

    const idle = new CharacterAnimator();
    const idleRiding = asController(makeController({ grounded: true, mounted: true }));
    for (let i = 0; i < 20; i += 1) idle.update(1 / 60, idleRiding, false);
    expect(idle.state).toBe('riding');
    expect(idle.pose.mounted).toBe(true);
    expect(idle.pose.horsePhase).toBe(0);
    expect(idle.pose.horseSwing).toBe(0);

    const reduced = new CharacterAnimator();
    for (let i = 0; i < 20; i += 1) reduced.update(1 / 60, riding, false, true);
    expect(reduced.pose.mounted).toBe(true);
    expect(reduced.pose.bob).toBe(0);
  });

  it('leaves the flying state when flight is switched off', () => {
    const animator = new CharacterAnimator();
    const flying = asController(makeController({ grounded: false, flying: true }));
    for (let i = 0; i < 12; i += 1) animator.update(1 / 60, flying, false);
    expect(animator.state).toBe('flying');
    const falling = asController(
      makeController({ grounded: false, flying: false, velocityY: -2 }),
    );
    for (let i = 0; i < 12; i += 1) animator.update(1 / 60, falling, false);
    expect(animator.state).toBe('fall');
    expect(animator.pose.mounted).toBe(false);
  });
});

describe('CharacterModel horse mount', () => {
  const mount = config.mount;
  const models: CharacterModel[] = [];

  afterEach(() => {
    while (models.length > 0) models.pop()?.dispose();
  });

  function makeModel(): CharacterModel {
    const model = new CharacterModel(0x4a90d9);
    models.push(model);
    return model;
  }

  it('builds an articulated horse that is hidden on foot', () => {
    const model = makeModel();
    const horse = model.group.children.find((child) => child.name === 'player-horse');
    expect(horse).toBeDefined();
    expect(horse?.visible).toBe(false);
    expect(horse?.children.find((child) => child.name === 'horse-body')).toBeDefined();
    expect(horse?.children.find((child) => child.name === 'horse-neck')).toBeDefined();
    expect(horse?.children.find((child) => child.name === 'horse-tail')).toBeDefined();
    const legs = horse?.children.filter((child) => child.name === 'horse-leg') ?? [];
    expect(legs.length).toBe(4);
    for (const leg of legs) {
      expect(leg.children[0]?.name).toBe('horse-leg-mesh');
    }
  });

  it('shows the horse, lifts the rider and swings the legs when mounted', () => {
    const model = makeModel();
    const squash = model.group.children[0];
    model.applyPose(makePose({ mounted: true, horsePhase: Math.PI / 2, horseSwing: 0.8 }));
    const horse = model.group.children.find((child) => child.name === 'player-horse');
    expect(horse?.visible).toBe(true);
    expect(squash?.position.y).toBeCloseTo(mount.saddleHeight, 9);
    const legs = horse?.children.filter((child) => child.name === 'horse-leg') ?? [];
    expect(legs[0]?.rotation.x).toBeCloseTo(0.8, 6);
    expect(legs[2]?.rotation.x).toBeCloseTo(-0.8, 6);
    expect(legs[1]?.rotation.x).not.toBeCloseTo(legs[0]?.rotation.x ?? 0, 3);
    const tail = horse?.children.find((child) => child.name === 'horse-tail');
    const neck = horse?.children.find((child) => child.name === 'horse-neck');
    const tailAtFirst = tail?.rotation.x ?? 0;
    const neckAtFirst = neck?.rotation.x ?? 0;

    model.applyPose(makePose({ mounted: true, horsePhase: Math.PI, horseSwing: 0.4 }));
    expect(legs[0]?.rotation.x).toBeCloseTo(0, 6);
    expect(tail?.rotation.x ?? 0).not.toBeCloseTo(tailAtFirst, 3);
    expect(neck?.rotation.x ?? 0).not.toBeCloseTo(neckAtFirst, 3);

    model.applyPose(makePose({ mounted: false }));
    expect(horse?.visible).toBe(false);
    expect(squash?.position.y).toBe(0);
  });
});
