// Hand-built points of interest, waterfall, and ambient particle fields across
// the natural landscape. Static landmarks merge into one lit mesh and one glow
// mesh; particles are GPU-animated points that update without allocations.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
  type Material,
  type Scene,
} from 'three';
import { GeometryBuilder } from '@core/geometryBuilder';
import { config, qualityProfiles } from '@core/config';
import { createHeroTree, type WindUniform } from './vegetation';
import { hash2, lerp, mulberry32 } from './noise';
import {
  WATER_Y,
  WATERFALL,
  heightAt,
  riverZ,
  trailDist,
} from './terrain';
import {
  BRIDGE_X,
  COLOSSUS,
  DOOR,
  FOREST,
  GROVE,
  LAKE_CENTER,
  OVERLOOK,
  RUINS,
  SHRINE,
  WAYSTONE,
} from './terrain';

const L = config.landscape;

const STONE = new Color('#9c978b');
const STONE_LIGHT = new Color('#bbb4a3');
const STONE_DARK = new Color('#77756e');
const STONE_MOSS = new Color('#7f8965');
const WOOD = new Color('#7d5c3c');
const WOOD_DARK = new Color('#5a4130');
const BARK = new Color('#5f4a3a');
const WARM = new Color('#ffd68a');
const CYAN = new Color('#7fe6d8');
const MUSHROOM_CAP = new Color('#62b7a8');

function addMushroom(lit: GeometryBuilder, glow: GeometryBuilder, x: number, baseY: number, z: number, height: number, radius: number, color: Color): void {
  lit.addCylinder(x, baseY, z, radius * 0.16, radius * 0.1, height, 6, new Color('#d9d2c4'));
  glow.addCylinder(x, baseY + height - radius * 0.22, z, radius, 0, radius * 0.62, 7, color);
}

function addCairn(lit: GeometryBuilder, x: number, baseY: number, z: number): void {
  const levels = 5;
  for (let i = 0; i < levels; i += 1) {
    const t = i / (levels - 1);
    const w = lerp(2.1, 0.75, t);
    const h = lerp(0.7, 0.45, t);
    lit.addBox(x + (hash2(i, 3) - 0.5) * 0.25, baseY + i * 0.62 + h * 0.5, z + (hash2(i, 7) - 0.5) * 0.25, w, h, w, i % 2 === 0 ? STONE : STONE_DARK, hash2(i, 11) * 0.6);
  }
  lit.addBox(x, baseY + levels * 0.62 + 0.55, z, 0.22, 1.5, 0.22, WOOD_DARK);
  lit.addBox(x + 0.45, baseY + levels * 0.62 + 1.05, z, 0.9, 0.5, 0.06, new Color('#b5533c'));
}

function addPillar(lit: GeometryBuilder, glow: GeometryBuilder, x: number, z: number, height: number, broken: boolean, rotY: number): void {
  const baseY = heightAt(x, z) - 0.4;
  lit.addBox(x, baseY + 0.35, z, 2.1, 0.7, 2.1, STONE_DARK, rotY);
  if (broken) {
    lit.addCylinder(x, baseY + 0.7, z, 0.78, 0.66, height, 8, STONE_MOSS);
    lit.addCylinder(x + 0.25, baseY + 0.7 + height, z + 0.1, 0.66, 0, 0.55, 8, STONE_MOSS);
  } else {
    lit.addCylinder(x, baseY + 0.7, z, 0.82, 0.68, height, 8, STONE);
    lit.addBox(x, baseY + 0.7 + height + 0.25, z, 2.0, 0.5, 2.0, STONE, rotY);
    glow.addBox(x, baseY + 0.7 + height * 0.55, z, 0.18, height * 0.35, 0.92, CYAN, rotY);
  }
}

