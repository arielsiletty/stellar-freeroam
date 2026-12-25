import { config } from '@core/config';
import type { PlayerController } from './controller';
import type { CharacterModel, CharacterPose, CharacterVisualState } from './characterModel';

export type CharacterState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'land'
  | 'interact'
  | 'riding'
  | 'flying';

interface StateParams {
  legSwing: number;
  armSwing: number;
  armRaise: number;
  armRaiseRight: number;
  armSpread: number;
  legSpread: number;
  legBend: number;
  bob: number;
}

const TWO_PI = Math.PI * 2;

function zeroParams(out: StateParams): void {
  out.legSwing = 0;
  out.armSwing = 0;
  out.armRaise = 0;
  out.armRaiseRight = 0;
  out.armSpread = 0;
  out.legSpread = 0;
  out.legBend = 0;
  out.bob = 0;
}

function mixParams(from: StateParams, to: StateParams, t: number, out: StateParams): void {
  out.legSwing = from.legSwing + (to.legSwing - from.legSwing) * t;
  out.armSwing = from.armSwing + (to.armSwing - from.armSwing) * t;
  out.armRaise = from.armRaise + (to.armRaise - from.armRaise) * t;
  out.armRaiseRight = from.armRaiseRight + (to.armRaiseRight - from.armRaiseRight) * t;
  out.armSpread = from.armSpread + (to.armSpread - from.armSpread) * t;
  out.legSpread = from.legSpread + (to.legSpread - from.legSpread) * t;
  out.legBend = from.legBend + (to.legBend - from.legBend) * t;
  out.bob = from.bob + (to.bob - from.bob) * t;
}

/**
 * Procedural character animation state machine. States crossfade over 0.15 s
 * with sine-driven limb swing scaled by speed; landing applies a brief squash
 * (0.9 y for 0.1 s) and reduced motion disables the squash and bob. Travel
 * modes add a flight hover/pose and a seated horse gallop.
 */
export class CharacterAnimator {
  state: CharacterState = 'idle';
  private previous: CharacterState = 'idle';
  private blendTimer = config.animation.blendTime;
  private phase = 0;
  private flyPhase = 0;
  private horsePhase = 0;
  private horseSwingAmplitude = 0;
  private landTimer = 0;
  private interactTimer = 0;
  private wingSpread = config.animation.wingFoldSpread;
  private wingPhase = 0;
  private wingFlapAmp = config.animation.wingIdleAmplitude;
  private flyPitch = 0;
  private flyBank = 0;
  private prevYaw = 0;

  readonly pose: CharacterPose = {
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
    wingSpread: config.animation.wingFoldSpread,
    wingFlap: 0,
    wingPhase: 0,
    pitch: 0,
    bank: 0,
    visualState: 'idle',
  };

  private readonly currentParams: StateParams = {
    legSwing: 0,
    armSwing: 0,
    armRaise: 0,
    armRaiseRight: 0,
    armSpread: 0,
    legSpread: 0,
    legBend: 0,
    bob: 0,
  };
  private readonly previousParams: StateParams = {
    legSwing: 0,
    armSwing: 0,
    armRaise: 0,
    armRaiseRight: 0,
    armSpread: 0,
    legSpread: 0,
    legBend: 0,
    bob: 0,
  };
  private readonly blendedParams: StateParams = {
    legSwing: 0,
    armSwing: 0,
    armRaise: 0,
    armRaiseRight: 0,
    armSpread: 0,
    legSpread: 0,
    legBend: 0,
    bob: 0,
  };

  /** Trigger the landing squash and land state. */
  triggerLand(): void {
    this.landTimer = config.animation.landDuration;
    this.transitionTo('land');
  }

  /** Trigger a short reach/interact pose. */
  triggerInteract(): void {
    this.interactTimer = config.animation.interactDuration;
    this.transitionTo('interact');
  }

  private transitionTo(next: CharacterState): void {
    if (this.state === next) return;
    this.previous = this.state;
    this.state = next;
    this.blendTimer = 0;
  }

