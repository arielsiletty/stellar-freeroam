import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractPlaceholders,
  countSentences,
  countWords,
  validateContentSet,
  type LearningCardSpec,
  type MissionSpec,
} from '@content/schema';
import { ERROR_KEY_BY_CODE } from '@stellar/errors';
import {
  parseBadges,
  parseContentBundles,
  parseGlossary,
  parseLearningCards,
  parseMissions,
} from '@ui/contentLoader';
import { UI_CONTENT_KEYS } from '@ui/contentKeys';
import { WORKSHOP_ERROR_KEYS } from '@workshop/errorKeys';
import {
  asArray,
  asRecord,
  loadRawContent,
  manifestRequirements,
  validationOptions,
  webRoot,
} from './helpers';

const raw = loadRawContent();
const options = validationOptions();
const result = validateContentSet(raw, options);
const bundles = parseContentBundles(raw.id, raw.en, raw.errors);
const glossary = result.normalized.glossary;
const cards = result.normalized.cards;
const missions = result.normalized.missions;
const badges = result.normalized.badges;
const glossaryIds = new Set(glossary.map((term) => term.id));
const cardById = new Map(cards.map((card) => [card.id, card]));

function enMessage(key: string): string {
  const value = bundles.en[key];
  if (value === undefined) throw new Error(`Missing en key ${key}`);
  return value;
}

function idMessage(key: string): string {
  const value = bundles.id[key];
  if (value === undefined) throw new Error(`Missing id key ${key}`);
  return value;
}

