import { DirectionalLight, HemisphereLight, Object3D, Vector3, type Scene } from 'three';
import { config, qualityProfiles, type QualityTier } from '@core/config';

/**
 * Two-light rig: one shadow-casting directional sun plus one hemisphere fill,
 * matching `config.render.maxLights`. `ambientIntensity` is folded into the
 * hemisphere fill so the light count stays at two.
 */
export class LightingRig {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly target: Object3D;
  private readonly sunDirection = new Vector3(
    config.render.sunDirX,
    config.render.sunDirY,
    config.render.sunDirZ,
  ).normalize();
  private readonly texelSize: number;
  private readonly extent: number;
  private readonly mapSize: number;

  constructor(tier: QualityTier = 'medium') {
    const r = config.render;
    const profile = qualityProfiles[tier];
    this.mapSize = profile.shadowMapSize;
    this.extent = r.shadowDistance + r.shadowCameraPadding;
    this.texelSize = (this.extent * 2) / this.mapSize;

    this.target = new Object3D();
    this.sun = new DirectionalLight(r.sunColor, r.sunIntensity);
    this.sun.castShadow = profile.shadowsEnabled;
    if (profile.shadowsEnabled) {
      this.sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      const camera = this.sun.shadow.camera;
      camera.left = -this.extent;
      camera.right = this.extent;
      camera.top = this.extent;
      camera.bottom = -this.extent;
      camera.near = r.shadowNear;
      camera.far = r.sunDistance + this.extent;
      camera.updateProjectionMatrix();
      this.sun.shadow.bias = r.shadowBias;
      this.sun.shadow.normalBias = r.shadowNormalBias;
    }
    this.sun.target = this.target;

    // One hemisphere light carries both hemiIntensity and ambientIntensity.
    this.hemi = new HemisphereLight(r.hemiSky, r.hemiGround, r.hemiIntensity + r.ambientIntensity);

    this.updateShadowFocus(config.world.spawnX, config.world.spawnY, config.world.spawnZ);
  }

  /** Number of lights contributed to the scene (sun + hemisphere). */
  get lightCount(): number {
    return config.render.maxLights;
  }

  /** True when the directional light casts a shadow map for this tier. */
  get shadowsEnabled(): boolean {
    return this.sun.castShadow;
  }

  /**
   * Move the sun and its shadow camera so the shadow map follows the focus
   * point (the player capsule). Snapped to shadow texels to avoid shimmering.
   */
  updateShadowFocus(x: number, y: number, z: number): void {
    const snappedX = Math.round(x / this.texelSize) * this.texelSize;
    const snappedZ = Math.round(z / this.texelSize) * this.texelSize;
    const r = config.render;
    this.target.position.set(snappedX, y, snappedZ);
    this.target.updateMatrixWorld();
    this.sun.position.set(
      snappedX + this.sunDirection.x * r.sunDistance,
      y + this.sunDirection.y * r.sunDistance,
      snappedZ + this.sunDirection.z * r.sunDistance,
    );
    this.sun.updateMatrixWorld();
  }

  addTo(scene: Scene): void {
    scene.add(this.sun);
    scene.add(this.target);
    scene.add(this.hemi);
  }

  dispose(): void {
    this.sun.shadow.map?.dispose();
    this.sun.dispose();
    this.hemi.dispose();
    this.sun.removeFromParent();
    this.target.removeFromParent();
    this.hemi.removeFromParent();
  }
}
