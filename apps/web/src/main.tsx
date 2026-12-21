import { render } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { GameLoop } from '@core/loop';
import { I18n } from '@core/i18n';
import { store } from '@core/store';
import { PlayerRig } from '@player/rig';
import { GameWorld, resolveQualityTier, type WorldStats } from '@world/scene';
import {
  UiRoot,
  createUiController,
  loadUiContent,
  type StorageLike,
  type UiCatalogs,
  type UiController,
} from '@ui/index';
import '@ui/styles/index.css';

declare global {
  interface Window {
    /** Debug handle for perf probes / screenshot scripts. Read-only. */
    __stellarWorld?: { getStats(): WorldStats };
    /** Debug handle for UI probes and screenshot scripts. */
    __stellarUi?: { controller: UiController };
  }
}

/** Diagnostic FPS value, updated at most once per second by the render loop. */
const fpsSignal = signal(0);

function FpsOverlay(): preact.JSX.Element | null {
  if (!store.settings.value.graphics.showFps) return null;
  return (
    <div id="fps-overlay" aria-hidden="true">
      {fpsSignal.value}
    </div>
  );
}

function StellarCanvas(): preact.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const tier = resolveQualityTier(store.settings.value.graphics.quality);
    let world: GameWorld;
    try {
      world = new GameWorld({
        canvas,
        tier,
        createPlayer: (host) => new PlayerRig(host, store),
      });
    } catch (error: unknown) {
      console.warn('WebGL2 is unavailable; the canvas stays blank.', error);
      return;
    }

    window.__stellarWorld = { getStats: () => world.getStats() };

    let lastFps = -1;

    const loop = new GameLoop({
      step: (stepSeconds): void => {
        world.fixedUpdate(stepSeconds);
      },
      render: (alpha, frameSeconds): void => {
        world.render(alpha, frameSeconds);
        const rounded = Math.round(loop.fpsValue);
        if (rounded !== lastFps) {
          lastFps = rounded;
          fpsSignal.value = rounded;
        }
      },
    });

    const onResize = (): void => {
      world.resize();
    };
    const onVisibilityChange = (): void => {
      if (document.hidden) loop.pause();
      else loop.resume();
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (document.hidden) loop.pause();
    else loop.start();

    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      loop.stop();
      delete window.__stellarWorld;
      world.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} />;
}

interface UiState {
  readonly controller: UiController;
  readonly i18n: I18n;
  readonly catalogs: UiCatalogs;
}

/**
 * Loads content asynchronously and mounts the Preact UI shell once content is
 * ready. While loading, only the 3D canvas and FPS overlay are shown.
 */
function UiLayer(): preact.JSX.Element | null {
  const [state, setState] = useState<UiState | null>(null);

  useEffect(() => {
    let cancelled = false;
    let active: UiController | null = null;
    void loadUiContent('/content').then(({ bundles, catalogs }) => {
      if (cancelled) return;
      let storage: StorageLike | null = null;
      try {
        storage = window.localStorage;
      } catch {
        storage = null;
      }
      const i18n = new I18n(bundles, store.settings.value.locale);
      const controller = createUiController({
        i18n,
        catalogs,
        storage,
        onTitleAttract: (attract) => {
          document.documentElement.dataset['titleAttract'] = attract ? 'on' : 'off';
        },
      });
      active = controller;
      window.__stellarUi = { controller };
      setState({ controller, i18n, catalogs });
    });
    return () => {
      cancelled = true;
      active?.dispose();
      delete window.__stellarUi;
    };
  }, []);

  if (state === null) return null;
  return <UiRoot controller={state.controller} i18n={state.i18n} catalogs={state.catalogs} />;
}

function App(): preact.JSX.Element {
  return (
    <>
      <StellarCanvas />
      <FpsOverlay />
      <UiLayer />
    </>
  );
}

const root = document.getElementById('app');
if (root) render(<App />, root);
