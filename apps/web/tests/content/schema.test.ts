import { describe, expect, it } from 'vitest';
import {
  validateContentSet,
  type ContentSetInput,
  type ContentValidationIssue,
  type ContentValidationResult,
} from '@content/schema';
import {
  asArray,
  asRecord,
  cloneContent,
  validationOptions,
  type RawContent,
} from './helpers';

const options = validationOptions();

function validate(input: RawContent): ContentValidationResult {
  return validateContentSet(input, options);
}

function expectIssue(result: ContentValidationResult, messagePart: string, key?: string): void {
  const found = result.issues.some(
    (issue: ContentValidationIssue) =>
      issue.message.includes(messagePart) && (key === undefined || issue.key === key),
  );
  expect(
    found,
    `Expected issue containing "${messagePart}"${key === undefined ? '' : ` [${key}]`}; got:\n${result.issues
      .map((issue) => `${issue.file} [${issue.key ?? ''}] ${issue.message}`)
      .join('\n')}`,
  ).toBe(true);
}

function glossaryTerms(input: RawContent): Record<string, unknown>[] {
  return asArray(asRecord(input.glossary)['terms']).map(asRecord);
}

function cardList(input: RawContent): Record<string, unknown>[] {
  return asArray(asRecord(input.learningMoments)['cards']).map(asRecord);
}

function findCard(input: RawContent, id: string): Record<string, unknown> {
  const card = cardList(input).find((entry) => entry['id'] === id);
  if (card === undefined) throw new Error(`Missing card ${id}`);
  return card;
}

function missionList(input: RawContent): Record<string, unknown>[] {
  return asArray(asRecord(input.missions)['missions']).map(asRecord);
}

function findMission(input: RawContent, id: string): Record<string, unknown> {
  const mission = missionList(input).find((entry) => entry['id'] === id);
  if (mission === undefined) throw new Error(`Missing mission ${id}`);
  return mission;
}

function errorGroups(input: RawContent, locale: 'id' | 'en'): Record<string, unknown> {
  const root = asRecord(input.errors)['errors'];
  if (root === undefined) throw new Error('Missing errors root');
  const localeRoot = asRecord(asRecord(root)[locale]);
  return asRecord(localeRoot['errors']);
}

describe('locale validation', () => {
  it('rejects a message present only in id', () => {
    const input = cloneContent();
    delete input.en['hud.balanceValue'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing in en', 'hud.balanceValue');
  });

  it('rejects empty and whitespace-only messages', () => {
    const input = cloneContent();
    input.id['app.tagline'] = '   ';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'message must not be empty', 'app.tagline');
  });

  it('rejects messages with surrounding whitespace', () => {
    const input = cloneContent();
    input.en['app.tagline'] = ' A city on testnet ';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'leading or trailing whitespace', 'app.tagline');
  });

  it('rejects placeholder mismatches between locales', () => {
    const input = cloneContent();
    input.en['hud.balanceValue'] = 'XLM';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'placeholder mismatch', 'hud.balanceValue');
  });

  it('rejects unknown placeholder names', () => {
    const input = cloneContent();
    input.id['glossary.results'] = '{count} istilah {ammount}';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'unknown placeholder "{ammount}"', 'glossary.results');
  });

  it('rejects missing workshop keys required by the template manifest', () => {
    const input = cloneContent();
    delete input.id['workshop.template.counter.name'];
    delete input.en['workshop.template.counter.name'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing required UI/content key', 'workshop.template.counter.name');
  });
});

describe('glossary validation', () => {
  it('rejects duplicate term ids', () => {
    const input = cloneContent();
    const terms = glossaryTerms(input);
    const first = terms[0];
    const second = terms[1];
    if (first === undefined || second === undefined) throw new Error('Expected terms');
    second['id'] = first['id'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'duplicate term id', 'account');
  });

  it('rejects missing term message keys', () => {
    const input = cloneContent();
    const first = glossaryTerms(input)[0];
    if (first === undefined) throw new Error('Expected term');
    first['definitionKey'] = 'glossary.def.missing';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing message key "glossary.def.missing"', 'glossary.def.missing');
  });

  it('rejects definitions that are not exactly one sentence', () => {
    const input = cloneContent();
    input.id['glossary.def.account'] = 'Akun menyimpan saldo. Akun punya alamat.';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'id definition must be one sentence', 'glossary.def.account');
  });

  it('rejects unexpected glossary fields', () => {
    const input = cloneContent();
    const first = glossaryTerms(input)[0];
    if (first === undefined) throw new Error('Expected term');
    first['extra'] = 'nope';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'unexpected field "extra"');
  });
});

