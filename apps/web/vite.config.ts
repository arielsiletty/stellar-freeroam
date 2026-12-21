import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const src = (p: string): string => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

const alias = {
  '@core': src('core'),
  '@world': src('world'),
  '@player': src('player'),
  '@ui': src('ui'),
  '@missions': src('missions'),
  '@workshop': src('workshop'),
  '@content': src('content'),
};

export default defineConfig({
  resolve: {
    alias: [
      ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
      // The `@stellar` alias must not capture the `@stellar/stellar-sdk` package.
      { find: /^@stellar\/(?!stellar-sdk(?:\/|$))/, replacement: `${src('stellar')}/` },
    ],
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
