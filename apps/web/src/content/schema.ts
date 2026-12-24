/**
 * Content schema and validation for the player-facing JSON documents under
 * `apps/web/public/content/`.
 *
 * This module is intentionally dependency-free (no path aliases, no runtime
 * imports) so the Node content lint script can import it directly with Node's
 * native TypeScript type stripping, while the same validators are exercised by
 * Vitest and reused as typed models by gameplay modules.
 */

export const CONTENT_SCREENS = [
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
] as const;

export type ContentScreenId = (typeof CONTENT_SCREENS)[number];

export const CONTENT_TX_KINDS = ['fund', 'payment', 'deploy', 'invoke', 'swap'] as const;
export type ContentTxKind = (typeof CONTENT_TX_KINDS)[number];

export const CONTENT_TX_STATES = [
  'idle',
  'preparing',
  'signing',
  'submitted',
  'waiting',
  'success',
  'failed',
  'timeout',
  'unknown',
] as const;
export type ContentTxState = (typeof CONTENT_TX_STATES)[number];

export const MISSION_CHAPTERS = [0, 1, 2, 3, 4, 5] as const;

/** Word limit for a learning card's plain-language explanation. */
export const MAX_LEARNING_BODY_WORDS = 40;
/** Maximum glossary terms and buttons attached to one learning card. */
export const MAX_CARD_TERMS = 3;
export const MAX_CARD_LINKS = 2;
/** Target glossary size ("~25 terms" in the PRD). */
export const MIN_GLOSSARY_TERMS = 20;
export const MAX_GLOSSARY_TERMS = 30;

/**
 * Interpolation placeholders allowed in player-facing strings. Keeping this
 * list closed catches typos such as `{ammount}` that would otherwise show up
 * literally in the UI.
 */
export const KNOWN_PLACEHOLDERS = [
  'action',
  'amount',
  'amountOut',
  'chapter',
  'contract',
  'count',
  'fee',
  'found',
  'function',
  'loaded',
  'minAmountOut',
  'name',
  'recipient',
  'seconds',
  'sequence',
  'template',
  'total',
  'value',
] as const;
export type KnownPlaceholder = (typeof KNOWN_PLACEHOLDERS)[number];

export type MissionTrigger =
  | { readonly event: 'tx'; readonly kind: ContentTxKind; readonly state: ContentTxState }
  | { readonly event: 'interact'; readonly id: string; readonly count?: number }
  | { readonly event: 'markers'; readonly count: number }
  | { readonly event: 'wallet'; readonly funded: boolean }
  | { readonly event: 'contract-deployed'; readonly templateId?: string }
  | { readonly event: 'screen'; readonly screen: ContentScreenId }
  | { readonly event: 'tx-detail-opened'; readonly kind?: ContentTxKind };

export const MISSION_TRIGGER_EVENTS = [
  'tx',
  'interact',
  'markers',
  'wallet',
  'contract-deployed',
  'screen',
  'tx-detail-opened',
] as const;
export type MissionTriggerEvent = (typeof MISSION_TRIGGER_EVENTS)[number];

export interface GlossarySpec {
  readonly id: string;
  readonly termKey: string;
  readonly definitionKey: string;
}

export interface GlossaryFile {
  readonly terms: readonly GlossarySpec[];
}

export interface LearningCardBehindSpec {
  readonly operationKey: string;
  readonly feeStroops?: string;
  readonly sequence?: string;
  readonly hash?: string;
}

export type LearningCardLinkSpec =
  | { readonly labelKey: string; readonly screen: ContentScreenId }
  | { readonly labelKey: string; readonly url: string };

export interface LearningCardSpec {
  readonly id: string;
  readonly titleKey: string;
  readonly bodyKey: string;
  readonly behind?: LearningCardBehindSpec;
  readonly links?: readonly LearningCardLinkSpec[];
  readonly termIds?: readonly string[];
}

export interface LearningMomentsFile {
  readonly cards: readonly LearningCardSpec[];
}

export interface MissionSpec {
  readonly id: string;
  readonly chapter: number;
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly requires: readonly string[];
  readonly trigger: MissionTrigger;
  readonly learningMoment: string;
  readonly reward: string;
}

export interface BadgeSpec {
  readonly id: string;
  readonly nameKey: string;
}

export interface MissionsFile {
  readonly missions: readonly MissionSpec[];
  readonly badges: readonly BadgeSpec[];
}

export interface LocaleFiles {
  readonly id: Readonly<Record<string, string>>;
  readonly en: Readonly<Record<string, string>>;
}

export interface ErrorFiles {
  readonly id: Readonly<Record<string, string>>;
  readonly en: Readonly<Record<string, string>>;
}

export interface ContentSetInput {
  readonly id: unknown;
  readonly en: unknown;
  readonly errors: unknown;
  readonly glossary: unknown;
  readonly missions: unknown;
  readonly learningMoments: unknown;
}

export interface ContentValidatorOptions {
  /** Keys that must exist in both locale files (UI keys, workshop keys). */
  readonly requiredKeys?: readonly string[];
  /** Error keys that must exist in both error locales. */
  readonly requiredErrorKeys?: readonly string[];
  /** Learning card ids required by other content, such as template manifests. */
  readonly requiredCardIds?: readonly string[];
  /** Placeholders permitted in player-facing strings. */
  readonly allowedPlaceholders?: readonly string[];
}

