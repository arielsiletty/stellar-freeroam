import { render, type ComponentType } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AudioDirector } from '@core/audio';
import { withBasePath } from '@core/baseUrl';
import { config } from '@core/config';
import { bus } from '@core/events';
import { GameLoop } from '@core/loop';
import { I18n } from '@core/i18n';
import { store } from '@core/store';
import { MissionRuntime } from '@actions/index';
import type { MissionDefinition } from '@missions/types';
import { PlayerRig } from '@player/rig';
import { MockStellarService } from '@stellar/MockStellarService';
import type { StellarService } from '@stellar/StellarService';
import { WorkshopRuntime } from '@workshop/runtime';
import { WorkshopScreen } from '@workshop/screens/WorkshopScreen';
import { NearbyContractValues } from '@workshop/components/NearbyContractValues';
import { CITY_LAYOUT } from '@world/layout';
import { DistrictLabelOverlay } from '@world/districts/labels';
import { GameWorld, resolveQualityTier, type WorldStats } from '@world/scene';
import { LoadingOverlay } from '@ui/loading';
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
    /** Debug handle for perf probes / E2E / screenshot scripts. Read-only. */
    __stellarWorld?: {
      getStats(): WorldStats;
      triggerInteraction(): void;
      setWorldOffline(offline: boolean): void;
      teleportToInteractable(id: string): boolean;
    };
    /** Debug handle for UI probes, E2E hooks and screenshot scripts. */
    __stellarUi?: {
      controller: UiController;
      workshop: WorkshopRuntime;
      missions: MissionRuntime;
      /** Null when the live Stellar service is active. */
      mock: MockStellarService | null;
    };
  }
}

/** Shared runtime references between the canvas world and the async UI layer. */
interface RuntimeRefs {
  world: GameWorld | null;
  controller: UiController | null;
  i18n: I18n | null;
  labels: DistrictLabelOverlay | null;
  labelLocaleUnsubscribe: (() => void) | null;
  workshop: WorkshopRuntime | null;
}

const runtime: RuntimeRefs = {
  world: null,
  controller: null,
  i18n: null,
  labels: null,
  labelLocaleUnsubscribe: null,
  workshop: null,
};

interface SelectedService {
  readonly service: StellarService;
  readonly live: boolean;
}

/** Select the Stellar backend; the live SDK is imported lazily only when requested. */
async function selectStellarService(): Promise<SelectedService> {
  const liveMode = import.meta.env['VITE_STELLAR_MODE'] === 'live';
  if (liveMode) {
    try {
      const { createLiveStellarService } = await import('@stellar/liveService');
      return { service: await createLiveStellarService({ bus }), live: true };
    } catch (error: unknown) {
      console.warn('Live Stellar service unavailable; continuing with the local mock.', error);
    }
  }
  return { service: new MockStellarService({ bus }), live: false };
}

/** Catalog entries without a trigger are UI-only previews and cannot run as missions. */
function missionDefinitions(catalogs: UiCatalogs): MissionDefinition[] {
  const result: MissionDefinition[] = [];
  for (const entry of catalogs.missions ?? []) {
    if (!entry.trigger) continue;
    result.push({
      id: entry.id,
      chapter: entry.chapter,
      titleKey: entry.titleKey,
      ...(entry.descriptionKey !== undefined ? { descriptionKey: entry.descriptionKey } : {}),
      requires: entry.requires,
      trigger: entry.trigger,
      learningMoment: entry.learningMoment,
      reward: entry.reward,
    });
  }
  return result;
}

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
      teleportToInteractable: (id: string) => world.debugTeleportToInteractable(id),
    };
    world.applyGraphics(store.settings.value.graphics);
    world.setPerformanceMode(store.settings.value.graphics.performanceMode);
    const unsubscribeSettings = store.settings.subscribe(() => {
      const graphics = store.settings.value.graphics;
      world.applyGraphics(graphics);
      world.setPerformanceMode(graphics.performanceMode);
    });
    runtime.world = world;
    world.setInputLocked(runtime.controller?.isInputLocked() ?? true);
    runtime.workshop?.setPlayerPosition(world.playerX, world.playerZ);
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
        if (controller) {
          controller.setCameraHeading(world.playerCameraHeading);
          controller.setPlayerMode(world.playerMode);
        }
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
              runtime.workshop?.setPlayerPosition(x, z);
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
      if (!controller || controller.screen.value !== 'game' || controller.isInputLocked()) return;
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
      unsubscribeSettings();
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
  readonly workshop: WorkshopRuntime;
  readonly NearbyContracts: ComponentType;
}

/**
 * Loads content asynchronously and mounts the Preact UI shell once content is
 * ready. While loading, only the 3D canvas and FPS overlay are shown.
 */
interface LoadingUiState {
  readonly i18n: I18n | null;
  readonly loaded: number;
  readonly total: number;
  readonly cached: boolean;
}

