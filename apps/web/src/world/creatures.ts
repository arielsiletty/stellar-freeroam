// Ambient wildlife: circling birds, grazing deer, fluttering butterflies and
// lake fish. GLB models load asynchronously with graceful fallback; per-frame
// updates reuse scratch math objects so the frame loop stays allocation-free.

import {
  AnimationMixer,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Euler,
  InstancedMesh,
  LoopRepeat,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Scene,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { config } from '@core/config';
import { hash2, lerp, mulberry32, smoothstep } from './noise';
import { LAKE_CENTER, WATER_Y, heightAt } from './terrain';

const L = config.landscape;
const MODEL_BASE = `${import.meta.env.BASE_URL || '/'}models/`;
const TWO_PI = Math.PI * 2;

interface BirdInstance {
  readonly object: Object3D;
  readonly mixer: AnimationMixer;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
  readonly altitude: number;
  readonly speed: number;
  angle: number;
  bobPhase: number;
}

interface DeerInstance {
  readonly object: Object3D;
  readonly mixer: AnimationMixer;
  readonly idle: AnimationAction | null;
  readonly run: AnimationAction | null;
  readonly homeX: number;
  readonly homeZ: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  moving: boolean;
  timer: number;
  weight: number;
}

interface ButterflyState {
  readonly spotX: number;
  readonly spotZ: number;
  readonly angle: number;
  readonly radius: number;
  readonly height: number;
  readonly speed: number;
  readonly phase: number;
}

interface FishState {
  readonly angle: number;
  readonly radius: number;
  readonly speed: number;
  readonly depth: number;
  readonly size: number;
}

function findClip(clips: readonly AnimationClip[], names: readonly string[]): AnimationClip | null {
  for (const name of names) {
    const clip = clips.find((c) => c.name === name);
    if (clip) return clip;
  }
  return clips[0] ?? null;
}

function boxScaleForHeight(root: Object3D, targetHeight: number): number {
  const box = new Box3().setFromObject(root);
  const size = new Vector3();
  box.getSize(size);
  const raw = Math.max(size.y, 1e-4);
  return targetHeight / raw;
}

async function loadModel(loader: GLTFLoader, file: string): Promise<{ scene: Object3D; animations: AnimationClip[] } | null> {
  try {
    const gltf = await loader.loadAsync(`${MODEL_BASE}${file}`);
    return { scene: gltf.scene, animations: gltf.animations };
  } catch (error: unknown) {
    console.warn(`Creature model not loaded: ${file}`, error);
    return null;
  }
}

function buildButterflies(scene: Scene, high: boolean): { mesh: InstancedMesh; geometry: BufferGeometry; material: Material; states: ButterflyState[]; count: number } {
  const count = high ? L.butterflyCount[0] : L.butterflyCount[1];
  const geom = new BufferGeometry();
  const positions = new Float32Array([
    0, 0, 0, -0.26, 0.03, -0.16, -0.05, 0.02, 0.18,
    0, 0, 0, 0.26, 0.03, -0.16, 0.05, 0.02, 0.18,
    0, 0, 0, -0.16, 0.01, 0.16, 0.16, 0.01, 0.16,
  ]);
  const colors = new Float32Array([
    1, 0.95, 0.72, 1, 0.96, 0.78, 1, 0.9, 0.6,
    1, 0.95, 0.72, 1, 0.96, 0.78, 1, 0.9, 0.6,
    0.95, 0.9, 0.95, 0.95, 0.9, 0.95, 0.95, 0.9, 0.95,
  ]);
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('color', new BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
  const mesh = new InstancedMesh(geom, material, Math.max(1, count));
  mesh.name = 'butterflies';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const rand = mulberry32(0xb077e2);
  const states: ButterflyState[] = [];
  const spots = L.butterflySpots;
  const palette = [new Color('#fff3c4'), new Color('#ffd26e'), new Color('#f29ac0'), new Color('#b79cf2'), new Color('#ffe9a8')];
  for (let i = 0; i < count; i += 1) {
    const spot = spots[i % spots.length] ?? { x: 0, z: 0 };
    states.push({
      spotX: spot.x + (rand() - 0.5) * 22,
      spotZ: spot.z + (rand() - 0.5) * 22,
      angle: rand() * TWO_PI,
      radius: lerp(L.butterflyRadiusMin, L.butterflyRadiusMax, rand()),
      height: lerp(L.butterflyHeightMin, L.butterflyHeightMax, rand()),
      speed: 0.4 + rand() * 0.9,
      phase: rand() * TWO_PI,
    });
    const tint = palette[Math.floor(rand() * palette.length) % palette.length] ?? palette[0];
    if (tint) mesh.setColorAt(i, tint);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = count;
  mesh.visible = count > 0;
  scene.add(mesh);
  return { mesh, geometry: geom, material, states, count };
}

function buildFish(scene: Scene, high: boolean): { mesh: InstancedMesh; geometry: BufferGeometry; material: Material; states: FishState[]; count: number } {
  const count = high ? L.fishCount[0] : L.fishCount[1];
  const geometry = new ConeGeometry(0.18, 0.72, 5);
  geometry.rotateX(Math.PI * 0.5);
  const material = new MeshBasicMaterial({ color: new Color('#4b7d86') });
  const mesh = new InstancedMesh(geometry, material, Math.max(1, count));
  mesh.name = 'fish';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const rand = mulberry32(0xf15);
  const states: FishState[] = [];
  for (let i = 0; i < count; i += 1) {
    states.push({
      angle: rand() * TWO_PI,
      radius: lerp(L.fishRadiusMin, L.fishRadiusMax, Math.sqrt(rand())),
      speed: lerp(L.fishOrbitSpeedMin, L.fishOrbitSpeedMax, rand()) * (rand() < 0.5 ? -1 : 1),
      depth: L.fishDepth + rand() * 0.45,
      size: 0.7 + rand() * 0.8,
    });
  }
  mesh.count = count;
  mesh.visible = count > 0;
  scene.add(mesh);
  return { mesh, geometry, material, states, count };
}

export interface CreaturesOptions {
  readonly scene: Scene;
  readonly high: boolean;
}

export class Creatures {
  private readonly birds: BirdInstance[] = [];
  private readonly deer: DeerInstance[] = [];
  private readonly birdRoots: Object3D[] = [];
  private readonly deerRoots: Object3D[] = [];
  private readonly ownedGeometries: BufferGeometry[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly butterflies: ReturnType<typeof buildButterflies>;
  private readonly fish: ReturnType<typeof buildFish>;
  private readonly butterflyPalette: Color[] = [];
  private readonly tmpPos = new Vector3();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpEuler = new Euler();
  private readonly tmpScale = new Vector3();
  private readonly tmpMatrix = new Matrix4();
  private time = 0;
  private disposed = false;
  readonly birdCount: number;
  readonly deerCount: number;

  private constructor(scene: Scene, high: boolean) {
    this.butterflies = buildButterflies(scene, high);
    this.fish = buildFish(scene, high);
    this.ownedGeometries.push(this.butterflies.geometry, this.fish.geometry);
    this.ownedMaterials.push(this.butterflies.material, this.fish.material);
    this.birdCount = high ? L.birdCount[0] : L.birdCount[1];
    this.deerCount = high ? L.deerCount[0] : L.deerCount[1];
    for (let i = 0; i < 6; i += 1) {
      this.butterflyPalette.push(new Color().setHSL(0.12 + i * 0.14, 0.7, 0.72));
    }
  }

  static async create(options: CreaturesOptions): Promise<Creatures> {
    const { scene, high } = options;
    const creatures = new Creatures(scene, high);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [deerGltf, birdGltf] = await Promise.all([
      loadModel(loader, 'deer.glb'),
      loadModel(loader, 'bird.glb'),
    ]);
    if (creatures.disposed) {
      creatures.dispose();
      return creatures;
    }
    if (birdGltf) creatures.spawnBirds(scene, birdGltf.scene, birdGltf.animations, creatures.birdCount);
    if (deerGltf) creatures.spawnDeer(scene, deerGltf.scene, deerGltf.animations, creatures.deerCount);
    return creatures;
  }

  private spawnBirds(scene: Scene, template: Object3D, clips: readonly AnimationClip[], count: number): void {
    const scale = boxScaleForHeight(template, 0.95);
    const clip = findClip(clips, ['Flapping', 'Gliding', 'Takeoff']);
    const rand = mulberry32(0xb12d5);
    for (let i = 0; i < count; i += 1) {
      const root = cloneSkeleton(template) as Object3D;
      root.scale.multiplyScalar(scale);
      root.name = `bird-${i}`;
      scene.add(root);
      this.birdRoots.push(root);
      const mixer = new AnimationMixer(root);
      if (clip) {
        const action = mixer.clipAction(clip);
        action.setLoop(LoopRepeat, Infinity);
        action.time = rand() * clip.duration;
        action.play();
      }
      this.birds.push({
        object: root,
        mixer,
        centerX: (rand() - 0.5) * 180,
        centerZ: -60 + (rand() - 0.5) * 220,
        radius: 38 + rand() * (L.birdFlightRadius - 30),
        altitude: lerp(L.birdFlightHeightMin, L.birdFlightHeightMax, rand()),
        speed: lerp(L.birdOrbitSpeedMin, L.birdOrbitSpeedMax, rand()) * (rand() < 0.3 ? -1 : 1),
        angle: rand() * TWO_PI,
        bobPhase: rand() * TWO_PI,
      });
    }
  }

  private spawnDeer(scene: Scene, template: Object3D, clips: readonly AnimationClip[], count: number): void {
    const scale = boxScaleForHeight(template, 1.95);
    const idleClip = findClip(clips, ['Eat.001', 'Eat', 'LookAround.000', 'Idle', 'Stand']);
    const runClip = findClip(clips, ['Run', 'Stand', 'Idle']);
    const rand = mulberry32(0xdea3);
    const homes = L.deerHomes;
    for (let i = 0; i < count; i += 1) {
      const root = cloneSkeleton(template) as Object3D;
      root.scale.multiplyScalar(scale);
      root.name = `deer-${i}`;
      scene.add(root);
      this.deerRoots.push(root);
      const mixer = new AnimationMixer(root);
      const idle = idleClip ? mixer.clipAction(idleClip) : null;
      const run = runClip ? mixer.clipAction(runClip) : null;
      if (idle) {
        idle.setLoop(LoopRepeat, Infinity);
        idle.time = rand() * idle.getClip().duration;
        idle.play();
      }
      if (run) {
        run.setLoop(LoopRepeat, Infinity);
        run.time = rand() * run.getClip().duration;
        run.play();
      }
      const home = homes[i % Math.max(1, homes.length)] ?? { x: 0, z: 0 };
      const x = home.x + (rand() - 0.5) * L.deerRange;
      const z = home.z + (rand() - 0.5) * L.deerRange;
      this.deer.push({
        object: root,
        mixer,
        idle,
        run,
        homeX: home.x,
        homeZ: home.z,
        x,
        z,
        targetX: x,
        targetZ: z,
        heading: rand() * TWO_PI,
        moving: false,
        timer: 0.4 + rand() * 2.2,
        weight: 0,
      });
      this.updateDeerTransform(this.deer[this.deer.length - 1]);
    }
  }

  private updateDeerTransform(deer: DeerInstance | undefined): void {
    if (!deer) return;
    deer.object.position.set(deer.x, heightAt(deer.x, deer.z) - 0.04, deer.z);
    deer.object.rotation.y = deer.heading;
  }

  /** Advance all creatures. Allocation-free. */
  update(dt: number): void {
    if (this.disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, config.budgets.maxDeltaSeconds) : 0;
    this.time += safeDt;

    for (let i = 0; i < this.birds.length; i += 1) {
      const bird = this.birds[i];
      if (!bird) continue;
      bird.angle += bird.speed * safeDt;
      const x = bird.centerX + Math.cos(bird.angle) * bird.radius;
      const z = bird.centerZ + Math.sin(bird.angle) * bird.radius;
      const y = bird.altitude + Math.sin(this.time * 0.7 + bird.bobPhase) * 2.4;
      bird.object.position.set(x, y, z);
      bird.object.rotation.y = -bird.angle + (bird.speed >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      bird.object.rotation.z = Math.sin(this.time * 1.1 + bird.bobPhase) * 0.12;
      bird.mixer.update(safeDt);
    }

    for (let i = 0; i < this.deer.length; i += 1) {
      const deer = this.deer[i];
      if (!deer) continue;
      let moving = deer.moving;
      if (moving) {
        const dx = deer.targetX - deer.x;
        const dz = deer.targetZ - deer.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.5) {
          deer.moving = false;
          deer.timer = lerp(L.deerIdleTimeMin, L.deerIdleTimeMax, hash2(i, Math.floor(this.time * 3)));
        } else {
          const step = Math.min(dist, L.deerMoveSpeed * safeDt);
          deer.x += (dx / dist) * step;
          deer.z += (dz / dist) * step;
          const targetHeading = Math.atan2(dx, dz);
          let diff = targetHeading - deer.heading;
          while (diff > Math.PI) diff -= TWO_PI;
          while (diff < -Math.PI) diff += TWO_PI;
          deer.heading += diff * Math.min(1, safeDt * 4);
        }
      } else {
        deer.timer -= safeDt;
        if (deer.timer <= 0) {
          const angle = hash2(i, Math.floor(this.time * 7) + 13) * TWO_PI;
          const r = 4 + hash2(i, Math.floor(this.time * 11) + 31) * L.deerRange;
          deer.targetX = deer.homeX + Math.cos(angle) * r;
          deer.targetZ = deer.homeZ + Math.sin(angle) * r;
          deer.moving = true;
          deer.timer = lerp(L.deerMoveTimeMin, L.deerMoveTimeMax, hash2(i, Math.floor(this.time * 5)));
        }
      }
      moving = deer.moving;
      const targetWeight = moving ? 1 : 0;
      deer.weight += (targetWeight - deer.weight) * Math.min(1, safeDt * 4.5);
      if (deer.idle) deer.idle.setEffectiveWeight(smoothstep(1, 0.35, deer.weight));
      if (deer.run) deer.run.setEffectiveWeight(smoothstep(0.25, 0.9, deer.weight));
      deer.mixer.update(safeDt);
      this.updateDeerTransform(deer);
    }

    const bMesh = this.butterflies.mesh;
    if (bMesh.visible && this.butterflies.count > 0) {
      const matrix = this.tmpMatrix;
      const pos = this.tmpPos;
      const quat = this.tmpQuat;
      const euler = this.tmpEuler;
      const scale = this.tmpScale;
      for (let i = 0; i < this.butterflies.count; i += 1) {
        const s = this.butterflies.states[i];
        if (!s) continue;
        const t = this.time;
        const orbit = s.angle + t * s.speed;
        const px = s.spotX + Math.cos(orbit) * s.radius + Math.sin(t * 1.7 + s.phase) * 0.8;
        const pz = s.spotZ + Math.sin(orbit * 1.13) * s.radius * 0.8;
        const py = heightAt(s.spotX, s.spotZ) + s.height + Math.sin(t * 2.3 + s.phase) * 0.35;
        const flap = 0.25 + Math.abs(Math.sin(t * 13 + s.phase)) * 0.9;
        const yaw = orbit + Math.sin(t * 0.8 + s.phase) * 0.5;
        pos.set(px, py, pz);
        euler.set(0.18 * Math.sin(t * 1.9 + s.phase), yaw, 0.12);
        quat.setFromEuler(euler);
        scale.set(flap * 1.1, 1, 1.1);
        matrix.compose(pos, quat, scale);
        bMesh.setMatrixAt(i, matrix);
      }
      bMesh.instanceMatrix.needsUpdate = true;
    }

    const fMesh = this.fish.mesh;
    if (fMesh.visible && this.fish.count > 0) {
      const matrix = this.tmpMatrix;
      const pos = this.tmpPos;
      const quat = this.tmpQuat;
      const euler = this.tmpEuler;
      const scale = this.tmpScale;
      for (let i = 0; i < this.fish.count; i += 1) {
        const f = this.fish.states[i];
        if (!f) continue;
        const a = f.angle + this.time * f.speed;
        const px = LAKE_CENTER.x + Math.cos(a) * f.radius;
        const pz = LAKE_CENTER.z + Math.sin(a * 1.07) * f.radius * 0.8;
        const py = WATER_Y - f.depth + Math.sin(this.time * 1.3 + i) * 0.12;
        pos.set(px, py, pz);
        euler.set(0, -a + (f.speed >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5), 0);
        quat.setFromEuler(euler);
        scale.setScalar(f.size);
        matrix.compose(pos, quat, scale);
        fMesh.setMatrixAt(i, matrix);
      }
      fMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const root of this.birdRoots) {
      this.disposeObject(root);
      root.removeFromParent();
    }
    for (const root of this.deerRoots) {
      this.disposeObject(root);
      root.removeFromParent();
    }
    this.birdRoots.length = 0;
    this.deerRoots.length = 0;
    this.birds.length = 0;
    this.deer.length = 0;
    this.butterflies.mesh.removeFromParent();
    this.fish.mesh.removeFromParent();
    for (const geo of this.ownedGeometries) geo.dispose();
    for (const mat of this.ownedMaterials) mat.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }

  private disposeObject(root: Object3D): void {
    root.traverse((object) => {
      const skinned = object as SkinnedMesh;
      const mesh = object as Mesh;
      if (skinned.isSkinnedMesh) skinned.skeleton?.dispose();
      if (mesh.isMesh) {
        // Cloned skinned meshes share geometry with the loaded template, so
        // only dispose instance-owned materials here.
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          for (const m of mat) m.dispose();
        } else if (mat) {
          mat.dispose();
        }
      }
    });
  }
}