  /** Advance the state machine by one fixed step. */
  update(
    dt: number,
    controller: PlayerController,
    runActive: boolean,
    reduceMotion = false,
  ): void {
    const anim = config.animation;
    this.blendTimer = Math.min(anim.blendTime, this.blendTimer + dt);

    const speed = controller.horizontalSpeed;
    let desired: CharacterState;
    if (controller.flying) {
      desired = 'flying';
    } else if (controller.mounted) {
      desired = 'riding';
    } else if (!controller.grounded) {
      desired = controller.velocityY > 0 ? 'jump' : 'fall';
    } else if (this.interactTimer > 0) {
      desired = 'interact';
    } else if (this.landTimer > 0) {
      desired = 'land';
    } else if (speed > anim.walkRunThreshold && runActive) {
      desired = 'run';
    } else if (speed > anim.idleSpeedThreshold) {
      desired = 'walk';
    } else {
      desired = 'idle';
    }
    this.transitionTo(desired);

    // Advance gait phase scaled by speed and state stride rate.
    if (controller.grounded && !controller.mounted && speed > anim.idleSpeedThreshold) {
      const strideRate =
        this.state === 'run'
          ? anim.runStrideRate
          : this.state === 'walk'
            ? anim.walkStrideRate
            : 0;
      this.phase += speed * strideRate * dt;
      if (this.phase >= TWO_PI) this.phase %= TWO_PI;
    }

    // Flight hover phase and horse gallop phase advance independently.
    this.flyPhase += anim.flyBobRate * dt;
    if (this.flyPhase >= TWO_PI) this.flyPhase %= TWO_PI;

    if (!controller.flying && controller.mounted) {
      const moving = speed > anim.idleSpeedThreshold;
      const mount = config.mount;
      if (moving) {
        this.horsePhase += speed * mount.gallopRate * dt;
        if (this.horsePhase >= TWO_PI) this.horsePhase %= TWO_PI;
      }
      const speedRatio = Math.min(1, speed / config.movement.walkSpeed);
      const targetSwing = moving ? mount.gallopSwing * speedRatio : 0;
      const blendStep = dt / Math.max(anim.blendTime, 1e-4);
      this.horseSwingAmplitude +=
        (targetSwing - this.horseSwingAmplitude) * Math.min(1, blendStep);
    } else {
      this.horseSwingAmplitude = 0;
    }

    this.evaluate(this.previous, this.previousParams, speed);
    this.evaluate(this.state, this.currentParams, speed);

    const t =
      this.previous === this.state || this.blendTimer >= anim.blendTime
        ? 1
        : this.blendTimer / anim.blendTime;
    mixParams(this.previousParams, this.currentParams, t, this.blendedParams);

    const pose = this.pose;
    pose.swing = this.phase;
    pose.legSwing = this.blendedParams.legSwing;
    pose.armSwing = this.blendedParams.armSwing;
    pose.armRaise = this.blendedParams.armRaise;
    pose.armRaiseRight = this.blendedParams.armRaiseRight;
    pose.armSpread = this.blendedParams.armSpread;
    pose.legSpread = this.blendedParams.legSpread;
    pose.legBend = this.blendedParams.legBend;
    const mounted = controller.mounted && !controller.flying;
    pose.mounted = mounted;
    pose.horsePhase = this.horsePhase;
    pose.horseSwing = mounted ? this.horseSwingAmplitude : 0;
    const flyBob = Math.sin(this.flyPhase) * anim.flyBob;
    const rideBob =
      mounted && speed > anim.idleSpeedThreshold
        ? Math.abs(Math.sin(this.horsePhase)) * anim.rideBob
        : 0;
    const rawBob = (desired === 'flying' ? flyBob : 0) + rideBob;
    pose.bob = reduceMotion ? 0 : this.blendedParams.bob + rawBob;

    // Winged flight: wings fold on the ground, open while airborne and beat
    // harder when climbing/descending; steady cruise settles into a glide.
    const flying = controller.flying;
    const speedRatio = flying ? Math.min(1, speed / Math.max(config.flight.speed, 1e-4)) : 0;
    const spreadTarget = flying
      ? anim.wingFlightSpread
      : controller.grounded
        ? anim.wingFoldSpread
        : anim.wingAirSpread;
    const spreadBlend = 1 - Math.exp(-anim.wingSpreadRate * dt);
    this.wingSpread += (spreadTarget - this.wingSpread) * spreadBlend;
    const verticalNorm = Math.min(
      1,
      Math.abs(controller.velocityY) / Math.max(config.flight.verticalSpeed, 1e-4),
    );
    const gliding =
      flying && Math.abs(controller.velocityY) <= config.movement.walkSpeed * 0.1 && speedRatio > 0.25;
    let wingRate = anim.wingGlideRate * 0.35;
    let ampTarget = anim.wingIdleAmplitude;
    if (flying) {
      if (gliding) {
        wingRate = anim.wingGlideRate;
        ampTarget = anim.wingGlideAmplitude;
      } else {
        wingRate = anim.wingFlapRate * (0.72 + 0.28 * verticalNorm);
        ampTarget = anim.wingFlapAmplitude * (0.58 + 0.42 * verticalNorm);
      }
    } else if (!controller.grounded) {
      wingRate = anim.wingFlapRate * 0.55;
      ampTarget = anim.wingFallAmplitude;
    }
    this.wingPhase = (this.wingPhase + wingRate * dt) % TWO_PI;
    const ampBlend = 1 - Math.exp(-anim.wingSpreadRate * 0.7 * dt);
    this.wingFlapAmp += (ampTarget - this.wingFlapAmp) * ampBlend;

    const pitchTarget = flying
      ? anim.flyPitchMin + (anim.flyPitchMax - anim.flyPitchMin) * speedRatio
      : 0;
    this.flyPitch += (pitchTarget - this.flyPitch) * spreadBlend;
    let bankTarget = 0;
    if (flying && dt > 1e-5) {
      let yawDiff = controller.yaw - this.prevYaw;
      if (yawDiff > Math.PI) yawDiff -= TWO_PI;
      if (yawDiff < -Math.PI) yawDiff += TWO_PI;
      const yawRate = yawDiff / dt;
      const turn = Math.max(-1, Math.min(1, yawRate / Math.max(config.flight.turnRate, 1e-4)));
      bankTarget = turn * anim.flyBankMax;
    }
    this.prevYaw = controller.yaw;
    this.flyBank += (bankTarget - this.flyBank) * spreadBlend;

    pose.wingSpread = this.wingSpread;
    pose.wingPhase = this.wingPhase;
    pose.wingFlap = reduceMotion ? 0 : Math.sin(this.wingPhase) * this.wingFlapAmp;
    pose.pitch = this.flyPitch;
    pose.bank = this.flyBank;
    pose.visualState = desired as CharacterVisualState;

    if (this.landTimer > 0 && !reduceMotion) {
      pose.squashY = anim.landSquashY;
      pose.squashXZ = anim.landSquashXZ;
    } else {
      pose.squashY = 1;
      pose.squashXZ = 1;
    }

    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - dt);
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - dt);
  }

  /** Fill pose position/yaw from the interpolated controller and apply to model. */
  apply(alpha: number, controller: PlayerController, model: CharacterModel): void {
    const pose = this.pose;
    const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    pose.x = controller.previousX + (controller.currentX - controller.previousX) * t;
    pose.y =
      controller.previousY +
      (controller.currentY - controller.previousY) * t -
      config.movement.capsuleHeight * 0.5;
    pose.z = controller.previousZ + (controller.currentZ - controller.previousZ) * t;
    let yawDiff = controller.yaw - controller.previousYaw;
    if (yawDiff > Math.PI) yawDiff -= TWO_PI;
    if (yawDiff < -Math.PI) yawDiff += TWO_PI;
    pose.yaw = controller.previousYaw + yawDiff * t;
    model.applyPose(pose);
  }

  private evaluate(state: CharacterState, out: StateParams, speed: number): void {
    const anim = config.animation;
    zeroParams(out);
    switch (state) {
      case 'walk': {
        out.legSwing = anim.walkLegSwing;
        out.armSwing = anim.walkArmSwing;
        const ratio = anim.bobRateWalk / anim.walkStrideRate;
        out.bob = Math.abs(Math.sin(this.phase * ratio)) * anim.walkBob;
        break;
      }
      case 'run': {
        out.legSwing = anim.runLegSwing;
        out.armSwing = anim.runArmSwing;
        const ratio = anim.bobRateRun / anim.runStrideRate;
        out.bob = Math.abs(Math.sin(this.phase * ratio)) * anim.runBob;
        break;
      }
      case 'jump':
        out.armRaise = anim.jumpArmRaise;
        out.legBend = anim.jumpLegBend;
        break;
      case 'fall':
        out.armRaise = anim.fallArmRaise;
        out.legSpread = anim.fallLegSpread;
        break;
      case 'flying':
        out.armRaise = anim.flyArmRaise;
        out.armSpread = anim.flyArmSpread;
        out.legBend = anim.flyLegBend;
        break;
      case 'riding':
        out.armRaise = anim.rideArmRaise;
        out.legBend = anim.rideLegBend;
        out.legSpread = anim.rideLegSpread;
        break;
      case 'interact':
        out.armRaiseRight = anim.interactArmRaise;
        break;
      case 'land':
      case 'idle':
        break;
    }
    void speed;
  }
}
