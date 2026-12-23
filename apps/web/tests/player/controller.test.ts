import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import {
  PlayerController,
  type CharacterBody,
  type PlayerPosition,
} from '@player/controller';
import { createInputFrame, type InputFrame } from '@player/input';

const STEP = 1 / 60;
const REST_Y = config.movement.capsuleHeight / 2;
const M = config.movement;

class FakeBody implements CharacterBody {
  x: number;
  y: number;
  z: number;
  grounded = true;

  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  move(dx: number, dy: number, dz: number): void {
    this.x += dx;
    this.y += dy;
    this.z += dz;
  }

  teleport(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

interface Sim {
  body: FakeBody;
  controller: PlayerController;
  frames: number;
  /** When false, the step callback leaves the body untouched (free air / custom scripts). */
  floorEnabled: boolean;
  floorY: number;
  /** Frame index (1-based step count) at which to snap the body onto the floor; -1 disables. */
  landAtStep: number;
}

function createSim(x: number, y: number, z: number, floorY = REST_Y): Sim {
  const body = new FakeBody(x, y, z);
  const sim: Sim = {
    body,
    controller: null as unknown as PlayerController,
    frames: 0,
    floorEnabled: true,
    floorY,
    landAtStep: -1,
  };
  const step = (): void => {
    sim.frames += 1;
    if (sim.landAtStep >= 0 && sim.frames === sim.landAtStep) {
      body.y = sim.floorY;
      body.grounded = true;
      return;
    }
    if (!sim.floorEnabled) return;
    if (body.y <= sim.floorY) {
      body.y = sim.floorY;
      body.grounded = true;
    } else {
      body.grounded = false;
    }
  };
  sim.controller = new PlayerController(body, step);
  return sim;
}

function input(overrides: Partial<InputFrame> = {}): InputFrame {
  return { ...createInputFrame(), ...overrides };
}

function settle(sim: Sim, frames = 5): void {
  for (let i = 0; i < frames; i += 1) {
    sim.controller.update(STEP, createInputFrame(), 0);
  }
}

describe('PlayerController walking, running and accel/stop timing (T02.3)', () => {
  it('reaches walk speed 4.0 m/s in ~0.12 s and stops in ~0.10 s', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    const walk = input({ moveZ: 1 });
    for (let i = 0; i < 8; i += 1) sim.controller.update(STEP, walk, 0);
    expect(sim.controller.horizontalSpeed).toBeCloseTo(M.walkSpeed, 5);
    expect(M.walkSpeed).toBe(4.0);

    // 0.12 s = 7.2 fixed steps; the ramp reaches the target on the 8th step.
    // Releasing input decelerates at 40 m/s^2: after 5 steps still moving, after 6 zero.
    for (let i = 0; i < 5; i += 1) sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.horizontalSpeed).toBeCloseTo((M.walkSpeed / M.stopTime) * STEP, 6);
    sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.horizontalSpeed).toBeLessThan(1e-9);
    const sim2 = createSim(0, REST_Y, 0);
    settle(sim2);
    const run = input({ moveZ: 1, runActive: true });
    for (let i = 0; i < 8; i += 1) sim2.controller.update(STEP, run, 0);
    expect(sim2.controller.horizontalSpeed).toBeCloseTo(M.runSpeed, 5);
    expect(M.runSpeed).toBe(6.5);
  });

