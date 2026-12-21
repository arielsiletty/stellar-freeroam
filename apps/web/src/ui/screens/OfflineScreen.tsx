import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';

export function OfflineScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const offline = controller.offline.value;
  const checking = offline.status === 'checking';

  return (
    <section class="screen overlay-screen offline-screen" data-screen="offline">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel offline-panel" role="alertdialog" aria-labelledby="offline-title" aria-describedby="offline-description">
        <div class="offline-mark" aria-hidden="true">
          <span />
        </div>
        <h1 id="offline-title" class="screen-title">
          {t('offline.title')}
        </h1>
        <p id="offline-description" class="panel-hint">
          {t('offline.description')}
        </p>
        {offline.errorKey !== null ? (
          <p class="form-error" role="alert">
            {t(offline.errorKey)}
          </p>
        ) : null}
        <dl class="offline-status">
          <div class="offline-status__row">
            <dt>{t('offline.statusLabel')}</dt>
            <dd data-testid="offline-status">{t(`offline.status.${offline.status}`)}</dd>
          </div>
          <div class="offline-status__row">
            <dt>{t('offline.testnetLabel')}</dt>
            <dd>{t('offline.testnetValue')}</dd>
          </div>
        </dl>
        <div class="panel-actions">
          <button
            type="button"
            class="button button--primary"
            disabled={checking}
            onClick={() => {
              void controller.retryNetwork();
            }}
          >
            {checking ? t('offline.retrying') : t('offline.retry')}
          </button>
          <button
            type="button"
            class="button button--secondary"
            disabled={checking}
            onClick={() => controller.continueOffline()}
          >
            {t('offline.continueOffline')}
          </button>
        </div>
        <p class="panel-hint">{t('offline.continueHint')}</p>
      </div>
    </section>
  );
}
