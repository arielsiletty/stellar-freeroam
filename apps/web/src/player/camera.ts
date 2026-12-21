import type { PerspectiveCamera } from 'three';
import { config } from '@core/config';
import type { InputFrame } from './input';
import type { PlayerController } from './controller';

/**
 * Shape-cast probe used by the camera boom. Returns the time of impact in
 * metres along the unit direction, or `null` when the full length is clear.
 */
export type CameraCollisionProbe = (
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
) => number | null;

const DEG_TO_RAD = Math.PI / 180;

/**
 * Third-person spring-arm orbit camera. Orbit yaw/pitch and zoom are driven by
 * input every fixed step; the boom pivot follows the player with a critically
 * damped spring (tau = 0.12 s) while rotation is applied unsmoothed. A sphere
 * cast pulls the boom in front of geometry without jitter (the hit distance is
 * applied directly each frame, never smoothed through walls).
 */
export class OrbitCamera {
  yaw = config.camera.initialYaw;
  pitch = config.camera.initialPitchDeg * DEG_TO_RAD;
  distance = config.camera.distance;
  fov = config.camera.baseFovDeg;
  /** Effective boom length after the latest collision probe. */
  effectiveDistance = config.camera.distance;
  /** Final camera position after the latest apply/render call. */
  x = 0;
  y = 0;
  z = 0;

  private readonly minPitch = config.camera.minPitchDeg * DEG_TO_RAD;
  private readonly maxPitch = config.camera.maxPitchDeg * DEG_TO_RAD;

  // Spring pivot state and its interpolation snapshot.
  private sx: number;
  private sy: number;
  private sz: number;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private psx: number;
  private psy: number;
  private psz: number;
  private isx: number;
  private isy: number;
  private isz: number;

  constructor(initialX: number, initialFeetY: number, initialZ: number) {
    const pivotY = initialFeetY + config.camera.pivotHeight;
    this.sx = this.psx = this.isx = initialX;
    this.sy = this.psy = this.isy = pivotY;
    this.sz = this.psz = this.isz = initialZ;
    this.x = initialX;
    this.y = pivotY;
    this.z = initialZ + config.camera.distance;
  }

  /** Apply look deltas, zoom and spring integration for one fixed step. */
  fixedUpdate(
    dt: number,
    input: InputFrame,
    controller: PlayerController,
    reduceMotion: boolean,
  ): void {
    const cam = config.camera;
    this.yaw += input.yawDelta;
    this.pitch += input.pitchDelta;
    if (this.pitch < this.minPitch) this.pitch = this.minPitch;
    if (this.pitch > this.maxPitch) this.pitch = this.maxPitch;

    this.distance += input.zoomDelta * cam.zoomStep;
    if (this.distance < cam.minDistance) this.distance = cam.minDistance;
    if (this.distance > cam.maxDistance) this.distance = cam.maxDistance;

    // Critically damped spring toward the player's camera pivot.
    this.psx = this.sx;
    this.psy = this.sy;
    this.psz = this.sz;
    this.springAxis(dt, 0, controller.currentX);
    this.springAxis(
      dt,
      1,
      controller.currentY - config.movement.capsuleHeight * 0.5 + config.camera.pivotHeight,
    );
    this.springAxis(dt, 2, controller.currentZ);

    this.isx = this.sx;
    this.isy = this.sy;
    this.isz = this.sz;

    // FOV eases 60 -> 66 over 0.2 s while running; reduced motion keeps base.
    const targetFov =
      !reduceMotion &&
      input.runActive &&
      controller.horizontalSpeed > config.animation.walkRunThreshold
        ? cam.runFovDeg
        : cam.baseFovDeg;
    const maxFovDelta = ((cam.runFovDeg - cam.baseFovDeg) / cam.fovTransition) * dt;
    const diff = targetFov - this.fov;
    if (Math.abs(diff) <= maxFovDelta) {
      this.fov = targetFov;
    } else {
      this.fov += Math.sign(diff) * maxFovDelta;
    }
  }

  /** Interpolate spring pivot and compute the final camera transform. */
  apply(
    alpha: number,
    camera: PerspectiveCamera,
    probe: CameraCollisionProbe | null,
    reduceMotion: boolean,
  ): void {
    const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    const pivotX = this.psx + (this.isx - this.psx) * t;
    const pivotY = this.psy + (this.isy - this.psy) * t;
    const pivotZ = this.psz + (this.isz - this.psz) * t;

    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const dirX = -Math.sin(this.yaw) * cosPitch;
    const dirY = sinPitch;
    const dirZ = Math.cos(this.yaw) * cosPitch;

    let boom = this.distance;
    if (probe) {
      const hit = probe(pivotX, pivotY, pivotZ, dirX, dirY, dirZ, this.distance);
      if (hit !== null) {
        boom = Math.max(0, Math.min(this.distance, hit - config.camera.collisionPullback));
      }
    }
    this.effectiveDistance = boom;

    const px = pivotX + dirX * boom;
    const py = pivotY + dirY * boom;
    const pz = pivotZ + dirZ * boom;
    this.x = px;
    this.y = py;
    this.z = pz;

    camera.position.set(px, py, pz);
    camera.lookAt(pivotX, pivotY, pivotZ);
    const fov = reduceMotion ? config.camera.baseFovDeg : this.fov;
    if (reduceMotion) this.fov = fov;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  /** Test seam: current fixed-step spring pivot. */
  get pivotY(): number {
    return this.isy;
  }

  private springAxis(dt: number, axis: 0 | 1 | 2, target: number): void {
    const omega = 1 / config.camera.positionTau;
    const exp = Math.exp(-omega * dt);
    const current = axis === 0 ? this.sx : axis === 1 ? this.sy : this.sz;
    const velocity = axis === 0 ? this.vx : axis === 1 ? this.vy : this.vz;
    const offset = current - target;
    const temp = (velocity + omega * offset) * dt;
    const newVelocity = (velocity - omega * temp) * exp;
    const newPosition = target + (offset + temp) * exp;
    if (axis === 0) {
      this.sx = newPosition;
      this.vx = newVelocity;
    } else if (axis === 1) {
      this.sy = newPosition;
      this.vy = newVelocity;
    } else {
      this.sz = newPosition;
      this.vz = newVelocity;
    }
  }
}
