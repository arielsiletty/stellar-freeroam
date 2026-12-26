import { describe, expect, it } from 'vitest';
import { withBasePath } from '@core/baseUrl';

describe('withBasePath', () => {
  it('prefixes public paths with the configured base path', () => {
    expect(withBasePath('/content', '/stellar-freeroam/')).toBe('/stellar-freeroam/content');
    expect(withBasePath('contracts/templates.json', '/stellar-freeroam')).toBe(
      '/stellar-freeroam/contracts/templates.json',
    );
    expect(withBasePath('/audio/jump.ogg', '/')).toBe('/audio/jump.ogg');
    expect(withBasePath('/brand/logo.png', '')).toBe('/brand/logo.png');
  });

  it('leaves absolute URLs unchanged', () => {
    expect(withBasePath('https://example.com/a.png', '/app/')).toBe('https://example.com/a.png');
    expect(withBasePath('//cdn.example.com/a.png', '/app/')).toBe('//cdn.example.com/a.png');
  });
});
