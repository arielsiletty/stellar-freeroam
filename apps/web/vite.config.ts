import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const src = (p: string): string => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

function normalizeBase(value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === '/') return '/';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
}

const alias = {
  '@core': src('core'),
  '@world': src('world'),
  '@player': src('player'),
  '@ui': src('ui'),
  '@missions': src('missions'),
  '@actions': src('actions'),
  '@workshop': src('workshop'),
  '@content': src('content'),
};

export default defineConfig({
  base: normalizeBase(process.env['VITE_BASE_PATH']),
  resolve: {
    alias: [
      ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
      // The `@stellar` alias must not capture scoped npm packages used by the SDK.
      { find: /^@stellar\/(?!stellar-sdk(?:\/|$)|js-xdr(?:\/|$))/, replacement: `${src('stellar')}/` },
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
