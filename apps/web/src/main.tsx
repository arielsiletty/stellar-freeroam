import { render } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { config } from '@core/config';
import { GameLoop } from '@core/loop';
import { store } from '@core/store';

/** Diagnostic FPS value, updated at most once per second by the render loop. */
const fpsSignal = signal(0);

/** Extract the red, green and blue channels of a 0xRRGGBB colour. */
function rgbChannels(hex: number): { readonly r: number; readonly g: number; readonly b: number } {
  return {
    r: ((hex >> 16) & 0xff) / 255,
    g: ((hex >> 8) & 0xff) / 255,
    b: (hex & 0xff) / 255,
  };
}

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

    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) {
      console.warn('WebGL2 is unavailable; the canvas stays blank.');
      return;
    }

    const clear = rgbChannels(config.render.skyTop);
    gl.clearColor(clear.r, clear.g, clear.b, 1);

    const resize = (): void => {
      const ratio = Math.min(window.devicePixelRatio || 1, config.render.maxPixelRatio);
      const width = Math.max(1, Math.floor(canvas.clientWidth * ratio));
      const height = Math.max(1, Math.floor(canvas.clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();

    let lastFps = -1;
    const step = (): void => {};

    const loop = new GameLoop({
      step,
      render: (): void => {
        gl.clear(gl.COLOR_BUFFER_BIT);
        const rounded = Math.round(loop.fpsValue);
        if (rounded !== lastFps) {
          lastFps = rounded;
          fpsSignal.value = rounded;
        }
      },
    });

    const onVisibilityChange = (): void => {
      if (document.hidden) loop.pause();
      else loop.resume();
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (document.hidden) loop.pause();
    else loop.start();

    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      loop.stop();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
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
