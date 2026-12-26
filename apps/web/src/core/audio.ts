import { config, type AudioConfig } from './config';
import { withBasePath } from './baseUrl';
import type { EventBus, SfxName } from './events';
import type { Store } from './store';

/** Minimal HTMLAudioElement surface so tests can inject a fake audio pool. */
export interface AudioVoice {
  src: string;
  loop: boolean;
  preload: string;
  volume: number;
  currentTime: number;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener?(type: 'ended' | 'error', listener: () => void): void;
  removeEventListener?(type: 'ended' | 'error', listener: () => void): void;
}

export type AudioFactory = (src: string) => AudioVoice;

export interface AudioDirectorOptions {
  readonly bus: EventBus;
  readonly store: Store;
  readonly config?: AudioConfig;
  /** Injectable element factory; defaults to `new Audio(src)`. */
  readonly createAudio?: AudioFactory;
  /** Injectable document/window target for gesture and click listeners. */
  readonly target?: EventTarget | null;
}

type Listener = () => void;

const SFX_NAMES: readonly SfxName[] = [
  'step',
  'jump',
  'land',
  'interact',
  'click',
  'txSubmitted',
  'success',
  'fail',
  'badge',
];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function defaultFactory(src: string): AudioVoice {
  const AudioCtor: typeof Audio | undefined =
    typeof Audio !== 'undefined' ? Audio : undefined;
  if (!AudioCtor) {
    return {
      src,
      loop: false,
      preload: 'auto',
      volume: 0,
      currentTime: 0,
      play: () => undefined,
      pause: () => undefined,
    };
  }
  return new AudioCtor(src);
}

/**
 * Local, gesture-gated audio director.
 *
 * Nothing plays until the first pointer, key, or touch gesture. Ambient music
 * loops continuously at `master * music` (ducked under learning cards); each
 * one-shot effect uses a small bounded voice pool at `master * sfx`.
 * All event handling is O(1); no timers or per-frame work are scheduled.
 */
export class AudioDirector {
  private readonly bus: EventBus;
  private readonly store: Store;
  private readonly cfg: AudioConfig;
  private readonly factory: AudioFactory;
  private readonly target: EventTarget | null;
  private readonly unsubs: (() => void)[] = [];
  private readonly voices = new Map<SfxName, AudioVoice[]>();
  private readonly nextVoice = new Map<SfxName, number>();

  private ambient: AudioVoice | null = null;
  private unlocked = false;
  private learningCardOpen = false;
  private disposed = false;
  private readonly handleUnlock = (): void => {
    this.unlock();
  };
  private readonly handleClick = (event: Event): void => {
    if (!this.unlocked) return;
    const target = event.target;
    if (typeof Element === 'undefined' || !(target instanceof Element)) return;
    const control = target.closest(
      'button, a, select, input[type="checkbox"], input[type="radio"], .key-button',
    );
    if (control) this.play('click');
  };

  constructor(options: AudioDirectorOptions) {
    this.bus = options.bus;
    this.store = options.store;
    this.cfg = options.config ?? config.audio;
    this.factory = options.createAudio ?? defaultFactory;
    this.target = options.target === undefined
      ? typeof window !== 'undefined'
        ? window
        : null
      : options.target;

    if (this.target) {
      for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) {
        this.target.addEventListener(type, this.handleUnlock, { passive: true });
      }
      this.target.addEventListener('click', this.handleClick, true);
    }

