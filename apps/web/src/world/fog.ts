import { BackSide, Color, Fog, Mesh, ShaderMaterial, SphereGeometry, type Vector3 } from 'three';
import { config } from '@core/config';

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDirection;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldDirection = worldPosition.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 topColor;
uniform vec3 bottomColor;
uniform float gradientPower;
varying vec3 vWorldDirection;

void main() {
  vec3 direction = normalize(vWorldDirection);
  float height = pow(max(direction.y, 0.0), gradientPower);
  gl_FragColor = vec4(mix(bottomColor, topColor, height), 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Linear fog matched to the horizon colour of the sky dome. Distance range
 * comes from `config.render.fogNear` / `fogFar` (far plane 300 m).
 */
export function createFog(): Fog {
  return new Fog(new Color(config.render.skyBottom), config.render.fogNear, config.render.fogFar);
}

/**
 * Dusk gradient sky dome. The dome is centred on the camera every frame so it
 * never clips against the far plane.
 */
export class SkyDome {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  readonly geometry: SphereGeometry;
  readonly material: ShaderMaterial;
  private readonly topColor: Color;
  private readonly bottomColor: Color;

  constructor() {
    const r = config.render;
    this.topColor = new Color(r.skyTop);
    this.bottomColor = new Color(r.skyBottom);
    this.material = new ShaderMaterial({
      uniforms: {
        topColor: { value: this.topColor },
        bottomColor: { value: this.bottomColor },
        gradientPower: { value: r.skyGradientPower },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: BackSide,
      depthWrite: false,
      fog: false,
    });
    this.geometry = new SphereGeometry(r.skyDomeRadius, r.skyDomeSegments, r.skyDomeRings);
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.matrixAutoUpdate = true;
  }

  /** Follow the camera position (scratch-free). */
  update(cameraPosition: Vector3): void {
    this.mesh.position.copy(cameraPosition);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