export interface ContentValidationIssue {
  readonly file: string;
  readonly message: string;
  readonly key?: string;
}

export interface ContentStats {
  readonly localeKeyCount: number;
  readonly errorKeyCount: number;
  readonly glossaryCount: number;
  readonly missionCount: number;
  readonly badgeCount: number;
  readonly cardCount: number;
  readonly maxCardWords: number;
}

export interface NormalizedContent {
  readonly messages: LocaleFiles;
  readonly errors: ErrorFiles;
  readonly glossary: readonly GlossarySpec[];
  readonly cards: readonly LearningCardSpec[];
  readonly missions: readonly MissionSpec[];
  readonly badges: readonly BadgeSpec[];
}

export interface ContentValidationResult {
  readonly ok: boolean;
  readonly issues: readonly ContentValidationIssue[];
  readonly stats: ContentStats;
  readonly normalized: NormalizedContent;
}

type JsonObject = Record<string, unknown>;

class IssueSink {
  readonly issues: ContentValidationIssue[] = [];

  add(file: string, message: string, key?: string): void {
    this.issues.push(key === undefined ? { file, message } : { file, message, key });
  }
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasLineBreak(value: string): boolean {
  return value.includes('\n') || value.includes('\r');
}

/** Split plain text into whitespace-delimited words for the 40-word rule. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/u).length;
}

/** Count sentence terminators followed by optional whitespace. */
export function countSentences(text: string): number {
  return text
    .split(/[.!?]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0).length;
}

/** Extract sorted unique `{placeholder}` names from a message template. */
export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\{([^{}\s]+)\}/gu)) {
    const name = match[1];
    if (name !== undefined) found.add(name);
  }
  return [...found].sort();
}

function addIssue(sink: IssueSink, file: string, message: string, key?: string): void {
  sink.add(file, message, key);
}

function checkAllowedKeys(
  record: JsonObject,
  allowed: readonly string[],
  file: string,
  context: string,
  sink: IssueSink,
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(record)) {
    if (!allowedSet.has(key)) {
      addIssue(sink, file, `${context}: unexpected field "${key}"`);
    }
  }
}

function requireString(
  record: JsonObject,
  field: string,
  file: string,
  context: string,
  sink: IssueSink,
): string | undefined {
  const value = record[field];
  if (!isNonEmptyString(value)) {
    addIssue(sink, file, `${context}.${field}: expected a non-empty string`);
    return undefined;
  }
  return value;
}

function requireStringArray(
  record: JsonObject,
  field: string,
  file: string,
  context: string,
  sink: IssueSink,
): string[] | undefined {
  const value = record[field];
  if (!Array.isArray(value)) {
    addIssue(sink, file, `${context}.${field}: expected an array of strings`);
    return undefined;
  }
  const result: string[] = [];
  for (const [index, entry] of value.entries()) {
    if (!isNonEmptyString(entry)) {
      addIssue(sink, file, `${context}.${field}[${index}]: expected a non-empty string`);
      continue;
    }
    result.push(entry);
  }
  return result;
}

/** Flatten a nested or flat locale map into dotted keys. */
function flattenLocale(
  raw: unknown,
  file: string,
  sink: IssueSink,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) {
    addIssue(sink, file, 'expected a JSON object of message strings');
    return out;
  }
  const visit = (value: unknown, prefix: string): void => {
    if (!isRecord(value)) {
      addIssue(sink, file, prefix.length > 0 ? `value at "${prefix}" must be an object or string` : 'expected an object', prefix || undefined);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      const fullKey = prefix.length > 0 ? `${prefix}.${key}` : key;
      if (typeof entry === 'string') {
        if (entry.trim().length === 0) {
          addIssue(sink, file, 'message must not be empty', fullKey);
        } else if (entry !== entry.trim()) {
          addIssue(sink, file, 'message must not have leading or trailing whitespace', fullKey);
        }
        if (Object.prototype.hasOwnProperty.call(out, fullKey)) {
          addIssue(sink, file, 'duplicate message key after flattening', fullKey);
        }
        out[fullKey] = entry;
      } else if (isRecord(entry)) {
        visit(entry, fullKey);
      } else {
        addIssue(sink, file, 'message value must be a string', fullKey);
      }
    }
  };
  visit(raw, '');
  return out;
}

function readErrorLocales(
  raw: unknown,
  file: string,
  sink: IssueSink,
): { readonly id: Record<string, string>; readonly en: Record<string, string> } {
  if (!isRecord(raw)) {
    addIssue(sink, file, 'expected a JSON object with "id" and "en" message maps');
    return { id: {}, en: {} };
  }
  let source: JsonObject = raw;
  const wrapper = raw['errors'];
  if (isRecord(wrapper)) source = wrapper;
  const idRaw = source['id'];
  const enRaw = source['en'];
  const hasLocaleMaps = isRecord(idRaw) || isRecord(enRaw);
  if (!hasLocaleMaps) {
    addIssue(
      sink,
      file,
      'expected locale maps under "errors.id" and "errors.en" (or top-level "id" and "en")',
    );
    return { id: {}, en: {} };
  }
  const id: Record<string, string> = isRecord(idRaw)
    ? flattenLocale(idRaw, file, sink)
    : {};
  const en: Record<string, string> = isRecord(enRaw)
    ? flattenLocale(enRaw, file, sink)
    : {};
  if (!isRecord(idRaw)) addIssue(sink, file, 'missing Indonesian (id) error messages');
  if (!isRecord(enRaw)) addIssue(sink, file, 'missing English (en) error messages');
  return { id, en };
}

