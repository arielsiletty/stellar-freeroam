import type { LocaleBundles } from '@core/i18n';
import { withBasePath } from '@core/baseUrl';
import type { ScreenId } from '@core/events';
import type { ContentScreenId, ContentTxKind, ContentTxState, MissionTrigger } from '@content/schema';
import type {
  BadgeEntry,
  CreditEntry,
  GlossaryTerm,
  LearningCard,
  LearningCardLink,
  MissionEntry,
  UiCatalogs,
} from './models';

export type JsonFetcher = (input: string) => Promise<{ readonly ok: boolean; json(): Promise<unknown> }>;

export interface LoadedUiContent {
  readonly bundles: LocaleBundles;
  readonly catalogs: UiCatalogs;
}

const SCREEN_IDS: ReadonlySet<string> = new Set<ScreenId>([
  'boot',
  'title',
  'onboarding',
  'game',
  'pause',
  'settings',
  'journal',
  'map',
  'glossary',
  'workshop',
  'history',
  'about',
  'offline',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function readNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readStringArray(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/** Flatten nested content objects into dotted keys; flat dotted keys pass through. */
export function flattenContent(value: unknown, out: Record<string, string> = {}, prefix = ''): Record<string, string> {
  if (typeof value === 'string') {
    if (prefix.length > 0) out[prefix] = value;
    return out;
  }
  if (!isRecord(value)) return out;
  for (const [key, entry] of Object.entries(value)) {
    const nextKey = prefix.length === 0 ? key : `${prefix}.${key}`;
    if (typeof entry === 'string') out[nextKey] = entry;
    else if (isRecord(entry)) flattenContent(entry, out, nextKey);
  }
  return out;
}

function mergeErrors(
  id: Record<string, string>,
  en: Record<string, string>,
  errorsRaw: unknown,
): void {
  if (!isRecord(errorsRaw)) return;
  const source = isRecord(errorsRaw['errors']) ? errorsRaw['errors'] : errorsRaw;
  const idErrors = source['id'];
  const enErrors = source['en'];
  if (isRecord(idErrors) || isRecord(enErrors)) {
    if (isRecord(idErrors)) flattenContent(idErrors, id);
    if (isRecord(enErrors)) flattenContent(enErrors, en);
    return;
  }
  const flat = flattenContent(source);
  for (const [key, value] of Object.entries(flat)) {
    if (id[key] === undefined) id[key] = value;
    if (en[key] === undefined) en[key] = value;
  }
}

/**
 * Parse raw JSON documents into locale bundles and UI catalogs.
 *
 * Expected shapes (owned by the content schema):
 * - `id.json` / `en.json`: flat or nested `{ "key": "text" }` dictionaries.
 * - `errors.json`: flat/nested dictionary, `{ id: {...}, en: {...} }`, or that
 *   object wrapped in `{ errors: ... }`.
 * - `glossary.json`: array or `{ terms: [...] }` of `{ id, termKey, definitionKey }`.
 * - `missions.json`: array or `{ missions: [...], badges?: [...] }`.
 * - `learning-moments.json`: array or `{ cards | moments | learningMoments: [...] }`.
 * - `credits.json`: array or `{ credits: [...] }` (optional until assets land).
 */
export function parseContentBundles(
  idRaw: unknown,
  enRaw: unknown,
  errorsRaw?: unknown,
): LocaleBundles {
  const id = flattenContent(idRaw);
  const en = flattenContent(enRaw);
  mergeErrors(id, en, errorsRaw);
  return { id, en };
}

export function parseGlossary(raw: unknown): GlossaryTerm[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw['terms'])
      ? raw['terms']
      : undefined;
  if (!list) return undefined;
  const terms: GlossaryTerm[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const id = readString(entry, 'id');
    const termKey = readString(entry, 'termKey');
    const definitionKey = readString(entry, 'definitionKey');
    if (id && termKey && definitionKey) terms.push({ id, termKey, definitionKey });
  }
  return terms;
}

const CONTENT_TX_KINDS: readonly string[] = ['fund', 'payment', 'deploy', 'invoke', 'swap'];
const CONTENT_TX_STATES: readonly string[] = [
  'idle',
  'preparing',
  'signing',
  'submitted',
  'waiting',
  'success',
  'failed',
  'timeout',
  'unknown',
];

function parseMissionTrigger(raw: unknown): MissionTrigger | undefined {
  if (!isRecord(raw)) return undefined;
  const event = readString(raw, 'event');
  if (event === undefined) return undefined;
  switch (event) {
    case 'tx': {
      const kind = readString(raw, 'kind');
      const state = readString(raw, 'state');
      if (kind === undefined || state === undefined) return undefined;
      if (!CONTENT_TX_KINDS.includes(kind) || !CONTENT_TX_STATES.includes(state)) return undefined;
      return { event: 'tx', kind: kind as ContentTxKind, state: state as ContentTxState };
    }
    case 'interact': {
      const id = readString(raw, 'id');
      if (id === undefined || id.length === 0) return undefined;
      const count = readNumber(raw, 'count');
      return {
        event: 'interact',
        id,
        ...(count !== undefined && Number.isInteger(count) && count >= 1 ? { count } : {}),
      };
    }
    case 'markers': {
      const count = readNumber(raw, 'count');
      if (count === undefined || !Number.isInteger(count) || count < 1) return undefined;
      return { event: 'markers', count };
    }
    case 'wallet': {
      const funded = raw['funded'];
      if (typeof funded !== 'boolean') return undefined;
      return { event: 'wallet', funded };
    }
    case 'contract-deployed': {
      const templateId = readString(raw, 'templateId');
      return templateId !== undefined
        ? { event: 'contract-deployed', templateId }
        : { event: 'contract-deployed' };
    }
    case 'screen': {
      const screen = readString(raw, 'screen');
      if (screen === undefined || !SCREEN_IDS.has(screen)) return undefined;
      return { event: 'screen', screen: screen as ContentScreenId };
    }
    case 'tx-detail-opened': {
      const kind = readString(raw, 'kind');
      if (kind === undefined) return { event: 'tx-detail-opened' };
      if (!CONTENT_TX_KINDS.includes(kind)) return undefined;
      return { event: 'tx-detail-opened', kind: kind as ContentTxKind };
    }
    default:
      return undefined;
  }
}

export function parseMissions(raw: unknown): MissionEntry[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw['missions'])
      ? raw['missions']
      : undefined;
  if (!list) return undefined;
  const missions: MissionEntry[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const id = readString(entry, 'id');
    const chapter = readNumber(entry, 'chapter');
    const titleKey = readString(entry, 'titleKey');
    if (!id || chapter === undefined || !titleKey) continue;
    const descriptionKey = readString(entry, 'descriptionKey');
    const trigger = parseMissionTrigger(entry['trigger']);
    missions.push({
      id,
      chapter,
      titleKey,
      ...(descriptionKey !== undefined ? { descriptionKey } : {}),
      requires: readStringArray(entry, 'requires'),
      ...(trigger !== undefined ? { trigger } : {}),
      learningMoment: readString(entry, 'learningMoment') ?? '',
      reward: readString(entry, 'reward') ?? '',
    });
  }
  return missions;
}

export function parseBadges(raw: unknown): BadgeEntry[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw['badges'])
      ? raw['badges']
      : undefined;
  if (!list) return undefined;
  const badges: BadgeEntry[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const id = readString(entry, 'id');
    const nameKey = readString(entry, 'nameKey');
    if (id && nameKey) badges.push({ id, nameKey });
  }
  return badges;
}

