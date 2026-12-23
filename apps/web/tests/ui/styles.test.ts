import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), '../../src/ui/styles');
const files = readdirSync(stylesDir).filter((name) => name.endsWith('.css'));
const css = Object.fromEntries(files.map((name) => [name, readFileSync(join(stylesDir, name), 'utf8')]));
const allCss = Object.values(css).join('\n');

describe('UI CSS constraints', () => {
  it('ships tokens, base, components, HUD and screen styles', () => {
    expect(files.sort()).toEqual([
      'base.css',
      'components.css',
      'hud.css',
      'index.css',
      'screens.css',
      'tokens.css',
    ]);
    for (const name of ['tokens.css', 'base.css', 'components.css', 'hud.css', 'screens.css']) {
      expect(css['index.css']).toContain(`@import './${name}'`);
    }
  });

  it('never uses backdrop-filter', () => {
    expect(allCss).not.toMatch(/backdrop-filter/i);
  });

  it('drives screen transitions from the 150-200 ms config token and fades under reduce-motion', () => {
    expect(css['tokens.css']).toContain('--ui-transition-ms: 180ms;');
    expect(css['base.css']).toContain('animation: ui-screen-enter var(--ui-transition-ms, 180ms)');
    expect(css['base.css']).toContain('animation-name: ui-screen-fade');
    expect(css['base.css']).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css['base.css']).toMatch(/\.reduce-motion[^{]*\{[^}]*animation-name:\s*ui-screen-fade/);
    expect(css['base.css']).toContain('@keyframes ui-screen-fade');
  });

  it('defines a body font stack and display serif, rounded tokens, theme colors and a high-contrast theme', () => {
    expect(css['tokens.css']).toMatch(/--ui-font:\s*[^;]+;/);
    expect(css['tokens.css']).toMatch(/--ui-font-display:\s*[^;]*serif;/);
    expect(css['tokens.css']).toContain('--ui-radius-sm: 6px;');
    expect(css['tokens.css']).toContain('--ui-base-font: 16px;');
    expect(css['tokens.css']).toContain('.ui-root.high-contrast');
    expect(css['tokens.css']).toContain('--ui-panel: #000000;');
    expect(css['tokens.css']).toContain('--ui-text: #ffffff;');
    expect(css['base.css']).toContain(':focus-visible');
    expect(css['base.css']).toContain('outline: 3px solid var(--ui-focus)');
  });

  it('positions primary panels at edges with fixed pixel ratio rather than viewport growth', () => {
    expect(css['hud.css']).toMatch(/\.action-panel\s*\{[^}]*right:\s*0/);
    expect(css['hud.css']).toMatch(/\.learning-card\s*\{[^}]*left:\s*16px/);
    expect(css['hud.css']).toMatch(/\.hud-top-left\s*\{[^}]*left:\s*16px/);
    expect(css['hud.css']).toMatch(/\.hud-top-right\s*\{[^}]*right:\s*16px/);
    expect(css['hud.css']).toMatch(/\.hud-bottom-right,\s*\.hud-notifications\s*\{|\.hud-notifications\s*\{[^}]*right:\s*16px/);
  });
});