  it('accelerates from a stop at 4.0 / 0.12 m/s^2 and decelerates at 4.0 / 0.10 m/s^2', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    const walk = input({ moveZ: 1 });
    sim.controller.update(STEP, walk, 0);
    const firstDelta = sim.controller.horizontalSpeed;
    expect(firstDelta).toBeCloseTo((M.walkSpeed / M.accelTime) * STEP, 9);
    // Stop rate: first frame after releasing input loses walkSpeed / stopTime * dt.
    for (let i = 0; i < 20; i += 1) sim.controller.update(STEP, walk, 0);
    const before = sim.controller.horizontalSpeed;
    sim.controller.update(STEP, createInputFrame(), 0);
    const stopDelta = before - sim.controller.horizontalSpeed;
    expect(stopDelta).toBeCloseTo((M.walkSpeed / M.stopTime) * STEP, 9);
  });

  it('keeps only 35% air control while airborne', () => {
    const groundSim = createSim(0, REST_Y, 0);
    settle(groundSim);
    groundSim.controller.update(STEP, input({ moveZ: 1 }), 0);
    const groundDelta = Math.abs(groundSim.controller.velocityZ);

    const airSim = createSim(0, REST_Y + 10, 0, 0);
    airSim.floorEnabled = false;
    airSim.body.grounded = false;
    airSim.controller.update(STEP, input({ moveZ: 1 }), 0);
    const airDelta = Math.abs(airSim.controller.velocityZ);
    expect(airDelta / groundDelta).toBeCloseTo(M.airControl, 9);
    expect(M.airControl).toBe(0.35);
  });

  it('uses the same horizontal speed in all camera-relative directions and normalizes diagonals', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    const diag = input({ moveX: 1, moveZ: 1 });
    for (let i = 0; i < 120; i += 1) sim.controller.update(STEP, diag, 0);
    expect(sim.controller.horizontalSpeed).toBeCloseTo(M.walkSpeed, 5);
    expect(Math.abs(sim.controller.currentX)).toBeCloseTo(
      Math.abs(sim.controller.currentZ),
      5,
    );

    // Camera yaw rotates the movement frame.
    const rotated = createSim(0, REST_Y, 0);
    settle(rotated);
    for (let i = 0; i < 60; i += 1) {
      rotated.controller.update(STEP, input({ moveZ: 1 }), Math.PI / 2);
    }
    expect(rotated.controller.currentX).toBeGreaterThan(2.5);
    expect(Math.abs(rotated.controller.currentZ)).toBeLessThan(1e-6);
  });
});

describe('PlayerController jumping, gravity and variable jump (T02.4)', () => {
  it('jumps ~1.1 m high and lands cleanly', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    let peak = REST_Y;
    let jumpedFrames = 0;
    let landedFrames = 0;
    for (let i = 0; i < 90; i += 1) {
      const frame = input({ jumpPressed: i === 0, jumpHeld: i < 50 });
      sim.controller.update(STEP, frame, 0);
      if (sim.controller.consumeJumped()) jumpedFrames += 1;
      if (sim.controller.consumeLanded()) landedFrames += 1;
      if (sim.controller.currentY > peak) peak = sim.controller.currentY;
    }
    expect(jumpedFrames).toBe(1);
    expect(landedFrames).toBe(1);
    expect(peak - REST_Y).toBeGreaterThan(1.0);
    expect(peak - REST_Y).toBeLessThan(1.2);
    expect(sim.controller.grounded).toBe(true);
    expect(sim.controller.currentY).toBeCloseTo(REST_Y, 6);
  });

  it('applies 24 m/s^2 gravity rising and 1.4x falling, clamped at 25 m/s', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    sim.controller.update(STEP, input({ jumpPressed: true, jumpHeld: true }), 0);
    const v0 = sim.controller.velocityY;
    sim.controller.update(STEP, input({ jumpHeld: true }), 0);
    const riseDelta = v0 - sim.controller.velocityY;
    expect(riseDelta).toBeCloseTo(M.gravity * STEP, 9);
    expect(M.gravity).toBe(24);
    expect(M.fallGravityMultiplier).toBe(1.4);

    // Free fall in open air: after apex, vertical velocity decreases by 1.4 * g per second.
    sim.floorEnabled = false;
    const fallSim = createSim(0, 100, 0, 0);
    fallSim.floorEnabled = false;
    fallSim.body.grounded = false;
    fallSim.controller.update(STEP, createInputFrame(), 0);
    const firstFall = fallSim.controller.velocityY;
    fallSim.controller.update(STEP, createInputFrame(), 0);
    const fallDelta = firstFall - fallSim.controller.velocityY;
    expect(fallDelta).toBeCloseTo(M.gravity * M.fallGravityMultiplier * STEP, 9);

    for (let i = 0; i < 600; i += 1) fallSim.controller.update(STEP, createInputFrame(), 0);
    expect(fallSim.controller.velocityY).toBeCloseTo(-M.maxFallSpeed, 6);
    expect(M.maxFallSpeed).toBe(25);
  });

  it('halves upward velocity on early jump release (variable jump)', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    sim.controller.update(STEP, input({ jumpPressed: true, jumpHeld: true }), 0);
    sim.controller.update(STEP, input({ jumpHeld: true }), 0);
    const beforeRelease = sim.controller.velocityY;
    expect(beforeRelease).toBeGreaterThan(0);

    sim.controller.update(STEP, input({ jumpReleased: true }), 0);
    const afterRelease = sim.controller.velocityY;
    // Cut halves the velocity, then gravity applies for the step.
    expect(afterRelease).toBeCloseTo(beforeRelease * M.jumpReleaseCut - M.gravity * STEP, 9);
    expect(M.jumpReleaseCut).toBe(0.5);

    // A second release flag has no further effect.
    sim.controller.update(STEP, input({ jumpReleased: true }), 0);
    expect(sim.controller.velocityY).toBeCloseTo(afterRelease - M.gravity * STEP, 9);
  });

  it('produces a noticeably lower apex when the jump is cut early', () => {
    const full = createSim(0, REST_Y, 0);
    const cut = createSim(0, REST_Y, 0);
    settle(full);
    settle(cut);
    let fullPeak = REST_Y;
    let cutPeak = REST_Y;
    for (let i = 0; i < 60; i += 1) {
      full.controller.update(STEP, input({ jumpPressed: i === 0, jumpHeld: i < 30 }), 0);
      cut.controller.update(
        STEP,
        input({ jumpPressed: i === 0, jumpHeld: i === 0, jumpReleased: i === 1 }),
        0,
      );
      fullPeak = Math.max(fullPeak, full.controller.currentY);
      cutPeak = Math.max(cutPeak, cut.controller.currentY);
    }
    expect(fullPeak - REST_Y).toBeGreaterThan(1.0);
    expect(cutPeak - REST_Y).toBeLessThan(0.6);
    expect(cutPeak).toBeLessThan(fullPeak - 0.4);
  });
});

