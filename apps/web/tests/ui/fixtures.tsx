import { render, type ComponentType, type JSX } from 'preact';
import { afterEach } from 'vitest';
import { I18n, type LocaleBundles } from '@core/i18n';
import { EventBus, type ScreenId } from '@core/events';
import { UI_CONTENT_KEYS } from '@ui/contentKeys';
import { createStore, type Settings, type Store } from '@core/store';
import {
  UiRoot,
  createUiController,
  type UiCatalogs,
  type UiClipboard,
  type UiController,
  type StorageLike,
  type UiAccountAdapter,
} from '@ui/index';

const OVERRIDES: Record<'id' | 'en', Record<string, string>> = {
  id: {
    'app.name': 'Stellar Freeroam',
    'app.tagline': 'Kota Testnet',
    'title.lead': 'Jelajahi kota testnet.',
    'title.start': 'Mulai',
    'title.continue': 'Lanjutkan',
    'title.settings': 'Pengaturan',
    'title.about': 'Tentang',
    'title.testnetNotice': 'Berjalan di Stellar Testnet. Semua saldo dan kontrak ditujukan untuk pembelajaran.',
    'pause.resume': 'Lanjut',
    'pause.title': 'Jeda',
    'onboarding.start': 'Mulai petualangan',
    'onboarding.title': 'Buat karakter',
    'onboarding.nicknameRequired': 'Nama panggilan wajib diisi.',
    'offline.retry': 'Coba lagi',
    'offline.continueOffline': 'Lanjut tanpa jaringan',
    'offline.status.checking': 'Memeriksa jaringan',
    'offline.status.offline': 'Luring',
    'action.holdHint': 'Tahan {seconds} detik untuk mengonfirmasi.',
    'settings.secretWarning': 'Kunci ini ditujukan untuk Stellar Testnet.',
    'settings.secretConfirm': 'Salin kunci',
    'settings.secretCopied': 'Kunci rahasia disalin.',
    'history.copied': 'Disalin',
    'glossary.results': '{count} istilah',
    'journal.chapter': 'Bab {chapter}',
    'map.destinationActive': 'Tujuan: {name}',
    'settings.percentValue': '{value}%',
    'hud.balanceValue': '{amount} XLM',
    'hud.ledgerValue': 'Ledger {sequence}',
    'learning.behind.feeValue': '{fee} stroop',
    'settings.pixelRatio.option': '{value}x',
    'settings.remapAction': 'Ubah tombol {action}',
    'map.markerLabel': 'Penanda {name}',
    'history.amount': '{amount} XLM',
    'history.count': '{count} transaksi',
    'hud.badgeCelebration': 'Lencana: {name}',
    'hud.discoveriesValue': '{found} dari {total} tempat ditemukan',
  },
  en: {
    'app.name': 'Stellar Freeroam',
    'app.tagline': 'Testnet City',
    'title.lead': 'Explore the testnet city.',
    'title.start': 'Start',
    'title.continue': 'Continue',
    'title.settings': 'Settings',
    'title.about': 'About',
    'title.testnetNotice': 'Runs on Stellar Testnet. All balances and contracts are for learning.',
    'pause.resume': 'Resume',
    'pause.title': 'Paused',
    'onboarding.start': 'Start adventure',
    'onboarding.title': 'Create character',
    'onboarding.nicknameRequired': 'A nickname is required.',
    'offline.retry': 'Retry',
    'offline.continueOffline': 'Continue offline',
    'offline.status.checking': 'Checking the network',
    'offline.status.offline': 'Offline',
    'action.holdHint': 'Hold for {seconds} seconds to confirm.',
    'settings.secretWarning': 'This key is intended for Stellar Testnet.',
    'settings.secretConfirm': 'Copy key',
    'settings.secretCopied': 'Secret key copied.',
    'history.copied': 'Copied',
    'glossary.results': '{count} terms',
    'journal.chapter': 'Chapter {chapter}',
    'map.destinationActive': 'Destination: {name}',
    'settings.percentValue': '{value}%',
    'hud.balanceValue': '{amount} XLM',
    'hud.ledgerValue': 'Ledger {sequence}',
    'learning.behind.feeValue': '{fee} stroops',
    'settings.pixelRatio.option': '{value}x',
    'settings.remapAction': 'Remap {action}',
    'map.markerLabel': 'Marker {name}',
    'history.amount': '{amount} XLM',
    'history.count': '{count} transactions',
    'hud.badgeCelebration': 'Badge: {name}',
    'hud.discoveriesValue': '{found} of {total} places found',
  },
};

