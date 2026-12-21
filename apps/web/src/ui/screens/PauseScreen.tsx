import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';

export function PauseScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  return (
    <section class="screen overlay-screen pause-screen" data-screen="pause">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel pause-panel">
        <h1 class="screen-title">{t('pause.title')}</h1>
        <p class="panel-hint">{t('pause.subtitle')}</p>
        <nav class="menu-list" aria-label={t('pause.title')}>
          <button type="button" class="button button--primary" onClick={() => controller.back()}>
            {t('pause.resume')}
          </button>
          <button type="button" class="button button--secondary" onClick={() => controller.navigate('journal')}>
            {t('pause.journal')}
          </button>
          <button type="button" class="button button--secondary" onClick={() => controller.navigate('map')}>
            {t('pause.map')}
          </button>
          <button type="button" class="button button--secondary" onClick={() => controller.navigate('glossary')}>
            {t('pause.glossary')}
          </button>
          <button type="button" class="button button--secondary" onClick={() => controller.navigate('settings')}>
            {t('pause.settings')}
          </button>
          <button type="button" class="button button--ghost" onClick={() => controller.goToRoot('title')}>
            {t('pause.quitToTitle')}
          </button>
        </nav>
      </div>
    </section>
  );
}
