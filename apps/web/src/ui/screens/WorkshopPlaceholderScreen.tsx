import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';

/** Route placeholder until the contract workshop layer mounts its own screens. */
export function WorkshopPlaceholderScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  return (
    <section class="screen overlay-screen workshop-screen" data-screen="workshop">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel workshop-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('workshop.title')}</h1>
            <p class="panel-hint">{t('workshop.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            {t('common.back')}
          </button>
        </header>
        <p class="panel-hint">{t('workshop.placeholder')}</p>
      </div>
    </section>
  );
}
