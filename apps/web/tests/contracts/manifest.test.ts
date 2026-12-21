// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface FieldSpec {
  readonly name: string;
  readonly type: 'address' | 'number' | 'string' | 'bool';
  readonly required: boolean;
  readonly defaultSource?: string;
  readonly default?: string | boolean;
  readonly min?: string;
  readonly max?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly lengthUnit?: string;
}

interface FunctionSpec {
  readonly name: string;
  readonly mutates: boolean;
  readonly auth: string;
  readonly args: readonly FieldSpec[];
  readonly returns: string;
}

interface TemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly wasmFile: string;
  readonly wasmHash: string;
  readonly wasmSize: number;
  readonly sourceFile: string;
  readonly schema: { readonly fields: readonly FieldSpec[] };
  readonly functions: readonly FunctionSpec[];
  readonly invoke: { readonly fn: string; readonly args: readonly FieldSpec[] };
  readonly buildingModel: string;
  readonly learningCardId: string;
  readonly invokeLearningCardId: string;
}

interface Manifest {
  readonly schemaVersion: number;
  readonly network: string;
  readonly templates: readonly TemplateSpec[];
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TEST_DIR, '..', '..', '..', '..');
const PUBLIC_CONTRACTS = resolve(REPO_ROOT, 'apps', 'web', 'public', 'contracts');
const RUST_CONTRACTS = resolve(REPO_ROOT, 'contracts');