function checkKeyParity(
  id: Readonly<Record<string, string>>,
  en: Readonly<Record<string, string>>,
  fileContext: string,
  sink: IssueSink,
): void {
  for (const key of Object.keys(id)) {
    if (!Object.prototype.hasOwnProperty.call(en, key)) {
      addIssue(sink, fileContext, 'missing in en', key);
    }
  }
  for (const key of Object.keys(en)) {
    if (!Object.prototype.hasOwnProperty.call(id, key)) {
      addIssue(sink, fileContext, 'missing in id', key);
    }
  }
}

function checkPlaceholders(
  id: Readonly<Record<string, string>>,
  en: Readonly<Record<string, string>>,
  allowed: ReadonlySet<string>,
  fileContext: string,
  sink: IssueSink,
): void {
  for (const key of Object.keys(id)) {
    const idValue = id[key];
    const enValue = en[key];
    if (idValue === undefined || enValue === undefined) continue;
    const idPlaceholders = extractPlaceholders(idValue);
    const enPlaceholders = extractPlaceholders(enValue);
    if (idPlaceholders.join(',') !== enPlaceholders.join(',')) {
      addIssue(
        sink,
        fileContext,
        `placeholder mismatch: id has {${idPlaceholders.join('}, {')}}, en has {${enPlaceholders.join('}, {')}}`,
        key,
      );
    }
    for (const placeholder of [...idPlaceholders, ...enPlaceholders]) {
      if (!allowed.has(placeholder)) {
        addIssue(sink, fileContext, `unknown placeholder "{${placeholder}}"`, key);
      }
    }
  }
}

function checkUnpairedPlaceholders(
  messages: Readonly<Record<string, string>>,
  allowed: ReadonlySet<string>,
  file: string,
  sink: IssueSink,
): void {
  for (const [key, value] of Object.entries(messages)) {
    for (const placeholder of extractPlaceholders(value)) {
      if (!allowed.has(placeholder)) {
        addIssue(sink, file, `unknown placeholder "{${placeholder}}"`, key);
      }
    }
  }
}

function hasMessage(
  map: Readonly<Record<string, string>>,
  key: string,
): boolean {
  return typeof map[key] === 'string' && (map[key] ?? '').trim().length > 0;
}

function checkMessageReference(
  key: string,
  id: Readonly<Record<string, string>>,
  en: Readonly<Record<string, string>>,
  file: string,
  context: string,
  sink: IssueSink,
): void {
  if (!hasMessage(id, key)) {
    addIssue(sink, file, `${context}: missing message key "${key}" in id`, key);
  }
  if (!hasMessage(en, key)) {
    addIssue(sink, file, `${context}: missing message key "${key}" in en`, key);
  }
}

function parseGlossary(
  raw: unknown,
  idMessages: Readonly<Record<string, string>>,
  enMessages: Readonly<Record<string, string>>,
  sink: IssueSink,
): GlossarySpec[] {
  const file = 'glossary.json';
  if (!isRecord(raw)) {
    addIssue(sink, file, 'expected an object with a "terms" array');
    return [];
  }
  checkAllowedKeys(raw, ['terms'], file, 'root', sink);
  const list = raw['terms'];
  if (!Array.isArray(list)) {
    addIssue(sink, file, 'expected a "terms" array');
    return [];
  }
  const terms: GlossarySpec[] = [];
  const seenIds = new Set<string>();
  const seenTermKeys = new Set<string>();
  const seenDefinitionKeys = new Set<string>();
  for (const [index, entry] of list.entries()) {
    const context = `terms[${index}]`;
    if (!isRecord(entry)) {
      addIssue(sink, file, `${context}: expected an object`);
      continue;
    }
    checkAllowedKeys(entry, ['id', 'termKey', 'definitionKey'], file, context, sink);
    const id = requireString(entry, 'id', file, context, sink);
    const termKey = requireString(entry, 'termKey', file, context, sink);
    const definitionKey = requireString(entry, 'definitionKey', file, context, sink);
    if (id !== undefined) {
      if (!/^[a-z][a-z0-9-]*$/u.test(id)) {
        addIssue(sink, file, `${context}.id: expected kebab-case lowercase id`, id);
      }
      if (seenIds.has(id)) addIssue(sink, file, `${context}.id: duplicate term id`, id);
      seenIds.add(id);
    }
    if (termKey !== undefined) {
      if (seenTermKeys.has(termKey)) {
        addIssue(sink, file, `${context}.termKey: duplicate termKey`, termKey);
      }
      seenTermKeys.add(termKey);
      checkMessageReference(termKey, idMessages, enMessages, file, `${context}.termKey`, sink);
    }
    if (definitionKey !== undefined) {
      if (seenDefinitionKeys.has(definitionKey)) {
        addIssue(sink, file, `${context}.definitionKey: duplicate definitionKey`, definitionKey);
      }
      seenDefinitionKeys.add(definitionKey);
      checkMessageReference(
        definitionKey,
        idMessages,
        enMessages,
        file,
        `${context}.definitionKey`,
        sink,
      );
      const idDefinition = idMessages[definitionKey];
      const enDefinition = enMessages[definitionKey];
      if (idDefinition !== undefined && countSentences(idDefinition) !== 1) {
        addIssue(sink, file, `${context}.definitionKey: id definition must be one sentence`, definitionKey);
      }
      if (enDefinition !== undefined && countSentences(enDefinition) !== 1) {
        addIssue(sink, file, `${context}.definitionKey: en definition must be one sentence`, definitionKey);
      }
    }
    if (id !== undefined && termKey !== undefined && definitionKey !== undefined) {
      terms.push({ id, termKey, definitionKey });
    }
  }
  if (terms.length < MIN_GLOSSARY_TERMS || terms.length > MAX_GLOSSARY_TERMS) {
    addIssue(
      sink,
      file,
      `expected between ${MIN_GLOSSARY_TERMS} and ${MAX_GLOSSARY_TERMS} terms, found ${terms.length}`,
    );
  }
  return terms;
}