function parseLinks(raw: unknown): LearningCardLink[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const links: LearningCardLink[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const labelKey = readString(entry, 'labelKey');
    if (!labelKey) continue;
    const screen = readString(entry, 'screen');
    const url = readString(entry, 'url');
    if (screen !== undefined && SCREEN_IDS.has(screen)) {
      links.push({ labelKey, screen: screen as ScreenId });
    } else if (url !== undefined) {
      links.push({ labelKey, url });
    }
  }
  return links;
}

export function parseLearningCards(raw: unknown): LearningCard[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? (Array.isArray(raw['cards']) ? raw['cards'] : Array.isArray(raw['moments']) ? raw['moments'] : Array.isArray(raw['learningMoments']) ? raw['learningMoments'] : undefined)
      : undefined;
  if (!list) return undefined;
  const cards: LearningCard[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const id = readString(entry, 'id');
    const titleKey = readString(entry, 'titleKey');
    const bodyKey = readString(entry, 'bodyKey');
    if (!id || !titleKey || !bodyKey) continue;
    const links = parseLinks(entry['links']);
    const termIds = readStringArray(entry, 'termIds');
    const behindRaw = entry['behind'];
    let behind: LearningCard['behind'];
    if (isRecord(behindRaw)) {
      const operationKey = readString(behindRaw, 'operationKey');
      if (operationKey) {
        const feeStroops = readString(behindRaw, 'feeStroops');
        const sequence = readString(behindRaw, 'sequence');
        const hash = readString(behindRaw, 'hash');
        behind = {
          operationKey,
          ...(feeStroops !== undefined ? { feeStroops } : {}),
          ...(sequence !== undefined ? { sequence } : {}),
          ...(hash !== undefined ? { hash } : {}),
        };
      }
    }
    cards.push({
      id,
      titleKey,
      bodyKey,
      ...(behind !== undefined ? { behind } : {}),
      ...(links !== undefined && links.length > 0 ? { links } : {}),
      ...(termIds.length > 0 ? { termIds } : {}),
    });
  }
  return cards;
}

