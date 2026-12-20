import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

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
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    globals: false,
    restoreMocks: true,
    clearMocks: true,
  },
});
