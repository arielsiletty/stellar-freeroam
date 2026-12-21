import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { DustSystem } from '@player/dust';

const STEP = 1 / 60;
const dust = config.dust;

function stepIdle(dustSystem: DustSystem, steps: number): void {
  for (let i = 0; i < steps; i += 1) {
    dustSystem.step(STEP, false, 0, 0, 0, 0, false);
  }
}

describe('DustSystem (T02.14)', () => {
  it('allocates a pool of maxParticles instances and starts hidden', () => {
    const system = new DustSystem();
    expect(system.mesh).toBeDefined();
    expect(system.mesh.name).toBe('player-dust');
    expect(system.mesh.count).toBe(0);
    expect(system.mesh.visible).toBe(false);
    expect(system.activeCount).toBe(0);
    expect(system.mesh.instanceMatrix.count).toBe(dust.maxParticles);
    system.dispose();
  });

  it('spawns a landing burst of landBurst particles', () => {
    const system = new DustSystem();
    system.burst(1, 0, 2);
    expect(system.activeCount).toBe(dust.landBurst);
    system.step(STEP, false, 0, 1, 0, 2, false);
    expect(system.mesh.count).toBe(dust.landBurst);
    expect(system.mesh.visible).toBe(true);
    system.dispose();
  });

  it('never exceeds maxParticles when bursting repeatedly', () => {
    const system = new DustSystem();
    for (let i = 0; i < 6; i += 1) system.burst(0, 0, 0);
    expect(system.activeCount).toBe(dust.maxParticles);
    stepIdle(system, 1);
    expect(system.mesh.count).toBeLessThanOrEqual(dust.maxParticles);
    expect(dust.maxParticles).toBe(12);
    system.dispose();
  });

  it('expires particles after lifetime seconds', () => {
    const system = new DustSystem();
    system.burst(0, 0, 0);
    const lifeSteps = Math.ceil(dust.lifetime / STEP) + 1;
    stepIdle(system, lifeSteps);
    expect(system.activeCount).toBe(0);
    expect(system.mesh.count).toBe(0);
    expect(system.mesh.visible).toBe(false);
    system.dispose();
  });

  it('emits footsteps on walkInterval while walking and hides when idle', () => {
    const system = new DustSystem();
    const walkSpeed = (config.animation.idleSpeedThreshold + config.animation.walkRunThreshold) / 2;
    system.step(STEP, true, walkSpeed, 0, 0, 0, false);
    expect(system.activeCount).toBe(1);

    const walkSteps = Math.round(dust.walkInterval / STEP);
    for (let i = 0; i < walkSteps - 1; i += 1) {
      system.step(STEP, true, walkSpeed, 0, 0, 0, false);
    }
    expect(system.activeCount).toBe(1);
    system.step(STEP, true, walkSpeed, 0, 0, 0, false);
    expect(system.activeCount).toBe(2);

    // Idle simulation does not emit more dust; existing particles still age out.
    stepIdle(system, 30);
    expect(system.activeCount).toBe(0);
    system.dispose();
  });

  it('emits footsteps faster while running than while walking', () => {
    const runSpeed = config.animation.walkRunThreshold + 1;
    const runSystem = new DustSystem();
    runSystem.step(STEP, true, runSpeed, 0, 0, 0, false);
    expect(runSystem.activeCount).toBe(1);
    const runSteps = Math.round(dust.runInterval / STEP);
    for (let i = 0; i < runSteps - 1; i += 1) {
      runSystem.step(STEP, true, runSpeed, 0, 0, 0, false);
    }
    expect(runSystem.activeCount).toBe(1);
    runSystem.step(STEP, true, runSpeed, 0, 0, 0, false);
    expect(runSystem.activeCount).toBe(2);
    runSystem.dispose();

    const walkSystem = new DustSystem();
    walkSystem.step(STEP, true, runSpeed - 2, 0, 0, 0, false);
    for (let i = 0; i < runSteps; i += 1) {
      walkSystem.step(STEP, true, runSpeed - 2, 0, 0, 0, false);
    }
    expect(walkSystem.activeCount).toBe(1);
    walkSystem.dispose();
  });

  it('does not emit footsteps while airborne or moving below the idle threshold', () => {
    const system = new DustSystem();
    for (let i = 0; i < 60; i += 1) {
      system.step(STEP, false, 6, 0, 1, 0, false);
      system.step(STEP, true, config.animation.idleSpeedThreshold, 0, 0, 0, false);
    }
    expect(system.activeCount).toBe(0);
    expect(system.mesh.visible).toBe(false);
    system.dispose();
  });

  it('hides and clears all particles when reduced motion is enabled', () => {
    const system = new DustSystem();
    system.burst(0, 0, 0);
    system.step(STEP, true, 2, 0, 0, 0, false);
    expect(system.activeCount).toBeGreaterThan(0);

    system.step(STEP, true, 6, 0, 0, 0, true);
    expect(system.activeCount).toBe(0);
    expect(system.mesh.count).toBe(0);
    expect(system.mesh.visible).toBe(false);

    for (let i = 0; i < 60; i += 1) {
      system.step(STEP, true, 6, 0, 0, 0, true);
    }
    expect(system.activeCount).toBe(0);
    system.dispose();
  });

  it('removes the mesh from its parent on dispose', () => {
    const system = new DustSystem();
    const parent = new Group();
    parent.add(system.mesh);
    expect(system.mesh.parent).toBe(parent);
    system.dispose();
    expect(system.mesh.parent).toBeNull();
  });
});