function UiLayer(): preact.JSX.Element | null {
  const [state, setState] = useState<UiState | null>(null);
  const [loading, setLoading] = useState<LoadingUiState>({
    i18n: null,
    loaded: 0,
    total: config.loading.contentFileCount,
    cached: false,
  });

  useEffect(() => {
    let cancelled = false;
    let active: UiController | null = null;
    let missionRuntime: MissionRuntime | null = null;
    let workshopRuntime: WorkshopRuntime | null = null;
    let selectedService: StellarService | null = null;
    void (async () => {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
      let cached = false;
      const { bundles, catalogs } = await loadUiContent(withBasePath('/content'), undefined, {
        onProgress: (progress) => {
          if (cancelled) return;
          cached = progress.cached;
          setLoading((previous) => ({
            i18n: previous.i18n,
            loaded: progress.loaded,
            total: progress.total,
            cached: progress.cached,
          }));
        },
        onTexts: (textBundles) => {
          if (cancelled) return;
          const partial = new I18n(textBundles, store.settings.value.locale);
          setLoading((previous) => ({ ...previous, i18n: partial }));
        },
      });
      if (cancelled) return;
      if (cached) {
        // Keep the cached-assets notice readable without slowing fresh loads.
        await new Promise<void>((resolve) => {
          if (typeof window === 'undefined') resolve();
          else window.setTimeout(resolve, config.loading.cachedNoticeMs);
        });
        if (cancelled) return;
      }
      if (typeof document !== 'undefined' && startedAt > 0 && typeof performance !== 'undefined') {
        document.documentElement.dataset['bootMs'] = String(
          Math.round(performance.now() - startedAt),
        );
      }
      let storage: StorageLike | null = null;
      try {
        storage = window.localStorage;
      } catch {
        storage = null;
      }
      const selection = await selectStellarService();
      if (cancelled) {
        selection.service.dispose?.();
        return;
      }
      selectedService = selection.service;
      const service = selection.service;
      const i18n = new I18n(bundles, store.settings.value.locale);
      const controller = createUiController({
        i18n,
        catalogs,
        storage,
        bus,
        account: {
          getAddress: () => (service.hasWallet() ? service.getAddress() : null),
          getSecret: () => (service.hasWallet() ? service.getSecret() : null),
          deleteData: () => {
            service.clearLocalData?.();
          },
        },
        onAdventureStart: () => {
          missionRuntime?.ensureWallet();
        },
        onRestartAdventure: () => {
          missionRuntime?.resetMissions();
        },
        onDeleteData: () => {
          missionRuntime?.clearMissions();
          service.clearLocalData?.();
        },
        onRetryNetwork: () =>
          missionRuntime ? missionRuntime.retryNetwork() : Promise.resolve(false),
        onInputLockChange: (locked) => {
          runtime.world?.setInputLocked(locked);
        },
        onTitleAttract: (attract) => {
          document.documentElement.dataset['titleAttract'] = attract ? 'on' : 'off';
        },
      });
      active = controller;
      const workshop = new WorkshopRuntime({
        bus,
        service,
        baseUrl: withBasePath('/contracts'),
        ui: { openAction: (request) => controller.openAction(request) },
        translate: (key) => i18n.t(key),
        getContractPosition: (contract, index) => {
          const worldContracts = runtime.world?.worldState.contracts;
          if (worldContracts) {
            const entry = worldContracts.find((item) => item.contractId === contract.contractId);
            if (entry) return { x: entry.plotX, z: entry.plotZ };
          }
          const plots = CITY_LAYOUT.contractPlots;
          const plot = plots.length > 0 ? plots[index % plots.length] : undefined;
          return plot ? { x: plot.x, z: plot.z } : null;
        },
      });
      workshopRuntime = workshop;
      runtime.workshop = workshop;
      void workshop.loadManifest();
      missionRuntime = new MissionRuntime({
        bus,
        store,
        service,
        ui: controller,
        storage,
        missions: missionDefinitions(catalogs),
        live: selection.live,
        openWorkshop: (contractId) => {
          if (contractId !== null) workshop.focusContract(contractId);
          controller.navigate('workshop');
        },
      });
      window.__stellarUi = {
        controller,
        workshop,
        missions: missionRuntime,
        mock: service instanceof MockStellarService ? service : null,
      };
      runtime.controller = controller;
      runtime.i18n = i18n;
      controller.setInteractionPrompt(runtime.world?.interactionPrompt ?? null);
      runtime.world?.setInputLocked(controller.isInputLocked());
      if (runtime.world) workshop.setPlayerPosition(runtime.world.playerX, runtime.world.playerZ);
      syncDistrictLabels();
      const NearbyContracts = (): preact.JSX.Element | null => (
        <NearbyContractValues workshop={workshop} />
      );
      setState({ controller, i18n, catalogs, workshop, NearbyContracts });
    })();
    return () => {
      cancelled = true;
      if (active !== null && runtime.controller === active) {
        runtime.controller = null;
        runtime.i18n = null;
        runtime.labels?.setVisible(false);
        syncDistrictLabels();
      }
      if (workshopRuntime !== null && runtime.workshop === workshopRuntime) {
        runtime.workshop = null;
      }
      missionRuntime?.dispose();
      workshopRuntime?.dispose();
      active?.dispose();
      selectedService?.dispose?.();
      delete window.__stellarUi;
    };
  }, []);

  if (state === null) {
    return (
      <LoadingOverlay
        i18n={loading.i18n}
        loaded={loading.loaded}
        total={loading.total}
        cached={loading.cached}
      />
    );
  }
  return (
    <UiRoot
      controller={state.controller}
      i18n={state.i18n}
      catalogs={state.catalogs}
      renderWorkshop={() => <WorkshopScreen workshop={state.workshop} />}
      nearbyContracts={state.NearbyContracts}
    />
  );
}

function App(): preact.JSX.Element {
  useEffect(() => {
    const audio = new AudioDirector({ bus, store, target: typeof window !== 'undefined' ? window : null });
    return () => audio.dispose();
  }, []);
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
