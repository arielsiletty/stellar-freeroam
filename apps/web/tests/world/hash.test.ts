import { describe, expect, it } from 'vitest';
import {
  hash32,
  hashCombine,
  hashParts,
  variantChance,
  variantFromHash,
  variantIndex,
  variantInt,
} from '@world/hash';

describe('hash helpers (T01.8)', () => {
  it('hash32 is deterministic and matches FNV-1a test vectors', () => {
    expect(hash32('')).toBe(0x811c9dc5);
    expect(hash32('a')).toBe(0xe40c292c);
    expect(hash32('foobar')).toBe(0xbf9cf968);
    expect(hash32('kota-pertama')).toBe(hash32('kota-pertama'));
    expect(hash32('kota-pertama')).not.toBe(hash32('kota-kedua'));
  });

  it('hash32 always returns an unsigned 32-bit integer', () => {
    for (const input of ['', 'a', 'chunk:2:3', 'districts', 'long string with spaces and symbols !@#$%']) {
      const value = hash32(input);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffff_ffff);
    }
  });

  it('hashParts is order-sensitive and deterministic', () => {
    const a = hashParts('seed', 'chunk', 1, 2);
    const b = hashParts('seed', 'chunk', 1, 2);
    const c = hashParts('seed', 'chunk', 2, 1);
    const d = hashParts('other', 'chunk', 1, 2);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
  });

  it('hashCombine mixes both inputs into a uint32', () => {
    const combined = hashCombine(1, 2);
    expect(Number.isInteger(combined)).toBe(true);
    expect(combined).toBeGreaterThanOrEqual(0);
    expect(combined).toBeLessThanOrEqual(0xffff_ffff);
    expect(hashCombine(1, 2)).toBe(combined);
    expect(hashCombine(2, 1)).not.toBe(combined);
  });

  it('variantFromHash stays within [min, max) and spreads across the range', () => {
    for (const hash of [0, 1, 12345, 0x7fff_ffff, 0xffff_fffe, 0xffff_ffff]) {
      const value = variantFromHash(hash, 8, 16);
      expect(value).toBeGreaterThanOrEqual(8);
      expect(value).toBeLessThan(16);
    }
    expect(variantFromHash(0, 8, 16)).toBe(8);
    const samples = Array.from({ length: 200 }, (_, i) => variantFromHash(hash32(`s${i}`), 0, 1));
    expect(Math.min(...samples)).toBeLessThan(0.1);
    expect(Math.max(...samples)).toBeGreaterThan(0.9);
  });

  it('variantInt covers the inclusive range', () => {
    for (const hash of [0, 1, 7, 0xffff_ffff]) {
      for (const value of [variantInt(hash, 1, 4)]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(4);
      }
    }
    expect(variantInt(0, 0, 0)).toBe(0);
  });

  it('variantIndex guards empty lengths', () => {
    expect(variantIndex(0xffff_ffff, 0)).toBe(0);
    expect(variantIndex(0xffff_ffff, 6)).toBeLessThan(6);
    expect(variantIndex(123, 6)).toBe(123 % 6);
  });

  it('variantChance respects 0 and 1 bounds', () => {
    expect(variantChance(0, 0)).toBe(false);
    expect(variantChance(0xffff_ffff, 1)).toBe(true);
    expect(variantChance(0, 0.5)).toBe(true);
    expect(variantChance(0xffff_ffff, 0.5)).toBe(false);
  });
});
