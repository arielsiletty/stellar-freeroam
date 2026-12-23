import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { I18n, type LocaleBundles } from '@core/i18n';
import type { ScreenId } from '@core/events';
import { DISPLAY_KEY_BY_ACTION, INPUT_ACTIONS, DISTRICT_ORDER } from '@ui/index';
import {
  FIXTURE_KEYS,
  byTestId,
  makeBundles,
  makeCatalogs,
  setup,
  flush,
  buttonContaining,
} from './fixtures';

const SCREENS: readonly ScreenId[] = [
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
];

const TX_KINDS = ['fund', 'payment', 'deploy', 'invoke', 'swap'] as const;
const TX_STATES = [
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
const OFFLINE_STATUSES = ['idle', 'checking', 'online', 'offline'] as const;
const QUALITY_OPTIONS = ['auto', 'low', 'medium', 'high'] as const;
const TEXT_SCALES = ['100', '125', '150'] as const;
const PIXEL_RATIOS = ['auto', '0.75', '1', '1.5', '2'] as const;

const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '../../src/ui');

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = sourceFiles(uiRoot);
const sources = files.map((file) => ({ file, text: readFileSync(file, 'utf8') }));

describe('UI i18n coverage and no hard-coded player text', () => {
  it('fixture bundles have identical keys in both locales with non-empty strings', () => {
    const bundles: LocaleBundles = makeBundles();
    expect(I18n.diffKeys(bundles)).toEqual({ missingInId: [], missingInEn: [] });
    for (const locale of ['id', 'en'] as const) {
      for (const key of FIXTURE_KEYS) {
        const value = bundles[locale][key] ?? '';
        expect(typeof bundles[locale][key], `${locale}:${key}`).toBe('string');
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('every literal key passed to t() exists in the fixture catalog', () => {
    const keys = new Set(FIXTURE_KEYS);
    for (const { file, text } of sources) {
      for (const match of text.matchAll(/\bt\(\s*'([^']+)'/g)) {
        expect(keys.has(match[1] ?? ''), `${file}: missing ${match[1]}`).toBe(true);
      }
    }
  });

  it('covers all dynamic key families emitted by controls, stores and transaction events', () => {
    const keys = new Set(FIXTURE_KEYS);
    const expected = [
      ...INPUT_ACTIONS.map((action) => DISPLAY_KEY_BY_ACTION[action]),
      ...DISTRICT_ORDER.flatMap((district) => [
        `district.${district}.name`,
        `district.${district}.role`,
        `district.${district}.description`,
      ]),
      ...TX_KINDS.map((kind) => `tx.kind.${kind}`),
      ...TX_STATES.map((state) => `action.state.${state}`),
      ...OFFLINE_STATUSES.map((status) => `offline.status.${status}`),
      ...QUALITY_OPTIONS.map((option) => `settings.quality.${option}`),
      ...TEXT_SCALES.map((scale) => `settings.textScale.${scale}`),
      ...PIXEL_RATIOS.map((ratio) =>
        ratio === 'auto' ? 'settings.pixelRatio.auto' : 'settings.pixelRatio.option',
      ),
      'onboarding.color.teal',
      'onboarding.color.sky',
      'onboarding.color.amber',
      'onboarding.color.clay',
      'onboarding.color.violet',
      'onboarding.color.mint',
      'onboarding.accessory.none',
      'onboarding.accessory.cap',
      'onboarding.accessory.scarf',
      'onboarding.accessory.pack',
    ];
    for (const key of expected) expect(keys.has(key), `fixture missing ${key}`).toBe(true);
  });

  it('renders every screen in both locales without missing-key warnings', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const locale of ['id', 'en'] as const) {
        for (const screen of SCREENS) {
          const ui = setup();
          await flush();
          ui.controller.setLocale(locale);
          ui.controller.goToRoot(screen);
          await flush();
          const root = ui.container.querySelector('.ui-root');
          expect(root?.getAttribute('data-locale'), `${locale}:${screen}`).toBe(locale);
          expect(root?.textContent?.length ?? 0, `${locale}:${screen}`).toBeGreaterThan(0);
          ui.unmount();
        }
      }
    } finally {
      warn.mockRestore();
    }
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('[i18n]'))).toEqual([]);
  }, 20000);

  it('renders all notification kinds/states, action states, offline states and learning variants without missing keys', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const ui = setup();
      await flush();
      ui.controller.goToRoot('game');
      await flush();

      for (const kind of TX_KINDS) {
        for (const state of TX_STATES) {
          ui.bus.emit({ type: 'tx', kind, state, detail: { hash: `h-${kind}-${state}`, kind } });
        }
      }
      for (const _status of OFFLINE_STATUSES) {
        ui.controller.openOffline();
        await flush();
        expect(byTestId(ui.container, 'offline-status')).toBeDefined();
        ui.controller.continueOffline();
      }
      ui.controller.navigate('history');
      await flush();
      ui.controller.navigate('journal');
      await flush();
      ui.controller.navigate('map');
      await flush();
      ui.controller.navigate('glossary');
      await flush();
      const glossarySearch = ui.container.querySelector<HTMLInputElement>('input[type="search"]');
      if (!glossarySearch) throw new Error('glossary search missing');
      glossarySearch.value = 'unfindable';
      glossarySearch.dispatchEvent(new Event('input', { bubbles: true }));
      await flush();
      expect(byTestId(ui.container, 'glossary-empty')).toBeDefined();

      ui.controller.goToRoot('game');
      await flush();
      const card = makeCatalogs().learningCards?.[1];
      if (card) {
        ui.controller.showLearningCard(card);
        await flush();
      }
      ui.controller.closeLearningCard();
      const actionHandle = {
        hash: 'hash-ui',
        state: 'preparing' as const,
        kind: 'deploy' as const,
        onState: () => () => undefined,
        result: Promise.resolve('preparing' as const),
      };
      ui.controller.openAction({
        kind: 'deploy',
        titleKey: 'mission.m1.title',
        effectKey: 'action.effectLabel',
        costKey: 'action.costLabel',
        changeKey: 'action.changeLabel',
        run: () => actionHandle,
      });
      await flush();
      await ui.controller.startAction();
      await flush();
      ui.controller.closeAction();
      ui.unmount();
    } finally {
      warn.mockRestore();
    }
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('[i18n]'))).toEqual([]);
  });

  it('switches the whole UI between Indonesian and English without reloading', async () => {
    const ui = setup();
    await flush();
    expect(ui.container.querySelector('.title-lead')?.textContent).toBe('Jelajahi kota testnet.');
    buttonContaining(ui.container, 'English').click();
    await flush();
    expect(ui.container.querySelector('.title-lead')?.textContent).toBe('Explore the testnet city.');
    expect(ui.container.querySelector('h1')?.textContent).toBe('Stellar Freeroam');
    expect(document.documentElement.lang).toBe('en');
    expect(ui.container.querySelector('.title-screen')?.textContent).not.toContain('Jelajahi');
    ui.controller.back();
    buttonContaining(ui.container, 'Bahasa Indonesia').click();
    await flush();
    expect(ui.container.querySelector('.title-lead')?.textContent).toBe('Jelajahi kota testnet.');
    expect(document.documentElement.lang).toBe('id');
  });

  it('contains no raw JSX text nodes or hard-coded label attributes in UI components', () => {
    for (const { file, text } of sources) {
      if (!file.endsWith('.tsx')) continue;
      for (const match of text.matchAll(/>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)) {
        expect.fail(`Hard-coded JSX text in ${file}: ${JSON.stringify(match[1])}`);
      }
      for (const match of text.matchAll(/\b(?:placeholder|aria-label|title)="([^"]+)"/g)) {
        expect.fail(`Hard-coded attribute in ${file}: ${match[0]}`);
      }
    }
  });
});
