import { describe, expect, it } from 'vitest';
import { buildSourcePreview, sourceHighlightTerms } from '@workshop/source';
import {
  contractTemplateId,
  defaultFunctionName,
  defaultInvokeFields,
  findFunction,
  formatSorobanValue,
  liveValueArgs,
  liveValueFunction,
} from '@workshop/templates';
import { parseTemplateManifest } from '@workshop/manifest';
import { readContractsFile } from './helpers';

describe('source preview highlighting', () => {
  const source = [
    '// owner sets the owner in a comment only',
    'pub fn __constructor(env: Env, owner: Address, initial_value: i128) {',
    '    let initial_value = initial_value;',
    '    set_message("Hello, testnet!");',
    '}',
  ].join('\n');

  it('highlights identifiers on word boundaries and skips comments', () => {
    const preview = buildSourcePreview(source, ['owner', 'initial_value']);
    expect(preview.lines.map((line) => line.number)).toEqual([1, 2, 3, 4, 5]);
    const commentLine = preview.lines[0];
    expect(commentLine?.segments).toEqual([
      { text: '// owner sets the owner in a comment only', highlighted: false },
    ]);
    const highlightedLine2 = preview.lines[1]?.segments.filter((segment) => segment.highlighted);
    expect(highlightedLine2).toEqual([
      { text: 'owner', highlighted: true },
      { text: 'initial_value', highlighted: true },
    ]);
    const highlightedLine3 = preview.lines[2]?.segments.filter((segment) => segment.highlighted);
    expect(highlightedLine3).toEqual([
      { text: 'initial_value', highlighted: true },
      { text: 'initial_value', highlighted: true },
    ]);
    expect(preview.highlightCount).toBeGreaterThan(0);
  });

  it('highlights quoted string defaults only when they match', () => {
    const preview = buildSourcePreview(source, ['Hello, testnet!', 'missing']);
    const line4 = preview.lines[3]?.segments.find((segment) => segment.highlighted);
    expect(line4).toEqual({ text: '"Hello, testnet!"', highlighted: true });
  });

  it('collects unique highlight terms from field names and string defaults', () => {
    const terms = sourceHighlightTerms(['message', 'owner'], ['Hello, testnet!', true, '']);
    expect(terms).toEqual(['message', 'owner', 'Hello, testnet!']);
  });

  it('matches the shipped template sources with parameter highlights', () => {
    const manifest = parseTemplateManifest(JSON.parse(readContractsFile('templates.json')));
    for (const template of manifest.templates) {
      const raw = readContractsFile(template.sourceFile);
      const terms = sourceHighlightTerms(
        template.schema.fields.map((field) => field.name),
        template.schema.fields
          .map((field) => field.default)
          .filter((value): value is string | boolean => value !== undefined),
      );
      const preview = buildSourcePreview(raw, terms);
      expect(preview.highlightCount).toBeGreaterThan(0);
      const roundTrip = preview.lines
        .map((line) => line.segments.map((segment) => segment.text).join(''))
        .join('\n');
      expect(roundTrip).toBe(raw);
    }
  });
});

describe('template read helpers', () => {
  const manifest = parseTemplateManifest(JSON.parse(readContractsFile('templates.json')));

  it('maps templates to their read-only live value functions and args', () => {
    expect(liveValueFunction('counter')).toBe('get');
    expect(liveValueFunction('lock-door')).toBe('is_open');
    expect(liveValueFunction('message-board')).toBe('get_message');
    expect(liveValueFunction('ballot')).toBe('get_count');
    expect(liveValueFunction('unknown')).toBe('get');
    expect(liveValueArgs('ballot')).toEqual([{ type: 'number', value: '1' }]);
    expect(liveValueArgs('counter')).toEqual([]);
  });

  it('resolves default functions, argument fields and contract template IDs', () => {
    for (const template of manifest.templates) {
      const name = defaultFunctionName(template);
      expect(name).toBe(template.invoke.fn);
      expect(findFunction(template, name)).toBeDefined();
      expect(defaultInvokeFields(template, name)).toEqual(
        findFunction(template, name)?.args ?? [],
      );
    }
    const ballot = manifest.templates.find((template) => template.id === 'ballot');
    if (!ballot) throw new Error('ballot missing');
    expect(findFunction(ballot, 'vote')?.auth).toBe('voter');
    expect(findFunction(ballot, 'get_count')?.mutates).toBe(false);
    expect(contractTemplateId(
      [
        { contractId: 'C1', templateId: 'counter', wasmHash: 'a', deployedAt: '' },
        { contractId: 'C2', templateId: 'ballot', wasmHash: 'b', deployedAt: '' },
      ],
      'C2',
    )).toBe('ballot');
    expect(contractTemplateId([], 'C2')).toBeNull();
  });

  it('formats Soroban values for display', () => {
    expect(formatSorobanValue(undefined)).toBe('—');
    expect(formatSorobanValue({ type: 'bool', value: true })).toBe('true');
    expect(formatSorobanValue({ type: 'bool', value: false })).toBe('false');
    expect(formatSorobanValue({ type: 'number', value: '42' })).toBe('42');
    expect(formatSorobanValue({ type: 'string', value: '' })).toBe('—');
    expect(formatSorobanValue({ type: 'string', value: 'hello' })).toBe('hello');
    expect(formatSorobanValue({ type: 'address', value: 'GABC' })).toBe('GABC');
  });
});
