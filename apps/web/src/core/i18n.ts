import type { Locale } from './store';

export type ContentDict = Readonly<Record<string, string>>;

export interface LocaleBundles {
  readonly id: ContentDict;
  readonly en: ContentDict;
}

export type InterpolationValues = Readonly<Record<string, string | number>>;

/**
 * Loads locale bundles once and resolves keys.
 *
 * Keys are flat dotted paths (`hud.balance`). A missing key returns the key itself
 * so the UI fails visibly rather than silently rendering `undefined`; in dev it also
 * warns once per key.
 */
export class I18n {
  private bundles: LocaleBundles;
  private locale: Locale;
  private readonly missing = new Set<string>();
  private readonly listeners = new Set<(locale: Locale) => void>();

  constructor(bundles: LocaleBundles, locale: Locale = 'en') {
    this.bundles = bundles;
    this.locale = locale;
  }

  get currentLocale(): Locale {
    return this.locale;
  }

  setLocale(locale: Locale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.missing.clear();
    for (const listener of this.listeners) listener(locale);
  }

  onChange(listener: (locale: Locale) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolve a key in the active locale. */
  t(key: string, values?: InterpolationValues): string {
    const dict = this.bundles[this.locale];
    const template = dict[key];
    if (template === undefined) {
      this.reportMissing(key);
      return key;
    }
    return values ? interpolate(template, values) : template;
  }

  /** Resolve a key in a specific locale, used for content linting and previews. */
  tIn(locale: Locale, key: string, values?: InterpolationValues): string | undefined {
    const template = this.bundles[locale][key];
    if (template === undefined) return undefined;
    return values ? interpolate(template, values) : template;
  }

  has(key: string): boolean {
    return this.bundles[this.locale][key] !== undefined;
  }

  /** Keys present in one locale but missing in the other. Used by content lint. */
  static diffKeys(bundles: LocaleBundles): { readonly missingInId: string[]; readonly missingInEn: string[] } {
    const idKeys = new Set(Object.keys(bundles.id));
    const enKeys = new Set(Object.keys(bundles.en));
    const missingInId: string[] = [];
    const missingInEn: string[] = [];
    for (const key of enKeys) if (!idKeys.has(key)) missingInId.push(key);
    for (const key of idKeys) if (!enKeys.has(key)) missingInEn.push(key);
    return { missingInId, missingInEn };
  }

  private reportMissing(key: string): void {
    if (this.missing.has(key)) return;
    this.missing.add(key);
    if (typeof console !== 'undefined') {
      console.warn(`[i18n] missing key "${key}" in locale "${this.locale}"`);
    }
  }
}

/** Replace `{name}` placeholders. Unmatched placeholders are left intact. */
export function interpolate(template: string, values: InterpolationValues): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    return value === undefined ? match : String(value);
  });
}

/** Format an XLM decimal string for display, trimming to at most 7 decimals. */
export function formatXlm(locale: Locale, xlm: string): string {
  const numeric = Number(xlm);
  if (!Number.isFinite(numeric)) return xlm;
  return new Intl.NumberFormat(locale === 'id' ? 'id-ID' : 'en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 7,
  }).format(numeric);
}

/** Format an integer with locale-aware grouping. */
export function formatInteger(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale === 'id' ? 'id-ID' : 'en-US').format(value);
}

/** Format an ISO timestamp as a short locale-aware date and time. */
export function formatDateTime(locale: Locale, iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** Format a millisecond duration as a short human string. */
export function formatDuration(locale: Locale, ms: number): string {
  const seconds = Math.round(ms / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
    numeric: 'auto',
  });
  if (seconds < 60) return rtf.format(-seconds, 'second');
  return rtf.format(-Math.round(seconds / 60), 'minute');
}
