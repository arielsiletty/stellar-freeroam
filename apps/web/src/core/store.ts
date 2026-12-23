import { signal, type ReadonlySignal } from '@preact/signals';
import type { PerformanceMode } from './events';

export type Locale = 'id' | 'en';
/** Player-facing UI locale; the game ships English-only. */
export type UiLocale = 'en';
export type QualityTierSetting = 'auto' | 'low' | 'medium' | 'high';
export type PixelRatioSetting = 'auto' | '0.75' | '1' | '1.5' | '2';
export type TextScale = 1 | 1.25 | 1.5;

export interface AudioSettings {
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
}

export interface ControlSettings {
  readonly sensitivity: number;
  readonly invertY: boolean;
  readonly toggleRun: boolean;
  readonly bindings: Readonly<Record<string, string>>;
}

export interface AccessibilitySettings {
  readonly textScale: TextScale;
  readonly reduceMotion: boolean;
  readonly highContrast: boolean;
  readonly visualSoundCues: boolean;
}

export interface GraphicsSettings {
  readonly quality: QualityTierSetting;
  readonly pixelRatio: PixelRatioSetting;
  readonly shadows: boolean;
  readonly showFps: boolean;
  readonly performanceMode: PerformanceMode;
}

export interface PlayerProfile {
  readonly nickname: string;
  readonly bodyColor: number;
  readonly accessory: string;
}

export interface WalletState {
  readonly address: string | null;
  readonly funded: boolean;
  readonly balanceXlm: string;
}

export interface MissionProgress {
  readonly completed: readonly string[];
  readonly active: string | null;
  readonly badges: readonly string[];
}

export interface Settings {
  readonly locale: UiLocale;
  readonly graphics: GraphicsSettings;
  readonly audio: AudioSettings;
  readonly controls: ControlSettings;
  readonly accessibility: AccessibilitySettings;
}

const STORAGE_KEY = 'sf:settings:v1';

export const defaultSettings: Settings = {
  locale: 'en',
  graphics: {
    quality: 'auto',
    pixelRatio: 'auto',
    shadows: true,
    showFps: true,
    performanceMode: 'auto',
  },
  audio: { master: 0.6, music: 0.6, sfx: 0.6 },
  controls: {
    sensitivity: 1,
    invertY: false,
    toggleRun: false,
    bindings: {
      forward: 'KeyW',
      back: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      jump: 'Space',
      run: 'ShiftLeft',
      interact: 'KeyE',
      journal: 'KeyJ',
      map: 'KeyM',
      pause: 'Escape',
      fly: 'KeyF',
      mount: 'KeyR',
    },
  },
  accessibility: {
    textScale: 1,
    reduceMotion: false,
    highContrast: false,
    visualSoundCues: true,
  },
};

export interface Store {
  readonly settings: ReadonlySignal<Settings>;
  readonly player: ReadonlySignal<PlayerProfile>;
  readonly wallet: ReadonlySignal<WalletState>;
  readonly missions: ReadonlySignal<MissionProgress>;
  readonly ledger: ReadonlySignal<number>;
  readonly offline: ReadonlySignal<boolean>;

  patchSettings(patch: SettingsPatch): void;
  setPlayer(profile: PlayerProfile): void;
  setWallet(wallet: WalletState): void;
  setMissions(missions: MissionProgress): void;
  setLedger(sequence: number): void;
  setOffline(offline: boolean): void;
  reset(): void;
}

export type SettingsPatch = {
  readonly [K in keyof Settings]?: Settings[K] extends object
    ? Partial<Settings[K]>
    : Settings[K];
};

function loadSettings(): Settings {
  if (typeof localStorage === 'undefined') return defaultSettings;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSettings;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaultSettings;
    return mergeSettings(defaultSettings, parsed as SettingsPatch);
  } catch {
    return defaultSettings;
  }
}

function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
  const next: Settings = {
    // The game UI is English-only; persisted or patched locales are ignored.
    locale: 'en',
    graphics: { ...base.graphics, ...patch.graphics },
    audio: { ...base.audio, ...patch.audio },
    controls: {
      ...base.controls,
      ...patch.controls,
      bindings: {
        ...defaultSettings.controls.bindings,
        ...base.controls.bindings,
        ...patch.controls?.bindings,
      },
    },
    accessibility: { ...base.accessibility, ...patch.accessibility },
  };
  return next;
}

function persist(settings: Settings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be full or blocked; the game still runs with in-memory settings.
  }
}

/** Create a store. Tests get an isolated instance; the app gets `store`. */
export function createStore(initial?: Partial<Settings>): Store {
  const settingsSignal = signal<Settings>(mergeSettings(loadSettings(), initial ?? {}));
  const playerSignal = signal<PlayerProfile>({
    nickname: '',
    bodyColor: 0x4a90d9,
    accessory: 'none',
  });
  const walletSignal = signal<WalletState>({
    address: null,
    funded: false,
    balanceXlm: '0',
  });
  const missionsSignal = signal<MissionProgress>({
    completed: [],
    active: null,
    badges: [],
  });
  const ledgerSignal = signal<number>(0);
  const offlineSignal = signal<boolean>(false);

  return {
    settings: settingsSignal,
    player: playerSignal,
    wallet: walletSignal,
    missions: missionsSignal,
    ledger: ledgerSignal,
    offline: offlineSignal,

    patchSettings(patch: SettingsPatch): void {
      settingsSignal.value = mergeSettings(settingsSignal.value, patch);
      persist(settingsSignal.value);
    },

    setPlayer(profile: PlayerProfile): void {
      playerSignal.value = profile;
    },

    setWallet(wallet: WalletState): void {
      walletSignal.value = wallet;
    },

    setMissions(missions: MissionProgress): void {
      missionsSignal.value = missions;
    },

    setLedger(sequence: number): void {
      ledgerSignal.value = sequence;
    },

    setOffline(offline: boolean): void {
      offlineSignal.value = offline;
    },

    reset(): void {
      settingsSignal.value = defaultSettings;
      playerSignal.value = { nickname: '', bodyColor: 0x4a90d9, accessory: 'none' };
      walletSignal.value = { address: null, funded: false, balanceXlm: '0' };
      missionsSignal.value = { completed: [], active: null, badges: [] };
      ledgerSignal.value = 0;
      offlineSignal.value = false;
      persist(defaultSettings);
    },
  };
}

/** Process-wide store for the running game. */
export const store = createStore();