describe('content set validation', () => {
  it('passes schema validation with required UI, workshop, card and error keys', () => {
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.stats.errorKeyCount).toBe(
      Object.keys(ERROR_KEY_BY_CODE).length + WORKSHOP_ERROR_KEYS.length,
    );
    expect(result.stats.glossaryCount).toBeGreaterThanOrEqual(20);
    expect(result.stats.glossaryCount).toBeLessThanOrEqual(30);
    expect(result.stats.missionCount).toBe(6);
    expect(result.stats.badgeCount).toBe(6);
    expect(result.stats.cardCount).toBeGreaterThanOrEqual(18);
    expect(result.stats.maxCardWords).toBeGreaterThan(0);
    expect(result.stats.maxCardWords).toBeLessThanOrEqual(40);
    expect(result.stats.localeKeyCount).toBeGreaterThanOrEqual(UI_CONTENT_KEYS.length);
  });

  it('covers every UI content key in both locales with identical key sets', () => {
    for (const key of UI_CONTENT_KEYS) {
      expect(bundles.id[key], `missing id key ${key}`).toBeTypeOf('string');
      expect(bundles.en[key], `missing en key ${key}`).toBeTypeOf('string');
    }
    const idKeys = Object.keys(bundles.id).sort();
    const enKeys = Object.keys(bundles.en).sort();
    expect(idKeys).toEqual(enKeys);
    expect(idKeys.length).toBeGreaterThanOrEqual(UI_CONTENT_KEYS.length);
  });

  it('keeps all strings filled without surrounding whitespace or line breaks', () => {
    for (const [key, value] of Object.entries(bundles.id)) {
      expect(value.trim().length, `empty id value ${key}`).toBeGreaterThan(0);
      expect(value, `leading/trailing whitespace in id ${key}`).toBe(value.trim());
      expect(value, `line break in id ${key}`).not.toMatch(/[\r\n]/);
    }
    for (const [key, value] of Object.entries(bundles.en)) {
      expect(value.trim().length, `empty en value ${key}`).toBeGreaterThan(0);
      expect(value, `leading/trailing whitespace in en ${key}`).toBe(value.trim());
      expect(value, `line break in en ${key}`).not.toMatch(/[\r\n]/);
    }
  });

  it('uses matching placeholders with only known placeholder names', () => {
    for (const key of Object.keys(bundles.id)) {
      expect(
        extractPlaceholders(idMessage(key)),
        `placeholder mismatch for ${key}`,
      ).toEqual(extractPlaceholders(enMessage(key)));
    }
    const expectedPlaceholders: Readonly<Record<string, readonly string[]>> = {
      'action.holdHint': ['seconds'],
      'glossary.results': ['count'],
      'hud.balanceValue': ['amount'],
      'hud.ledgerValue': ['sequence'],
      'learning.behind.feeValue': ['fee'],
      'settings.remapAction': ['action'],
      'settings.percentValue': ['value'],
      'journal.chapter': ['chapter'],
      'map.markerLabel': ['name'],
      'action.fund.effect': ['amount'],
      'action.payment.effect': ['amount', 'recipient'],
      'action.payment.cost': ['fee'],
      'action.deploy.effect': ['template'],
      'action.deploy.cost': ['fee'],
      'action.invoke.effect': ['contract', 'function'],
      'action.invoke.cost': ['fee'],
    };
    for (const [key, expected] of Object.entries(expectedPlaceholders)) {
      expect(extractPlaceholders(idMessage(key)), `id placeholders for ${key}`).toEqual(expected);
      expect(extractPlaceholders(enMessage(key)), `en placeholders for ${key}`).toEqual(expected);
    }
  });

  it('includes the action, operation and interaction verbs used by mission and action flows', () => {
    const required = [
      'action.fund.title',
      'action.fund.effect',
      'action.fund.cost',
      'action.fund.change',
      'action.payment.title',
      'action.payment.effect',
      'action.payment.cost',
      'action.payment.change',
      'action.deploy.title',
      'action.deploy.effect',
      'action.deploy.cost',
      'action.deploy.change',
      'action.invoke.title',
      'action.invoke.effect',
      'action.invoke.cost',
      'action.invoke.change',
      'action.operation.generateKeypair',
      'action.operation.createAccount',
      'action.operation.payment',
      'action.operation.sequenceRead',
      'action.operation.readLedger',
      'action.operation.deployContract',
      'action.operation.invokeContract',
      'action.operation.extendTtl',
      'action.operation.exploreCity',
      'action.operation.testnetNetwork',
      'action.operation.contractStateRead',
      'action.operation.authorizationCheck',
      'verb.sign',
      'verb.fund',
      'verb.send',
      'verb.read',
      'verb.invoke',
      'verb.locked',
    ];
    for (const key of required) {
      expect(bundles.id[key], `missing id key ${key}`).toBeTypeOf('string');
      expect(bundles.en[key], `missing en key ${key}`).toBeTypeOf('string');
    }
  });

  it('merges bilingual error messages and loads every catalog through the UI loader', () => {
    for (const key of Object.values(ERROR_KEY_BY_CODE)) {
      expect(bundles.id[key], `id error key ${key}`).toBeTypeOf('string');
      expect(bundles.en[key], `en error key ${key}`).toBeTypeOf('string');
      expect(bundles.id[key]).not.toBe(bundles.en[key]);
    }
    expect(parseGlossary(raw.glossary)).toEqual(glossary);
    expect(parseMissions(raw.missions)?.map((mission) => mission.id)).toEqual(
      missions.map((mission) => mission.id),
    );
    expect(parseBadges(raw.missions)).toEqual(badges);
    const loadedCards = parseLearningCards(raw.learningMoments);
    expect(loadedCards?.map((card) => card.id)).toEqual(cards.map((card) => card.id));
    expect(loadedCards?.[0]?.links?.length).toBeGreaterThan(0);
    expect(loadedCards?.find((card) => card.id === 'lm.deploy')?.behind?.operationKey).toBe(
      'action.operation.deployContract',
    );
  });

  it('covers all workshop template keys from templates.json', () => {
    const manifest = manifestRequirements();
    expect(manifest.workshopKeys.length).toBeGreaterThan(20);
    expect(manifest.cardIds).toEqual(expect.arrayContaining(['lm.deploy', 'lm.invoke']));
    for (const key of manifest.workshopKeys) {
      expect(bundles.id[key], `missing id workshop key ${key}`).toBeTypeOf('string');
      expect(bundles.en[key], `missing en workshop key ${key}`).toBeTypeOf('string');
    }
    for (const cardId of manifest.cardIds) {
      expect(cardById.has(cardId), `missing template card ${cardId}`).toBe(true);
    }
    expect(bundles.id['workshop.template.counter.name']).toBe('Penghitung');
    expect(bundles.en['workshop.template.counter.name']).toBe('Counter');
  });
});

