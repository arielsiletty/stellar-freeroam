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

interface RigFixture {
  rig: PlayerRig;
  scene: Scene;
  store: ReturnType<typeof createStore>;
  steps: () => number;
  capsule: CharacterBody;
}

function makeRig(): RigFixture {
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
  return { rig, scene, store, steps: () => stepCount, capsule };
}

function stepRig(rig: PlayerRig, count: number): void {
  for (let i = 0; i < count; i += 1) rig.fixedUpdate(STEP);
}

describe('PlayerRig integration (T02.1-T02.14)', () => {
  it('adds the character model and dust system to the scene on construction', () => {
    const { rig, scene } = makeRig();
    expect(scene.getObjectByName('player-character')).toBeDefined();
    expect(scene.getObjectByName('player-dust')).toBeInstanceOf(InstancedMesh);
    rig.dispose();
  });

  it('steps physics once per fixed update and interpolates on render', () => {
    const { rig, steps } = makeRig();
    keyEvent('keydown', 'KeyW');
    stepRig(rig, 30);
    expect(steps()).toBe(30);
    rig.render(0.5);
    expect(rig.focusX).toBeCloseTo(0, 5);
    expect(Math.abs(rig.focusZ)).toBeGreaterThan(0.1);
    expect(rig.focusY).toBeCloseTo(REST_Y - FEET_OFFSET, 3);
    keyEvent('keyup', 'KeyW');
    rig.dispose();
  });

  it('jumps with Space and leaves the ground', () => {
    const { rig } = makeRig();
    keyEvent('keydown', 'Space');
    stepRig(rig, 6);
    rig.render(1);
    expect(rig.focusY).toBeGreaterThan(REST_Y - FEET_OFFSET + 0.05);
    keyEvent('keyup', 'Space');
    rig.dispose();
  });

  it('skips dust and body bob when reduced motion is enabled', () => {
    const { rig, scene, store } = makeRig();
    store.patchSettings({ accessibility: { reduceMotion: true } });
    const dust = scene.getObjectByName('player-dust') as InstancedMesh;
    keyEvent('keydown', 'KeyW');
    stepRig(rig, 60);
    expect(dust.visible).toBe(false);
    expect(dust.count).toBe(0);
    rig.render(1);
    keyEvent('keyup', 'KeyW');
    rig.dispose();
  });

  it('rebuilds the character model when the player body color changes', () => {
    const { rig, scene, store } = makeRig();
    const before = scene.getObjectByName('player-character');
    store.setPlayer({ nickname: 'tester', bodyColor: 0xff0000, accessory: 'none' });
    stepRig(rig, 1);
    const after = scene.getObjectByName('player-character');
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
    let modelCount = 0;
    for (const child of scene.children) {
      if (child.name === 'player-character') modelCount += 1;
    }
    expect(modelCount).toBe(1);
    rig.dispose();
  });

  it('removes scene objects and stops processing after dispose', () => {
    const { rig, scene, steps } = makeRig();
    stepRig(rig, 2);
    const before = steps();
    rig.dispose();
    expect(scene.getObjectByName('player-character')).toBeUndefined();
    expect(scene.getObjectByName('player-dust')).toBeUndefined();
    rig.fixedUpdate(STEP);
    expect(steps()).toBe(before);
    rig.dispose();
  });
});
