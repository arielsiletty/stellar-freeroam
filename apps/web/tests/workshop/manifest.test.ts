import { describe, expect, it } from 'vitest';
import {
  bytesToBase64,
  bytesToHex,
  fetchTemplateManifest,
  fetchTemplateSource,
  getTemplate,
  loadVerifiedTemplateWasm,
  parseTemplateManifest,
  sha256Hex,
  TemplateManifestError,
} from '@workshop/manifest';
import { WorkshopError } from '@workshop/types';
import {
  createContractsFetcher,
  readContractsBytes,
  readContractsFile,
} from './helpers';

const RAW_MANIFEST: unknown = JSON.parse(readContractsFile('templates.json'));

function mutateManifest(mutator: (raw: Record<string, unknown>) => void): unknown {
  const copy = JSON.parse(JSON.stringify(RAW_MANIFEST)) as Record<string, unknown>;
  mutator(copy);
  return copy;
}

function templatesOf(raw: Record<string, unknown>): Record<string, unknown>[] {
  return raw['templates'] as Record<string, unknown>[];
}

describe('template manifest', () => {
  it('parses the shipped manifest with all four MVP templates', () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.network).toBe('testnet');
    expect(manifest.templates.map((template) => template.id)).toEqual([
      'counter',
      'lock-door',
      'message-board',
      'ballot',
    ]);
    for (const template of manifest.templates) {
      expect(template.wasmHash).toMatch(/^[0-9a-f]{64}$/);
      expect(template.learningCardId).toBe('lm.deploy');
      expect(template.invokeLearningCardId).toBe('lm.invoke');
      expect(getTemplate(manifest, template.id)).toBe(template);
    }
    expect(getTemplate(manifest, 'missing')).toBeUndefined();
  });

  it('rejects mainnet manifests and unknown top-level keys', () => {
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          raw['network'] = 'pubnet';
        }),
      ),
    ).toThrow(TemplateManifestError);
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          raw['extra'] = true;
        }),
      ),
    ).toThrow(TemplateManifestError);
    expect(() => parseTemplateManifest({ schemaVersion: 2, network: 'testnet', templates: [] })).toThrow(
      TemplateManifestError,
    );
  });

  it('rejects duplicate template ids and duplicate building models', () => {
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          const templates = templatesOf(raw);
          templates.push(JSON.parse(JSON.stringify(templates[0])));
        }),
      ),
    ).toThrow(/duplicate template id/u);
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          const templates = templatesOf(raw);
          const second = templates[1];
          if (second) second['buildingModel'] = templates[0]?.['buildingModel'];
        }),
      ),
    ).toThrow(/duplicate building model/u);
  });

  it('rejects malformed wasm hashes and unsupported parameters', () => {
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          const first = templatesOf(raw)[0];
          if (first) first['wasmHash'] = 'not-a-hash';
        }),
      ),
    ).toThrow(TemplateManifestError);
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          const first = templatesOf(raw)[0];
          if (first) first['wasmFile'] = '../counter.wasm';
        }),
      ),
    ).toThrow(TemplateManifestError);
    expect(() =>
      parseTemplateManifest(
        mutateManifest((raw) => {
          const first = templatesOf(raw)[0];
          const schema = first?.['schema'] as { fields: Record<string, unknown>[] } | undefined;
          const field = schema?.fields[0];
          if (field) field['type'] = 'float';
        }),
      ),
    ).toThrow(TemplateManifestError);
  });

  it('fetches and validates a manifest through the injectable fetcher', async () => {
    const fetcher = createContractsFetcher('/contracts');
    const manifest = await fetchTemplateManifest('/contracts/', fetcher);
    expect(manifest.templates).toHaveLength(4);
  });

  it('maps network failure and non-OK responses to errors.workshop.manifest', async () => {
    await expect(
      fetchTemplateManifest('/contracts', async () => {
        throw new Error('offline');
      }),
    ).rejects.toMatchObject({ errorKey: 'errors.workshop.manifest' });
    await expect(
      fetchTemplateManifest('/contracts', async () => ({
        ok: false,
        status: 404,
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => '',
      })),
    ).rejects.toMatchObject({ errorKey: 'errors.workshop.manifest' });
  });

  it('surfaces invalid JSON as a TemplateManifestError', async () => {
    await expect(
      fetchTemplateManifest('/contracts', async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => '{not json',
      })),
    ).rejects.toBeInstanceOf(TemplateManifestError);
  });
});

describe('WASM hash gate', () => {
  it('verifies the shipped counter WASM against the manifest hash', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'counter');
    if (!template) throw new Error('counter template missing');
    const bytes = readContractsBytes('counter.wasm');
    expect(bytes.byteLength).toBe(template.wasmSize);
    expect(await sha256Hex(bytes)).toBe(template.wasmHash);
    const bundle = await loadVerifiedTemplateWasm(template, {
      baseUrl: '/contracts',
      fetcher: createContractsFetcher('/contracts'),
    });
    expect(bundle.hash).toBe(template.wasmHash);
    expect(bundle.bytes.byteLength).toBe(template.wasmSize);
    expect(bundle.base64).toBe(bytesToBase64(bytes));
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe('000fff');
  });

  it('blocks deployment when the WASM byte size differs from the manifest', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'counter');
    if (!template) throw new Error('counter template missing');
    const tampered = readContractsBytes('counter.wasm').slice(1);
    const fetcher = createContractsFetcher('/contracts', {
      overrides: { 'counter.wasm': tampered },
    });
    await expect(
      loadVerifiedTemplateWasm(template, { baseUrl: '/contracts', fetcher }),
    ).rejects.toMatchObject({ errorKey: 'errors.workshop.wasm-size' });
  });

  it('blocks deployment when the SHA-256 differs from the manifest', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'counter');
    if (!template) throw new Error('counter template missing');
    const fetcher = createContractsFetcher('/contracts', {
      overrides: { 'counter.wasm': readContractsBytes('counter.wasm') },
    });
    await expect(
      loadVerifiedTemplateWasm(template, {
        baseUrl: '/contracts',
        fetcher,
        digest: async () => '0'.repeat(64),
      }),
    ).rejects.toMatchObject({ errorKey: 'errors.workshop.wasm-hash' });
  });

  it('maps missing WASM files to errors.workshop.wasm-load', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'counter');
    if (!template) throw new Error('counter template missing');
    const fetcher = createContractsFetcher('/contracts', {
      overrides: { 'counter.wasm': null },
    });
    await expect(
      loadVerifiedTemplateWasm(template, { baseUrl: '/contracts', fetcher }),
    ).rejects.toMatchObject({ errorKey: 'errors.workshop.wasm-load' });
  });
});

describe('template source preview', () => {
  it('fetches the read-only Rust source for a template', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'lock-door');
    if (!template) throw new Error('lock-door template missing');
    const fetcher = createContractsFetcher('/contracts');
    const source = await fetchTemplateSource(template, { baseUrl: '/contracts', fetcher });
    expect(source).toContain('pub fn open');
    expect(source).toContain('pub fn is_open');
  });

  it('maps missing source files to errors.workshop.source', async () => {
    const manifest = parseTemplateManifest(RAW_MANIFEST);
    const template = getTemplate(manifest, 'lock-door');
    if (!template) throw new Error('lock-door template missing');
    const fetcher = createContractsFetcher('/contracts', {
      overrides: { 'sources/lock-door.rs': null },
    });
    await expect(
      fetchTemplateSource(template, { baseUrl: '/contracts', fetcher }),
    ).rejects.toBeInstanceOf(WorkshopError);
  });
});