export function parseCredits(raw: unknown): CreditEntry[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw['credits'])
      ? raw['credits']
      : undefined;
  if (!list) return undefined;
  const credits: CreditEntry[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const name = readString(entry, 'name');
    if (!name) continue;
    const creator = readString(entry, 'creator');
    const license = readString(entry, 'license');
    const url = readString(entry, 'url');
    credits.push({
      name,
      ...(creator !== undefined ? { creator } : {}),
      ...(license !== undefined ? { license } : {}),
      ...(url !== undefined ? { url } : {}),
    });
  }
  return credits;
}

async function fetchJson(fetcher: JsonFetcher, url: string): Promise<unknown> {
  try {
    const response = await fetcher(url);
    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    return undefined;
  }
}

export interface LoadUiContentProgress {
  readonly loaded: number;
  readonly total: number;
  readonly cached: boolean;
}

export interface LoadUiContentOptions {
  /** Called after each content document resolves (success or failure). */
  readonly onProgress?: (progress: LoadUiContentProgress) => void;
  /** Called as soon as the locale dictionaries and error copy are ready. */
  readonly onTexts?: (bundles: LocaleBundles) => void;
  /**
   * Optional probe deciding whether all URLs were served from the browser
   * cache. Defaults to inspecting PerformanceResourceTiming when available.
   */
  readonly cacheProbe?: (urls: readonly string[]) => boolean;
}

function detectCachedByResourceTiming(urls: readonly string[]): boolean {
  if (
    urls.length === 0 ||
    typeof performance === 'undefined' ||
    typeof performance.getEntriesByType !== 'function'
  ) {
    return false;
  }
  const entries = performance.getEntriesByType('resource');
  let matched = 0;
  for (const url of urls) {
    const entry = entries.find((candidate) => candidate.name.endsWith(url));
    if (!entry) continue;
    const timing = entry as PerformanceResourceTiming & { readonly deliveryType?: string };
    const fromCache =
      timing.deliveryType === 'cache' ||
      (timing.transferSize === 0 && timing.decodedBodySize > 0);
    if (!fromCache) return false;
    matched += 1;
  }
  return matched === urls.length;
}

const CONTENT_FILES = [
  'id.json',
  'en.json',
  'errors.json',
  'glossary.json',
  'missions.json',
  'learning-moments.json',
  'credits.json',
] as const;

/**
 * Fetch content files from `baseUrl`. Missing or malformed files fall back to
 * empty catalogs; missing i18n keys are visible through the I18n key fallback.
 * Text dictionaries resolve first so the loading screen can show localized
 * progress while catalog documents continue fetching.
 */
export async function loadUiContent(
  baseUrl = withBasePath('/content'),
  fetcher?: JsonFetcher,
  options: LoadUiContentOptions = {},
): Promise<LoadedUiContent> {
  const doFetch: JsonFetcher =
    fetcher ??
    ((input) => {
      if (typeof fetch !== 'function') {
        return Promise.resolve({ ok: false, json: async () => undefined });
      }
      return fetch(input);
    });
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const total = CONTENT_FILES.length;
  let loaded = 0;
  let cached = false;
  const report = (): void => {
    options.onProgress?.({ loaded, total, cached });
  };
  const urls: string[] = [];
  const load = async (name: (typeof CONTENT_FILES)[number]): Promise<unknown> => {
    const url = `${base}/${name}`;
    urls.push(url);
    try {
      return await fetchJson(doFetch, url);
    } finally {
      loaded += 1;
      report();
    }
  };

  const [idRaw, enRaw, errorsRaw] = await Promise.all([
    load('id.json'),
    load('en.json'),
    load('errors.json'),
  ]);
  const bundles = parseContentBundles(idRaw, enRaw, errorsRaw);
  options.onTexts?.(bundles);

  const [glossaryRaw, missionsRaw, cardsRaw, creditsRaw] = await Promise.all([
    load('glossary.json'),
    load('missions.json'),
    load('learning-moments.json'),
    load('credits.json'),
  ]);
  const probe = options.cacheProbe ?? detectCachedByResourceTiming;
  try {
    cached = probe(urls);
  } catch {
    cached = false;
  }
  report();
  const glossary = parseGlossary(glossaryRaw);
  const missions = parseMissions(missionsRaw);
  const badges = parseBadges(missionsRaw);
  const learningCards = parseLearningCards(cardsRaw);
  const credits = parseCredits(creditsRaw);
  const catalogs: UiCatalogs = {
    ...(glossary !== undefined ? { glossary } : {}),
    ...(missions !== undefined ? { missions } : {}),
    ...(badges !== undefined ? { badges } : {}),
    ...(learningCards !== undefined ? { learningCards } : {}),
    ...(credits !== undefined ? { credits } : {}),
  };
  return { bundles, catalogs };
}
