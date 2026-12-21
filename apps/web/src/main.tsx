import { render } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { GameLoop } from '@core/loop';
import { store } from '@core/store';
import { PlayerRig } from '@player/rig';
import { GameWorld, resolveQualityTier, type WorldStats } from '@world/scene';

declare global {
  interface Window {
    /** Debug handle for perf probes / screenshot scripts. Read-only. */
    __stellarWorld?: { getStats(): WorldStats };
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

function App(): preact.JSX.Element {
  return (
    <>
      <StellarCanvas />
      <FpsOverlay />
    </>
  );
}

const root = document.getElementById('app');
if (root) render(<App />, root);