describe('PlayerController coyote time and jump buffer (T02.5)', () => {
  it('allows a jump shortly after leaving the ground (coyote 0.10 s)', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    // Step off a ledge: disable the floor so the body stays airborne.
    sim.floorEnabled = false;
    sim.body.grounded = false;
    for (let i = 0; i < 3; i += 1) sim.controller.update(STEP, createInputFrame(), 0);
    sim.controller.update(STEP, input({ jumpPressed: true, jumpHeld: true }), 0);
    expect(sim.controller.consumeJumped()).toBe(true);
    expect(sim.controller.velocityY).toBeGreaterThan(6);

    // Beyond the 0.10 s window the jump request is ignored.
    const late = createSim(0, REST_Y, 0);
    settle(late);
    late.floorEnabled = false;
    late.body.grounded = false;
    for (let i = 0; i < 8; i += 1) late.controller.update(STEP, createInputFrame(), 0);
    late.controller.update(STEP, input({ jumpPressed: true }), 0);
    expect(late.controller.consumeJumped()).toBe(false);
    expect(late.controller.velocityY).toBeLessThan(0);
  });

  it('does not refresh coyote time while airborne and expires it after 0.10 s', () => {
    const sim = createSim(0, 100, 0, 0);
    sim.floorEnabled = false;
    sim.body.grounded = false;
    // Spawn airborne: no grounded frame has happened, so no coyote jump is allowed.
    sim.controller.update(STEP, input({ jumpPressed: true }), 0);
    expect(sim.controller.consumeJumped()).toBe(false);
    expect(M.coyoteTime).toBe(0.1);
  });

  it('buffers a jump pressed just before landing (jump buffer 0.12 s)', () => {
    const early = createSim(0, 100, 0, 0);
    early.floorEnabled = false;
    early.body.grounded = false;
    early.landAtStep = 6;
    early.controller.update(STEP, input({ jumpPressed: true, jumpHeld: true }), 0);
    expect(early.controller.consumeJumped()).toBe(false);
    for (let i = 0; i < 4; i += 1) early.controller.update(STEP, input({ jumpHeld: true }), 0);
    // Landing happens on step 6 (0.10 s after the press, inside 0.12 s).
    early.controller.update(STEP, input({ jumpHeld: true }), 0);
    expect(early.body.grounded).toBe(true);
    expect(early.controller.grounded).toBe(true);
    expect(early.controller.consumeLanded()).toBe(true);
    // Next fixed step consumes the buffered jump.
    early.controller.update(STEP, input({ jumpHeld: true }), 0);
    expect(early.controller.consumeJumped()).toBe(true);
    expect(early.controller.velocityY).toBeGreaterThan(6);

    const expired = createSim(0, 100, 0, 0);
    expired.floorEnabled = false;
    expired.body.grounded = false;
    expired.landAtStep = 10;
    expired.controller.update(STEP, input({ jumpPressed: true }), 0);
    for (let i = 0; i < 9; i += 1) expired.controller.update(STEP, createInputFrame(), 0);
    expect(expired.body.grounded).toBe(true);
    expired.controller.update(STEP, createInputFrame(), 0);
    expect(expired.controller.consumeJumped()).toBe(false);
    expect(M.jumpBuffer).toBe(0.12);
  });

  it('refreshes the buffer when jump is pressed again before landing', () => {
    const sim = createSim(0, 100, 0, 0);
    sim.floorEnabled = false;
    sim.body.grounded = false;
    sim.landAtStep = 12;
    sim.controller.update(STEP, input({ jumpPressed: true }), 0);
    for (let i = 0; i < 8; i += 1) sim.controller.update(STEP, createInputFrame(), 0);
    sim.controller.update(STEP, input({ jumpPressed: true }), 0);
    for (let i = 0; i < 2; i += 1) sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.body.grounded).toBe(true);
    sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.consumeJumped()).toBe(true);
  });
});