function parseCardLinks(
  raw: unknown,
  cardId: string,
  idMessages: Readonly<Record<string, string>>,
  enMessages: Readonly<Record<string, string>>,
  sink: IssueSink,
): LearningCardLinkSpec[] | undefined {
  const file = 'learning-moments.json';
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    addIssue(sink, file, `cards.${cardId}.links: expected an array`);
    return undefined;
  }
  if (raw.length > MAX_CARD_LINKS) {
    addIssue(
      sink,
      file,
      `cards.${cardId}.links: at most ${MAX_CARD_LINKS} links are allowed, found ${raw.length}`,
      cardId,
    );
  }
  const links: LearningCardLinkSpec[] = [];
  const seenTargets = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    const context = `cards.${cardId}.links[${index}]`;
    if (!isRecord(entry)) {
      addIssue(sink, file, `${context}: expected an object`);
      continue;
    }
    checkAllowedKeys(entry, ['labelKey', 'screen', 'url'], file, context, sink);
    const labelKey = requireString(entry, 'labelKey', file, context, sink);
    if (labelKey !== undefined) {
      checkMessageReference(labelKey, idMessages, enMessages, file, `${context}.labelKey`, sink);
    }
    const screen = entry['screen'];
    const url = entry['url'];
    if ((screen === undefined) === (url === undefined)) {
      addIssue(sink, file, `${context}: provide exactly one of "screen" or "url"`);
      continue;
    }
    if (screen !== undefined) {
      if (typeof screen !== 'string' || !(CONTENT_SCREENS as readonly string[]).includes(screen)) {
        addIssue(sink, file, `${context}.screen: unknown in-game screen`);
        continue;
      }
      const target = `screen:${screen}`;
      if (seenTargets.has(target)) {
        addIssue(sink, file, `${context}: duplicate link target "${target}"`);
        continue;
      }
      seenTargets.add(target);
      if (labelKey !== undefined) {
        links.push({ labelKey, screen: screen as ContentScreenId });
      }
    } else if (typeof url === 'string') {
      let valid = false;
      try {
        const parsed = new URL(url);
        valid = parsed.protocol === 'https:';
      } catch {
        valid = false;
      }
      if (!valid) {
        addIssue(sink, file, `${context}.url: expected an https URL`);
        continue;
      }
      const target = `url:${url}`;
      if (seenTargets.has(target)) {
        addIssue(sink, file, `${context}: duplicate link target "${target}"`);
        continue;
      }
      seenTargets.add(target);
      if (labelKey !== undefined) links.push({ labelKey, url });
    } else {
      addIssue(sink, file, `${context}.url: expected a string`);
    }
  }
  return links;
}

function parseCardBehind(
  raw: unknown,
  cardId: string,
  idMessages: Readonly<Record<string, string>>,
  enMessages: Readonly<Record<string, string>>,
  sink: IssueSink,
): LearningCardBehindSpec | undefined {
  const file = 'learning-moments.json';
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    addIssue(sink, file, `cards.${cardId}.behind: expected an object`);
    return undefined;
  }
  const context = `cards.${cardId}.behind`;
  checkAllowedKeys(raw, ['operationKey', 'feeStroops', 'sequence', 'hash'], file, context, sink);
  const operationKey = requireString(raw, 'operationKey', file, context, sink);
  if (operationKey !== undefined) {
    checkMessageReference(operationKey, idMessages, enMessages, file, `${context}.operationKey`, sink);
  }
  const feeStroops = raw['feeStroops'];
  const sequence = raw['sequence'];
  const hash = raw['hash'];
  if (feeStroops !== undefined && (typeof feeStroops !== 'string' || !/^\d+$/u.test(feeStroops))) {
    addIssue(sink, file, `${context}.feeStroops: expected a decimal integer string`);
  }
  if (sequence !== undefined && (typeof sequence !== 'string' || !/^\d+$/u.test(sequence))) {
    addIssue(sink, file, `${context}.sequence: expected a decimal integer string`);
  }
  if (hash !== undefined && (typeof hash !== 'string' || !/^[0-9a-f]+$/u.test(hash))) {
    addIssue(sink, file, `${context}.hash: expected a lowercase hex string`);
  }
  if (operationKey === undefined) return undefined;
  return {
    operationKey,
    ...(typeof feeStroops === 'string' ? { feeStroops } : {}),
    ...(typeof sequence === 'string' ? { sequence } : {}),
    ...(typeof hash === 'string' ? { hash } : {}),
  };
}

