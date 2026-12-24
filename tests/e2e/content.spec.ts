import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { bootToTitle } from './helpers';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CONTENT = resolve(ROOT, 'apps/web/public/content');

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(resolve(ROOT, relativePath), 'utf8'));
}

function flatten(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof value === 'string') {
    if (prefix.length > 0) out[prefix] = value;
    return out;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const next = prefix.length === 0 ? key : `${prefix}.${key}`;
    if (typeof entry === 'string') out[next] = entry;
    else if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      flatten(entry, next, out);
    }
  }
  return out;
}

function catalog(relativePath: string): Record<string, unknown> {
  const raw = readJson(relativePath);
  return raw as Record<string, unknown>;
}

function localeEntries(): { readonly en: Record<string, string>; readonly id: Record<string, string> } {
  const enRaw = readJson('apps/web/public/content/en.json');
  const idRaw = readJson('apps/web/public/content/id.json');
  const en = flatten(enRaw);
  const id = flatten(idRaw);
  const errors = readJson('apps/web/public/content/errors.json') as {
    errors?: { en?: unknown; id?: unknown };
  };
  flatten(errors.errors?.en, '', en);
  flatten(errors.errors?.id, '', id);
  return { en, id };
}

test.describe('content integrity and localization parity', () => {
  test('content lint passes and EN/ID catalogs keep key parity', () => {
    const output = execFileSync(process.execPath, ['apps/web/scripts/lint-content.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '' },
    });
    expect(output).toContain('Content lint passed');

    const { en, id } = localeEntries();
    const enKeys = Object.keys(en).sort();
    const idKeys = Object.keys(id).sort();
    expect(idKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(500);
    for (const key of enKeys) {
      expect(en[key]?.trim().length, `EN value missing for ${key}`).toBeGreaterThan(0);
      expect(id[key]?.trim().length, `ID value missing for ${key}`).toBeGreaterThan(0);
    }

    const enJson = JSON.parse(readFileSync(resolve(CONTENT, 'en.json'), 'utf8')) as unknown;
    const idJson = JSON.parse(readFileSync(resolve(CONTENT, 'id.json'), 'utf8')) as unknown;
    expect(Object.keys(idJson as Record<string, unknown>).sort()).toEqual(
      Object.keys(enJson as Record<string, unknown>).sort(),
    );

    const missions = catalog('apps/web/public/content/missions.json') as {
      missions?: readonly { id: string }[];
      badges?: readonly { id: string }[];
    };
    expect(missions.missions?.length).toBe(6);
    expect(missions.badges?.length).toBe(6);

    const cards = catalog('apps/web/public/content/learning-moments.json') as {
      cards?: readonly { id: string; titleKey: string; bodyKey: string }[];
    };
    expect(cards.cards?.length ?? 0).toBeGreaterThan(0);
    for (const card of cards.cards ?? []) {
      expect(en[card.titleKey], `missing title key ${card.titleKey}`).toBeTruthy();
      expect(en[card.bodyKey], `missing body key ${card.bodyKey}`).toBeTruthy();
    }

    const glossary = catalog('apps/web/public/content/glossary.json') as {
      terms?: readonly { termKey: string; definitionKey: string }[];
    };
    expect(glossary.terms?.length ?? 0).toBeGreaterThan(0);
    for (const term of glossary.terms ?? []) {
      expect(en[term.termKey], `missing term key ${term.termKey}`).toBeTruthy();
      expect(en[term.definitionKey], `missing definition key ${term.definitionKey}`).toBeTruthy();
    }

    const credits = catalog('apps/web/public/content/credits.json') as {
      credits?: readonly { name: string; creator?: string; license?: string }[];
    };
    expect(credits.credits?.length ?? 0).toBeGreaterThan(0);
    for (const entry of credits.credits ?? []) {
      expect(entry.name.length).toBeGreaterThan(0);
      expect((entry.creator ?? '').length).toBeGreaterThan(0);
      expect((entry.license ?? '').length).toBeGreaterThan(0);
    }
  });

  test('title screen renders catalog text with no missing-key warnings', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('[i18n] missing key')) warnings.push(message.text());
    });
    const en = localeEntries().en;

    await bootToTitle(page);
    const title = page.locator('section[data-screen="title"]');
    await expect(title.locator('.title-heading')).toHaveText(en['app.name'] ?? '');
    await expect(title.locator('.title-lead')).toHaveText(en['title.lead'] ?? '');
    await expect(title.locator('.title-footnote')).toHaveText(en['title.testnetNotice'] ?? '');
    await expect(title.getByRole('button', { name: en['title.start'] ?? '' })).toBeVisible();
    await expect(title.getByRole('button', { name: en['title.settings'] ?? '' })).toBeVisible();

    await title.getByRole('button', { name: en['title.start'] ?? '' }).click();
    const onboarding = page.locator('section[data-screen="onboarding"]');
    await expect(onboarding).toBeVisible();
    await expect(onboarding.locator('.screen-title')).toHaveText(en['onboarding.title'] ?? '');
    await expect(onboarding.locator('button[type="submit"]')).toHaveText(
      en['onboarding.start'] ?? '',
    );
    expect(warnings).toEqual([]);
  });
});
