import { config, FIXED_STEP_SECONDS } from './config';

export type StepFn = (stepSeconds: number) => void;

/** Interpolation fraction between the previous and current simulation state. */
export type RenderFn = (alpha: number, frameSeconds: number) => void;

export interface LoopOptions {
  /** Called once per fixed simulation step. */
  readonly step: StepFn;
  /** Called once per rendered frame with the interpolation alpha. */
  readonly render: RenderFn;
  /** Fixed step length. Defaults to the 60 Hz constant. */
  readonly stepSeconds?: number;
  /** Maximum catch-up steps per frame. Defaults to the PRD value. */
  readonly maxSteps?: number;
  /** Maximum accepted delta in seconds. Defaults to the PRD value. */
  readonly maxDelta?: number;
  /** Monotonic clock in milliseconds. Injectable for tests. */
  readonly now?: () => number;
}

/**
 * Fixed-timestep game loop.
 *
 * The simulation advances in whole 1/60 s steps so physics and movement stay
 * deterministic. Rendering receives an interpolation alpha so visuals stay smooth
 * at any display refresh rate. Long stalls are clamped: no spiral of death, at most
 * `maxSteps` catch-up steps per frame, and the remainder is dropped.
 *
 * The loop performs no allocation inside its hot path.
 */
export class GameLoop {
  private readonly stepFn: StepFn;
  private readonly renderFn: RenderFn;
  private readonly stepSeconds: number;
  private readonly maxSteps: number;
  private readonly maxDelta: number;
  private readonly now: () => number;

  private accumulator = 0;
  private lastTime = 0;
  private running = false;
  private rafId: number | null = null;

  /** Smoothed frames per second, updated once per second. */
  private fps = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;

  /** Total fixed steps executed. Useful for tests and diagnostics. */
  private steps = 0;
  /** Total rendered frames. */
  private frames = 0;

  constructor(options: LoopOptions) {
    this.stepFn = options.step;
    this.renderFn = options.render;
    this.stepSeconds = options.stepSeconds ?? FIXED_STEP_SECONDS;
    this.maxSteps = options.maxSteps ?? config.budgets.maxCatchUpSteps;
    this.maxDelta = options.maxDelta ?? config.budgets.maxDeltaSeconds;
    this.now = options.now ?? (() => performance.now());
  }

  get isRunning(): boolean {
    return this.running;
  }

  get fpsValue(): number {
    return this.fps;
  }

  get stepCount(): number {
    return this.steps;
  }

  get frameCount(): number {
    return this.frames;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = this.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /** Pause without tearing down; resumes from the current clock. */
  pause(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resume(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = this.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  /**
   * Advance the simulation by an explicit delta. Used by tests and by the
   * visibility handler. Returns the number of steps executed.
   */
  advance(deltaSeconds: number): number {
    const clamped = Math.min(Math.max(deltaSeconds, 0), this.maxDelta);
    this.accumulator += clamped;
    let executed = 0;
    while (this.accumulator >= this.stepSeconds && executed < this.maxSteps) {
      this.stepFn(this.stepSeconds);
      this.accumulator -= this.stepSeconds;
      executed += 1;
      this.steps += 1;
    }
    if (executed === this.maxSteps) {
      // Drop the backlog rather than spiral.
      this.accumulator = 0;
    }
    return executed;
  }

  /** Current interpolation alpha in [0, 1). */
  get alpha(): number {
    return this.accumulator / this.stepSeconds;
  }

  private readonly tick = (): void => {
    if (!this.running) return;
    const time = this.now();
    const deltaMs = time - this.lastTime;
    this.lastTime = time;

    this.advance(deltaMs / 1000);

    const frameSeconds = deltaMs / 1000;
    this.renderFn(this.alpha, frameSeconds);
    this.frames += 1;

    this.fpsFrames += 1;
    this.fpsElapsed += frameSeconds;
    if (this.fpsElapsed >= 1) {
      this.fps = this.fpsFrames / this.fpsElapsed;
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
