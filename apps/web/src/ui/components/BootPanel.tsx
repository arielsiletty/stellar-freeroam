import type { JSX } from 'preact';

export type TranslateFn = (
  key: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

export interface BootPanelProps {
  readonly t: TranslateFn;
  readonly loaded?: number;
  readonly total?: number;
  readonly cached?: boolean;
}

/**
 * Presentational boot/loading panel: first-paint spinner, determinate content
 * progress and an optional cached-assets notice. Shared by the router's boot
 * screen and the pre-content loading overlay.
 */
export function BootPanel({ t, loaded = 0, total = 0, cached = false }: BootPanelProps): JSX.Element {
  const safeTotal = total > 0 ? total : 0;
  const safeLoaded = Math.max(0, Math.min(loaded, safeTotal));
  const percent = safeTotal > 0 ? Math.round((safeLoaded / safeTotal) * 100) : 0;
  const showProgress = safeTotal > 0;
  return (
    <div class="panel boot-panel" role="status" aria-live="polite" aria-busy="true">
      <span class="boot-spinner" aria-hidden="true" />
      <p class="boot-label">{t('boot.loading')}</p>
      {showProgress ? (
        <>
          <div
            class="boot-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={safeTotal}
            aria-valuenow={safeLoaded}
            aria-valuetext={t('boot.progress', { loaded: safeLoaded, total: safeTotal })}
          >
            <span class="boot-progress__bar" style={{ width: `${percent}%` }} />
          </div>
          <p class="boot-progress-text" data-testid="boot-progress">
            {t('boot.progress', { loaded: safeLoaded, total: safeTotal })}
          </p>
        </>
      ) : null}
      {cached ? (
        <p class="boot-cached" data-testid="boot-cached">
          {t('boot.cached')}
        </p>
      ) : null}
    </div>
  );
}
