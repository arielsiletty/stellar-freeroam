import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentSetInput, ContentValidatorOptions } from '@content/schema';
import { ERROR_KEY_BY_CODE } from '@stellar/errors';
import { WORKSHOP_ERROR_KEYS } from '@workshop/errorKeys';
import { UI_CONTENT_KEYS } from '@ui/contentKeys';

export interface RawContent extends ContentSetInput {
  readonly id: Record<string, unknown>;
  readonly en: Record<string, unknown>;
  readonly errors: Record<string, unknown>;
  readonly glossary: Record<string, unknown>;
  readonly missions: Record<string, unknown>;
  readonly learningMoments: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Resolve the app web root from either the workspace cwd or repository root. */
export function webRoot(): string {
  const candidates = [process.cwd(), resolve(process.cwd(), 'apps/web')];
  const found = candidates.find((candidate) => existsSync(resolve(candidate, 'public/content/id.json')));
  if (found === undefined) throw new Error('Could not locate apps/web/public/content');
  return found;
}

function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function readRecord(path: string): Record<string, unknown> {
  const parsed = readJsonFile(path);
  if (!isRecord(parsed)) throw new Error(`${path}: expected a JSON object`);
  return parsed;
}

export function readManifest(): Record<string, unknown> {
  return readRecord(resolve(webRoot(), 'public/contracts/templates.json'));
}

export function loadRawContent(): RawContent {
  const dir = resolve(webRoot(), 'public/content');
  return {
    id: readRecord(resolve(dir, 'id.json')),
    en: readRecord(resolve(dir, 'en.json')),
    errors: readRecord(resolve(dir, 'errors.json')),
    glossary: readRecord(resolve(dir, 'glossary.json')),
    missions: readRecord(resolve(dir, 'missions.json')),
    learningMoments: readRecord(resolve(dir, 'learning-moments.json')),
  };
}

export function cloneContent(): RawContent {
  return structuredClone(loadRawContent());
}

export interface ManifestRequirements {
  readonly workshopKeys: readonly string[];
  readonly cardIds: readonly string[];
}

export function manifestRequirements(manifest: Record<string, unknown> = readManifest()): ManifestRequirements {
  const keys = new Set<string>();
  const cardIds = new Set<string>();
  const templates = manifest['templates'];
  if (!Array.isArray(templates)) throw new Error('templates.json: expected templates array');
  for (const template of templates) {
    if (!isRecord(template)) continue;
    for (const field of ['nameKey', 'descriptionKey', 'learningCardId', 'invokeLearningCardId']) {
      const value = template[field];
      if (typeof value !== 'string') continue;
      if (field === 'learningCardId' || field === 'invokeLearningCardId') cardIds.add(value);
      else keys.add(value);
    }
    const schema = template['schema'];
    if (isRecord(schema) && Array.isArray(schema['fields'])) {
      for (const field of schema['fields']) {
        if (!isRecord(field)) continue;
        const labelKey = field['labelKey'];
        if (typeof labelKey === 'string') keys.add(labelKey);
      }
    }
    if (Array.isArray(template['functions'])) {
      for (const fn of template['functions']) {
        if (!isRecord(fn)) continue;
        const labelKey = fn['labelKey'];
        if (typeof labelKey === 'string') keys.add(labelKey);
      }
    }
  }
  return { workshopKeys: [...keys], cardIds: [...cardIds] };
}

export function validationOptions(): ContentValidatorOptions {
  const manifest = manifestRequirements();
  return {
    requiredKeys: [...UI_CONTENT_KEYS, ...manifest.workshopKeys],
    requiredErrorKeys: [...Object.values(ERROR_KEY_BY_CODE), ...WORKSHOP_ERROR_KEYS],
    requiredCardIds: manifest.cardIds,
  };
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error('Expected a JSON object');
  return value;
}

export function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected a JSON array');
  return value;
}