function parseCards(
  raw: unknown,
  idMessages: Readonly<Record<string, string>>,
  enMessages: Readonly<Record<string, string>>,
  glossaryIds: ReadonlySet<string>,
  sink: IssueSink,
): { readonly cards: LearningCardSpec[]; readonly maxWords: number; readonly termIdsUsed: Set<string> } {
  const file = 'learning-moments.json';
  const cards: LearningCardSpec[] = [];
  const termIdsUsed = new Set<string>();
  let maxWords = 0;
  if (!isRecord(raw)) {
    addIssue(sink, file, 'expected an object with a "cards" array');
    return { cards, maxWords, termIdsUsed };
  }
  checkAllowedKeys(raw, ['cards'], file, 'root', sink);
  const list = raw['cards'];
  if (!Array.isArray(list)) {
    addIssue(sink, file, 'expected a "cards" array');
    return { cards, maxWords, termIdsUsed };
  }
  const seenIds = new Set<string>();
  for (const [index, entry] of list.entries()) {
    const context = `cards[${index}]`;
    if (!isRecord(entry)) {
      addIssue(sink, file, `${context}: expected an object`);
      continue;
    }
    checkAllowedKeys(
      entry,
      ['id', 'titleKey', 'bodyKey', 'behind', 'links', 'termIds'],
      file,
      context,
      sink,
    );
    const cardId = requireString(entry, 'id', file, context, sink);
    if (cardId !== undefined) {
      if (!/^lm\.[a-z0-9-]+$/u.test(cardId)) {
        addIssue(sink, file, `${context}.id: expected an "lm.<slug>" id`, cardId);
      }
      if (seenIds.has(cardId)) addIssue(sink, file, `${context}.id: duplicate learning card id`, cardId);
      seenIds.add(cardId);
    }
    const safeId = cardId ?? `#${index}`;
    const titleKey = requireString(entry, 'titleKey', file, context, sink);
    const bodyKey = requireString(entry, 'bodyKey', file, context, sink);
    if (titleKey !== undefined) {
      checkMessageReference(titleKey, idMessages, enMessages, file, `${context}.titleKey`, sink);
      const idTitle = idMessages[titleKey];
      const enTitle = enMessages[titleKey];
      if (idTitle !== undefined && hasLineBreak(idTitle)) {
        addIssue(sink, file, `${context}.titleKey: id title must be a single line`, titleKey);
      }
      if (enTitle !== undefined && hasLineBreak(enTitle)) {
        addIssue(sink, file, `${context}.titleKey: en title must be a single line`, titleKey);
      }
    }
    if (bodyKey !== undefined) {
      checkMessageReference(bodyKey, idMessages, enMessages, file, `${context}.bodyKey`, sink);
      for (const [locale, messages] of [
        ['id', idMessages],
        ['en', enMessages],
      ] as const) {
        const body = messages[bodyKey];
        if (body === undefined) continue;
        const words = countWords(body);
        maxWords = Math.max(maxWords, words);
        if (words > MAX_LEARNING_BODY_WORDS) {
          addIssue(
            sink,
            file,
            `${context}.bodyKey: ${locale} body has ${words} words (max ${MAX_LEARNING_BODY_WORDS})`,
            bodyKey,
          );
        }
        if (hasLineBreak(body)) {
          addIssue(sink, file, `${context}.bodyKey: ${locale} body must be a single paragraph`, bodyKey);
        }
      }
    }

    const behind = parseCardBehind(entry['behind'], safeId, idMessages, enMessages, sink);
    const links = parseCardLinks(entry['links'], safeId, idMessages, enMessages, sink);
    const termIds = requireStringArray(entry, 'termIds', file, context, sink);
    const uniqueTermIds: string[] = [];
    if (termIds !== undefined) {
      if (termIds.length === 0) {
        addIssue(sink, file, `${context}.termIds: at least one glossary term is required`, safeId);
      }
      if (termIds.length > MAX_CARD_TERMS) {
        addIssue(
          sink,
          file,
          `${context}.termIds: at most ${MAX_CARD_TERMS} terms are allowed, found ${termIds.length}`,
          safeId,
        );
      }
      const seenTerms = new Set<string>();
      for (const termId of termIds) {
        if (seenTerms.has(termId)) {
          addIssue(sink, file, `${context}.termIds: duplicate term "${termId}"`, safeId);
          continue;
        }
        seenTerms.add(termId);
        if (!glossaryIds.has(termId)) {
          addIssue(sink, file, `${context}.termIds: unknown glossary term "${termId}"`, safeId);
          continue;
        }
        uniqueTermIds.push(termId);
        termIdsUsed.add(termId);
      }
    }

    if (cardId !== undefined && titleKey !== undefined && bodyKey !== undefined) {
      cards.push({
        id: cardId,
        titleKey,
        bodyKey,
        ...(behind !== undefined ? { behind } : {}),
        ...(links !== undefined && links.length > 0 ? { links } : {}),
        ...(uniqueTermIds.length > 0 ? { termIds: uniqueTermIds } : {}),
      });
    }
  }
  return { cards, maxWords, termIdsUsed };
}