function buildLandmarks(lit: GeometryBuilder, glow: GeometryBuilder): void {
  // The Waystone: a mossy monolith with a carved glowing spiral (approximated
  // by stacked inset bars) on the meadow trail.
  {
    const x = WAYSTONE.x;
    const z = WAYSTONE.z;
    const y = heightAt(x, z) - 0.5;
    lit.addCylinder(x, y, z, 1.45, 1.0, 5.6, 7, STONE_MOSS);
    lit.addCylinder(x, y + 5.6, z, 1.0, 0.25, 1.1, 7, STONE);
    lit.addBox(x, y + 3.0, z + 1.12, 1.05, 2.55, 0.2, STONE_DARK);
    glow.addBox(x - 0.14, y + 3.05, z + 1.24, 0.15, 1.95, 0.08, CYAN);
    glow.addBox(x + 0.1, y + 4.0, z + 1.24, 0.62, 0.15, 0.08, CYAN);
    glow.addBox(x + 0.3, y + 3.66, z + 1.24, 0.15, 0.82, 0.08, CYAN);
    glow.addBox(x + 0.12, y + 3.3, z + 1.24, 0.5, 0.15, 0.08, CYAN);
    glow.addBox(x - 0.04, y + 2.78, z + 1.24, 0.42, 0.15, 0.08, CYAN);
    glow.addBox(x + 0.14, y + 2.42, z + 1.24, 0.62, 0.15, 0.08, CYAN);
    // Small surrounding standing stones.
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      const sx = x + Math.cos(a) * 3.4;
      const sz = z + Math.sin(a) * 3.4;
      const sy = heightAt(sx, sz) - 0.3;
      lit.addCylinder(sx, sy, sz, 0.48, 0.34, 1.25 + (i % 2) * 0.5, 6, STONE);
    }
  }

  // The Old Bridge: arched timber footbridge crossing the river along Z.
  {
    const x = BRIDGE_X;
    const cz = riverZ(BRIDGE_X);
    const span = 27;
    const planks = 26;
    const deckY = WATER_Y + 2.5;
    for (let i = 0; i < planks; i += 1) {
      const t = i / (planks - 1);
      const z = cz - span * 0.5 + t * span;
      const arch = Math.sin(t * Math.PI) * 1.1;
      const y = WATER_Y + 1.9 + arch;
      lit.addBox(x, y, z, 3.4, 0.22, span / planks - 0.08, i % 2 === 0 ? WOOD : WOOD_DARK);
      // Rail posts and rail beams.
      if (i % 3 === 0) {
        lit.addBox(x - 1.55, y + 0.65, z, 0.18, 1.3, 0.18, WOOD_DARK);
        lit.addBox(x + 1.55, y + 0.65, z, 0.18, 1.3, 0.18, WOOD_DARK);
      }
      if (i < planks - 1) {
        const t2 = (i + 1) / (planks - 1);
        const y2 = WATER_Y + 1.9 + Math.sin(t2 * Math.PI) * 1.1;
        const midY = (y + y2) * 0.5 + 0.95;
        const len = Math.hypot((span / planks), y2 - y);
        const tilt = Math.atan2(y2 - y, span / planks);
        // Approximate diagonal rails with short horizontal segments per plank.
        lit.addBox(x - 1.55, midY, (z + z + span / planks) * 0.5, 0.12, 0.12, len, WOOD);
        lit.addBox(x + 1.55, midY, (z + z + span / planks) * 0.5, 0.12, 0.12, len, WOOD);
        void tilt;
      }
    }
    // Stone abutments on both banks.
    lit.addBox(x, deckY - 1.2, cz - span * 0.5 - 0.6, 4.4, 2.6, 2.2, STONE_DARK);
    lit.addBox(x, deckY - 1.2, cz + span * 0.5 + 0.6, 4.4, 2.6, 2.2, STONE_DARK);
    // Supports rising from the river bed.
    for (const off of [-6.5, 0, 6.5]) {
      lit.addBox(x, WATER_Y - 1.4, cz + off, 2.8, 3.4, 0.6, WOOD_DARK);
    }
  }

  // Heart of the Forest marker: glowing moss ring at the hero tree base.
  {
    const x = FOREST.x;
    const z = FOREST.z;
    const y = heightAt(x, z);
    glow.addCylinder(x, y + 0.05, z, 4.6, 4.6, 0.05, 18, new Color('#6fe0c4'));
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const sx = x + Math.cos(a) * 6.5;
      const sz = z + Math.sin(a) * 6.5;
      addMushroom(lit, glow, sx, heightAt(sx, sz) - 0.2, sz, 1.1, 0.75, CYAN);
    }
  }

  // The Glimmer Grove: tall glowing mushrooms clustered around the grove.
  {
    const rand = mulberry32(0x51a7);
    for (let i = 0; i < 22; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = 2 + rand() * 18;
      const x = GROVE.x + Math.cos(a) * r;
      const z = GROVE.z + Math.sin(a) * r;
      const y = heightAt(x, z) - 0.25;
      const height = 2.2 + rand() * 5.2;
      const radius = 1.0 + rand() * 1.9;
      const palette = [MUSHROOM_CAP, CYAN, new Color('#8bd0ff'), new Color('#a58cf0')];
      const color = palette[Math.floor(rand() * palette.length) % palette.length] ?? MUSHROOM_CAP;
      addMushroom(lit, glow, x, y, z, height, radius, color);
    }
    lit.addCylinder(GROVE.x + 4, heightAt(GROVE.x + 4, GROVE.z - 5) - 0.4, GROVE.z - 5, 1.4, 0.8, 9, 8, STONE_MOSS);
  }

  // Lakeside Shrine: gate facing the lake with a warm lantern.
  {
    const x = SHRINE.x;
    const z = SHRINE.z;
    const y = heightAt(x, z) - 0.4;
    const rot = Math.atan2(LAKE_CENTER.z - z, LAKE_CENTER.x - x);
    const dx = Math.cos(rot);
    const dz = Math.sin(rot);
    for (const side of [-2.6, 2.6]) {
      const px = x - dz * side;
      const pz = z + dx * side;
      lit.addBox(px, y + 2.6, pz, 1.35, 5.2, 1.35, STONE, rot);
      lit.addBox(px, y + 5.35, pz, 1.75, 0.45, 1.75, STONE_MOSS, rot);
      glow.addBox(px, y + 2.4, pz, 0.18, 2.4, 0.8, CYAN, rot);
    }
    lit.addBox(x, y + 5.75, z, 3.0, 0.85, 6.8, STONE_DARK, rot);
    lit.addBox(x, y + 6.55, z, 2.2, 0.6, 5.8, STONE, rot);
    // Lantern on a post beside the gate.
    const lx = x + dz * 3.7 - dx * 1.2;
    const lz = z - dx * 3.7 - dz * 1.2;
    const ly = heightAt(lx, lz) - 0.2;
    lit.addBox(lx, ly + 1.4, lz, 0.18, 2.8, 0.18, WOOD_DARK);
    lit.addBox(lx, ly + 3.0, lz, 0.85, 0.22, 0.85, STONE_DARK);
    glow.addBox(lx, ly + 2.5, lz, 0.52, 0.72, 0.52, WARM);
    // Short stone stairs toward the lake.
    for (let i = 0; i < 3; i += 1) {
      lit.addBox(x + dx * (1.6 + i * 0.9), y - 0.15 + i * 0.12, z + dz * (1.6 + i * 0.9), 4.6, 0.3, 0.8, STONE_DARK, rot);
    }
  }

  // The Overlook: cairn and wind-bent flag on the summit ridge.
  addCairn(lit, OVERLOOK.x, heightAt(OVERLOOK.x, OVERLOOK.z) - 0.35, OVERLOOK.z);
  addCairn(lit, OVERLOOK.x + 4.5, heightAt(OVERLOOK.x + 4.5, OVERLOOK.z - 2) - 0.2, OVERLOOK.z - 2);

  // The Sunken Ring: seven pillars in a circle, three still standing.
  {
    const count = 7;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + 0.3;
      const px = RUINS.x + Math.cos(a) * 9.5;
      const pz = RUINS.z + Math.sin(a) * 9.5;
      const standing = i === 0 || i === 3 || i === 5;
      const height = standing ? 6.2 + (i % 2) * 0.8 : 1.6 + (i % 3) * 0.55;
      addPillar(lit, glow, px, pz, height, !standing, -a);
    }
    // Fallen drum segments on the ground.
    for (let i = 0; i < 3; i += 1) {
      const px = RUINS.x + 4 + i * 2.1;
      const pz = RUINS.z - 4 - i * 0.7;
      lit.addCylinder(px, heightAt(px, pz) + 0.45, pz, 0.72, 0.7, 1.3, 8, STONE_MOSS);
    }
    lit.addBox(RUINS.x, heightAt(RUINS.x, RUINS.z) - 0.3, RUINS.z, 5.6, 0.8, 5.6, STONE_DARK, 0.25);
  }

  // The Hollow Door: free-standing stone frame with a dusk portal plane.
  {
    const x = DOOR.x;
    const z = DOOR.z;
    const y = heightAt(x, z) - 0.4;
    const rot = Math.atan2(z - 0, x - 0);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const at = (lx: number, lz: number): [number, number] => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
    // Stone dais and shallow steps leading from the riverbank trail.
    lit.addBox(x, y - 1.24, z, 9.6, 3.4, 7.8, STONE_DARK, rot);
    lit.addBox(x, y + 0.49, z, 6.9, 0.12, 5.2, STONE, rot);
    {
      const [s1x, s1z] = at(5.35, 0.3);
      lit.addBox(s1x, y + 0.04, s1z, 1.5, 0.55, 5.4, STONE, rot);
      const [s2x, s2z] = at(6.65, 0.6);
      lit.addBox(s2x, y - 0.18, s2z, 1.4, 0.5, 4.6, STONE_DARK, rot);
    }
    for (const side of [-2.1, 2.1]) {
      const px = x - Math.sin(rot) * side;
      const pz = z + Math.cos(rot) * side;
      lit.addBox(px, y + 3.4, pz, 1.3, 6.8, 1.5, STONE_MOSS, rot);
      lit.addBox(px, y + 6.9, pz, 1.8, 0.55, 1.9, STONE, rot);
    }
    lit.addBox(x, y + 7.35, z, 1.8, 0.8, 6.0, STONE_DARK, rot);
    lit.addBox(x, y + 0.05, z, 1.4, 0.35, 5.4, STONE, rot);
    glow.addBox(x - Math.sin(rot) * 2.1, y + 4.2, z + Math.cos(rot) * 2.1, 0.18, 2.4, 0.8, new Color('#9a7bff'), rot);
    glow.addBox(x + Math.sin(rot) * 2.1, y + 4.2, z - Math.cos(rot) * 2.1, 0.18, 2.4, 0.8, new Color('#9a7bff'), rot);
  }

  // The Sleeping Colossus: a reclining stone figure cradling a warm light.
  {
    const x = COLOSSUS.x;
    const z = COLOSSUS.z;
    const base = heightAt(x, z) - 1.1;
    const rot = 0.55;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const at = (lx: number, lz: number): [number, number] => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
    const part = (
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      color: Color,
      localRot = 0,
    ): void => {
      const [px, pz] = at(lx, lz);
      lit.addBox(px, base + ly, pz, sx, sy, sz, color, rot + localRot);
    };
    const patch = (
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sz: number,
      localRot = 0,
    ): void => {
      part(lx, ly, lz, sx, 0.34, sz, STONE_MOSS, localRot);
    };

    // Hips, abdomen and ribcage rising from the hillside.
    part(3.4, 2.5, 0, 5.0, 3.4, 6.8, STONE);
    part(-0.6, 2.9, 0, 5.4, 3.6, 7.2, STONE);
    part(-1.4, 3.3, 0, 8.6, 4.2, 7.8, STONE);
    part(-1.3, 5.55, 0, 6.4, 0.5, 5.6, STONE_LIGHT);
    // Broad shoulders and neck.
    part(-4.9, 4.4, 0, 3.2, 3.4, 10.0, STONE);
    part(-4.9, 4.6, -3.5, 3.0, 2.8, 3.4, STONE_LIGHT);
    part(-4.9, 4.6, 3.5, 3.0, 2.8, 3.4, STONE_MOSS);
    part(-6.9, 4.0, -0.5, 2.4, 2.2, 2.8, STONE_DARK);
    // Head tilted a little toward the light, with a mossy crown.
    part(-9.0, 4.3, -0.9, 3.8, 3.4, 3.7, STONE, 0.15);
    part(-10.0, 3.9, -1.5, 2.2, 1.8, 2.7, STONE_LIGHT, 0.15);
    part(-8.7, 6.15, -0.7, 3.3, 0.5, 3.2, STONE_MOSS, 0.15);
    part(-10.9, 4.95, -1.6, 0.55, 0.55, 2.5, STONE_DARK, 0.15);
    // Arm resting along the near side, palm open.
    part(-3.4, 2.6, -5.8, 2.5, 2.4, 6.8, STONE, -0.12);
    part(-6.2, 4.4, -5.0, 5.4, 2.0, 2.4, STONE, -0.3);
    part(-8.8, 5.15, -4.1, 2.4, 1.2, 2.6, STONE_LIGHT, -0.35);
    part(-10.1, 5.65, -4.9, 1.0, 0.55, 0.55, STONE_LIGHT, -0.5);
    part(-10.5, 5.55, -4.0, 1.0, 0.55, 0.55, STONE_LIGHT, -0.45);
    part(-10.3, 5.3, -3.1, 1.0, 0.55, 0.55, STONE_LIGHT, -0.35);
    // Far arm thrown out across the grass.
    part(-3.4, 1.8, 5.9, 6.4, 2.0, 2.5, STONE, 0.12);
    part(1.2, 1.5, 6.6, 5.4, 1.8, 2.3, STONE, 0.18);
    part(4.8, 1.5, 6.9, 2.9, 1.4, 2.5, STONE_LIGHT, 0.18);
    // Legs sprawling down the slope: one knee raised, one splayed.
    part(6.9, 2.4, -2.3, 6.0, 2.8, 3.3, STONE, -0.08);
    part(11.1, 2.01, -2.1, 5.6, 2.4, 2.7, STONE, 0.02);
    part(14.1, 2.6, -1.9, 1.9, 2.8, 2.8, STONE_LIGHT, 0.02);
    part(9.6, 3.85, -2.25, 1.9, 1.2, 3.1, STONE_LIGHT, -0.08);
    part(6.8, 2.2, 2.4, 6.0, 2.6, 3.1, STONE_MOSS, 0.12);
    part(11.0, 1.72, 2.95, 5.6, 2.2, 2.6, STONE, 0.24);
    part(13.9, 2.2, 3.5, 1.9, 2.6, 2.7, STONE_LIGHT, 0.24);
    // Moss cushions settling on the upturned stone.
    patch(-2.0, 5.9, 1.6, 4.4, 2.6);
    patch(3.3, 4.35, 1.0, 2.6, 2.4, 0.1);
    patch(6.9, 3.8, -2.1, 3.0, 2.2, -0.08);
    patch(-4.9, 6.25, 2.2, 2.4, 2.6);
    patch(-9.0, 6.0, -0.2, 2.6, 2.4, 0.15);
    // The small light resting in the open palm.
    const [hx, hz] = at(-10.4, -3.95);
    glow.addCylinder(hx, base + 5.95, hz, 0.86, 0.5, 1.3, 10, WARM);
    glow.addCylinder(hx, base + 7.25, hz, 0.5, 0, 0.6, 10, WARM);
    // Mossy boulders bedded around the figure.
    const rand = mulberry32(0xc011055);
    for (let i = 0; i < 16; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = 10 + rand() * 13;
      const rx = x + Math.cos(a) * r;
      const rz = z + Math.sin(a) * r;
      const s = 1.0 + rand() * 2.1;
      lit.addBox(rx, heightAt(rx, rz) + s * 0.18, rz, s * 1.5, s, s * 1.25, rand() < 0.55 ? STONE : STONE_MOSS, rand() * Math.PI);
    }
  }

  // Waterfall cliff: a broken rock face on the lake shore carrying the cascade.
  {
    const fx = WATERFALL.x;
    const fz = WATERFALL.z;
    const top = WATER_Y + L.waterfallDrop + 1.6;
    const rock = (dx: number, zOff: number, topY: number, sx: number, sz: number, color: Color, rotY = 0): void => {
      const bottom = WATER_Y - 2.4;
      lit.addBox(fx + dx, (bottom + topY) * 0.5, fz + zOff, sx, topY - bottom, sz, color, rotY);
    };
    // Front face flush with the pool edge; the cascade runs down this plane.
    rock(-13.4, -8.9, top - 3.6, 10.0, 5.8, STONE, 0.03);
    rock(-13.0, -3.2, top - 1.1, 10.6, 6.0, STONE_LIGHT, -0.02);
    rock(-13.5, 3.0, top - 1.9, 10.2, 6.2, STONE_LIGHT, 0.03);
    rock(-13.2, 8.8, top - 4.0, 10.4, 5.8, STONE, -0.03);
    // Angled buttresses breaking up the silhouette on either side.
    rock(-12.2, -12.0, top - 5.2, 10.0, 5.4, STONE_DARK, 0.22);
    rock(-12.4, 12.2, top - 4.4, 10.0, 5.6, STONE, -0.2);
    rock(-9.2, -13.4, top - 2.8, 8.4, 5.0, STONE_MOSS, 0.18);
    rock(-9.4, 13.6, top - 3.2, 8.4, 5.2, STONE_MOSS, -0.16);
    // Upper terrace and shoulders framing the chute.
    rock(-10.6, -8.4, top + 0.4, 9.0, 6.2, STONE_LIGHT, -0.05);
    rock(-10.2, 0.2, top + 0.8, 9.4, 10.4, STONE, 0.02);
    rock(-10.8, 8.6, top, 9.0, 6.2, STONE_LIGHT, 0.05);
    // Mossy summit shelf blending back into the hillside.
    rock(-5.4, -3.5, top + 2.0, 10.0, 12.0, STONE_MOSS, 0.03);
    rock(-1.2, 2.5, top + 3.2, 9.0, 14.0, STONE_MOSS, -0.03);
    // Dark wet lip overhanging the top of the fall.
    lit.addBox(fx - 17.6, top - 0.3, fz, 2.7, 1.2, 7.8, STONE_DARK, 0);
    // Low boulders and ledges beside the plunge pool.
    const rand = mulberry32(0xfa11);
    for (let i = 0; i < 10; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const bz = fz + side * (6.8 + rand() * 5.0);
      const bx = fx - 17.2 + (rand() - 0.5) * 3.2;
      const s = 1.0 + rand() * 2.2;
      lit.addBox(bx, WATER_Y + s * 0.22, bz, s * 1.5, s, s * 1.3, rand() < 0.6 ? STONE : STONE_DARK, rand() * Math.PI);
    }
  }

  // Small stacked trail markers and woodland cairns scattered through the wilds.
  const cairnSpots: readonly (readonly [number, number])[] = [
    [110, 120],
    [60, 170],
    [-90, 10],
    [-190, -140],
    [150, -70],
    [-250, -250],
  ];
  for (const spot of cairnSpots) {
    const cx = spot[0];
    const cz = spot[1];
    if (trailDist(cx, cz) > 9) continue;
    addCairn(lit, cx, heightAt(cx, cz) - 0.3, cz);
  }
  void BARK;
}