describe('PlayerController body yaw facing (T02.7)', () => {
  it('turns toward the movement direction at 14 rad/s only while moving', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    expect(sim.controller.yaw).toBe(0);
    const moveRight = input({ moveX: 1 });
    sim.controller.update(STEP, moveRight, 0);
    expect(sim.controller.yaw).toBeCloseTo(M.turnRate * STEP, 9);
    expect(M.turnRate).toBe(14);

    // The turn is bounded per step and converges on +pi/2 for +X movement.
    for (let i = 0; i < 6; i += 1) {
      const before = sim.controller.yaw;
      sim.controller.update(STEP, moveRight, 0);
      expect(sim.controller.yaw - before).toBeLessThanOrEqual(M.turnRate * STEP + 1e-9);
    }
    expect(sim.controller.yaw).toBeCloseTo(Math.PI / 2, 5);
  });

  it('keeps yaw fixed when there is no movement input regardless of camera yaw', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    for (let i = 0; i < 30; i += 1) sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    expect(sim.controller.yaw).toBeCloseTo(0, 5);
    for (let i = 0; i < 2; i += 1) sim.controller.update(STEP, input({ moveX: 1 }), 0);
    expect(sim.controller.yaw).toBeGreaterThan(0);
    const yawAfterMove = sim.controller.yaw;
    for (let i = 0; i < 30; i += 1) {
      sim.controller.update(STEP, createInputFrame(), 1.2);
    }
    expect(sim.controller.yaw).toBe(yawAfterMove);
  });

  it('maps camera-relative directions to yaw values including backward (+Z)', () => {
    const back = createSim(0, REST_Y, 0);
    settle(back);
    for (let i = 0; i < 20; i += 1) back.controller.update(STEP, input({ moveZ: -1 }), 0);
    expect(Math.abs(back.controller.yaw)).toBeCloseTo(Math.PI, 5);
    expect(back.controller.currentZ).toBeGreaterThan(0.5);

    const left = createSim(0, REST_Y, 0);
    settle(left);
    for (let i = 0; i < 20; i += 1) left.controller.update(STEP, input({ moveX: -1 }), 0);
    expect(left.controller.yaw).toBeCloseTo(-Math.PI / 2, 5);
    expect(left.controller.currentX).toBeLessThan(-0.5);
  });

  it('interpolates yaw between previous and current fixed-step values', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    for (let i = 0; i < 20; i += 1) sim.controller.update(STEP, input({ moveX: 1 }), 0);
    expect(sim.controller.previousYaw).toBeCloseTo(sim.controller.yaw, 9);
    sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    const prev = sim.controller.previousYaw;
    const curr = sim.controller.yaw;
    expect(prev).toBeGreaterThan(curr);
    const still = createSim(0, REST_Y, 0);
    still.controller.update(STEP, createInputFrame(), 0);
    expect(still.controller.previousYaw).toBe(0);
    expect(still.controller.yaw).toBe(0);
  });
});