function parseTrigger(
  raw: unknown,
  missionId: string,
  sink: IssueSink,
): MissionTrigger | undefined {
  const file = 'missions.json';
  const context = `missions.${missionId}.trigger`;
  if (!isRecord(raw)) {
    addIssue(sink, file, `${context}: expected an object`);
    return undefined;
  }
  const event = raw['event'];
  if (typeof event !== 'string' || !(MISSION_TRIGGER_EVENTS as readonly string[]).includes(event)) {
    addIssue(
      sink,
      file,
      `${context}.event: expected one of ${MISSION_TRIGGER_EVENTS.join(', ')}`,
      missionId,
    );
    return undefined;
  }
  switch (event) {
    case 'tx': {
      checkAllowedKeys(raw, ['event', 'kind', 'state'], file, context, sink);
      const kind = raw['kind'];
      const state = raw['state'];
      if (typeof kind !== 'string' || !(CONTENT_TX_KINDS as readonly string[]).includes(kind)) {
        addIssue(sink, file, `${context}.kind: expected one of ${CONTENT_TX_KINDS.join(', ')}`, missionId);
        return undefined;
      }
      if (typeof state !== 'string' || !(CONTENT_TX_STATES as readonly string[]).includes(state)) {
        addIssue(sink, file, `${context}.state: expected one of ${CONTENT_TX_STATES.join(', ')}`, missionId);
        return undefined;
      }
      return { event: 'tx', kind: kind as ContentTxKind, state: state as ContentTxState };
    }
    case 'interact': {
      checkAllowedKeys(raw, ['event', 'id', 'count'], file, context, sink);
      const id = raw['id'];
      if (!isNonEmptyString(id)) {
        addIssue(sink, file, `${context}.id: expected a non-empty interactable id`, missionId);
        return undefined;
      }
      const count = raw['count'];
      if (count !== undefined && (typeof count !== 'number' || !Number.isInteger(count) || count < 1)) {
        addIssue(sink, file, `${context}.count: expected a positive integer`, missionId);
        return undefined;
      }
      return {
        event: 'interact',
        id,
        ...(typeof count === 'number' ? { count } : {}),
      };
    }
    case 'markers': {
      checkAllowedKeys(raw, ['event', 'count'], file, context, sink);
      const count = raw['count'];
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
        addIssue(sink, file, `${context}.count: expected a positive integer`, missionId);
        return undefined;
      }
      return { event: 'markers', count };
    }
    case 'wallet': {
      checkAllowedKeys(raw, ['event', 'funded'], file, context, sink);
      const funded = raw['funded'];
      if (typeof funded !== 'boolean') {
        addIssue(sink, file, `${context}.funded: expected a boolean`, missionId);
        return undefined;
      }
      return { event: 'wallet', funded };
    }
    case 'contract-deployed': {
      checkAllowedKeys(raw, ['event', 'templateId'], file, context, sink);
      const templateId = raw['templateId'];
      if (templateId !== undefined) {
        if (!isNonEmptyString(templateId) || !/^[a-z][a-z0-9-]*$/u.test(templateId)) {
          addIssue(sink, file, `${context}.templateId: expected a kebab-case template id`, missionId);
          return undefined;
        }
        return { event: 'contract-deployed', templateId };
      }
      return { event: 'contract-deployed' };
    }
    case 'screen': {
      checkAllowedKeys(raw, ['event', 'screen'], file, context, sink);
      const screen = raw['screen'];
      if (typeof screen !== 'string' || !(CONTENT_SCREENS as readonly string[]).includes(screen)) {
        addIssue(sink, file, `${context}.screen: expected a known screen id`, missionId);
        return undefined;
      }
      return { event: 'screen', screen: screen as ContentScreenId };
    }
    case 'tx-detail-opened': {
      checkAllowedKeys(raw, ['event', 'kind'], file, context, sink);
      const kind = raw['kind'];
      if (kind === undefined) return { event: 'tx-detail-opened' };
      if (typeof kind !== 'string' || !(CONTENT_TX_KINDS as readonly string[]).includes(kind)) {
        addIssue(sink, file, `${context}.kind: expected one of ${CONTENT_TX_KINDS.join(', ')}`, missionId);
        return undefined;
      }
      return { event: 'tx-detail-opened', kind: kind as ContentTxKind };
    }
    default:
      return undefined;
  }
}

