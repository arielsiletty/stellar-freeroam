import { describe, expect, it, vi } from 'vitest';
import {
  flattenContent,
  loadUiContent,
  parseBadges,
  parseContentBundles,
  parseCredits,
  parseGlossary,
  parseLearningCards,
  parseMissions,
  type JsonFetcher,
} from '@ui/contentLoader';

describe('UI content loader', () => {
  it('flattens nested dictionaries and keeps dotted keys', () => {
    expect(
      flattenContent({
        app: { name: 'Stellar Freeroam', nested: { tagline: 'Kota Testnet' } },
        'hud.balanceValue': '{amount} XLM',
        list: ['ignored'],
        number: 4,
      }),
    ).toEqual({
      'app.name': 'Stellar Freeroam',
      'app.nested.tagline': 'Kota Testnet',
      'hud.balanceValue': '{amount} XLM',
    });
  });

  it('parses both flat and nested locale bundles and merges errors per locale or flat fallback', () => {
    const bundles = parseContentBundles(
      { app: { name: 'Nama' }, title: { start: 'Mulai' } },
      { 'app.name': 'Name', 'title.start': 'Start', extra: 'EN only' },
      {
        errors: {
          id: { 'errors.tx.failed': 'Gagal' },
          en: { 'errors.tx.failed': 'Failed' },
        },
      },
    );
    expect(bundles.id['app.name']).toBe('Nama');
    expect(bundles.en['title.start']).toBe('Start');
    expect(bundles.id['errors.tx.failed']).toBe('Gagal');
    expect(bundles.en['errors.tx.failed']).toBe('Failed');
    expect(bundles.id['extra']).toBeUndefined();

    const flat = parseContentBundles({}, {}, { 'network.unreachable': 'Offline' });
    expect(flat.id['network.unreachable']).toBe('Offline');
    expect(flat.en['network.unreachable']).toBe('Offline');

    expect(parseContentBundles({ a: '1' }, { a: 'one' })).toEqual({
      id: { a: '1' },
      en: { a: 'one' },
    });
  });

  it('parses glossary arrays or { terms } and drops malformed entries', () => {
    const terms = [
      { id: 'account', termKey: 'glossary.term.account', definitionKey: 'glossary.def.account' },
      { id: 'broken' },
      { termKey: 'x', definitionKey: 'y' },
    ];
    expect(parseGlossary(terms)).toEqual([
      { id: 'account', termKey: 'glossary.term.account', definitionKey: 'glossary.def.account' },
    ]);
    expect(parseGlossary({ terms: [terms[0]] })).toHaveLength(1);
    expect(parseGlossary({ nope: [] })).toBeUndefined();
    expect(parseGlossary('bad')).toBeUndefined();
  });

  it('parses missions and badges from either array or object shape', () => {
    const raw = {
      missions: [
        {
          id: 'm1',
          chapter: 0,
          titleKey: 'mission.m1.title',
          descriptionKey: 'mission.m1.desc',
          requires: ['none', 3],
          learningMoment: 'first',
          reward: 'badge-1',
        },
        { id: 'bad', chapter: '0', titleKey: 'x' },
      ],
      badges: [{ id: 'b1', nameKey: 'badge.one' }, { id: 'b2' }],
    };
    expect(parseMissions(raw)).toEqual([
      {
        id: 'm1',
        chapter: 0,
        titleKey: 'mission.m1.title',
        descriptionKey: 'mission.m1.desc',
        requires: ['none'],
        learningMoment: 'first',
        reward: 'badge-1',
      },
    ]);
    expect(parseMissions([{ id: 'm2', chapter: 1, titleKey: 'mission.m2.title', requires: [] }])).toEqual([
      { id: 'm2', chapter: 1, titleKey: 'mission.m2.title', requires: [], learningMoment: '', reward: '' },
    ]);
    expect(parseMissions({ wrong: true })).toBeUndefined();
    expect(parseBadges(raw)).toEqual([{ id: 'b1', nameKey: 'badge.one' }]);
    expect(parseBadges([{ id: 'b1', nameKey: 'badge.one' }])).toHaveLength(1);
    expect(parseBadges({})).toBeUndefined();
  });

  it('parses learning cards with aliases, behind data and links', () => {
    const card = {
      id: 'tx',
      titleKey: 'lm.tx.title',
      bodyKey: 'lm.tx.body',
      behind: {
        operationKey: 'action.operation.payment',
        feeStroops: '100',
        sequence: '42',
        hash: 'abc',
      },
      links: [
        { labelKey: 'lm.link.map', screen: 'map' },
        { labelKey: 'lm.link.docs', url: 'https://developers.stellar.org' },
        { labelKey: 'lm.link.bad', screen: 'not-a-screen' },
        { labelKey: 'lm.link.none' },
      ],
      termIds: ['account', 1, 'fee'],
    };
    const parsed = parseLearningCards({ cards: [card, { id: 'incomplete' }] });
    expect(parsed).toEqual([
      {
        id: 'tx',
        titleKey: 'lm.tx.title',
        bodyKey: 'lm.tx.body',
        behind: {
          operationKey: 'action.operation.payment',
          feeStroops: '100',
          sequence: '42',
          hash: 'abc',
        },
        links: [
          { labelKey: 'lm.link.map', screen: 'map' },
          { labelKey: 'lm.link.docs', url: 'https://developers.stellar.org' },
        ],
        termIds: ['account', 'fee'],
      },
    ]);
    expect(parseLearningCards({ moments: [card] })).toHaveLength(1);
    expect(parseLearningCards({ learningMoments: [card] })).toHaveLength(1);
    expect(parseLearningCards([card])).toHaveLength(1);
    expect(parseLearningCards({})).toBeUndefined();
    expect(parseLearningCards([{ id: 'no-behind', titleKey: 't', bodyKey: 'b', behind: { bad: true } }])).toEqual([
      { id: 'no-behind', titleKey: 't', bodyKey: 'b' },
    ]);
  });

  it('parses credits arrays or { credits } and tolerates missing fields', () => {
    const raw = {
      credits: [
        { name: 'Kit', creator: 'Studio', license: 'CC0', url: 'https://example.org' },
        { name: 'Track', creator: 3 },
        { creator: 'No name' },
      ],
    };
    expect(parseCredits(raw)).toEqual([
      { name: 'Kit', creator: 'Studio', license: 'CC0', url: 'https://example.org' },
      { name: 'Track' },
    ]);
    expect(parseCredits([{ name: 'A' }])).toEqual([{ name: 'A' }]);
    expect(parseCredits({})).toBeUndefined();
  });

  it('fetches every content document relative to baseUrl and assembles bundles/catalogs', async () => {
    const calls: string[] = [];
    const docs: Record<string, unknown> = {
      '/content/id.json': { app: { name: 'Nama' }, 'hud.balanceValue': '{amount} XLM' },
      '/content/en.json': { app: { name: 'Name' } },
      '/content/errors.json': { errors: { id: { 'errors.tx.failed': 'Gagal' }, en: { 'errors.tx.failed': 'Failed' } } },
      '/content/glossary.json': { terms: [{ id: 'fee', termKey: 't.fee', definitionKey: 'd.fee' }] },
      '/content/missions.json': {
        missions: [{ id: 'm1', chapter: 0, titleKey: 'm1.t', requires: [], learningMoment: '', reward: '' }],
        badges: [{ id: 'b1', nameKey: 'b1.n' }],
      },
      '/content/learning-moments.json': { cards: [{ id: 'tx', titleKey: 'tx.t', bodyKey: 'tx.b' }] },
      '/content/credits.json': [{ name: 'Sound', license: 'CC0' }],
    };
    const fetcher: JsonFetcher = async (input) => {
      calls.push(input);
      return { ok: true, json: async () => docs[input] };
    };
    const loaded = await loadUiContent('/content/', fetcher);
    expect(calls.sort()).toEqual(Object.keys(docs).sort());
    expect(loaded.bundles.id['errors.tx.failed']).toBe('Gagal');
    expect(loaded.bundles.en['errors.tx.failed']).toBe('Failed');
    expect(loaded.catalogs.glossary).toHaveLength(1);
    expect(loaded.catalogs.missions).toHaveLength(1);
    expect(loaded.catalogs.badges).toHaveLength(1);
    expect(loaded.catalogs.learningCards).toHaveLength(1);
    expect(loaded.catalogs.credits).toHaveLength(1);
  });

  it('reports staged progress, partial text and cached detection through load options', async () => {
    const progress: { loaded: number; total: number; cached: boolean }[] = [];
    const texts: string[][] = [];
    const docs: Record<string, unknown> = {
      '/content/id.json': { 'app.name': 'Nama' },
      '/content/en.json': { 'app.name': 'Name' },
      '/content/errors.json': { errors: { en: { 'errors.tx.failed': 'Failed' } } },
      '/content/glossary.json': { terms: [] },
      '/content/missions.json': { missions: [] },
      '/content/learning-moments.json': { cards: [] },
      '/content/credits.json': { credits: [] },
    };
    const loaded = await loadUiContent(
      '/content',
      async (input) => ({ ok: true, json: async () => docs[input] }),
      {
        onProgress: (value) => progress.push({ ...value }),
        onTexts: (bundles) => texts.push(Object.keys(bundles.en)),
        cacheProbe: (urls) => urls.length === 7,
      },
    );
    expect(loaded.bundles.en['app.name']).toBe('Name');
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain('app.name');
    expect(texts[0]).toContain('errors.tx.failed');
    expect(progress[0]?.total).toBe(7);
    expect(progress[progress.length - 1]?.loaded).toBe(7);
    expect(progress[progress.length - 1]?.cached).toBe(true);
    expect(progress.every((entry, index) => index === 0 || entry.loaded >= (progress[index - 1]?.loaded ?? 0))).toBe(true);
  });

  it('treats missing, failed and malformed documents as empty catalogs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = await loadUiContent('/content', async (input) => {
      if (input.endsWith('id.json')) return { ok: true, json: async () => ({ 'app.name': 'Nama' }) };
      if (input.endsWith('glossary.json')) throw new Error('network down');
      if (input.endsWith('missions.json')) return { ok: true, json: async () => ({ missions: 'not-array' }) };
      return { ok: false, json: async () => ({}) };
    });
    expect(loaded.bundles.id).toEqual({ 'app.name': 'Nama' });
    expect(loaded.bundles.en).toEqual({});
    expect(loaded.catalogs).toEqual({});
    warn.mockRestore();
  });
});