/** Keys referenced by the sample catalog entries below (not part of the UI key contract). */
const CATALOG_SAMPLE_KEYS: readonly string[] = [
  'errors.tx.failed',
  'errors.network.unreachable',
  'errors.payment.insufficient',
  'glossary.term.account',
  'glossary.term.ledger',
  'glossary.term.fee',
  'glossary.term.operation',
  'glossary.def.account',
  'glossary.def.ledger',
  'glossary.def.fee',
  'glossary.def.operation',
  'mission.m1.title',
  'mission.m1.desc',
  'mission.m2.title',
  'mission.m2.desc',
  'mission.m3.title',
  'mission.m3.desc',
  'badge.first.name',
  'badge.second.name',
  'lm.test.title',
  'lm.test.body',
  'lm.test.linkMap',
  'lm.test.linkDocs',
  'lm.second.title',
  'lm.second.body',
];

export const FIXTURE_KEYS: readonly string[] = [...UI_CONTENT_KEYS, ...CATALOG_SAMPLE_KEYS];

export function makeBundles(): LocaleBundles {
  const build = (locale: 'id' | 'en'): Record<string, string> => {
    const dict: Record<string, string> = {};
    for (const key of FIXTURE_KEYS) {
      dict[key] = OVERRIDES[locale][key] ?? `${locale}:${key}`;
    }
    return dict;
  };
  return { id: build('id'), en: build('en') };
}

export function makeCatalogs(): UiCatalogs {
  return {
    glossary: [
      { id: 'account', termKey: 'glossary.term.account', definitionKey: 'glossary.def.account' },
      { id: 'ledger', termKey: 'glossary.term.ledger', definitionKey: 'glossary.def.ledger' },
      { id: 'fee', termKey: 'glossary.term.fee', definitionKey: 'glossary.def.fee' },
      { id: 'operation', termKey: 'glossary.term.operation', definitionKey: 'glossary.def.operation' },
    ],
    missions: [
      {
        id: 'm1',
        chapter: 0,
        titleKey: 'mission.m1.title',
        descriptionKey: 'mission.m1.desc',
        requires: [],
        learningMoment: 'first-steps',
        reward: 'badge-first',
      },
      {
        id: 'm2',
        chapter: 0,
        titleKey: 'mission.m2.title',
        descriptionKey: 'mission.m2.desc',
        requires: ['m1'],
        learningMoment: 'wallet',
        reward: 'badge-second',
      },
      {
        id: 'm3',
        chapter: 1,
        titleKey: 'mission.m3.title',
        descriptionKey: 'mission.m3.desc',
        requires: ['m2'],
        learningMoment: 'tx',
        reward: 'badge-second',
      },
    ],
    badges: [
      { id: 'badge-first', nameKey: 'badge.first.name' },
      { id: 'badge-second', nameKey: 'badge.second.name' },
    ],
    learningCards: [
      {
        id: 'tx',
        titleKey: 'lm.test.title',
        bodyKey: 'lm.test.body',
        behind: {
          operationKey: 'action.operation.payment',
          feeStroops: '100',
          sequence: '42',
          hash: 'abc123',
        },
        links: [
          { labelKey: 'lm.test.linkMap', screen: 'map' },
          { labelKey: 'lm.test.linkDocs', url: 'https://developers.stellar.org' },
        ],
        termIds: ['account', 'ledger', 'fee', 'operation'],
      },
      {
        id: 'second',
        titleKey: 'lm.second.title',
        bodyKey: 'lm.second.body',
      },
    ],
    credits: [
      { name: 'Low-poly kit', creator: 'Studio Example', license: 'CC0', url: 'https://example.org/kit' },
      { name: 'Ambient track', creator: 'Composer Example', license: 'CC-BY' },
    ],
  };
}

export class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

export interface SetupOptions {
  readonly initialScreen?: ScreenId;
  readonly settings?: Partial<Settings>;
  readonly storage?: StorageLike | null;
  readonly clipboard?: UiClipboard;
  readonly account?: UiAccountAdapter;
  readonly onTitleAttract?: (active: boolean) => void;
  readonly onScreenChange?: (screen: ScreenId) => void;
  readonly catalogs?: UiCatalogs;
  readonly onAdventureStart?: Parameters<typeof createUiController>[0]['onAdventureStart'];
  readonly onRestartAdventure?: () => void;
  readonly onDeleteData?: () => void;
  readonly onRetryNetwork?: () => Promise<boolean> | boolean;
  readonly renderWorkshop?: () => JSX.Element;
  readonly nearbyContracts?: ComponentType;
}

