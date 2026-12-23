import { InstancedMesh, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { createStore } from '@core/store';
import type { CharacterBody } from '@player/controller';
import type { CameraCollisionProbe } from '@player/camera';
import { PlayerRig } from '@player/rig';

const STEP = 1 / 60;
const REST_Y = config.movement.capsuleHeight / 2 + config.physics.controllerOffset;
const FEET_OFFSET = config.movement.capsuleHeight / 2;

function keyEvent(type: 'keydown' | 'keyup', code: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true, bubbles: true }));
}

function makeRig(): {
  rig: PlayerRig;
  scene: Scene;
  steps: () => number;
} {
  const canvas = document.createElement('canvas');
  const scene = new Scene();
  const camera = new PerspectiveCamera(
    config.camera.baseFovDeg,
    16 / 9,
    0.1,
    config.render.farPlane,
  );
  let stepCount = 0;
  const capsule: CharacterBody = {
    x: 0,
    y: REST_Y,
    z: 0,
    grounded: true,
    move(dx: number, dy: number, dz: number): void {
      this.x += dx;
      this.y += dy;
      this.z += dz;
      if (this.y <= REST_Y) {
        this.y = REST_Y;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    },
    teleport(x: number, y: number, z: number): void {
      this.x = x;
      this.y = y;
      this.z = z;
      this.grounded = y <= REST_Y;
    },
  };
  const store = createStore();
  const cast: CameraCollisionProbe = () => null;
  const rig = new PlayerRig(
    {
      canvas,
      scene,
      camera,
      physics: {
        step(): void {
          stepCount += 1;
        },
      },
      capsule,
      cast,
    },
    store,
  );
  return { rig, scene, steps: () => stepCount };
}

function stepRig(rig: PlayerRig, count: number): void {
  for (let i = 0; i < count; i += 1) rig.fixedUpdate(STEP);
}

describe('input lock during panels and screens', () => {
  it('freezes movement and jump while locked but keeps stepping physics', () => {
    const { rig, steps } = makeRig();
    keyEvent('keydown', 'KeyW');
    stepRig(rig, 30);
    rig.render(1);
    expect(rig.focusZ).toBeLessThan(-0.1);
    keyEvent('keyup', 'KeyW');

    // Let the controller settle on the ground before locking.
    stepRig(rig, 5);
    rig.render(1);
    const lockedX = rig.focusX;
    const lockedY = rig.focusY;
    const lockedZ = rig.focusZ;
    const beforeSteps = steps();

    rig.setInputLocked(true);
    keyEvent('keydown', 'KeyW');
    keyEvent('keydown', 'Space');
    stepRig(rig, 30);
    rig.render(1);

    expect(rig.focusX).toBeCloseTo(lockedX, 6);
    expect(rig.focusY).toBeCloseTo(lockedY, 6);
    expect(rig.focusZ).toBeCloseTo(lockedZ, 6);
    expect(steps()).toBe(beforeSteps + 30);

    rig.setInputLocked(false);
    stepRig(rig, 30);
    rig.render(1);
    expect(rig.focusZ).toBeLessThan(lockedZ - 0.1);
    keyEvent('keyup', 'KeyW');
    keyEvent('keyup', 'Space');
    rig.dispose();
  });

  it('discards a jump pressed while locked so it does not fire on unlock', () => {
    const { rig } = makeRig();
    rig.setInputLocked(true);
    keyEvent('keydown', 'Space');
    stepRig(rig, 3);
    keyEvent('keyup', 'Space');
    rig.setInputLocked(false);
    stepRig(rig, 10);
    rig.render(1);
    const groundedFocusY = REST_Y - FEET_OFFSET;
    expect(rig.focusY).toBeCloseTo(groundedFocusY, 3);
    expect(rig.focusY).toBeLessThan(groundedFocusY + 0.05);
    rig.dispose();
  });

  it('renders the character and dust even while input is locked', () => {
    const { rig, scene } = makeRig();
    rig.setInputLocked(true);
    stepRig(rig, 10);
    rig.render(0.5);
    expect(scene.getObjectByName('player-character')).toBeDefined();
    expect(scene.getObjectByName('player-dust')).toBeInstanceOf(InstancedMesh);
    rig.dispose();
  });
});