describe('missions and badges content', () => {
  it('defines exactly chapters 0 through 5 with the expected ids, order and badges', () => {
    expect(missions.map((mission) => mission.chapter)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(missions.map((mission) => mission.id)).toEqual([
      'bab-0-langkah-pertama',
      'bab-1-lahir-di-testnet',
      'bab-2-kirim-kabar',
      'bab-3-lihat-buku-besar',
      'bab-4-bengkel-kontrak',
      'bab-5-panggil-kontrak',
    ]);
    expect(missions.map((mission) => mission.reward)).toEqual([
      'badge.explorer',
      'badge.resident',
      'badge.courier',
      'badge.witness',
      'badge.builder',
      'badge.engineer',
    ]);
    expect(badges.map((badge) => badge.id)).toEqual([
      'badge.explorer',
      'badge.resident',
      'badge.courier',
      'badge.witness',
      'badge.builder',
      'badge.engineer',
    ]);
  });

  it('uses PRD chapter names in Indonesian and clear English names', () => {
    const expected: readonly (readonly [number, string, string])[] = [
      [0, 'Langkah Pertama', 'First Steps'],
      [1, 'Lahir di Testnet', 'Born on Testnet'],
      [2, 'Kirim Kabar', 'Send a Message'],
      [3, 'Lihat Buku Besar', 'See the Ledger'],
      [4, 'Bengkel Kontrak', 'Contract Workshop'],
      [5, 'Panggil Kontrak', 'Call a Contract'],
    ];
    for (const [chapter, idTitle, enTitle] of expected) {
      const mission = missions.find((candidate) => candidate.chapter === chapter);
      expect(mission).toBeDefined();
      if (mission === undefined) continue;
      expect(idMessage(mission.titleKey)).toBe(idTitle);
      expect(enMessage(mission.titleKey)).toBe(enTitle);
    }
    const expectedBadges: Readonly<Record<string, readonly [string, string]>> = {
      'badge.explorer': ['Lencana Penjelajah', 'Explorer Badge'],
      'badge.resident': ['Lencana Warga', 'Resident Badge'],
      'badge.courier': ['Lencana Kurir', 'Courier Badge'],
      'badge.witness': ['Lencana Saksi', 'Witness Badge'],
      'badge.builder': ['Lencana Pembangun', 'Builder Badge'],
      'badge.engineer': ['Lencana Insinyur', 'Engineer Badge'],
    };
    for (const badge of badges) {
      const expectedNames = expectedBadges[badge.id];
      expect(expectedNames, badge.id).toBeDefined();
      if (expectedNames === undefined) continue;
      expect(idMessage(badge.nameKey)).toBe(expectedNames[0]);
      expect(enMessage(badge.nameKey)).toBe(expectedNames[1]);
    }
  });

  it('chains requires sequentially and points every mission at a valid card and badge', () => {
    for (const [index, mission] of missions.entries()) {
      const previous = missions[index - 1];
      expect(mission.requires).toEqual(previous === undefined ? [] : [previous.id]);
      expect(cardById.has(mission.learningMoment), `${mission.id} learningMoment`).toBe(true);
      expect(badges.some((badge) => badge.id === mission.reward), `${mission.id} reward`).toBe(true);
      expect(idMessage(mission.titleKey).length).toBeGreaterThan(0);
      expect(enMessage(mission.titleKey).length).toBeGreaterThan(0);
      expect(idMessage(mission.descriptionKey).length).toBeGreaterThan(0);
      expect(enMessage(mission.descriptionKey).length).toBeGreaterThan(0);
    }
  });

  it('uses valid event triggers for every chapter', () => {
    const triggerOf = (id: string): MissionSpec['trigger'] => {
      const mission = missions.find((candidate) => candidate.id === id);
      if (mission === undefined) throw new Error(`Missing mission ${id}`);
      return mission.trigger;
    };
    expect(triggerOf('bab-0-langkah-pertama')).toEqual({ event: 'markers', count: 3 });
    expect(triggerOf('bab-1-lahir-di-testnet')).toEqual({
      event: 'tx',
      kind: 'fund',
      state: 'success',
    });
    expect(triggerOf('bab-2-kirim-kabar')).toEqual({
      event: 'tx',
      kind: 'payment',
      state: 'success',
    });
    expect(triggerOf('bab-3-lihat-buku-besar')).toEqual({
      event: 'tx-detail-opened',
      kind: 'payment',
    });
    expect(triggerOf('bab-4-bengkel-kontrak')).toEqual({
      event: 'tx',
      kind: 'deploy',
      state: 'success',
    });
    expect(triggerOf('bab-5-panggil-kontrak')).toEqual({
      event: 'tx',
      kind: 'invoke',
      state: 'success',
    });
  });
});

describe('learning moments content', () => {
  it('keeps every card within word, term and link limits in both locales', () => {
    for (const card of cards) {
      for (const [locale, message] of [
        ['id', idMessage],
        ['en', enMessage],
      ] as const) {
        const title = message(card.titleKey);
        const body = message(card.bodyKey);
        expect(title.length, `${card.id} ${locale} title`).toBeGreaterThan(0);
        expect(body.length, `${card.id} ${locale} body`).toBeGreaterThan(0);
        const words = countWords(body);
        expect(words, `${card.id} ${locale} body word count`).toBeLessThanOrEqual(40);
        expect(words, `${card.id} ${locale} body word count`).toBeGreaterThan(5);
      }
      const termIds = card.termIds ?? [];
      expect(termIds.length, `${card.id} term count`).toBeGreaterThanOrEqual(1);
      expect(termIds.length, `${card.id} term count`).toBeLessThanOrEqual(3);
      for (const termId of termIds) {
        expect(glossaryIds.has(termId), `${card.id} term ${termId}`).toBe(true);
      }
      const links = card.links ?? [];
      expect(links.length, `${card.id} link count`).toBeGreaterThanOrEqual(1);
      expect(links.length, `${card.id} link count`).toBeLessThanOrEqual(2);
      for (const link of links) {
        expect(idMessage(link.labelKey).length, `${card.id} link label`).toBeGreaterThan(0);
        expect(enMessage(link.labelKey).length, `${card.id} link label`).toBeGreaterThan(0);
        if ('url' in link) expect(link.url).toMatch(/^https:\/\//u);
      }
    }
  });

  it('documents behind-the-scenes operations without hardcoded fake runtime values', () => {
    for (const card of cards) {
      expect(card.behind, `${card.id} behind`).toBeDefined();
      const behind = card.behind;
      if (behind === undefined) continue;
      expect(behind.operationKey, `${card.id} operation key`).toMatch(/^action\.operation\./u);
      expect(idMessage(behind.operationKey).length).toBeGreaterThan(0);
      expect(enMessage(behind.operationKey).length).toBeGreaterThan(0);
      expect(behind.feeStroops, `${card.id} static fee`).toBeUndefined();
      expect(behind.sequence, `${card.id} static sequence`).toBeUndefined();
      expect(behind.hash, `${card.id} static hash`).toBeUndefined();
    }
  });

  it('includes deploy and invoke cards and references valid glossary terms', () => {
    expect(cardById.has('lm.deploy')).toBe(true);
    expect(cardById.has('lm.invoke')).toBe(true);
    const linkedTerms = new Set<string>();
    for (const card of cards) {
      const termIds = card.termIds ?? [];
      expect(new Set(termIds).size, `${card.id} unique terms`).toBe(termIds.length);
      for (const termId of termIds) linkedTerms.add(termId);
    }
    for (const term of glossary) {
      expect(linkedTerms.has(term.id), `term ${term.id} linked from a card`).toBe(true);
    }
    for (const card of cards) {
      const links = card.links ?? [];
      const targets = links.map((link) => ('screen' in link ? `screen:${link.screen}` : `url:${link.url}`));
      expect(new Set(targets).size, `${card.id} unique link targets`).toBe(targets.length);
    }
  });
});

describe('glossary content', () => {
  it('has about 25 unique terms with one-sentence definitions in both locales', () => {
    expect(glossary.length).toBe(25);
    expect(new Set(glossary.map((term) => term.id)).size).toBe(glossary.length);
    expect(new Set(glossary.map((term) => term.termKey)).size).toBe(glossary.length);
    expect(new Set(glossary.map((term) => term.definitionKey)).size).toBe(glossary.length);
    for (const term of glossary) {
      expect(term.id).toMatch(/^[a-z][a-z0-9-]*$/u);
      expect(idMessage(term.termKey).length, `${term.id} id term`).toBeGreaterThan(0);
      expect(enMessage(term.termKey).length, `${term.id} en term`).toBeGreaterThan(0);
      for (const [locale, message] of [
        ['id', idMessage],
        ['en', enMessage],
      ] as const) {
        const definition = message(term.definitionKey);
        expect(countSentences(definition), `${term.id} ${locale} definition sentences`).toBe(1);
        expect(extractPlaceholders(definition), `${term.id} ${locale} definition placeholders`).toEqual([]);
      }
    }
  });

  it('covers the required core vocabulary from the PRD', () => {
    const requiredTerms = [
      'account',
      'keypair',
      'testnet',
      'mainnet',
      'ledger',
      'transaction',
      'operation',
      'fee',
      'stroop',
      'sequence',
      'contract',
      'wasm',
      'deploy',
      'invoke',
      'state',
      'ttl',
    ];
    for (const id of requiredTerms) {
      expect(glossaryIds.has(id), `glossary term ${id}`).toBe(true);
    }
  });
});

describe('error messages content', () => {
  it('provides cause and next step for every mapped error key in both locales', () => {
    const errorKeys = new Set([...Object.values(ERROR_KEY_BY_CODE), ...WORKSHOP_ERROR_KEYS]);
    expect(errorKeys.size).toBe(
      Object.keys(ERROR_KEY_BY_CODE).length + WORKSHOP_ERROR_KEYS.length,
    );
    for (const key of errorKeys) {
      for (const [locale, map] of [
        ['id', result.normalized.errors.id],
        ['en', result.normalized.errors.en],
      ] as const) {
        const message = map[key];
        expect(message, `${locale} error ${key}`).toBeTypeOf('string');
        if (message === undefined) continue;
        expect(message.trim().length, `${locale} error ${key}`).toBeGreaterThan(20);
        expect(countSentences(message), `${locale} error ${key} sentences`).toBeGreaterThanOrEqual(2);
        expect(extractPlaceholders(message), `${locale} error ${key} placeholders`).toEqual([]);
        expect(message, `${locale} error ${key} line break`).not.toMatch(/[\r\n]/);
      }
    }
    for (const key of Object.keys(result.normalized.errors.id)) {
      expect(key).toMatch(/^errors\.[a-z0-9-]+\.[a-z0-9.-]+$/u);
      expect(errorKeys.has(key), `unexpected error key ${key}`).toBe(true);
    }
  });
});

describe('content files on disk', () => {
  it('keeps JSON siblings aligned with the schema and lint files', () => {
    const dir = resolve(webRoot(), 'public/content');
    for (const file of [
      'id.json',
      'en.json',
      'errors.json',
      'glossary.json',
      'missions.json',
      'learning-moments.json',
    ]) {
      const parsed: unknown = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
      expect(parsed, file).toBeTypeOf('object');
    }
    expect(asArray(asRecord(raw.glossary)['terms']).length).toBe(glossary.length);
    expect(asArray(asRecord(raw.missions)['missions']).length).toBe(missions.length);
    expect(asArray(asRecord(raw.missions)['badges']).length).toBe(badges.length);
    const cardsRaw = asArray(asRecord(raw.learningMoments)['cards']).map(asRecord);
    for (const entry of cardsRaw) {
      expect(entry['id']).toMatch(/^lm\.[a-z0-9-]+$/u);
    }
    const cardSpecs: readonly LearningCardSpec[] = cards;
    expect(new Set(cardSpecs.map((card) => card.id)).size).toBe(cardSpecs.length);
  });
});
