import {
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { config } from '@core/config';

const TWO_PI = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;

interface Particle {
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Pooled low-poly dust puffs (max 12, lifetime 0.4 s) rendered with a single
 * InstancedMesh. Deterministic emitters for footstep puffs and landing bursts.
 * Disabled entirely when reduced motion is requested.
 */
export class DustSystem {
  readonly mesh: InstancedMesh;
  private readonly particles: Particle[] = [];
  private readonly geometry: OctahedronGeometry;
  private readonly material: MeshBasicMaterial;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly rotation = new Quaternion();
  private footstepTimer = 0;
  private footstepCounter = 0;

  constructor() {
    const dust = config.dust;
    this.geometry = new OctahedronGeometry(1, 0);
    this.material = new MeshBasicMaterial({
      color: dust.color,
      transparent: true,
      opacity: dust.opacity,
      depthWrite: false,
    });
    this.mesh = new InstancedMesh(this.geometry, this.material, dust.maxParticles);
    this.mesh.name = 'player-dust';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < dust.maxParticles; i += 1) {
      this.particles.push({ active: false, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    }
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    let target: Particle | undefined;
    for (let i = 0; i < this.particles.length; i += 1) {
      const candidate = this.particles[i];
      if (candidate && !candidate.active) {
        target = candidate;
        break;
      }
    }
    if (!target) {
      // Recycle the oldest particle when the pool is full.
      let oldestAge = -1;
      for (let i = 0; i < this.particles.length; i += 1) {
        const candidate = this.particles[i];
        if (candidate && candidate.age > oldestAge) {
          target = candidate;
          oldestAge = candidate.age;
        }
      }
    }
    if (!target) return;
    target.active = true;
    target.age = 0;
    target.x = x;
    target.y = y;
    target.z = z;
    target.vx = vx;
    target.vy = vy;
    target.vz = vz;
  }

  /** Deterministic landing burst of dust puffs at the feet. */
  burst(x: number, feetY: number, z: number): void {
    const dust = config.dust;
    const count = dust.landBurst;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * TWO_PI;
      this.spawn(
        x,
        feetY,
        z,
        Math.cos(angle) * dust.landSpeed * dust.spread,
        dust.riseSpeed,
        Math.sin(angle) * dust.landSpeed * dust.spread,
      );
    }
  }

  private spawnFootstep(x: number, feetY: number, z: number): void {
    const dust = config.dust;
    const angle = this.footstepCounter * GOLDEN_ANGLE;
    this.footstepCounter = (this.footstepCounter + 1) % config.dust.maxParticles;
    const side = this.footstepCounter % 2 === 0 ? 1 : -1;
    const sideOffset = config.character.hipSpacing * side;
    this.spawn(
      x + Math.cos(angle) * sideOffset,
      feetY,
      z + Math.sin(angle) * sideOffset,
      Math.cos(angle) * dust.footSpeed * dust.spread,
      dust.riseSpeed,
      Math.sin(angle) * dust.footSpeed * dust.spread,
    );
  }

  /** Advance footstep cadence, spawn dust as needed, and update the pool. */
  step(
    dt: number,
    grounded: boolean,
    speed: number,
    x: number,
    feetY: number,
    z: number,
    reduceMotion: boolean,
  ): void {
    if (reduceMotion) {
      this.hideAll();
      this.footstepTimer = 0;
      return;
    }
    const anim = config.animation;
    const dust = config.dust;
    if (grounded && speed > anim.idleSpeedThreshold) {
      const interval = speed > anim.walkRunThreshold ? dust.runInterval : dust.walkInterval;
      this.footstepTimer -= dt;
      if (this.footstepTimer <= 0) {
        this.spawnFootstep(x, feetY, z);
        this.footstepTimer = interval;
      }
    } else {
      this.footstepTimer = 0;
    }
    this.update(dt);
  }

  private update(dt: number): void {
    const dust = config.dust;
    let visibleCount = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const particle = this.particles[i];
      if (!particle || !particle.active) continue;
      particle.age += dt;
      if (particle.age >= dust.lifetime) {
        particle.active = false;
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.z += particle.vz * dt;
      particle.vy -= dust.gravity * dt;
      if (particle.y < 0) particle.y = 0;

      const remaining = 1 - particle.age / dust.lifetime;
      const size = dust.size * remaining;
      this.position.set(particle.x, particle.y + size * 0.5, particle.z);
      this.scale.set(size, size, size);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.mesh.setMatrixAt(visibleCount, this.matrix);
      visibleCount += 1;
    }
    this.mesh.count = visibleCount;
    this.mesh.visible = visibleCount > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private hideAll(): void {
    for (let i = 0; i < this.particles.length; i += 1) {
      const particle = this.particles[i];
      if (particle) particle.active = false;
    }
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Number of active particles (used by tests). */
  get activeCount(): number {
    let count = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      if (this.particles[i]?.active) count += 1;
    }
    return count;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }
}
