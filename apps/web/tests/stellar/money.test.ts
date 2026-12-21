import { describe, expect, it } from 'vitest';
import { isPositiveAmount, normalizePositiveAmount, stroopsToXlm, xlmToStroops } from '@stellar/money';

/** One XLM is 10^7 stroops (protocol constant). */
const STROOPS_PER_XLM = 10_000_000n;

/** Amounts that are already in canonical (trimmed) form. */
const CANONICAL_AMOUNTS = [
  '0',
  '1',
  '1.5',
  '2.25',
  '0.0000001',
  '0.000001',
  '1.2345678',
  '100',
  '1234.5678901',
  '9007199254740993.1234567',
] as const;

describe('xlmToStroops', () => {
  it('converts whole XLM to stroops', () => {
    expect(xlmToStroops('1')).toBe(STROOPS_PER_XLM);
    expect(xlmToStroops('10')).toBe(10n * STROOPS_PER_XLM);
    expect(xlmToStroops('0')).toBe(0n);
  });

  it('converts fractional XLM to stroops with 7 decimal places', () => {
    expect(xlmToStroops('1.5')).toBe(15_000_000n);
    expect(xlmToStroops('2.25')).toBe(22_500_000n);
    expect(xlmToStroops('1.2345678')).toBe(12_345_678n);
    expect(xlmToStroops('1.0000000')).toBe(STROOPS_PER_XLM);
  });

  it('treats the smallest unit (0.0000001 XLM) as one stroop', () => {
    expect(xlmToStroops('0.0000001')).toBe(1n);
    expect(xlmToStroops('0.0000010')).toBe(10n);
  });

  it('trims surrounding whitespace', () => {
    expect(xlmToStroops('  1.5  ')).toBe(15_000_000n);
    expect(xlmToStroops('\t42\n')).toBe(420_000_000n);
  });

  it('accepts leading zeros', () => {
    expect(xlmToStroops('0001.5')).toBe(15_000_000n);
  });

  it('rejects more than 7 decimal places', () => {
    expect(() => xlmToStroops('1.23456789')).toThrow(RangeError);
    expect(() => xlmToStroops('0.00000001')).toThrow(RangeError);
    expect(() => xlmToStroops('1.00000010')).toThrow(RangeError);
  });

  it('rejects negative amounts', () => {
    expect(() => xlmToStroops('-1')).toThrow(RangeError);
    expect(() => xlmToStroops('-0.0000001')).toThrow(RangeError);
  });

  it('rejects empty input', () => {
    expect(() => xlmToStroops('')).toThrow(RangeError);
    expect(() => xlmToStroops('   ')).toThrow(RangeError);
  });

  it('rejects garbage input', () => {
    expect(() => xlmToStroops('abc')).toThrow(RangeError);
    expect(() => xlmToStroops('1.')).toThrow(RangeError);
    expect(() => xlmToStroops('.5')).toThrow(RangeError);
    expect(() => xlmToStroops('1,5')).toThrow(RangeError);
    expect(() => xlmToStroops('1e7')).toThrow(RangeError);
    expect(() => xlmToStroops('+1')).toThrow(RangeError);
    expect(() => xlmToStroops('NaN')).toThrow(RangeError);
    expect(() => xlmToStroops('Infinity')).toThrow(RangeError);
    expect(() => xlmToStroops('1 XLM')).toThrow(RangeError);
  });

  it('keeps BigInt precision beyond Number.MAX_SAFE_INTEGER', () => {
    // 9007199254740993 exceeds Number.MAX_SAFE_INTEGER (9007199254740991);
    // the exact stroop total is not representable as a double.
    const stroops = xlmToStroops('9007199254740993.1234567');
    expect(stroops).toBe(90071992547409931234567n);
    expect(stroops > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(stroops.toString()).toBe('90071992547409931234567');
  });

  it('converts very large amounts without losing digits', () => {
    expect(xlmToStroops('123456789012345678.7654321')).toBe(1234567890123456787654321n);
  });
});

describe('stroopsToXlm', () => {
  it('renders whole amounts without a decimal point', () => {
    expect(stroopsToXlm(0n)).toBe('0');
    expect(stroopsToXlm(STROOPS_PER_XLM)).toBe('1');
    expect(stroopsToXlm(100n * STROOPS_PER_XLM)).toBe('100');
  });

  it('trims trailing zeros in the fraction', () => {
    expect(stroopsToXlm(15_000_000n)).toBe('1.5');
    expect(stroopsToXlm(1_500_000n)).toBe('0.15');
    expect(stroopsToXlm(10n)).toBe('0.000001');
  });

  it('renders the smallest unit with 7 decimal places', () => {
    expect(stroopsToXlm(1n)).toBe('0.0000001');
    expect(stroopsToXlm(12_345_678n)).toBe('1.2345678');
  });

  it('renders negative stroops with a leading minus sign', () => {
    expect(stroopsToXlm(-1n)).toBe('-0.0000001');
    expect(stroopsToXlm(-15_000_000n)).toBe('-1.5');
    expect(stroopsToXlm(-STROOPS_PER_XLM)).toBe('-1');
  });

  it('renders amounts beyond Number.MAX_SAFE_INTEGER exactly', () => {
    expect(stroopsToXlm(90071992547409931234567n)).toBe('9007199254740993.1234567');
  });
});

describe('XLM round-trips', () => {
  it('round-trips canonical amounts through stroops', () => {
    for (const amount of CANONICAL_AMOUNTS) {
      expect(stroopsToXlm(xlmToStroops(amount))).toBe(amount);
    }
  });

  it('round-trips stroops through decimal strings', () => {
    const values = [0n, 1n, 9n, 10n, 999_999n, STROOPS_PER_XLM, 12_345_678n, 90071992547409931234567n];
    for (const stroops of values) {
      expect(xlmToStroops(stroopsToXlm(stroops))).toBe(stroops);
    }
  });

  it('normalizes non-canonical input on the way back out', () => {
    expect(stroopsToXlm(xlmToStroops('  01.5000000  '))).toBe('1.5');
    expect(stroopsToXlm(xlmToStroops('0.1000000'))).toBe('0.1');
  });
});

describe('normalizePositiveAmount', () => {
  it('returns the canonical positive amount', () => {
    expect(normalizePositiveAmount(' 1.5000000 ')).toBe('1.5');
    expect(normalizePositiveAmount('0002')).toBe('2');
    expect(normalizePositiveAmount('0.0000001')).toBe('0.0000001');
    expect(normalizePositiveAmount('10.0000000')).toBe('10');
  });

  it('rejects zero', () => {
    expect(() => normalizePositiveAmount('0')).toThrow(RangeError);
    expect(() => normalizePositiveAmount('0.0')).toThrow(RangeError);
    expect(() => normalizePositiveAmount('0.0000000')).toThrow(RangeError);
  });

  it('rejects negative amounts', () => {
    expect(() => normalizePositiveAmount('-1')).toThrow(RangeError);
    expect(() => normalizePositiveAmount('-0.5')).toThrow(RangeError);
  });

  it('rejects malformed input', () => {
    expect(() => normalizePositiveAmount('')).toThrow(RangeError);
    expect(() => normalizePositiveAmount('abc')).toThrow(RangeError);
    expect(() => normalizePositiveAmount('1.23456789')).toThrow(RangeError);
  });
});

describe('isPositiveAmount', () => {
  it('accepts amounts greater than zero', () => {
    expect(isPositiveAmount('1')).toBe(true);
    expect(isPositiveAmount('0.0000001')).toBe(true);
    expect(isPositiveAmount(' 42.5 ')).toBe(true);
  });

  it('rejects zero and negative amounts', () => {
    expect(isPositiveAmount('0')).toBe(false);
    expect(isPositiveAmount('0.0000000')).toBe(false);
    expect(isPositiveAmount('-1')).toBe(false);
    expect(isPositiveAmount('-0.0000001')).toBe(false);
  });

  it('rejects malformed input instead of throwing', () => {
    expect(isPositiveAmount('')).toBe(false);
    expect(isPositiveAmount('abc')).toBe(false);
    expect(isPositiveAmount('1.23456789')).toBe(false);
    expect(isPositiveAmount('1e7')).toBe(false);
  });
});