function parseMissions(
  raw: unknown,
  idMessages: Readonly<Record<string, string>>,
  enMessages: Readonly<Record<string, string>>,
  cardIds: ReadonlySet<string>,
  sink: IssueSink,
): { readonly missions: readonly MissionSpec[]; readonly badges: readonly BadgeSpec[] } {
  const file = 'missions.json';
  if (!isRecord(raw)) {
    addIssue(sink, file, 'expected an object with "missions" and "badges" arrays');
    return { missions: [], badges: [] };
  }
  checkAllowedKeys(raw, ['missions', 'badges'], file, 'root', sink);
  const missionList = raw['missions'];
  const badgeList = raw['badges'];
  if (!Array.isArray(missionList)) {
    addIssue(sink, file, 'expected a "missions" array');
  }
  if (!Array.isArray(badgeList)) {
    addIssue(sink, file, 'expected a "badges" array');
  }

  const badges: BadgeSpec[] = [];
  const badgeIds = new Set<string>();
  if (Array.isArray(badgeList)) {
    for (const [index, entry] of badgeList.entries()) {
      const context = `badges[${index}]`;
      if (!isRecord(entry)) {
        addIssue(sink, file, `${context}: expected an object`);
        continue;
      }
      checkAllowedKeys(entry, ['id', 'nameKey'], file, context, sink);
      const id = requireString(entry, 'id', file, context, sink);
      const nameKey = requireString(entry, 'nameKey', file, context, sink);
      if (id !== undefined) {
        if (!/^badge\.[a-z0-9-]+$/u.test(id)) {
          addIssue(sink, file, `${context}.id: expected a "badge.<slug>" id`, id);
        }
        if (badgeIds.has(id)) addIssue(sink, file, `${context}.id: duplicate badge id`, id);
        badgeIds.add(id);
      }
      if (nameKey !== undefined) {
        checkMessageReference(nameKey, idMessages, enMessages, file, `${context}.nameKey`, sink);
      }
      if (id !== undefined && nameKey !== undefined) badges.push({ id, nameKey });
    }
  }

  const missions: MissionSpec[] = [];
  const missionIds = new Set<string>();
  const missionChapters = new Map<number, string>();
  const usedBadges = new Set<string>();
  if (Array.isArray(missionList)) {
    for (const [index, entry] of missionList.entries()) {
      const context = `missions[${index}]`;
      if (!isRecord(entry)) {
        addIssue(sink, file, `${context}: expected an object`);
        continue;
      }
      checkAllowedKeys(
        entry,
        ['id', 'chapter', 'titleKey', 'descriptionKey', 'requires', 'trigger', 'learningMoment', 'reward'],
        file,
        context,
        sink,
      );
      const id = requireString(entry, 'id', file, context, sink);
      const safeId = id ?? `#${index}`;
      if (id !== undefined) {
        if (!/^bab-\d+-[a-z0-9-]+$/u.test(id)) {
          addIssue(sink, file, `${context}.id: expected a "bab-<chapter>-<slug>" id`, id);
        }
        if (missionIds.has(id)) addIssue(sink, file, `${context}.id: duplicate mission id`, id);
        missionIds.add(id);
      }
      const chapter = entry['chapter'];
      if (
        typeof chapter !== 'number' ||
        !Number.isInteger(chapter) ||
        !(MISSION_CHAPTERS as readonly number[]).includes(chapter)
      ) {
        addIssue(
          sink,
          file,
          `${context}.chapter: expected an integer chapter between ${MISSION_CHAPTERS[0]} and ${MISSION_CHAPTERS[MISSION_CHAPTERS.length - 1]}`,
          safeId,
        );
      } else if (missionChapters.has(chapter)) {
        addIssue(
          sink,
          file,
          `${context}.chapter: chapter ${chapter} already has mission "${missionChapters.get(chapter) ?? ''}"`,
          safeId,
        );
      } else {
        missionChapters.set(chapter, safeId);
      }
      const titleKey = requireString(entry, 'titleKey', file, context, sink);
      const descriptionKey = requireString(entry, 'descriptionKey', file, context, sink);
      if (titleKey !== undefined) {
        checkMessageReference(titleKey, idMessages, enMessages, file, `${context}.titleKey`, sink);
      }
      if (descriptionKey !== undefined) {
        checkMessageReference(descriptionKey, idMessages, enMessages, file, `${context}.descriptionKey`, sink);
      }
      const requires = requireStringArray(entry, 'requires', file, context, sink) ?? [];
      if (new Set(requires).size !== requires.length) {
        addIssue(sink, file, `${context}.requires: duplicate mission id`, safeId);
      }
      const trigger = parseTrigger(entry['trigger'], safeId, sink);
      const learningMoment = requireString(entry, 'learningMoment', file, context, sink);
      if (learningMoment !== undefined && !cardIds.has(learningMoment)) {
        addIssue(sink, file, `${context}.learningMoment: unknown learning card "${learningMoment}"`, safeId);
      }
      const reward = requireString(entry, 'reward', file, context, sink);
      if (reward !== undefined) {
        if (!badgeIds.has(reward)) {
          addIssue(sink, file, `${context}.reward: unknown badge "${reward}"`, safeId);
        } else {
          usedBadges.add(reward);
        }
      }
      if (
        id !== undefined &&
        typeof chapter === 'number' &&
        titleKey !== undefined &&
        descriptionKey !== undefined &&
        trigger !== undefined &&
        learningMoment !== undefined &&
        reward !== undefined
      ) {
        missions.push({
          id,
          chapter,
          titleKey,
          descriptionKey,
          requires,
          trigger,
          learningMoment,
          reward,
        });
      }
    }
  }

  for (const chapter of MISSION_CHAPTERS) {
    if (!missionChapters.has(chapter)) {
      addIssue(sink, file, `missing mission for chapter ${chapter}`);
    }
  }
  for (const badge of badges) {
    if (!usedBadges.has(badge.id)) {
      addIssue(sink, file, `badge "${badge.id}" is not awarded by any mission`, badge.id);
    }
  }

  const byId = new Map(missions.map((mission) => [mission.id, mission]));
  for (const mission of missions) {
    for (const requiredId of mission.requires) {
      if (requiredId === mission.id) {
        addIssue(sink, file, `missions.${mission.id}.requires: mission cannot require itself`, mission.id);
        continue;
      }
      const dependency = byId.get(requiredId);
      if (dependency === undefined) {
        if (!missionIds.has(requiredId)) {
          addIssue(
            sink,
            file,
            `missions.${mission.id}.requires: unknown mission "${requiredId}"`,
            mission.id,
          );
        }
        continue;
      }
      if (dependency.chapter >= mission.chapter) {
        addIssue(
          sink,
          file,
          `missions.${mission.id}.requires: mission must require an earlier chapter`,
          mission.id,
        );
      }
    }
  }

  // Cycle detection over valid mission ids, independent of the chapter check above.
  const graph = new Map<string, readonly string[]>();
  for (const mission of missions) graph.set(mission.id, mission.requires);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const hasCycle = (id: string): boolean => {
    if (visited.has(id)) return false;
    if (visiting.has(id)) return true;
    visiting.add(id);
    for (const next of graph.get(id) ?? []) {
      if (graph.has(next) && hasCycle(next)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const mission of missions) {
    if (hasCycle(mission.id)) {
      addIssue(sink, file, `missions.${mission.id}.requires: dependency cycle detected`, mission.id);
      break;
    }
  }

  return { missions, badges };
}

/**
 * Validate the complete content set and report every issue found. The
 * validator is total: malformed input yields issues and partial normalized
 * data instead of throwing.
 */
export function validateContentSet(
  input: ContentSetInput,
  options: ContentValidatorOptions = {},
): ContentValidationResult {
  const sink = new IssueSink();
  const allowedPlaceholders = new Set(
    options.allowedPlaceholders ?? KNOWN_PLACEHOLDERS,
  );

  const idMessages = flattenLocale(input.id, 'id.json', sink);
  const enMessages = flattenLocale(input.en, 'en.json', sink);
  const errors = readErrorLocales(input.errors, 'errors.json', sink);

  checkKeyParity(idMessages, enMessages, 'id.json/en.json', sink);
  checkKeyParity(errors.id, errors.en, 'errors.json', sink);
  checkPlaceholders(idMessages, enMessages, allowedPlaceholders, 'id.json/en.json', sink);
  checkPlaceholders(errors.id, errors.en, allowedPlaceholders, 'errors.json', sink);
  checkUnpairedPlaceholders(idMessages, allowedPlaceholders, 'id.json', sink);
  checkUnpairedPlaceholders(enMessages, allowedPlaceholders, 'en.json', sink);
  checkUnpairedPlaceholders(errors.id, allowedPlaceholders, 'errors.json (id)', sink);
  checkUnpairedPlaceholders(errors.en, allowedPlaceholders, 'errors.json (en)', sink);

  for (const key of Object.keys(errors.id)) {
    if (!/^errors\.[a-z0-9-]+\.[a-z0-9.-]+$/u.test(key)) {
      addIssue(sink, 'errors.json', 'error keys must use the "errors.<group>.<name>" namespace', key);
    }
    if (Object.prototype.hasOwnProperty.call(idMessages, key)) {
      addIssue(sink, 'errors.json', 'error key also exists in id.json', key);
    }
    if (Object.prototype.hasOwnProperty.call(enMessages, key)) {
      addIssue(sink, 'errors.json', 'error key also exists in en.json', key);
    }
  }
  for (const [locale, map] of [
    ['id', errors.id],
    ['en', errors.en],
  ] as const) {
    for (const [key, message] of Object.entries(map)) {
      if (countSentences(message) < 2) {
        addIssue(
          sink,
          'errors.json',
          `${locale} message must state the cause and a next step (at least two sentences)`,
          key,
        );
      }
    }
  }

  const requiredKeys = options.requiredKeys ?? [];
  for (const key of requiredKeys) {
    if (!hasMessage(idMessages, key)) addIssue(sink, 'id.json', 'missing required UI/content key', key);
    if (!hasMessage(enMessages, key)) addIssue(sink, 'en.json', 'missing required UI/content key', key);
  }
  for (const key of options.requiredErrorKeys ?? []) {
    if (!hasMessage(errors.id, key)) addIssue(sink, 'errors.json', 'missing required error key in id', key);
    if (!hasMessage(errors.en, key)) addIssue(sink, 'errors.json', 'missing required error key in en', key);
  }

  const glossary = parseGlossary(input.glossary, idMessages, enMessages, sink);
  const glossaryIds = new Set(glossary.map((term) => term.id));
  const cardsResult = parseCards(input.learningMoments, idMessages, enMessages, glossaryIds, sink);
  const cards = cardsResult.cards;
  const cardIds = new Set(cards.map((card) => card.id));
  for (const requiredCardId of options.requiredCardIds ?? []) {
    if (!cardIds.has(requiredCardId)) {
      addIssue(sink, 'learning-moments.json', `missing required learning card "${requiredCardId}"`, requiredCardId);
    }
  }
  for (const term of glossary) {
    if (!cardsResult.termIdsUsed.has(term.id)) {
      addIssue(sink, 'learning-moments.json', `glossary term "${term.id}" is not linked from any learning card`, term.id);
    }
  }

  const missionsResult = parseMissions(
    input.missions,
    idMessages,
    enMessages,
    cardIds,
    sink,
  );

  const stats: ContentStats = {
    localeKeyCount: Math.max(Object.keys(idMessages).length, Object.keys(enMessages).length),
    errorKeyCount: Math.max(Object.keys(errors.id).length, Object.keys(errors.en).length),
    glossaryCount: glossary.length,
    missionCount: missionsResult.missions.length,
    badgeCount: missionsResult.badges.length,
    cardCount: cards.length,
    maxCardWords: cardsResult.maxWords,
  };

  return {
    ok: sink.issues.length === 0,
    issues: sink.issues,
    stats,
    normalized: {
      messages: { id: idMessages, en: enMessages },
      errors,
      glossary,
      cards,
      missions: missionsResult.missions,
      badges: missionsResult.badges,
    },
  };
}
