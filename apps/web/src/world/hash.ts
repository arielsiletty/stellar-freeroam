/**
 * Deterministic hashing helpers for procedural variation (WP01 T01.8).
 *
 * The same seed string and key always produce the same number so the greybox
 * city and props are stable across reloads and between clients.
 */

/** FNV-1a 32-bit offset basis. */
const FNV_OFFSET_BASIS = 0x811c9dc5;
/** FNV-1a 32-bit prime. */
const FNV_PRIME = 0x01000193;
/** Number of distinct uint32 values, used to map a hash into [0, 1). */
const UINT32_RANGE = 0x1_0000_0000;

/** Stable 32-bit FNV-1a hash of a string, returned as an unsigned integer. */
export function hash32(input: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

/** Combine two uint32 hashes into a new uint32 hash. */
export function hashCombine(a: number, b: number): number {
  let hash = (a ^ FNV_OFFSET_BASIS) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), FNV_PRIME);
  hash ^= b >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), FNV_PRIME);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** Build a stable hash from a seed and any number of string/number parts. */
export function hashParts(seed: string, ...parts: readonly (string | number)[]): number {
  let hash = hash32(seed);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === undefined) continue;
    hash = hashCombine(hash, typeof part === 'number' ? part : hash32(part));
  }
  return hash;
}

/** Map a hash into the half-open interval [min, max). */
export function variantFromHash(hash: number, min: number, max: number): number {
  const unit = (hash >>> 0) / UINT32_RANGE;
  return min + unit * (max - min);
}

/** Map a hash into an integer in [min, max] inclusive. */
export function variantInt(hash: number, min: number, maxInclusive: number): number {
  const span = maxInclusive - min + 1;
  return min + ((hash >>> 0) % span);
}

/** Pick an index in [0, length) from a hash. */
export function variantIndex(hash: number, length: number): number {
  if (length <= 0) return 0;
  return (hash >>> 0) % length;
}

/** Return true when the hash lands inside the given probability [0, 1]. */
export function variantChance(hash: number, chance: number): boolean {
  return (hash >>> 0) / UINT32_RANGE < chance;
}
