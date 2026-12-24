import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import { I18n } from '@core/i18n';
import { LoadingOverlay } from '@ui/loading';
import { BootPanel } from '@ui/components/BootPanel';
import { makeBundles } from './fixtures';

function renderLoading(options: { readonly withTexts?: boolean } = {}): HTMLElement {
  const host = document.createElement('div');
  const i18n = options.withTexts
    ? new I18n(makeBundles(), 'en')
    : null;
  render(<LoadingOverlay i18n={i18n} loaded={3} total={7} cached={false} />, host);
  return host;
}

describe('Loading overlay and boot panel', () => {
  it('renders first-paint status, determinate progress and accessible progressbar', () => {
    const host = renderLoading();
    const panel = host.querySelector<HTMLElement>('.boot-panel');
    expect(panel?.getAttribute('role')).toBe('status');
    expect(panel?.getAttribute('aria-busy')).toBe('true');
    const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuemin')).toBe('0');
    expect(bar?.getAttribute('aria-valuemax')).toBe('7');
    expect(bar?.getAttribute('aria-valuenow')).toBe('3');
    expect(host.querySelector<HTMLElement>('.boot-progress__bar')?.style.width).toBe('43%');
  });

  it('shows localized progress once the text dictionaries resolve', () => {
    const host = renderLoading({ withTexts: true });
    expect(host.querySelector('.boot-label')?.textContent).toBe('en:boot.loading');
    expect(host.querySelector('[data-testid="boot-progress"]')?.textContent).toBe(
      'en:boot.progress',
    );
    expect(host.querySelector('.boot-progress')?.getAttribute('aria-valuetext')).toBe(
      'en:boot.progress',
    );
  });

  it('shows the cached-assets notice only when the cache probe succeeds', () => {
    const host = document.createElement('div');
    render(<BootPanel t={(key) => `en:${key}`} loaded={7} total={7} cached />, host);
    expect(host.querySelector('[data-testid="boot-cached"]')?.textContent).toBe(
      'en:boot.cached',
    );
    expect(host.querySelector<HTMLElement>('.boot-progress__bar')?.style.width).toBe('100%');
  });

  it('omits the progress bar when no total is known yet', () => {
    const host = document.createElement('div');
    render(<BootPanel t={(key) => `en:${key}`} loaded={0} total={0} cached={false} />, host);
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.querySelector('[data-testid="boot-cached"]')).toBeNull();
  });
});
