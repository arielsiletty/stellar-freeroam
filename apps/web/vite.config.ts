import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const src = (p: string): string => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@core': src('core'),
      '@world': src('world'),
      '@player': src('player'),
      '@ui': src('ui'),
      '@missions': src('missions'),
      '@stellar': src('stellar'),
      '@workshop': src('workshop'),
      '@content': src('content'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
