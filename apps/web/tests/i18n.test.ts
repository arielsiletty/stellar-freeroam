import { describe, expect, it } from 'vitest';
import {
  I18n,
  interpolate,
  formatXlm,
  formatInteger,
  formatDateTime,
  formatDuration,
} from '@core/i18n';
import type { LocaleBundles } from '@core/i18n';

const bundles: LocaleBundles = {
  id: { greet: 'Halo, {name}!', only_id: 'Hanya Indonesia' },
  en: { greet: 'Hello, {name}!', only_en: 'English only' },
};

describe('i18n', () => {
  it('resolves keys in the default locale (en)', () => {
    const i18n = new I18n(bundles);
    expect(i18n.currentLocale).toBe('en');
    expect(i18n.t('greet', { name: 'Raka' })).toBe('Hello, Raka!');
  });

  it('switches locale explicitly and notifies listeners', () => {
    const i18n = new I18n(bundles);
    const seen: string[] = [];
    const unsubscribe = i18n.onChange((locale) => seen.push(locale));

    i18n.setLocale('id');
    i18n.setLocale('id');
    unsubscribe();

    expect(i18n.currentLocale).toBe('id');
    expect(i18n.t('greet', { name: 'Raka' })).toBe('Halo, Raka!');
    expect(seen).toEqual(['id']);
  });

  it('falls back to the key and warns when a key is missing', () => {
    const i18n = new I18n(bundles);
    expect(i18n.t('missing.key')).toBe('missing.key');
  });

  it('resolves keys in a specific locale via tIn', () => {
    const i18n = new I18n(bundles);
    expect(i18n.tIn('en', 'only_en')).toBe('English only');
    expect(i18n.tIn('id', 'only_id')).toBe('Hanya Indonesia');
  });

  it('diffKeys reports keys present in one bundle but missing in the other', () => {
    const diff = I18n.diffKeys(bundles);
    expect(diff.missingInEn).toEqual(['only_id']);
    expect(diff.missingInId).toEqual(['only_en']);
  });

  it('interpolates placeholders and leaves unmatched ones intact', () => {
    expect(interpolate('A {a} B {b}', { a: '1', b: 2 })).toBe('A 1 B 2');
    expect(interpolate('A {a} B {b}', { a: '1' })).toBe('A 1 B {b}');
  });

  it('formats XLM with locale-aware number grouping and decimal bounds', () => {
    expect(formatXlm('en', '12.5')).toBe('12.5');
    expect(formatXlm('en', '1234.5')).toBe('1,234.5');
    expect(formatXlm('id', '1234.5')).toBe('1.234,5');
    expect(formatXlm('en', 'not-a-number')).toBe('not-a-number');
  });

  it('formats integers with locale-aware grouping', () => {
    expect(formatInteger('en', 1234)).toBe('1,234');
    expect(formatInteger('id', 1234)).toBe('1.234');
  });

  it('returns the input for an invalid ISO timestamp', () => {
    expect(formatDateTime('en', 'not-a-date')).toBe('not-a-date');
  });

  it('formats a valid timestamp differently per locale', () => {
    const iso = '2026-03-15T10:30:00Z';
    const en = formatDateTime('en', iso);
    const id = formatDateTime('id', iso);
    expect(en).toBeTruthy();
    expect(id).toBeTruthy();
    expect(en).not.toBe(id);
  });

  it('formats recent and minute-scale durations', () => {
    expect(formatDuration('en', 5000)).toBe('5 seconds ago');
    expect(formatDuration('en', 120000)).toBe('2 minutes ago');
    expect(formatDuration('id', 5000)).toBe('5 detik yang lalu');
  });
});