describe('PlayerController kill plane and respawn (T02.8)', () => {
  it('resets to the last safe grounded position when falling below -20 m', () => {
    const sim = createSim(3, REST_Y + 0.0, -4);
    settle(sim, 4);
    // Walk to a new safe grounded position.
    for (let i = 0; i < 15; i += 1) sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    const safeX = sim.controller.currentX;
    const safeY = sim.controller.currentY;
    const safeZ = sim.controller.currentZ;

    sim.floorEnabled = false;
    sim.body.grounded = false;
    sim.body.y = M.killPlaneY - 5;
    sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.currentX).toBe(safeX);
    expect(sim.controller.currentY).toBe(safeY);
    expect(sim.controller.currentZ).toBe(safeZ);
    expect(sim.controller.previousX).toBe(safeX);
    expect(sim.controller.previousY).toBe(safeY);
    expect(sim.controller.previousZ).toBe(safeZ);
    expect(sim.controller.velocityY).toBe(0);
    expect(M.killPlaneY).toBe(-20);
  });

  it('does not reset just above the kill plane', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    sim.floorEnabled = false;
    sim.body.grounded = false;
    sim.body.y = M.killPlaneY + 1;
    sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.currentY).toBeLessThan(M.killPlaneY + 1);
    expect(sim.controller.currentY).toBeGreaterThan(M.killPlaneY);
  });

  it('teleports explicitly, clearing velocity and interpolation history', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    for (let i = 0; i < 20; i += 1) sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    sim.controller.teleport(10, 5, 20);
    expect(sim.controller.currentX).toBe(10);
    expect(sim.controller.currentY).toBe(5);
    expect(sim.controller.currentZ).toBe(20);
    expect(sim.controller.previousX).toBe(10);
    expect(sim.controller.previousY).toBe(5);
    expect(sim.controller.previousZ).toBe(20);
    expect(sim.controller.velocityX).toBe(0);
    expect(sim.controller.velocityY).toBe(0);
    expect(sim.controller.velocityZ).toBe(0);
    expect(sim.controller.horizontalSpeed).toBe(0);
  });
});

describe('PlayerController landing events and interpolation (T02.3/T02.6)', () => {
  it('flags landing once on touchdown and consumes it', () => {
    const sim = createSim(0, 10, 0, REST_Y);
    sim.body.grounded = false;
    expect(sim.controller.grounded).toBe(false);
    let landings = 0;
    let sawGrounded = false;
    for (let i = 0; i < 120 && !sawGrounded; i += 1) {
      sim.controller.update(STEP, createInputFrame(), 0);
      if (sim.controller.consumeLanded()) {
        landings += 1;
        sawGrounded = true;
      }
    }
    expect(landings).toBe(1);
    expect(sim.controller.grounded).toBe(true);
    sim.controller.update(STEP, createInputFrame(), 0);
    expect(sim.controller.consumeLanded()).toBe(false);
  });

  it('interpolates previous and current positions clamped to [0, 1]', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    const out: PlayerPosition = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 10; i += 1) sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    sim.controller.interpolate(0, out);
    expect(out.x).toBe(sim.controller.previousX);
    expect(out.y).toBe(sim.controller.previousY);
    expect(out.z).toBe(sim.controller.previousZ);
    sim.controller.interpolate(1, out);
    expect(out.x).toBe(sim.controller.currentX);
    expect(out.y).toBe(sim.controller.currentY);
    expect(out.z).toBe(sim.controller.currentZ);
    sim.controller.interpolate(0.5, out);
    expect(out.x).toBeCloseTo(
      (sim.controller.previousX + sim.controller.currentX) / 2,
      9,
    );
    expect(out.z).toBeCloseTo(
      (sim.controller.previousZ + sim.controller.currentZ) / 2,
      9,
    );
    sim.controller.interpolate(-3, out);
    expect(out.z).toBe(sim.controller.previousZ);
    sim.controller.interpolate(4, out);
    expect(out.z).toBe(sim.controller.currentZ);
  });
});