    this.unsubs.push(
      this.bus.on('sfx', (event) => this.play(event.name)),
      this.bus.on('interact', () => this.play('interact')),
      this.bus.on('learning-card', (event) => {
        this.learningCardOpen = event.open;
        this.applyVolumes();
      }),
      this.bus.on('mission', (event) => {
        if (event.status === 'completed') this.play('badge');
      }),
      this.bus.on('tx', (event) => {
        if (event.state === 'submitted') this.play('txSubmitted');
        else if (event.state === 'success') this.play('success');
        else if (event.state === 'failed' || event.state === 'timeout') this.play('fail');
      }),
      this.store.settings.subscribe(() => this.applyVolumes()),
    );
  }

  /** True once a user gesture has unlocked playback. */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** True while music is ducked for an open learning card. */
  get isDucked(): boolean {
    return this.learningCardOpen;
  }

  /** Effective music volume from settings, ducking and master. */
  get ambientVolume(): number {
    const audio = this.store.settings.value.audio;
    const duck = this.learningCardOpen ? this.cfg.duckFactor : 1;
    return clamp01(clamp01(audio.master) * clamp01(audio.music) * duck);
  }

  /** Effective one-shot volume from settings and master. */
  get sfxVolume(): number {
    const audio = this.store.settings.value.audio;
    return clamp01(clamp01(audio.master) * clamp01(audio.sfx));
  }

  /** Start or resume audio after the first user gesture. */
  unlock(): void {
    if (this.disposed || this.unlocked) return;
    this.unlocked = true;
    if (this.target) {
      for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) {
        this.target.removeEventListener(type, this.handleUnlock);
      }
    }
    this.applyVolumes();
    try {
      const result = this.ambient?.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => undefined);
      }
    } catch {
      // Autoplay or decoding can still be blocked; the game stays silent.
    }
  }

  /** Play one named effect if audio has been unlocked. */
  play(name: SfxName): void {
    if (this.disposed || !this.unlocked) return;
    const src = this.cfg.sfxUrls[name];
    if (!src) return;
    let pool = this.voices.get(name);
    if (!pool) {
      pool = [];
      for (let i = 0; i < Math.max(1, this.cfg.sfxVoices); i += 1) {
        const voice = this.createVoice(withBasePath(src));
        pool.push(voice);
      }
      this.voices.set(name, pool);
    }
    const index = this.nextVoice.get(name) ?? 0;
    const voice = pool[index % pool.length];
    this.nextVoice.set(name, (index + 1) % pool.length);
    if (!voice) return;
    voice.volume = this.sfxVolume;
    try {
      voice.currentTime = 0;
      const result = voice.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => undefined);
      }
    } catch {
      // Missing codec or blocked playback is non-fatal.
    }
  }

  /** Force volume refresh (normally driven by settings subscription). */
  applyVolumes(): void {
    if (this.disposed || !this.unlocked) return;
    if (!this.ambient) {
      const volume = this.ambientVolume;
      if (volume > 0) this.ambient = this.createAmbient();
    }
    if (this.ambient) this.ambient.volume = this.ambientVolume;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.target) {
      for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) {
        this.target.removeEventListener(type, this.handleUnlock);
      }
      this.target.removeEventListener('click', this.handleClick, true);
    }
    for (const unsubscribe of this.unsubs) unsubscribe();
    this.unsubs.length = 0;
    try {
      this.ambient?.pause();
    } catch {
      // Ignore pause failures on teardown.
    }
    this.ambient = null;
    for (const pool of this.voices.values()) {
      for (const voice of pool) {
        try {
          voice.pause();
        } catch {
          // Ignore pause failures on teardown.
        }
      }
    }
    this.voices.clear();
    this.nextVoice.clear();
  }

  private createAmbient(): AudioVoice {
    const voice = this.createVoice(withBasePath(this.cfg.ambientUrl));
    voice.loop = true;
    voice.preload = 'auto';
    voice.volume = this.ambientVolume;
    return voice;
  }

  private createVoice(src: string): AudioVoice {
    const voice = this.factory(src);
    voice.preload = 'auto';
    return voice;
  }
}

/** Stable list of effect names used by tests and preload checks. */
export const SFX_NAMES_ALL: readonly SfxName[] = SFX_NAMES;

/** Whether a settings snapshot should produce audible music. */
export function isAudible(
  audio: { readonly master: number; readonly music: number; readonly sfx: number },
): boolean {
  return clamp01(audio.master) * Math.max(clamp01(audio.music), clamp01(audio.sfx)) > 0;
}

export type { Listener as AudioListener };
