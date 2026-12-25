import { BufferAttribute, BufferGeometry, Color } from 'three';

/** Structural constants for primitive geometry construction. */
const VERTICES_PER_TRIANGLE = 3;
const FLOATS_PER_VERTEX = 3;
const TWO_PI = Math.PI * 2;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function makeVec3(): Vec3 {
  return { x: 0, y: 0, z: 0 };
}

/**
 * Accumulates flat-shaded, vertex-coloured triangles into growable arrays and
 * builds one non-indexed `BufferGeometry` per material bucket.
 *
 * Every triangle carries a face normal computed from its own corners, so flat
 * shading is guaranteed by construction and no index/normal merging step is
 * needed. Builders run once at load time; this class is not used in the frame
 * loop.
 */
export class GeometryBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];

  // Scratch corners reused while appending quads (build time only).
  private readonly a = makeVec3();
  private readonly b = makeVec3();
  private readonly c = makeVec3();
  private readonly d = makeVec3();

  /** Number of triangles accumulated so far. */
  get triangleCount(): number {
    return this.positions.length / (VERTICES_PER_TRIANGLE * FLOATS_PER_VERTEX);
  }

  /** True when nothing has been added. */
  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  /**
   * Append an axis-aligned box centred at (cx, cy, cz) with full sizes
   * (sx, sy, sz), optionally rotated around its own Y axis by `rotY` radians.
   */
  addBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: Color,
    rotY = 0,
  ): void {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const r = color.r;
    const g = color.g;
    const b = color.b;

    // +X face
    this.setCorner(this.a, cx, cy, cz, hx, -hy, hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, hx, -hy, -hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, hx, hy, -hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, hx, hy, hz, cos, sin);
    this.pushQuad(r, g, b);

    // -X face
    this.setCorner(this.a, cx, cy, cz, -hx, -hy, -hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, -hx, -hy, hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, -hx, hy, hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, -hx, hy, -hz, cos, sin);
    this.pushQuad(r, g, b);

    // +Y face
    this.setCorner(this.a, cx, cy, cz, -hx, hy, hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, hx, hy, hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, hx, hy, -hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, -hx, hy, -hz, cos, sin);
    this.pushQuad(r, g, b);

    // -Y face
    this.setCorner(this.a, cx, cy, cz, -hx, -hy, -hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, hx, -hy, -hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, hx, -hy, hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, -hx, -hy, hz, cos, sin);
    this.pushQuad(r, g, b);

    // +Z face
    this.setCorner(this.a, cx, cy, cz, -hx, -hy, hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, hx, -hy, hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, hx, hy, hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, -hx, hy, hz, cos, sin);
    this.pushQuad(r, g, b);

    // -Z face
    this.setCorner(this.a, cx, cy, cz, hx, -hy, -hz, cos, sin);
    this.setCorner(this.b, cx, cy, cz, -hx, -hy, -hz, cos, sin);
    this.setCorner(this.c, cx, cy, cz, -hx, hy, -hz, cos, sin);
    this.setCorner(this.d, cx, cy, cz, hx, hy, -hz, cos, sin);
    this.pushQuad(r, g, b);
  }

  /**
   * Append a vertical cylinder or frustum. The base centre sits at
   * (cx, cy, cz) and the shape extends upward by `height`. A zero `topRadius`
   * produces a cone. Caps are optional to keep triangle counts lean.
   */
  addCylinder(
    cx: number,
    cy: number,
    cz: number,
    bottomRadius: number,
    topRadius: number,
    height: number,
    sides: number,
    color: Color,
    includeTopCap = true,
    includeBottomCap = false,
  ): void {
    const r = color.r;
    const g = color.g;
    const b = color.b;
    const step = TWO_PI / sides;
    const isCone = topRadius <= 0;

    for (let i = 0; i < sides; i++) {
      const t0 = i * step;
      const t1 = (i + 1) * step;
      const cos0 = Math.cos(t0);
      const sin0 = Math.sin(t0);
      const cos1 = Math.cos(t1);
      const sin1 = Math.sin(t1);

      const bx0 = cx + bottomRadius * cos0;
      const bz0 = cz + bottomRadius * sin0;
      const bx1 = cx + bottomRadius * cos1;
      const bz1 = cz + bottomRadius * sin1;
      const ty = cy + height;
      const tx0 = cx + topRadius * cos0;
      const tz0 = cz + topRadius * sin0;

      const ux = tx0 - bx0;
      const uy = ty - cy;
      const uz = tz0 - bz0;
      const vx = bx1 - bx0;
      const vy = 0;
      const vz = bz1 - bz0;
      // Face normal = u x v, normalised.
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      if (isCone) {
        // Triangle: bottom_i -> apex -> bottom_{i+1}
        this.pushVertex(bx0, cy, bz0, nx, ny, nz, r, g, b);
        this.pushVertex(cx, ty, cz, nx, ny, nz, r, g, b);
        this.pushVertex(bx1, cy, bz1, nx, ny, nz, r, g, b);
      } else {
        const tx1 = cx + topRadius * cos1;
        const tz1 = cz + topRadius * sin1;
        // Quad: bottom_i -> top_i -> top_{i+1} -> bottom_{i+1}
        this.pushVertex(bx0, cy, bz0, nx, ny, nz, r, g, b);
        this.pushVertex(tx0, ty, tz0, nx, ny, nz, r, g, b);
        this.pushVertex(tx1, ty, tz1, nx, ny, nz, r, g, b);
        this.pushVertex(bx0, cy, bz0, nx, ny, nz, r, g, b);
        this.pushVertex(tx1, ty, tz1, nx, ny, nz, r, g, b);
        this.pushVertex(bx1, cy, bz1, nx, ny, nz, r, g, b);
      }
    }

    if (includeTopCap && topRadius > 0) {
      for (let i = 0; i < sides; i++) {
        const t0 = i * step;
        const t1 = (i + 1) * step;
        this.pushVertex(cx, cy + height, cz, 0, 1, 0, r, g, b);
        this.pushVertex(
          cx + topRadius * Math.cos(t1),
          cy + height,
          cz + topRadius * Math.sin(t1),
          0,
          1,
          0,
          r,
          g,
          b,
        );
        this.pushVertex(
          cx + topRadius * Math.cos(t0),
          cy + height,
          cz + topRadius * Math.sin(t0),
          0,
          1,
          0,
          r,
          g,
          b,
        );
      }
    }

    if (includeBottomCap && bottomRadius > 0) {
      for (let i = 0; i < sides; i++) {
        const t0 = i * step;
        const t1 = (i + 1) * step;
        this.pushVertex(cx, cy, cz, 0, -1, 0, r, g, b);
        this.pushVertex(
          cx + bottomRadius * Math.cos(t0),
          cy,
          cz + bottomRadius * Math.sin(t0),
          0,
          -1,
          0,
          r,
          g,
          b,
        );
        this.pushVertex(
          cx + bottomRadius * Math.cos(t1),
          cy,
          cz + bottomRadius * Math.sin(t1),
          0,
          -1,
          0,
          r,
          g,
          b,
        );
      }
    }
  }

  /** Append one flat-shaded, single-sided triangle with a uniform colour. */
  addTriangle(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    color: Color,
  ): void {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const r = color.r;
    const g = color.g;
    const b = color.b;
    this.pushVertex(ax, ay, az, nx, ny, nz, r, g, b);
    this.pushVertex(bx, by, bz, nx, ny, nz, r, g, b);
    this.pushVertex(cx, cy, cz, nx, ny, nz, r, g, b);
  }

  /** Append an upward-facing flat rectangle (ground tiles, road strips). */
  addGroundRect(
    cx: number,
    y: number,
    cz: number,
    sizeX: number,
    sizeZ: number,
    color: Color,
  ): void {
    const hx = sizeX * 0.5;
    const hz = sizeZ * 0.5;
    const r = color.r;
    const g = color.g;
    const b = color.b;
    this.pushVertex(cx - hx, y, cz - hz, 0, 1, 0, r, g, b);
    this.pushVertex(cx - hx, y, cz + hz, 0, 1, 0, r, g, b);
    this.pushVertex(cx + hx, y, cz + hz, 0, 1, 0, r, g, b);
    this.pushVertex(cx - hx, y, cz - hz, 0, 1, 0, r, g, b);
    this.pushVertex(cx + hx, y, cz + hz, 0, 1, 0, r, g, b);
    this.pushVertex(cx + hx, y, cz - hz, 0, 1, 0, r, g, b);
  }

  /**
   * Append flat-shaded triangles from an indexed mesh. `positions` holds xyz
   * triples in local model space, `indices` holds triangle corner indices and
   * `triangleColors` carries one colour per triangle. Each corner is placed at
   * (cx, cy, cz), uniformly scaled by `scale`, rotated around Y by `rotY`
   * radians and rests on y = cy before scaling (models baked with base y = 0).
   */
  addIndexedTriangles(
    srcPositions: readonly number[],
    srcIndices: readonly number[],
    triangleColors: readonly Color[],
    cx: number,
    cy: number,
    cz: number,
    scale: number,
    rotY: number,
  ): void {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const triangleCount = Math.min(srcIndices.length / 3, triangleColors.length);
    for (let t = 0; t < triangleCount; t += 1) {
      const color = triangleColors[t];
      if (!color) continue;
      const i0 = srcIndices[t * 3];
      const i1 = srcIndices[t * 3 + 1];
      const i2 = srcIndices[t * 3 + 2];
      if (i0 === undefined || i1 === undefined || i2 === undefined) continue;
      const ax = srcPositions[i0 * 3];
      const ay = srcPositions[i0 * 3 + 1];
      const az = srcPositions[i0 * 3 + 2];
      const bx = srcPositions[i1 * 3];
      const by = srcPositions[i1 * 3 + 1];
      const bz = srcPositions[i1 * 3 + 2];
      const dx = srcPositions[i2 * 3];
      const dy = srcPositions[i2 * 3 + 1];
      const dz = srcPositions[i2 * 3 + 2];
      if (
        ax === undefined || ay === undefined || az === undefined ||
        bx === undefined || by === undefined || bz === undefined ||
        dx === undefined || dy === undefined || dz === undefined
      ) {
        continue;
      }
      const wx0 = (ax * cos + az * sin) * scale + cx;
      const wy0 = ay * scale + cy;
      const wz0 = (-ax * sin + az * cos) * scale + cz;
      const wx1 = (bx * cos + bz * sin) * scale + cx;
      const wy1 = by * scale + cy;
      const wz1 = (-bx * sin + bz * cos) * scale + cz;
      const wx2 = (dx * cos + dz * sin) * scale + cx;
      const wy2 = dy * scale + cy;
      const wz2 = (-dx * sin + dz * cos) * scale + cz;
      const ux = wx1 - wx0;
      const uy = wy1 - wy0;
      const uz = wz1 - wz0;
      const vx = wx2 - wx0;
      const vy = wy2 - wy0;
      const vz = wz2 - wz0;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const r = color.r;
      const g = color.g;
      const b = color.b;
      this.pushVertex(wx0, wy0, wz0, nx, ny, nz, r, g, b);
      this.pushVertex(wx1, wy1, wz1, nx, ny, nz, r, g, b);
      this.pushVertex(wx2, wy2, wz2, nx, ny, nz, r, g, b);
    }
  }

  /** Convert the accumulated triangles into a renderable geometry. */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.positions), FLOATS_PER_VERTEX),
    );
    geometry.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array(this.normals), FLOATS_PER_VERTEX),
    );
    geometry.setAttribute(
      'color',
      new BufferAttribute(new Float32Array(this.colors), FLOATS_PER_VERTEX),
    );
    geometry.computeBoundingSphere();
    return geometry;
  }

  private setCorner(
    out: Vec3,
    cx: number,
    cy: number,
    cz: number,
    lx: number,
    ly: number,
    lz: number,
    cos: number,
    sin: number,
  ): void {
    out.x = cx + lx * cos + lz * sin;
    out.y = cy + ly;
    out.z = cz - lx * sin + lz * cos;
  }

  /** Push quad (a, b, c, d) as two triangles with one shared face normal. */
  private pushQuad(r: number, g: number, b: number): void {
    const a = this.a;
    const bb = this.b;
    const c = this.c;
    const d = this.d;
    const ux = bb.x - a.x;
    const uy = bb.y - a.y;
    const uz = bb.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    this.pushVertex(a.x, a.y, a.z, nx, ny, nz, r, g, b);
    this.pushVertex(bb.x, bb.y, bb.z, nx, ny, nz, r, g, b);
    this.pushVertex(c.x, c.y, c.z, nx, ny, nz, r, g, b);
    this.pushVertex(a.x, a.y, a.z, nx, ny, nz, r, g, b);
    this.pushVertex(c.x, c.y, c.z, nx, ny, nz, r, g, b);
    this.pushVertex(d.x, d.y, d.z, nx, ny, nz, r, g, b);
  }

  private pushVertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
  ): void {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.colors.push(r, g, b);
  }
}
