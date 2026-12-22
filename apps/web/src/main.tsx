import { render } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { config } from '@core/config';
import { GameLoop } from '@core/loop';
import { I18n } from '@core/i18n';
import { store } from '@core/store';
import { PlayerRig } from '@player/rig';
import { DistrictLabelOverlay } from '@world/districts/labels';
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
    __stellarWorld?: {
      getStats(): WorldStats;
      triggerInteraction(): void;
      setWorldOffline(offline: boolean): void;
    };
    /** Debug handle for UI probes and screenshot scripts. */
    __stellarUi?: { controller: UiController };
  }
}

/** Shared runtime references between the canvas world and the async UI layer. */
interface RuntimeRefs {
  world: GameWorld | null;
  controller: UiController | null;
  i18n: I18n | null;
  labels: DistrictLabelOverlay | null;
  labelLocaleUnsubscribe: (() => void) | null;
}

const runtime: RuntimeRefs = {
  world: null,
  controller: null,
  i18n: null,
  labels: null,
  labelLocaleUnsubscribe: null,
};

/** Create or tear down the DOM label overlay whenever world + i18n are ready. */
function syncDistrictLabels(): void {
  if (runtime.labelLocaleUnsubscribe) {
    runtime.labelLocaleUnsubscribe();
    runtime.labelLocaleUnsubscribe = null;
  }
  if (runtime.labels) {
    runtime.labels.dispose();
    runtime.labels = null;
  }
  const world = runtime.world;
  const i18n = runtime.i18n;
  if (!world || !i18n || typeof document === 'undefined') return;
  const labels = new DistrictLabelOverlay({
    camera: world.camera,
    i18n,
    state: world.worldState,
  });
  runtime.labels = labels;
  runtime.labelLocaleUnsubscribe = i18n.onChange(() => {
    labels.refresh();
  });
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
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

    window.__stellarWorld = {
      getStats: () => world.getStats(),
      triggerInteraction: () => world.triggerInteraction(),
      setWorldOffline: (offline: boolean) => world.setWorldOffline(offline),
    };

    runtime.world = world;
    syncDistrictLabels();
    world.setPromptListener((prompt) => {
      runtime.controller?.setInteractionPrompt(prompt);
    });

    let lastFps = -1;
    let positionTimer = 0;
    let lastSentX = world.playerX;
    let lastSentZ = world.playerZ;

    const loop = new GameLoop({
      step: (stepSeconds): void => {
        world.fixedUpdate(stepSeconds);
      },
      render: (alpha, frameSeconds): void => {
        world.render(alpha, frameSeconds);
        const controller = runtime.controller;
        const labels = runtime.labels;
        const inGame = controller !== null && controller.screen.value === 'game';
        if (labels) {
          labels.setVisible(inGame);
          if (inGame) {
            labels.update(
              frameSeconds,
              world.playerX,
              world.playerZ,
              canvas.clientWidth,
              canvas.clientHeight,
            );
          }
        }
        if (controller && inGame) {
          positionTimer += frameSeconds;
          if (positionTimer >= config.districtWorld.labelUpdateSeconds) {
            positionTimer = 0;
            const x = world.playerX;
            const z = world.playerZ;
            const dx = x - lastSentX;
            const dz = z - lastSentZ;
            const step = config.districtWorld.minimapPositionStep;
            if (dx * dx + dz * dz >= step * step) {
              lastSentX = x;
              lastSentZ = z;
              controller.setPlayerPosition(x, z);
            }
          }
        }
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
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || isTypingTarget(event.target)) return;
      const controller = runtime.controller;
      if (!controller || controller.screen.value !== 'game') return;
      const binding = store.settings.value.controls.bindings['interact'] ?? 'KeyE';
      if (event.code !== binding) return;
      world.triggerInteraction();
    };
    const applyConnectivity = (): void => {
      world.setWorldOffline(!navigator.onLine);
    };

    applyConnectivity();
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('online', applyConnectivity);
    window.addEventListener('offline', applyConnectivity);
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (document.hidden) loop.pause();
    else loop.start();

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('online', applyConnectivity);
      window.removeEventListener('offline', applyConnectivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      loop.stop();
      delete window.__stellarWorld;
      if (runtime.world === world) {
        runtime.world = null;
        world.setPromptListener(null);
        syncDistrictLabels();
      }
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
      runtime.controller = controller;
      runtime.i18n = i18n;
      controller.setInteractionPrompt(runtime.world?.interactionPrompt ?? null);
      syncDistrictLabels();
      setState({ controller, i18n, catalogs });
    });
    return () => {
      cancelled = true;
      if (runtime.controller === active) {
        runtime.controller = null;
        runtime.i18n = null;
        runtime.labels?.setVisible(false);
        syncDistrictLabels();
      }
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
