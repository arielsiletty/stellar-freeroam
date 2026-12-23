import { describe, expect, it } from 'vitest';
import {
  errorKeyFromUnknown,
  shortenAddress,
  stroopsToXlmDecimal,
} from '@actions/format';

describe('action formatting helpers', () => {
  it('converts stroop integers to plain XLM decimals', () => {
    expect(stroopsToXlmDecimal('0', 7)).toBe('0');
    expect(stroopsToXlmDecimal('1', 7)).toBe('0.0000001');
    expect(stroopsToXlmDecimal('100', 7)).toBe('0.00001');
    expect(stroopsToXlmDecimal('10000000', 7)).toBe('1');
    expect(stroopsToXlmDecimal('15000000', 7)).toBe('1.5');
    expect(stroopsToXlmDecimal('1234567890', 7)).toBe('123.456789');
    expect(stroopsToXlmDecimal('  42000000  ', 7)).toBe('4.2');
  });

  it('handles zero decimals and invalid inputs safely', () => {
    expect(stroopsToXlmDecimal('4200', 0)).toBe('4200');
    expect(stroopsToXlmDecimal('abc', 7)).toBe('0');
    expect(stroopsToXlmDecimal('1.5', 7)).toBe('0');
    expect(stroopsToXlmDecimal('-5', 7)).toBe('0');
  });

  it('shortens long addresses and leaves short ones untouched', () => {
    const address = 'GBDTU7CBYVF7FMINOOEGWAY5N6HAZHESLUSXRCMQXRG6PUI7HJNLGQ6H';
    expect(shortenAddress(address, 4)).toBe('GBDT\u2026GQ6H');
    expect(shortenAddress('GABC', 4)).toBe('GABC');
    expect(shortenAddress('GABCDEFGH', 4)).toBe('GABCDEFGH');
    expect(shortenAddress(address, 0)).toBe(address);
    expect(shortenAddress(address, -1)).toBe(address);
  });

  it('extracts error keys from thrown values', () => {
    expect(errorKeyFromUnknown({ errorKey: 'errors.network.timeout' }, 'fallback')).toBe(
      'errors.network.timeout',
    );
    expect(errorKeyFromUnknown({ errorKey: '' }, 'fallback')).toBe('fallback');
    expect(errorKeyFromUnknown({ errorKey: 42 }, 'fallback')).toBe('fallback');
    expect(errorKeyFromUnknown(new Error('boom'), 'fallback')).toBe('fallback');
    expect(errorKeyFromUnknown(null, 'fallback')).toBe('fallback');
    expect(errorKeyFromUnknown('offline', 'fallback')).toBe('fallback');
  });
});