describe('learning card validation', () => {
  it('rejects a body above 40 words', () => {
    const input = cloneContent();
    input.id['moment.lm.payment.body'] = Array.from({ length: 41 }, (_, index) => `kata${index}`).join(' ');
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'id body has 41 words (max 40)', 'moment.lm.payment.body');
  });

  it('rejects more than three glossary terms on a card', () => {
    const input = cloneContent();
    findCard(input, 'lm.first-steps')['termIds'] = ['testnet', 'wallet', 'account', 'address'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'at most 3 terms are allowed, found 4', 'lm.first-steps');
  });

  it('rejects unknown glossary terms on a card', () => {
    const input = cloneContent();
    findCard(input, 'lm.first-steps')['termIds'] = ['not-a-term'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'unknown glossary term "not-a-term"', 'lm.first-steps');
  });

  it('rejects more than two links on a card', () => {
    const input = cloneContent();
    findCard(input, 'lm.first-steps')['links'] = [
      { labelKey: 'moment.lm.first-steps.link.map', screen: 'map' },
      { labelKey: 'moment.lm.first-steps.link.map', screen: 'history' },
      { labelKey: 'moment.lm.first-steps.link.map', screen: 'glossary' },
    ];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'at most 2 links are allowed, found 3', 'lm.first-steps');
  });

  it('rejects unknown in-game screens and non-https urls', () => {
    const input = cloneContent();
    findCard(input, 'lm.first-steps')['links'] = [
      { labelKey: 'moment.lm.first-steps.link.map', screen: 'moon' },
    ];
    const screenResult = validate(input);
    expect(screenResult.ok).toBe(false);
    expectIssue(screenResult, 'screen: unknown in-game screen');

    const urlInput = cloneContent();
    findCard(urlInput, 'lm.first-steps')['links'] = [
      { labelKey: 'moment.lm.first-steps.link.map', url: 'http://example.com' },
    ];
    const urlResult = validate(urlInput);
    expect(urlResult.ok).toBe(false);
    expectIssue(urlResult, 'url: expected an https URL');
  });

  it('rejects duplicate card ids and missing required template cards', () => {
    const duplicate = cloneContent();
    const cards = cardList(duplicate);
    const second = cards[1];
    if (second === undefined) throw new Error('Expected cards');
    second['id'] = 'lm.first-steps';
    const duplicateResult = validate(duplicate);
    expect(duplicateResult.ok).toBe(false);
    expectIssue(duplicateResult, 'duplicate learning card id', 'lm.first-steps');

    const missing = cloneContent();
    asRecord(missing.learningMoments)['cards'] = cardList(missing).filter(
      (card) => card['id'] !== 'lm.invoke',
    );
    const missingResult = validate(missing);
    expect(missingResult.ok).toBe(false);
    expectIssue(missingResult, 'missing required learning card "lm.invoke"', 'lm.invoke');
  });

  it('rejects invalid behind-the-scenes operation keys', () => {
    const input = cloneContent();
    const card = findCard(input, 'lm.deploy');
    const behind = asRecord(card['behind']);
    behind['operationKey'] = 'action.operation.ghost';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing message key "action.operation.ghost"', 'action.operation.ghost');
  });
});

