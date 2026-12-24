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

  it('meets WCAG AAA 7:1 contrast for high-contrast text, accent, status and focus pairs', () => {
    const tokensCss = css['tokens.css'] ?? '';
    const block = tokensCss.match(/\.ui-root\.high-contrast\s*\{([^}]*)\}/u);
    expect(block).not.toBeNull();
    const vars: Record<string, string> = {};
    for (const match of (block?.[1] ?? '').matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/gu)) {
      vars[match[1] ?? ''] = match[2] ?? '';
    }
    const luminance = (hex: string): number => {
      const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
      const linear = channels.map((value) =>
        value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
    };
    const contrast = (a: string, b: string): number => {
      const la = luminance(a);
      const lb = luminance(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const background = '#000000';
    for (const token of ['ui-text', 'ui-text-muted', 'ui-accent', 'ui-success', 'ui-warn', 'ui-danger', 'ui-secondary', 'ui-focus']) {
      const color = vars[token];
      expect(color, token).toBeDefined();
      expect(contrast(color ?? '#000000', background), token).toBeGreaterThanOrEqual(7);
    }
    expect(contrast(vars['ui-accent'] ?? '#000000', vars['ui-accent-ink'] ?? '#ffffff')).toBeGreaterThanOrEqual(7);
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