describe('PlayerController deterministic replay (T02.15)', () => {
  interface Frame {
    moveX: number;
    moveZ: number;
    run: boolean;
    jumpPressed: boolean;
    jumpHeld: boolean;
    jumpReleased: boolean;
    cameraYaw: number;
  }

  function recordScript(): Frame[] {
    const frames: Frame[] = [];
    for (let i = 0; i < 300; i += 1) {
      frames.push({
        moveZ: i < 60 ? 1 : i < 140 ? -1 : i < 200 ? 0 : Math.cos(i * 0.05),
        moveX: i >= 60 && i < 200 ? Math.sin(i * 0.09) : i >= 200 ? 1 : 0,
        run: i >= 30 && i < 250,
        jumpPressed: i === 20 || i === 80 || i === 85 || i === 150 || i === 152,
        jumpHeld: (i >= 20 && i < 30) || (i >= 80 && i < 82) || (i >= 150 && i < 165),
        jumpReleased: i === 25 || i === 82 || i === 160,
        cameraYaw: Math.sin(i * 0.02) * 0.8,
      });
    }
    return frames;
  }

  function runScript(script: Frame[]): string[] {
    const sim = createSim(0, REST_Y, 0);
    const log: string[] = [];
    settle(sim);
    for (const f of script) {
      sim.controller.update(
        STEP,
        input({
          moveX: f.moveX,
          moveZ: f.moveZ,
          runActive: f.run,
          jumpPressed: f.jumpPressed,
          jumpHeld: f.jumpHeld,
          jumpReleased: f.jumpReleased,
        }),
        f.cameraYaw,
      );
      log.push(
        `${sim.controller.currentX},${sim.controller.currentY},${sim.controller.currentZ},${sim.controller.yaw}`,
      );
    }
    return log;
  }

  it('produces identical trajectories for identical recorded inputs', () => {
    const script = recordScript();
    const first = runScript(script);
    const second = runScript(script);
    expect(second).toEqual(first);
    // The script actually moves, jumps, rotates the camera and changes yaw.
    expect(new Set(first).size).toBeGreaterThan(200);
  });

  it('diverges when a single jump press is removed', () => {
    const script = recordScript();
    const baseline = runScript(script);
    const altered = script.map((f, i) => (i === 20 ? { ...f, jumpPressed: false } : f));
    const changed = runScript(altered);
    expect(changed).not.toEqual(baseline);
    const divergenceIndex = changed.findIndex((line, i) => line !== baseline[i]);
    expect(divergenceIndex).toBeGreaterThanOrEqual(0);
    expect(divergenceIndex).toBeLessThan(25);
  });
});

