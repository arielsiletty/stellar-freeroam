// Lightweight vertex-clustering decimation for photogrammetry CC0 rocks.
// Photogrammetry meshes ship at 50k-100k triangles, far beyond what an
// instanced scatter needs. Snapping vertices to a shared grid and collapsing
// degenerate triangles keeps the silhouette and UVs while dropping the mesh to
// a few hundred triangles. Startup only; never called per frame.

import { BufferAttribute, BufferGeometry } from 'three';

export function decimateByClustering(
  source: BufferGeometry,
  gridResolution: number,
): BufferGeometry {
  const resolution = Math.max(2, Math.floor(gridResolution));
  const flat = source.index ? source.toNonIndexed() : source;
  const pos = flat.getAttribute('position');
  const uv = flat.getAttribute('uv');
  flat.computeBoundingBox();
  const box = flat.boundingBox;
  if (!box) {
    return new BufferGeometry();
  }
  const sizeX = Math.max(1e-4, box.max.x - box.min.x);
  const sizeY = Math.max(1e-4, box.max.y - box.min.y);
  const sizeZ = Math.max(1e-4, box.max.z - box.min.z);
  const cellX = sizeX / resolution;
  const cellY = sizeY / resolution;
  const cellZ = sizeZ / resolution;

  const clusters = new Map<string, number>();
  const accX: number[] = [];
  const accY: number[] = [];
  const accZ: number[] = [];
  const accU: number[] = [];
  const accV: number[] = [];
  const accCount: number[] = [];
  const remap = new Int32Array(pos.count);

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ix = Math.floor((x - box.min.x) / cellX);
    const iy = Math.floor((y - box.min.y) / cellY);
    const iz = Math.floor((z - box.min.z) / cellZ);
    const key = `${ix},${iy},${iz}`;
    let id = clusters.get(key);
    if (id === undefined) {
      id = accCount.length;
      clusters.set(key, id);
      accX.push(0);
      accY.push(0);
      accZ.push(0);
      accU.push(0);
      accV.push(0);
      accCount.push(0);
    }
    remap[i] = id;
    accX[id] = (accX[id] ?? 0) + x;
    accY[id] = (accY[id] ?? 0) + y;
    accZ[id] = (accZ[id] ?? 0) + z;
    if (uv) {
      accU[id] = (accU[id] ?? 0) + uv.getX(i);
      accV[id] = (accV[id] ?? 0) + uv.getY(i);
    }
    accCount[id] = (accCount[id] ?? 0) + 1;
  }

  const vertexCount = accCount.length;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i += 1) {
    const inv = 1 / Math.max(1, accCount[i] ?? 1);
    positions[i * 3] = (accX[i] ?? 0) * inv;
    positions[i * 3 + 1] = (accY[i] ?? 0) * inv;
    positions[i * 3 + 2] = (accZ[i] ?? 0) * inv;
    uvs[i * 2] = (accU[i] ?? 0) * inv;
    uvs[i * 2 + 1] = (accV[i] ?? 0) * inv;
  }

  const indices: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const a = remap[i] ?? 0;
    const b = remap[i + 1] ?? 0;
    const c = remap[i + 2] ?? 0;
    if (a === b || b === c || a === c) continue;
    indices.push(a, b, c);
  }

  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(positions, 3));
  if (uv) out.setAttribute('uv', new BufferAttribute(uvs, 2));
  out.setIndex(indices);
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  if (flat !== source) flat.dispose();
  return out;
}
