import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { AudioDirector, SFX_NAMES_ALL, isAudible, type AudioVoice } from '@core/audio';
import { config } from '@core/config';
import { EventBus } from '@core/events';
import { createStore } from '@core/store';

interface FakeVoice extends AudioVoice {
  readonly src: string;
  readonly plays: number;
  readonly pauses: number;
  loop: boolean;
  preload: string;
  volume: number;
  currentTime: number;
}

function makeVoice(src: string): FakeVoice {
  const voice = {
    src,
    loop: false,
    preload: '',
    volume: 0,
    currentTime: 0,
    plays: 0,
    pauses: 0,
    play(): Promise<void> {
      voice.plays += 1;
      return Promise.resolve();
    },
    pause(): void {
      voice.pauses += 1;
    },
  };
  return voice;
}

function setup() {
  const bus = new EventBus();
  const store = createStore();
  const voices: FakeVoice[] = [];
  const target = new EventTarget();
  const director = new AudioDirector({
    bus,
    store,
    target,
    createAudio: (src) => {
      const voice = makeVoice(src);
      voices.push(voice);
      return voice;
    },
  });
  return { bus, store, voices, target, director };
}

describe('AudioDirector', () => {
  it('defaults to 60% sliders and lists every required sound effect', () => {
    const store = createStore();
    expect(store.settings.value.audio).toEqual({ master: 0.6, music: 0.6, sfx: 0.6 });
    expect([...SFX_NAMES_ALL].sort()).toEqual(
      ['badge', 'click', 'fail', 'interact', 'jump', 'land', 'step', 'success', 'txSubmitted'].sort(),
    );
    expect(Object.keys(config.audio.sfxUrls).sort()).toEqual([...SFX_NAMES_ALL].sort());
    expect(isAudible({ master: 0, music: 1, sfx: 1 })).toBe(false);
    expect(isAudible({ master: 1, music: 0.2, sfx: 0 })).toBe(true);
  });

  it('stays silent until the first pointer, key, or touch gesture', () => {
    const { bus, voices, target, director } = setup();
    bus.emit({ type: 'sfx', name: 'jump' });
    bus.emit({ type: 'tx', kind: 'fund', state: 'success' });
    expect(voices).toHaveLength(0);
    expect(director.isUnlocked).toBe(false);

    target.dispatchEvent(new Event('pointerdown'));
    expect(director.isUnlocked).toBe(true);
    const ambient = voices.find((voice) => voice.src === config.audio.ambientUrl);
    expect(ambient).toBeDefined();
    expect(ambient?.loop).toBe(true);
    expect(ambient?.plays).toBe(1);
    expect(ambient?.volume).toBeCloseTo(0.36, 6);

    bus.emit({ type: 'sfx', name: 'jump' });
    expect(voices.some((voice) => voice.src === config.audio.sfxUrls['jump'] && voice.plays === 1)).toBe(true);
    director.dispose();
  });

  it('ducks music while a learning card is open and restores it on close', () => {
    const { bus, store, voices, target, director } = setup();
    target.dispatchEvent(new Event('keydown'));
    const ambient = voices.find((voice) => voice.src === config.audio.ambientUrl);
    expect(ambient?.volume).toBeCloseTo(0.36, 6);

    bus.emit({ type: 'learning-card', open: true });
    expect(director.isDucked).toBe(true);
    expect(ambient?.volume).toBeCloseTo(0.36 * config.audio.duckFactor, 6);

    store.patchSettings({ audio: { master: 1, music: 0.5, sfx: 1 } });
    expect(ambient?.volume).toBeCloseTo(0.5 * config.audio.duckFactor, 6);

    bus.emit({ type: 'learning-card', open: false });
    expect(director.isDucked).toBe(false);
    expect(ambient?.volume).toBeCloseTo(0.5, 6);
    director.dispose();
  });

  it('maps click, transaction, mission and interact events to bounded voice pools', () => {
    const { bus, voices, target, director } = setup();
    target.dispatchEvent(new Event('touchstart'));
    voices.length = 0;

    bus.emit({ type: 'interact', id: 'gate', verbKey: 'verb.open' });
    bus.emit({ type: 'tx', kind: 'deploy', state: 'submitted' });
    bus.emit({ type: 'tx', kind: 'deploy', state: 'success' });
    bus.emit({ type: 'tx', kind: 'deploy', state: 'failed' });
    bus.emit({ type: 'tx', kind: 'deploy', state: 'timeout' });
    bus.emit({ type: 'mission', id: 'm1', status: 'completed' });
    for (let i = 0; i < 10; i += 1) bus.emit({ type: 'sfx', name: 'step' });

    const bySrc = (name: string) => voices.filter((voice) => voice.src === config.audio.sfxUrls[name]);
    const plays = (name: string) => bySrc(name).reduce((sum, voice) => sum + voice.plays, 0);
    expect(bySrc('interact')).toHaveLength(config.audio.sfxVoices);
    expect(plays('interact')).toBe(1);
    expect(plays('txSubmitted')).toBe(1);
    expect(plays('success')).toBe(1);
    expect(plays('fail')).toBe(2);
    expect(plays('badge')).toBe(1);
    expect(bySrc('step')).toHaveLength(config.audio.sfxVoices);
    expect(plays('step')).toBe(10);
    director.dispose();
  });

  it('plays a click for delegated UI control clicks only after unlock', () => {
    const bus = new EventBus();
    const store = createStore();
    const voices: FakeVoice[] = [];
    const director = new AudioDirector({
      bus,
      store,
      target: window,
      createAudio: (src) => {
        const voice = makeVoice(src);
        voices.push(voice);
        return voice;
      },
    });
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(voices).toHaveLength(0);
    window.dispatchEvent(new Event('keydown'));
    voices.length = 0;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const clicks = voices.filter((voice) => voice.src === config.audio.sfxUrls['click']);
    expect(clicks).toHaveLength(config.audio.sfxVoices);
    expect(clicks.reduce((sum, voice) => sum + voice.plays, 0)).toBe(1);
    button.remove();
    director.dispose();
  });

  it('tears down listeners and pauses every voice on dispose', () => {
    const { bus, voices, target, director } = setup();
    target.dispatchEvent(new Event('pointerdown'));
    bus.emit({ type: 'sfx', name: 'jump' });
    const played = voices.map((voice) => voice.plays);
    director.dispose();
    expect(voices.every((voice) => voice.pauses >= 1)).toBe(true);
    bus.emit({ type: 'sfx', name: 'jump' });
    target.dispatchEvent(new Event('pointerdown'));
    expect(voices.map((voice) => voice.plays)).toEqual(played);
  });

  it('ships a synthesized audio set within the 3 MB budget', () => {
    const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const audioDir = join(webRoot, 'public', 'audio');
    const files = readdirSync(audioDir).filter((name) => name.endsWith('.ogg'));
    const expected = [
      new URL(config.audio.ambientUrl, 'http://x').pathname.replace(/^\/audio\//u, ''),
      ...Object.values(config.audio.sfxUrls).map((url) => url.replace(/^\/audio\//u, '')),
    ];
    expect([...files].sort()).toEqual([...new Set(expected)].sort());
    const total = files.reduce((sum, name) => sum + statSync(join(audioDir, name)).size, 0);
    expect(total).toBeLessThanOrEqual(config.audio.maxAssetBytes);
    expect(files.length).toBe(10);
    vi.restoreAllMocks();
  });
});