describe('PlayerController horse mount and flight', () => {
  const mount = config.mount;
  const flight = config.flight;

  it('mounts and dismounts only while grounded and scales ground speed', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    expect(sim.controller.mounted).toBe(false);

    sim.controller.update(STEP, input({ mountPressed: true }), 0);
    expect(sim.controller.mounted).toBe(true);

    for (let i = 0; i < 20; i += 1) {
      sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    }
    expect(sim.controller.horizontalSpeed).toBeCloseTo(
      M.walkSpeed * mount.speedMultiplier,
      5,
    );

    for (let i = 0; i < 20; i += 1) {
      sim.controller.update(STEP, input({ moveZ: 1, runActive: true }), 0);
    }
    expect(sim.controller.horizontalSpeed).toBeCloseTo(
      M.runSpeed * mount.speedMultiplier,
      5,
    );

    sim.controller.update(STEP, input({ mountPressed: true }), 0);
    expect(sim.controller.mounted).toBe(false);

    // Mounting in mid-air is ignored.
    const air = createSim(0, REST_Y + 10, 0, 0);
    air.floorEnabled = false;
    air.body.grounded = false;
    air.controller.update(STEP, input({ mountPressed: true }), 0);
    expect(air.controller.mounted).toBe(false);
  });

  it('starts flight with takeoff lift, cancels mounting and flies camera-relative', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    sim.controller.update(STEP, input({ mountPressed: true }), 0);
    expect(sim.controller.mounted).toBe(true);

    sim.controller.update(STEP, input({ flyPressed: true }), 0);
    expect(sim.controller.flying).toBe(true);
    expect(sim.controller.mounted).toBe(false);
    expect(sim.controller.velocityY).toBeGreaterThan(3);
    expect(sim.controller.grounded).toBe(false);

    for (let i = 0; i < 30; i += 1) {
      sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    }
    expect(sim.controller.horizontalSpeed).toBeCloseTo(flight.speed, 5);
    expect(Math.abs(sim.controller.currentZ)).toBeGreaterThan(2);

    // Camera yaw rotates horizontal flight direction.
    const rotated = createSim(0, REST_Y, 0);
    settle(rotated);
    rotated.controller.update(STEP, input({ flyPressed: true }), 0);
    for (let i = 0; i < 120; i += 1) {
      rotated.controller.update(STEP, input({ moveZ: 1 }), Math.PI / 2);
    }
    expect(rotated.controller.currentX).toBeGreaterThan(5);
    expect(Math.abs(rotated.controller.currentZ)).toBeLessThan(1e-6);
  });

  it('ascends while jump is held, descends while run is held and clamps altitude', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    sim.controller.update(STEP, input({ flyPressed: true }), 0);

    for (let i = 0; i < 40; i += 1) {
      sim.controller.update(STEP, input({ jumpHeld: true }), 0);
    }
    expect(sim.controller.velocityY).toBeCloseTo(flight.verticalSpeed, 5);
    const climbed = sim.controller.currentY;
    expect(climbed).toBeGreaterThan(REST_Y + 1);

    for (let i = 0; i < 50; i += 1) {
      sim.controller.update(STEP, input({ runHeld: true }), 0);
    }
    expect(sim.controller.velocityY).toBeCloseTo(-flight.verticalSpeed, 5);
    expect(sim.controller.currentY).toBeLessThan(climbed);

    sim.body.y = flight.maxAltitude + 5;
    sim.controller.update(STEP, input({ jumpHeld: true }), 0);
    expect(sim.body.y).toBeLessThanOrEqual(flight.maxAltitude + 1e-6);
    expect(sim.controller.velocityY).toBeLessThanOrEqual(0);
  });

  it('toggles flight off to fall and resets to the safe point below the kill plane', () => {
    const sim = createSim(0, REST_Y, 0);
    settle(sim);
    const safeX = sim.controller.currentX;
    const safeY = sim.controller.currentY;
    const safeZ = sim.controller.currentZ;

    sim.controller.update(STEP, input({ flyPressed: true }), 0);
    for (let i = 0; i < 10; i += 1) {
      sim.controller.update(STEP, input({ moveZ: 1 }), 0);
    }
    expect(sim.controller.currentY).toBeGreaterThan(REST_Y);

    sim.controller.update(STEP, input({ flyPressed: true }), 0);
    expect(sim.controller.flying).toBe(false);
    expect(sim.controller.velocityY).toBeLessThan(1);
    for (let i = 0; i < 10; i += 1) {
      sim.controller.update(STEP, createInputFrame(), 0);
      expect(sim.controller.flying).toBe(false);
    }

    const falling = createSim(0, REST_Y, 0);
    settle(falling);
    falling.floorEnabled = false;
    falling.body.grounded = false;
    falling.body.y = M.killPlaneY - 2;
    falling.controller.update(STEP, input({ flyPressed: true }), 0);
    expect(falling.controller.flying).toBe(false);
    expect(falling.controller.currentX).toBe(0);
    expect(falling.controller.currentY).toBe(REST_Y);
    expect(falling.controller.currentZ).toBe(0);

    sim.controller.teleport(safeX, safeY, safeZ);
    sim.controller.update(STEP, input({ flyPressed: true }), 0);
    expect(sim.controller.flying).toBe(true);
    sim.controller.teleport(safeX, safeY, safeZ);
    expect(sim.controller.flying).toBe(false);
    expect(sim.controller.mounted).toBe(false);
  });
});