describe('mission validation', () => {
  it('rejects missing chapters', () => {
    const input = cloneContent();
    asRecord(input.missions)['missions'] = missionList(input).filter(
      (mission) => mission['chapter'] !== 5,
    );
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing mission for chapter 5');
  });

  it('rejects duplicate chapters', () => {
    const input = cloneContent();
    findMission(input, 'bab-1-lahir-di-testnet')['chapter'] = 0;
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'chapter 0 already has mission "bab-0-langkah-pertama"', 'bab-1-lahir-di-testnet');
  });

  it('rejects unknown, self and cyclic requires chains', () => {
    const unknown = cloneContent();
    findMission(unknown, 'bab-1-lahir-di-testnet')['requires'] = ['bab-9-missing'];
    const unknownResult = validate(unknown);
    expect(unknownResult.ok).toBe(false);
    expectIssue(unknownResult, 'unknown mission "bab-9-missing"', 'bab-1-lahir-di-testnet');

    const self = cloneContent();
    findMission(self, 'bab-0-langkah-pertama')['requires'] = ['bab-0-langkah-pertama'];
    const selfResult = validate(self);
    expect(selfResult.ok).toBe(false);
    expectIssue(selfResult, 'mission cannot require itself', 'bab-0-langkah-pertama');

    const cycle = cloneContent();
    findMission(cycle, 'bab-0-langkah-pertama')['requires'] = ['bab-1-lahir-di-testnet'];
    const cycleResult = validate(cycle);
    expect(cycleResult.ok).toBe(false);
    expectIssue(cycleResult, 'dependency cycle detected', 'bab-0-langkah-pertama');
  });

  it('rejects invalid trigger shapes', () => {
    const badKind = cloneContent();
    findMission(badKind, 'bab-2-kirim-kabar')['trigger'] = {
      event: 'tx',
      kind: 'teleport',
      state: 'success',
    };
    expectIssue(validate(badKind), 'kind: expected one of fund, payment, deploy, invoke', 'bab-2-kirim-kabar');

    const badState = cloneContent();
    findMission(badState, 'bab-2-kirim-kabar')['trigger'] = {
      event: 'tx',
      kind: 'payment',
      state: 'exploded',
    };
    expectIssue(validate(badState), 'state: expected one of', 'bab-2-kirim-kabar');

    const badEvent = cloneContent();
    findMission(badEvent, 'bab-2-kirim-kabar')['trigger'] = { event: 'teleport' };
    expectIssue(validate(badEvent), 'event: expected one of', 'bab-2-kirim-kabar');

    const badMarkers = cloneContent();
    findMission(badMarkers, 'bab-0-langkah-pertama')['trigger'] = { event: 'markers', count: 0 };
    expectIssue(validate(badMarkers), 'count: expected a positive integer', 'bab-0-langkah-pertama');

    const extraField = cloneContent();
    findMission(extraField, 'bab-1-lahir-di-testnet')['trigger'] = {
      event: 'wallet',
      funded: true,
      extra: true,
    };
    expectIssue(validate(extraField), 'unexpected field "extra"');
  });

  it('rejects unknown learning moments, unknown badges and duplicate mission ids', () => {
    const badCard = cloneContent();
    findMission(badCard, 'bab-2-kirim-kabar')['learningMoment'] = 'lm.missing';
    expectIssue(validate(badCard), 'unknown learning card "lm.missing"', 'bab-2-kirim-kabar');

    const badBadge = cloneContent();
    findMission(badBadge, 'bab-0-langkah-pertama')['reward'] = 'badge.ghost';
    expectIssue(validate(badBadge), 'unknown badge "badge.ghost"', 'bab-0-langkah-pertama');

    const duplicate = cloneContent();
    findMission(duplicate, 'bab-1-lahir-di-testnet')['id'] = 'bab-0-langkah-pertama';
    expectIssue(validate(duplicate), 'duplicate mission id', 'bab-0-langkah-pertama');
  });

  it('rejects badges not awarded by any mission', () => {
    const input = cloneContent();
    const badges = asArray(asRecord(input.missions)['badges']).map(asRecord);
    badges.push({ id: 'badge.spare', nameKey: 'badge.explorer.name' });
    asRecord(input.missions)['badges'] = badges;
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'badge "badge.spare" is not awarded by any mission', 'badge.spare');
  });
});

describe('error validation', () => {
  it('rejects a missing required error key in one locale', () => {
    const input = cloneContent();
    const groups = errorGroups(input, 'en');
    delete asRecord(groups['tx'])['failed'];
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'missing in en', 'errors.tx.failed');
    expectIssue(result, 'missing required error key in en', 'errors.tx.failed');
  });

  it('rejects error messages without both cause and next step', () => {
    const input = cloneContent();
    const groups = errorGroups(input, 'id');
    asRecord(groups['tx'])['failed'] = 'Transaksi gagal.';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'id message must state the cause and a next step', 'errors.tx.failed');
  });

  it('rejects malformed error key namespaces', () => {
    const input = cloneContent();
    const groups = errorGroups(input, 'id');
    groups['bad'] = 'Ini sebabnya. Ini langkahnya.';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'error keys must use the "errors.<group>.<name>" namespace', 'errors.bad');
  });

  it('rejects error keys duplicated inside locale files', () => {
    const input = cloneContent();
    input.id['errors.tx.failed'] = 'Duplikat.';
    input.en['errors.tx.failed'] = 'Duplicate.';
    const result = validate(input);
    expect(result.ok).toBe(false);
    expectIssue(result, 'error key also exists in id.json', 'errors.tx.failed');
    expectIssue(result, 'error key also exists in en.json', 'errors.tx.failed');
  });
});

describe('validator robustness', () => {
  it('is total for malformed input and reports issues instead of throwing', () => {
    const malformed: ContentSetInput = {
      id: null,
      en: 42,
      errors: 'nope',
      glossary: [],
      missions: {},
      learningMoments: null,
    };
    const result = validateContentSet(malformed, {});
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.normalized.messages.id).toEqual({});
    expect(result.normalized.missions).toEqual([]);
  });
});
