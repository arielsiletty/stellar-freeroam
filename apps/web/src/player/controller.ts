import { config } from '@core/config';
import type { InputFrame } from './input';

/** Structural capsule interface used by the controller (CapsuleBody fits). */
export interface CharacterBody {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
  move(dx: number, dy: number, dz: number): void;
  teleport(x: number, y: number, z: number): void;
}

/** Interpolated render position output (reused, no allocation). */
export interface PlayerPosition {
  x: number;
  y: number;
  z: number;
}

function approach(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

function wrapAngle(angle: number): number {
  let wrapped = angle;
  while (wrapped > Math.PI) wrapped -= Math.PI * 2;
  while (wrapped < -Math.PI) wrapped += Math.PI * 2;
  return wrapped;
}

/**
 * Kinematic capsule character controller implementing the PRD movement
 * parameters: acceleration, run/walk, air control, gravity with heavier fall,
 * jump height, variable jump cut, coyote time, jump buffer, body yaw turning,
 * and kill-plane reset to the last safe grounded position.
 *
 * Fixed-step only and allocation-free during `update`.
 */
export class PlayerController {
  readonly body: CharacterBody;
  private readonly stepPhysics: () => void;

  private vx = 0;
  private vy = 0;
  private vz = 0;
  private coyote = 0;
  private jumpBuffer = 0;
  private jumpCut = false;
  private landPending = false;
  private jumpPending = false;
  private safeX: number;
  private safeY: number;
  private safeZ: number;
  private prevYawValue = 0;
  private lastYaw = 0;
  private flyingFlag = false;
  private mountedFlag = false;

  // Interpolation snapshot: previous and current fixed-step positions.
  private prevX: number;
  private prevY: number;
  private prevZ: number;
  private currX: number;
  private currY: number;
  private currZ: number;

  constructor(body: CharacterBody, stepPhysics: () => void) {
    this.body = body;
    this.stepPhysics = stepPhysics;
    this.safeX = this.prevX = this.currX = body.x;
    this.safeY = this.prevY = this.currY = body.y;
    this.safeZ = this.prevZ = this.currZ = body.z;
  }

  get currentX(): number {
    return this.currX;
  }

  get previousX(): number {
    return this.prevX;
  }

  get previousY(): number {
    return this.prevY;
  }

  get previousZ(): number {
    return this.prevZ;
  }

  get currentY(): number {
    return this.currY;
  }

  get currentZ(): number {
    return this.currZ;
  }

  /** Horizontal velocity magnitude in m/s. */
  get horizontalSpeed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  get velocityX(): number {
    return this.vx;
  }

  get velocityY(): number {
    return this.vy;
  }

  get velocityZ(): number {
    return this.vz;
  }

  get yaw(): number {
    return this.lastYaw;
  }

  get previousYaw(): number {
    return this.prevYawValue;
  }

  get grounded(): boolean {
    return this.body.grounded;
  }

  /** True while the character is in flight mode. */
  get flying(): boolean {
    return this.flyingFlag;
  }

  /** True while the character is riding the horse mount. */
  get mounted(): boolean {
    return this.mountedFlag;
  }

  /** True if a landing occurred during the last fixed step. */
  get landed(): boolean {
    return this.landPending;
  }

  /** Consume the landing event (used to trigger squash and dust). */
  consumeLanded(): boolean {
    const value = this.landPending;
    this.landPending = false;
    return value;
  }

  get jumped(): boolean {
    return this.jumpPending;
  }

  consumeJumped(): boolean {
    const value = this.jumpPending;
    this.jumpPending = false;
    return value;
  }

  /** Interpolate between the previous and current fixed-step positions. */
  interpolate(alpha: number, out: PlayerPosition): void {
    const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    out.x = this.prevX + (this.currX - this.prevX) * t;
    out.y = this.prevY + (this.currY - this.prevY) * t;
    out.z = this.prevZ + (this.currZ - this.prevZ) * t;
  }

  /**
   * Advance one fixed step. `cameraYaw` is the orbit yaw; movement is
   * camera-relative. Call exactly once per fixed step.
   */
  update(dt: number, input: InputFrame, cameraYaw: number): void {
    const movement = config.movement;
    const body = this.body;

    this.prevX = this.currX;
    this.prevY = this.currY;
    this.prevZ = this.currZ;
    this.prevYawValue = this.lastYaw;
    this.jumpPending = false;

    // Ride toggles on the ground; flying toggles in the air or from the ground.
    if (input.mountPressed && !this.flyingFlag) {
      if (this.mountedFlag) {
        this.mountedFlag = false;
      } else if (body.grounded) {
        this.mountedFlag = true;
      }
    }
    if (input.flyPressed) {
      if (this.flyingFlag) {
        this.flyingFlag = false;
        this.jumpCut = true;
      } else {
        this.flyingFlag = true;
        this.mountedFlag = false;
        this.vy = config.flight.takeoffVelocity;
        this.coyote = 0;
        this.jumpBuffer = 0;
        this.jumpCut = true;
        body.grounded = false;
      }
    }

    if (this.flyingFlag) {
      this.updateFlight(dt, input, cameraYaw);
      this.currX = body.x;
      this.currY = body.y;
      this.currZ = body.z;
      return;
    }

    const wasGrounded = body.grounded;

    // Coyote timer is refreshed while grounded, then counts down in the air.
    if (wasGrounded) {
      this.coyote = movement.coyoteTime;
    } else if (this.coyote > 0) {
      this.coyote = Math.max(0, this.coyote - dt);
    }

    if (input.jumpPressed) {
      this.jumpBuffer = movement.jumpBuffer;
    } else if (this.jumpBuffer > 0) {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    }

    // Jump when buffered input meets ground or remaining coyote time.
    if (this.jumpBuffer > 0 && (wasGrounded || this.coyote > 0)) {
      this.vy = movement.jumpVelocity;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.jumpCut = false;
      this.jumpPending = true;
      body.grounded = false;
    }

    // Variable jump: releasing early halves the remaining upward velocity.
    if (input.jumpReleased && !this.jumpCut && this.vy > 0) {
      this.vy *= movement.jumpReleaseCut;
      this.jumpCut = true;
    }

    if (body.grounded && this.vy <= 0 && !this.jumpPending) {
      this.vy = 0;
    } else {
      const gravity =
        this.vy > 0
          ? movement.gravity
          : movement.gravity * movement.fallGravityMultiplier;
      this.vy = Math.max(-movement.maxFallSpeed, this.vy - gravity * dt);
    }

    // Camera-relative desired horizontal direction.
    const sinYaw = Math.sin(cameraYaw);
    const cosYaw = Math.cos(cameraYaw);
    const forwardX = sinYaw;
    const forwardZ = -cosYaw;
    const rightX = cosYaw;
    const rightZ = sinYaw;
    let dirX = rightX * input.moveX + forwardX * input.moveZ;
    let dirZ = rightZ * input.moveX + forwardZ * input.moveZ;
    const inputLength = Math.hypot(dirX, dirZ);
    const hasInput = inputLength > 0.0001;
    if (hasInput && inputLength > 1) {
      dirX /= inputLength;
      dirZ /= inputLength;
    }

    const speedScale = this.mountedFlag ? config.mount.speedMultiplier : 1;
    const targetSpeed = (input.runActive ? movement.runSpeed : movement.walkSpeed) * speedScale;
    const targetVx = hasInput ? dirX * targetSpeed : 0;
    const targetVz = hasInput ? dirZ * targetSpeed : 0;

    let accelRate: number;
    if (body.grounded) {
      accelRate = hasInput
        ? targetSpeed / movement.accelTime
        : (movement.walkSpeed * speedScale) / movement.stopTime;
    } else {
      accelRate = hasInput
        ? (targetSpeed / movement.accelTime) * movement.airControl
        : 0;
    }
    const maxDelta = accelRate * dt;
    if (maxDelta > 0) {
      this.vx = approach(this.vx, targetVx, maxDelta);
      this.vz = approach(this.vz, targetVz, maxDelta);
    }

    // Body yaw turns toward movement at a bounded rate, only while moving.
    if (hasInput) {
      const desiredYaw = Math.atan2(dirX, -dirZ);
      const diff = wrapAngle(desiredYaw - this.lastYaw);
      const maxTurn = movement.turnRate * dt;
      if (Math.abs(diff) <= maxTurn) {
        this.lastYaw = desiredYaw;
      } else {
        this.lastYaw = wrapAngle(this.lastYaw + Math.sign(diff) * maxTurn);
      }
    }

    // Kinematic move, then advance the physics world.
    const groundingBefore = body.grounded;
    body.move(this.vx * dt, this.vy * dt, this.vz * dt);
    this.stepPhysics();

    if (this.jumpPending) {
      body.grounded = false;
    }
    if (body.grounded && this.vy <= 0) {
      this.vy = 0;
      this.jumpCut = false;
    }

    if (body.grounded) {
      // Only record safe ground when comfortably inside the city bounds.
      this.safeX = body.x;
      this.safeY = body.y;
      this.safeZ = body.z;
    }

    // Kill plane: reset to the last safe grounded position.
    if (body.y < movement.killPlaneY) {
      this.teleport(this.safeX, this.safeY, this.safeZ);
    }

    if (!groundingBefore && body.grounded) {
      this.landPending = true;
    }

    this.currX = body.x;
    this.currY = body.y;
    this.currZ = body.z;
  }

  private updateFlight(dt: number, input: InputFrame, cameraYaw: number): void {
    const flight = config.flight;
    const body = this.body;

    const sinYaw = Math.sin(cameraYaw);
    const cosYaw = Math.cos(cameraYaw);
    let dirX = cosYaw * input.moveX + sinYaw * input.moveZ;
    let dirZ = sinYaw * input.moveX - cosYaw * input.moveZ;
    const inputLength = Math.hypot(dirX, dirZ);
    const hasInput = inputLength > 0.0001;
    if (hasInput && inputLength > 1) {
      dirX /= inputLength;
      dirZ /= inputLength;
    }

    const targetVx = hasInput ? dirX * flight.speed : 0;
    const targetVz = hasInput ? dirZ * flight.speed : 0;
    const maxDelta = (flight.speed / flight.accelTime) * dt;
    this.vx = approach(this.vx, targetVx, maxDelta);
    this.vz = approach(this.vz, targetVz, maxDelta);

    if (hasInput) {
      const desiredYaw = Math.atan2(dirX, -dirZ);
      const diff = wrapAngle(desiredYaw - this.lastYaw);
      const maxTurn = flight.turnRate * dt;
      if (Math.abs(diff) <= maxTurn) {
        this.lastYaw = desiredYaw;
      } else {
        this.lastYaw = wrapAngle(this.lastYaw + Math.sign(diff) * maxTurn);
      }
    }

    const verticalInput = (input.jumpHeld ? 1 : 0) - (input.runHeld ? 1 : 0);
    const targetVy = verticalInput * flight.verticalSpeed;
    const maxVyDelta = (flight.verticalSpeed / flight.accelTime) * dt;
    this.vy = approach(this.vy, targetVy, maxVyDelta);

    body.move(this.vx * dt, this.vy * dt, this.vz * dt);
    this.stepPhysics();
    body.grounded = false;

    if (body.y > flight.maxAltitude) {
      const excess = flight.maxAltitude - body.y;
      if (excess < 0) body.move(0, excess, 0);
      if (this.vy > 0) this.vy = 0;
    }
    if (body.y < config.movement.killPlaneY) {
      this.teleport(this.safeX, this.safeY, this.safeZ);
      this.flyingFlag = false;
    }
  }

  /** Teleport body and clear interpolation/velocity state. */
  teleport(x: number, y: number, z: number): void {
    this.body.teleport(x, y, z);
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpCut = false;
    this.jumpPending = false;
    this.flyingFlag = false;
    this.mountedFlag = false;
    this.prevX = this.currX = x;
    this.prevY = this.currY = y;
    this.prevZ = this.currZ = z;
    this.prevYawValue = this.lastYaw;
  }
}