async function loadManifest(): Promise<Manifest> {
  const raw = await readFile(resolve(PUBLIC_CONTRACTS, 'templates.json'), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('manifest is not an object');
  return parsed as Manifest;
}

function template(manifest: Manifest, id: string): TemplateSpec {
  const found = manifest.templates.find((item) => item.id === id);
  if (found === undefined) throw new Error(`missing template ${id}`);
  return found;
}

function fieldNames(fields: readonly FieldSpec[]): readonly string[] {
  return fields.map((field) => field.name);
}

describe('contract template manifest', () => {
  it('declares the four MVP templates for testnet', async () => {
    const manifest = await loadManifest();
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.network).toBe('testnet');
    expect(manifest.templates.map((item) => item.id)).toEqual([
      'counter',
      'lock-door',
      'message-board',
      'ballot',
    ]);
    const models = manifest.templates.map((item) => item.buildingModel);
    expect(new Set(models).size).toBe(4);
    expect(models).toEqual(['counter-tower', 'lock-door-gate', 'message-board', 'ballot-tubes']);
    for (const item of manifest.templates) {
      expect(item.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(item.learningCardId).toBe('lm.deploy');
      expect(item.invokeLearningCardId).toBe('lm.invoke');
      expect(item.functions.length).toBeGreaterThan(0);
    }
  });

  it('matches every committed WASM artifact hash and byte size', async () => {
    const manifest = await loadManifest();
    for (const item of manifest.templates) {
      const bytes = await readFile(resolve(PUBLIC_CONTRACTS, item.wasmFile));
      expect(bytes.length, `${item.id} wasm size`).toBe(item.wasmSize);
      const hash = createHash('sha256').update(bytes).digest('hex');
      expect(hash, `${item.id} wasm hash`).toBe(item.wasmHash);
      expect(item.wasmHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('keeps public source previews byte-identical to the Rust sources', async () => {
    const manifest = await loadManifest();
    for (const item of manifest.templates) {
      const preview = await readFile(resolve(PUBLIC_CONTRACTS, item.sourceFile), 'utf8');
      const source = await readFile(resolve(RUST_CONTRACTS, item.id, 'src', 'lib.rs'), 'utf8');
      expect(preview, `${item.id} source preview`).toBe(source);
      expect(source).toContain('#![no_std]');
      expect(source).not.toMatch(/\bunsafe\b/);
    }
  });

  it('declares typed schemas, functions and auth rules for counter', async () => {
    const counter = template(await loadManifest(), 'counter');
    expect(fieldNames(counter.schema.fields)).toEqual(['owner', 'initial_value', 'step']);
    const owner = counter.schema.fields[0];
    expect(owner).toMatchObject({ type: 'address', required: true, defaultSource: 'wallet' });
    const initial = counter.schema.fields[1];
    expect(initial).toMatchObject({
      type: 'number',
      min: '0',
      max: '1000000000000',
      default: '0',
    });
    const step = counter.schema.fields[2];
    expect(step).toMatchObject({
      type: 'number',
      min: '1',
      max: '1000000000000',
      default: '1',
    });
    expect(counter.functions.map((fn) => [fn.name, fn.mutates, fn.auth])).toEqual([
      ['increment', true, 'owner'],
      ['reset', true, 'owner'],
      ['get', false, 'none'],
    ]);
    expect(counter.invoke).toEqual({ fn: 'increment', args: [] });
  });

  it('declares typed schemas, functions and auth rules for lock-door', async () => {
    const door = template(await loadManifest(), 'lock-door');
    expect(fieldNames(door.schema.fields)).toEqual(['owner', 'door_name']);
    expect(door.schema.fields[0]).toMatchObject({
      type: 'address',
      required: true,
      defaultSource: 'wallet',
    });
    expect(door.schema.fields[1]).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 64,
      lengthUnit: 'utf8-bytes',
      default: 'Kota Gate',
    });
    expect(door.functions.map((fn) => [fn.name, fn.mutates, fn.auth])).toEqual([
      ['open', true, 'owner'],
      ['close', true, 'owner'],
      ['is_open', false, 'none'],
      ['get_door_name', false, 'none'],
    ]);
    expect(door.invoke.fn).toBe('open');
  });

  it('declares typed schemas, functions and auth rules for message-board', async () => {
    const board = template(await loadManifest(), 'message-board');
    expect(fieldNames(board.schema.fields)).toEqual(['owner', 'message']);
    expect(board.schema.fields[1]).toMatchObject({
      type: 'string',
      minLength: 0,
      maxLength: 64,
      lengthUnit: 'utf8-bytes',
    });
    const setMessage = board.functions.find((fn) => fn.name === 'set_message');
    expect(setMessage).toMatchObject({ mutates: true, auth: 'owner', returns: 'string' });
    expect(setMessage?.args).toHaveLength(1);
    expect(setMessage?.args[0]).toMatchObject({
      name: 'message',
      type: 'string',
      minLength: 0,
      maxLength: 64,
      lengthUnit: 'utf8-bytes',
    });
    expect(board.functions.find((fn) => fn.name === 'get_message')).toMatchObject({
      mutates: false,
      auth: 'none',
      returns: 'string',
    });
    expect(board.invoke.fn).toBe('set_message');
  });

  it('declares typed schemas, functions and auth rules for ballot', async () => {
    const ballot = template(await loadManifest(), 'ballot');
    expect(fieldNames(ballot.schema.fields)).toEqual(['question', 'option_a', 'option_b']);
    for (const field of ballot.schema.fields) {
      expect(field).toMatchObject({
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 64,
        lengthUnit: 'utf8-bytes',
      });
    }
    const vote = ballot.functions.find((fn) => fn.name === 'vote');
    expect(vote).toMatchObject({ mutates: true, auth: 'voter', returns: 'number' });
    expect(fieldNames(vote?.args ?? [])).toEqual(['voter', 'option']);
    expect(vote?.args[0]).toMatchObject({ type: 'address', defaultSource: 'wallet' });
    expect(vote?.args[1]).toMatchObject({ type: 'number', min: '1', max: '2', default: '1' });
    expect(ballot.functions.find((fn) => fn.name === 'get_counts')).toMatchObject({
      mutates: false,
      auth: 'none',
      returns: 'vote_counts',
    });
    expect(ballot.functions.find((fn) => fn.name === 'get_count')).toMatchObject({
      mutates: false,
      auth: 'none',
      returns: 'number',
    });
    expect(ballot.invoke.fn).toBe('vote');
    expect(ballot.invoke.args.map((arg) => arg.type)).toEqual(['address', 'number']);
  });

  it('requires authorization on every mutating function and none on reads', async () => {
    const manifest = await loadManifest();
    for (const item of manifest.templates) {
      for (const fn of item.functions) {
        if (fn.mutates) {
          expect(fn.auth, `${item.id}.${fn.name} must require auth`).not.toBe('none');
        } else {
          expect(fn.auth, `${item.id}.${fn.name} is a read`).toBe('none');
        }
        expect(item.functions.some((candidate) => candidate.name === item.invoke.fn)).toBe(true);
      }
    }
  });
});