export interface UiFixture {
  readonly container: HTMLDivElement;
  readonly controller: UiController;
  readonly store: Store;
  readonly bus: EventBus;
  readonly i18n: I18n;
  readonly catalogs: UiCatalogs;
  readonly storage: MemoryStorage;
  readonly clipboardWrites: string[];
  unmount(): void;
}

export { UI_CONTENT_KEYS };

const cleanups: (() => void)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    cleanup?.();
  }
  document.body.innerHTML = '';
  window.localStorage.clear();
  // Let Preact's deferred after-paint timer settle while jsdom globals still exist.
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
});

export function setup(options: SetupOptions = {}): UiFixture {
  window.localStorage.clear();
  const storage = new MemoryStorage();
  const clipboardWrites: string[] = [];
  const clipboard: UiClipboard = options.clipboard ?? {
    writeText: (text: string) => {
      clipboardWrites.push(text);
    },
  };
  window.localStorage.clear();
  const store = createStore(options.settings);
  const bundles = makeBundles();
  const i18n = new I18n(bundles, store.settings.value.locale);
  const bus = new EventBus();
  const catalogs = options.catalogs ?? makeCatalogs();
  const controller = createUiController({
    store,
    i18n,
    bus,
    catalogs,
    storage: options.storage === undefined ? storage : options.storage,
    ...(options.account !== undefined ? { account: options.account } : {}),
    ...(options.onTitleAttract !== undefined ? { onTitleAttract: options.onTitleAttract } : {}),
    ...(options.onScreenChange !== undefined ? { onScreenChange: options.onScreenChange } : {}),
    ...(options.onAdventureStart !== undefined ? { onAdventureStart: options.onAdventureStart } : {}),
    ...(options.onRestartAdventure !== undefined ? { onRestartAdventure: options.onRestartAdventure } : {}),
    ...(options.onDeleteData !== undefined ? { onDeleteData: options.onDeleteData } : {}),
    ...(options.onRetryNetwork !== undefined ? { onRetryNetwork: options.onRetryNetwork } : {}),
    ...(options.initialScreen !== undefined ? { initialScreen: options.initialScreen } : {}),
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(
    <UiRoot
      controller={controller}
      i18n={i18n}
      catalogs={catalogs}
      clipboard={clipboard}
      gamepadPolling={false}
      {...(options.renderWorkshop !== undefined ? { renderWorkshop: options.renderWorkshop } : {})}
      {...(options.nearbyContracts !== undefined ? { nearbyContracts: options.nearbyContracts } : {})}
    />,
    container,
  );
  let unmounted = false;
  const unmount = (): void => {
    if (unmounted) return;
    unmounted = true;
    render(null, container);
    controller.dispose();
    container.remove();
  };
  cleanups.push(unmount);
  return {
    container,
    controller,
    store,
    bus,
    i18n,
    catalogs,
    storage,
    clipboardWrites,
    unmount,
  };
}

export function byTestId<T extends HTMLElement = HTMLElement>(root: ParentNode, id: string): T {
  const element = root.querySelector<T>(`[data-testid="${id}"]`);
  if (!element) throw new Error(`Missing element with data-testid="${id}"`);
  return element;
}

export function byText<T extends HTMLElement = HTMLElement>(root: ParentNode, text: string): T {
  const elements = Array.from(root.querySelectorAll<T>('*')).filter(
    (element) => element.childElementCount === 0 && element.textContent?.trim() === text,
  );
  const element = elements[0];
  if (!element) throw new Error(`Missing element with text "${text}"`);
  return element;
}

export function buttonContaining(root: ParentNode, text: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button, a'));
  const button = buttons.find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing button containing "${text}"`);
  return button as HTMLButtonElement;
}

export async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  // Preact defers passive effects to the next paint, which jsdom schedules on a timer.
  await new Promise((resolve) => {
    setTimeout(resolve, 35);
  });
}

export function makeFakeRequestAnimationFrame(): {
  run(now: number): void;
  readonly pending: Set<number>;
  restore(): void;
} {
  const pending = new Set<number>();
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const original = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback): number => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, callback);
    pending.add(id);
    return id;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number): void => {
    callbacks.delete(id);
    pending.delete(id);
  }) as typeof cancelAnimationFrame;
  return {
    pending,
    run(now: number): void {
      const entries = Array.from(callbacks.entries());
      callbacks.clear();
      pending.clear();
      for (const [, callback] of entries) callback(now);
    },
    restore(): void {
      globalThis.requestAnimationFrame = original;
      globalThis.cancelAnimationFrame = originalCancel;
    },
  };
}