interface ParticleField {
  readonly points: Points;
  readonly geometry: BufferGeometry;
  readonly material: ShaderMaterial;
  readonly count: number;
  dispose(): void;
}

const FIREFLY_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uTime;
  uniform vec3 uCenter;
  uniform float uRadius;
  uniform float uIntensity;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.55 + aPhase * 6.28) * 1.6;
    p.z += cos(uTime * 0.43 + aPhase * 5.17) * 1.6;
    p.y += sin(uTime * 0.9 + aPhase * 9.4) * 0.65 + 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float pulse = 0.45 + 0.55 * sin(uTime * 2.4 + aPhase * 17.0);
    vAlpha = pulse * uIntensity * smoothstep(uRadius * 1.35, uRadius * 0.4, distance(p, uCenter));
    vColor = aColor;
    gl_PointSize = aSize * pulse * (140.0 / max(1.0, -mv.z));
  }
`;

const FIREFLY_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float glow = smoothstep(0.25, 0.0, r);
    gl_FragColor = vec4(vColor * (0.6 + glow), glow * vAlpha);
  }
`;

function buildFireflies(scene: Scene): ParticleField {
  const count = L.fireflyCount;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const rand = mulberry32(0xf1ef1e5);
  const palette = [new Color('#d8ff9a'), new Color('#9dffd8'), new Color('#fff2a8'), new Color('#bfa8ff')];
  const clusters: readonly { readonly x: number; readonly z: number; readonly r: number; readonly w: number }[] = [
    { x: GROVE.x, z: GROVE.z, r: 26, w: 0.45 },
    { x: FOREST.x, z: FOREST.z, r: 70, w: 0.3 },
    { x: LAKE_CENTER.x - 25, z: LAKE_CENTER.z + 20, r: 45, w: 0.25 },
  ];
  for (let i = 0; i < count; i += 1) {
    const pick = rand();
    let chosen = clusters[0];
    let acc = 0;
    for (const c of clusters) {
      acc += c.w;
      if (pick <= acc) {
        chosen = c;
        break;
      }
    }
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * (chosen ? chosen.r : 20);
    const x = (chosen ? chosen.x : 0) + Math.cos(angle) * dist;
    const z = (chosen ? chosen.z : 0) + Math.sin(angle) * dist;
    const ground = Math.max(heightAt(x, z), WATER_Y);
    positions[i * 3] = x;
    positions[i * 3 + 1] = ground + 0.8 + rand() * 4.2;
    positions[i * 3 + 2] = z;
    phases[i] = rand();
    sizes[i] = 1.6 + rand() * 2.4;
    const color = palette[Math.floor(rand() * palette.length) % palette.length] ?? palette[0];
    if (color) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  geometry.setAttribute('aColor', new BufferAttribute(colors, 3));
  const material = new ShaderMaterial({
    vertexShader: FIREFLY_VERT,
    fragmentShader: FIREFLY_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new Vector3(0, 0, 0) },
      uRadius: { value: 460 },
      uIntensity: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.name = 'fireflies';
  points.frustumCulled = false;
  scene.add(points);
  return {
    points,
    geometry,
    material,
    count,
    dispose: () => {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

const POLLEN_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform vec3 uCenter;
  uniform float uSpan;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.35 + aPhase * 6.28) * 1.4;
    p.y += sin(uTime * 0.5 + aPhase * 4.1) * 0.7 + uTime * 0.12;
    p.z += cos(uTime * 0.31 + aPhase * 5.3) * 1.4;
    vec3 rel = mod(p - uCenter + uSpan * 0.5, uSpan) - uSpan * 0.5;
    vec3 world = vec3(uCenter.x + rel.x, uCenter.y + rel.y + 2.0, uCenter.z + rel.z);
    vec4 mv = modelViewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = (0.35 + 0.4 * sin(uTime * 1.3 + aPhase * 9.0)) * smoothstep(uSpan * 0.5, uSpan * 0.22, length(rel.xz));
    gl_PointSize = aSize * (110.0 / max(1.0, -mv.z));
  }
`;

const POLLEN_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float glow = smoothstep(0.25, 0.0, r);
    gl_FragColor = vec4(1.0, 0.95, 0.78, glow * vAlpha * 0.7);
  }
`;

function buildPollen(scene: Scene): ParticleField {
  const count = L.pollenCount;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const rand = mulberry32(0xb011e);
  const span = 56;
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (rand() - 0.5) * span;
    positions[i * 3 + 1] = (rand() - 0.5) * 14;
    positions[i * 3 + 2] = (rand() - 0.5) * span;
    phases[i] = rand();
    sizes[i] = 1.2 + rand() * 1.8;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    vertexShader: POLLEN_VERT,
    fragmentShader: POLLEN_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new Vector3(0, 2, 0) },
      uSpan: { value: span },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.name = 'pollen';
  points.frustumCulled = false;
  scene.add(points);
  return {
    points,
    geometry,
    material,
    count,
    dispose: () => {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

const MIST_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float t = fract(uTime * 0.14 + aPhase);
    p.y += t * 6.0;
    p.x += sin(aPhase * 31.0 + uTime * 0.8) * (0.8 + t * 2.0);
    p.z += cos(aPhase * 17.0 + uTime * 0.6) * (0.8 + t * 2.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = sin(t * 3.14159) * 0.24;
    gl_PointSize = aSize * (1.0 + t * 2.0) * (150.0 / max(1.0, -mv.z));
  }
`;

const MIST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float glow = smoothstep(0.25, 0.03, r);
    gl_FragColor = vec4(0.82, 0.92, 0.98, glow * vAlpha);
  }
`;

function buildMist(scene: Scene): ParticleField {
  const count = L.waterfallMistCount;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const rand = mulberry32(0x3157);
  const baseX = WATERFALL.x - 18.2;
  const baseZ = WATERFALL.z;
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = baseX + (rand() - 0.5) * 5.0;
    positions[i * 3 + 1] = WATER_Y + 0.2 + (rand() - 0.5) * 1.4;
    positions[i * 3 + 2] = baseZ + (rand() - 0.5) * 11;
    phases[i] = rand();
    sizes[i] = 1.6 + rand() * 2.2;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.name = 'waterfall-mist';
  points.frustumCulled = false;
  scene.add(points);
  return {
    points,
    geometry,
    material,
    count,
    dispose: () => {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

const FALL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FALL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTint;
  varying vec2 vUv;
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 uv = vUv;
    float flow = noise(vec2(uv.x * 11.0, uv.y * 3.0 + uTime * 1.5)) * 0.55
               + noise(vec2(uv.x * 26.0 + 3.0, uv.y * 8.0 + uTime * 2.7)) * 0.3
               + noise(vec2(uv.x * 52.0, uv.y * 16.0 + uTime * 4.1)) * 0.15;
    float edge = smoothstep(0.0, 0.2, uv.x) * smoothstep(1.0, 0.8, uv.x);
    float foam = smoothstep(0.42, 0.78, flow);
    vec3 col = mix(uTint * 0.68, vec3(0.98, 1.0, 1.0), 0.35 + foam * 0.6);
    float body = 0.6 + flow * 0.35;
    float ends = smoothstep(1.0, 0.955, uv.y) * 0.45 + 0.55;
    ends *= smoothstep(0.0, 0.05, uv.y);
    gl_FragColor = vec4(col, edge * body * ends);
  }
`;

function buildWaterfall(scene: Scene): { mesh: Mesh; geometry: PlaneGeometry; material: ShaderMaterial; dispose: () => void } {
  const top = WATER_Y + L.waterfallDrop + 1.2;
  const bottom = WATER_Y - 0.3;
  const height = top - bottom;
  const geometry = new PlaneGeometry(7.4, height, 1, 14);
  const material = new ShaderMaterial({
    vertexShader: FALL_VERT,
    fragmentShader: FALL_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uTint: { value: new Color('#8fc4da') },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'waterfall';
  mesh.position.set(WATERFALL.x - 18.75, (top + bottom) * 0.5, WATERFALL.z);
  mesh.rotation.y = -Math.PI * 0.5;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    mesh,
    geometry,
    material,
    dispose: () => {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

const PORTAL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PORTAL_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float swirl = sin(a * 5.0 + r * 9.0 - uTime * 0.7) * 0.5 + 0.5;
    float dusk = smoothstep(0.2, 0.95, r);
    vec3 inner = vec3(0.16, 0.24, 0.46);
    vec3 outer = vec3(0.68, 0.44, 0.42);
    vec3 col = mix(outer * (0.55 + swirl * 0.55), inner, smoothstep(0.0, 0.75, r));
    col += vec3(0.85, 0.72, 0.55) * pow(max(0.0, 1.0 - abs(p.y + 0.15) * 1.9), 4.0) * (0.35 + swirl * 0.4) * dusk;
    float edge = smoothstep(1.0, 0.82, abs(p.x)) * smoothstep(1.0, 0.9, abs(p.y));
    gl_FragColor = vec4(col, edge);
  }
`;

function buildPortal(scene: Scene): { mesh: Mesh; geometry: PlaneGeometry; material: ShaderMaterial; dispose: () => void } {
  const x = DOOR.x;
  const z = DOOR.z;
  const y = heightAt(x, z) - 0.4;
  const rot = Math.atan2(z, x);
  const geometry = new PlaneGeometry(4.0, 6.6);
  const material = new ShaderMaterial({
    vertexShader: PORTAL_VERT,
    fragmentShader: PORTAL_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'hollow-portal';
  mesh.position.set(x + Math.sin(rot) * 0.3, y + 3.6, z - Math.cos(rot) * 0.3);
  mesh.rotation.y = rot + Math.PI * 0.5;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    mesh,
    geometry,
    material,
    dispose: () => {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

export interface StructuresOptions {
  readonly scene: Scene;
  readonly wind: WindUniform;
  /** Ambient particle budget for the initial tier; high tier budget scales to 100%. */
  readonly particleBudget?: number;
}

export class Structures {
  readonly triangleCount: number;
  readonly materialCount: number;
  private readonly group = new Group();
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly fireflies: ParticleField;
  private readonly pollen: ParticleField;
  private readonly mist: ParticleField;
  private readonly waterfall: { mesh: Mesh; geometry: PlaneGeometry; material: ShaderMaterial; dispose: () => void };
  private readonly portal: { mesh: Mesh; geometry: PlaneGeometry; material: ShaderMaterial; dispose: () => void };
  private particleBudget: number;
  private time = 0;

  constructor(options: StructuresOptions) {
    const { scene, wind } = options;
    this.group.name = 'landmarks';

    const litBuilder = new GeometryBuilder();
    const glowBuilder = new GeometryBuilder();
    buildLandmarks(litBuilder, glowBuilder);

    const litGeometry = litBuilder.build();
    const glowGeometry = glowBuilder.build();
    const litMaterial = new MeshLambertMaterial({ vertexColors: true });
    const glowMaterial = new MeshBasicMaterial({ vertexColors: true });
    const litMesh = new Mesh(litGeometry, litMaterial);
    litMesh.name = 'landmarks-lit';
    litMesh.castShadow = config.landscape.shadowExtent > 0;
    litMesh.receiveShadow = config.landscape.shadowExtent > 0;
    const glowMesh = new Mesh(glowGeometry, glowMaterial);
    glowMesh.name = 'landmarks-glow';
    this.group.add(litMesh, glowMesh);

    const hero = createHeroTree('Oak Medium', 2201, 44, wind, 0x93e8c9, 0x1f4d3d);
    if (hero.object) {
      hero.object.position.set(FOREST.x, heightAt(FOREST.x, FOREST.z) - 0.4, FOREST.z);
      hero.object.name = 'forest-heart-tree';
      this.group.add(hero.object);
    }
    scene.add(this.group);

    this.geometries.push(litGeometry, glowGeometry);
    this.materials.push(litMaterial, glowMaterial);
    this.triangleCount = litBuilder.triangleCount + glowBuilder.triangleCount;
    this.materialCount = 2;

    this.fireflies = buildFireflies(scene);
    this.pollen = buildPollen(scene);
    this.mist = buildMist(scene);
    this.waterfall = buildWaterfall(scene);
    this.portal = buildPortal(scene);
    this.particleBudget = options.particleBudget ?? qualityProfiles.medium.particleBudget;
    this.setParticleBudget(this.particleBudget);
  }

  /** Scale GPU point counts from the high-tier budget (24/60/120 → ~20/50/100%). */
  setParticleBudget(budget: number): void {
    const safe = Number.isFinite(budget) && budget > 0 ? budget : qualityProfiles.medium.particleBudget;
    this.particleBudget = safe;
    const maxBudget = qualityProfiles.high.particleBudget;
    const factor = Math.max(0.05, Math.min(1, safe / maxBudget));
    const apply = (field: ParticleField): void => {
      field.geometry.setDrawRange(0, Math.max(1, Math.round(field.count * factor)));
    };
    apply(this.fireflies);
    apply(this.pollen);
    apply(this.mist);
  }

  /** Current ambient particle budget used for diagnostics and tests. */
  get activeParticleBudget(): number {
    return this.particleBudget;
  }

  /** Advance GPU particle and water uniforms; no per-frame allocations. */
  update(dt: number, cameraPos: Vector3, playerPos: Vector3, night: boolean): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time += safeDt;
    const t = this.time;
    const timeUniform = this.fireflies.material.uniforms['uTime'];
    if (timeUniform) timeUniform.value = t;
    const center = this.fireflies.material.uniforms['uCenter'];
    if (center) (center.value as Vector3).copy(cameraPos);
    const intensity = this.fireflies.material.uniforms['uIntensity'];
    if (intensity) intensity.value = night ? 1.25 : 0.55;

    const pTime = this.pollen.material.uniforms['uTime'];
    if (pTime) pTime.value = t;
    const pCenter = this.pollen.material.uniforms['uCenter'];
    if (pCenter) (pCenter.value as Vector3).copy(playerPos);

    const mTime = this.mist.material.uniforms['uTime'];
    if (mTime) mTime.value = t;
    const wTime = this.waterfall.material.uniforms['uTime'];
    if (wTime) wTime.value = t;
    const portalTime = this.portal.material.uniforms['uTime'];
    if (portalTime) portalTime.value = t;
  }

  dispose(): void {
    const hero = this.group.getObjectByName('forest-heart-tree');
    if (hero) {
      hero.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) {
            for (const m of mat) m.dispose();
          } else if (mat) {
            mat.dispose();
          }
        }
      });
    }
    this.group.removeFromParent();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.fireflies.dispose();
    this.pollen.dispose();
    this.mist.dispose();
    this.waterfall.dispose();
    this.portal.dispose();
  }
}
