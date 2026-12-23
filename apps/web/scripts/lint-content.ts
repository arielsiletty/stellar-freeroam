/**
 * Validate player-facing content JSON before build/test.
 *
 * Run from the repository root:
 *   node apps/web/scripts/lint-content.ts
 *
 * Checks every content file under `apps/web/public/content/` plus the contract
 * template manifest for required workshop/card keys, then reports all issues at
 * once with a non-zero exit code when anything is missing or malformed.
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateContentSet,
  type ContentSetInput,
  type ContentValidationIssue,
} from '../src/content/schema.ts';
import { ERROR_KEY_BY_CODE } from '../src/stellar/errors.ts';
import { WORKSHOP_ERROR_KEYS } from '../src/workshop/errorKeys.ts';
import { UI_CONTENT_KEYS } from '../src/ui/contentKeys.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(SCRIPT_DIR, '..');
const CONTENT_DIR = resolve(WEB_ROOT, 'public', 'content');
const MANIFEST_PATH = resolve(WEB_ROOT, 'public', 'contracts', 'templates.json');

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJson(path: string): Promise<unknown> {
  const raw = await readFile(path, 'utf8');
  return JSON.parse(raw) as unknown;
}

function readString(record: JsonObject, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function collectWorkshopManifestRequirements(manifest: unknown): {
  readonly keys: readonly string[];
  readonly cardIds: readonly string[];
} {
  const keys = new Set<string>();
  const cardIds = new Set<string>();
  if (!isRecord(manifest) || !Array.isArray(manifest['templates'])) {
    throw new Error('templates.json: expected an object with a "templates" array');
  }
  for (const template of manifest['templates']) {
    if (!isRecord(template)) continue;
    for (const field of ['nameKey', 'descriptionKey', 'learningCardId', 'invokeLearningCardId']) {
      const value = readString(template, field);
      if (value === undefined) continue;
      if (field === 'learningCardId' || field === 'invokeLearningCardId') cardIds.add(value);
      else keys.add(value);
    }
    const schema = template['schema'];
    if (isRecord(schema) && Array.isArray(schema['fields'])) {
      for (const field of schema['fields']) {
        if (!isRecord(field)) continue;
        const labelKey = readString(field, 'labelKey');
        if (labelKey !== undefined) keys.add(labelKey);
      }
    }
    if (Array.isArray(template['functions'])) {
      for (const fn of template['functions']) {
        if (!isRecord(fn)) continue;
        const labelKey = readString(fn, 'labelKey');
        if (labelKey !== undefined) keys.add(labelKey);
      }
    }
  }
  return { keys: [...keys], cardIds: [...cardIds] };
}

function formatIssue(issue: ContentValidationIssue): string {
  const key = issue.key === undefined ? '' : ` [${issue.key}]`;
  return `${issue.file}${key}: ${issue.message}`;
}

async function main(): Promise<void> {
  const paths = {
    id: resolve(CONTENT_DIR, 'id.json'),
    en: resolve(CONTENT_DIR, 'en.json'),
    errors: resolve(CONTENT_DIR, 'errors.json'),
    glossary: resolve(CONTENT_DIR, 'glossary.json'),
    missions: resolve(CONTENT_DIR, 'missions.json'),
    learningMoments: resolve(CONTENT_DIR, 'learning-moments.json'),
  };

  const [id, en, errors, glossary, missions, learningMoments, templates] = await Promise.all([
    readJson(paths.id),
    readJson(paths.en),
    readJson(paths.errors),
    readJson(paths.glossary),
    readJson(paths.missions),
    readJson(paths.learningMoments),
    readJson(MANIFEST_PATH),
  ]);

  const manifest = collectWorkshopManifestRequirements(templates);
  const input: ContentSetInput = { id, en, errors, glossary, missions, learningMoments };
  const result = validateContentSet(input, {
    requiredKeys: [...UI_CONTENT_KEYS, ...manifest.keys],
    requiredErrorKeys: [...Object.values(ERROR_KEY_BY_CODE), ...WORKSHOP_ERROR_KEYS],
    requiredCardIds: manifest.cardIds,
  });

  if (!result.ok) {
    console.error(`Content lint failed with ${result.issues.length} issue(s):`);
    for (const issue of result.issues) {
      console.error(`  - ${formatIssue(issue)}`);
    }
    process.exitCode = 1;
    return;
  }

  const { stats } = result;
  console.info(
    `Content lint passed: ${stats.localeKeyCount} locale keys, ${stats.errorKeyCount} error keys, ` +
      `${stats.glossaryCount} glossary terms, ${stats.missionCount} missions, ${stats.badgeCount} badges, ` +
      `${stats.cardCount} learning cards (max ${stats.maxCardWords} words).`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Content lint failed to run: ${message}`);
  process.exitCode = 1;
});
