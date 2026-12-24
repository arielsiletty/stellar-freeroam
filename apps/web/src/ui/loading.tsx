import type { JSX } from 'preact';
import type { I18n } from '@core/i18n';
import { BootPanel, type TranslateFn } from './components/BootPanel';

export interface LoadingOverlayProps {
  /** Partial i18n created as soon as the locale dictionaries resolve. */
  readonly i18n: I18n | null;
  readonly loaded: number;
  readonly total: number;
  readonly cached: boolean;
}

/**
 * Immediate first-paint loading overlay rendered before the UI shell and its
 * catalogs are ready. Text is resolved from content JSON once available.
 */
export function LoadingOverlay({
  i18n,
  loaded,
  total,
  cached,
}: LoadingOverlayProps): JSX.Element {
  const t: TranslateFn = (key, values) => (i18n ? i18n.t(key, values) : '');
  return (
    <div class="ui-root loading-overlay" data-screen="boot">
      <section class="screen boot-screen" data-screen="boot" aria-label={t('app.name')}>
        <BootPanel t={t} loaded={loaded} total={total} cached={cached} />
      </section>
    </div>
  );
}
