import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';
import { StarMark } from '../components/Icon';

export function TitleScreen(): JSX.Element {
  const { controller, store } = useUi();
  const t = useT();
  const locale = store.settings.value.locale;
  const hasProfile = controller.hasProfile();

  return (
    <section class="screen title-screen" data-screen="title">
      <div class="title-panel">
        <div class="title-logo">
          <StarMark />
          <div>
            <h1 class="title-heading">{t('app.name')}</h1>
            <p class="title-tagline">{t('app.tagline')}</p>
          </div>
        </div>

        <p class="title-lead">{t('title.lead')}</p>

        <div class="title-actions">
          {hasProfile ? (
            <>
              <button
                type="button"
                class="button button--primary button--large"
                onClick={() => controller.continueAdventure()}
              >
                {t('title.continue')}
              </button>
              <button
                type="button"
                class="button button--secondary"
                onClick={() => controller.startNewAdventure()}
              >
                {t('title.start')}
              </button>
            </>
          ) : (
            <button
              type="button"
              class="button button--primary button--large"
              onClick={() => controller.startNewAdventure()}
            >
              {t('title.start')}
            </button>
          )}
          <button
            type="button"
            class="button button--ghost"
            onClick={() => controller.navigate('settings')}
          >
            {t('title.settings')}
          </button>
          <button
            type="button"
            class="button button--ghost"
            onClick={() => controller.navigate('about')}
          >
            {t('title.about')}
          </button>
        </div>

        <div class="language-switch" role="group" aria-label={t('language.label')}>
          <span class="language-switch__label">{t('language.label')}</span>
          <button
            type="button"
            class={`chip${locale === 'id' ? ' is-active' : ''}`}
            aria-pressed={locale === 'id'}
            onClick={() => controller.setLocale('id')}
          >
            {t('language.id')}
          </button>
          <button
            type="button"
            class={`chip${locale === 'en' ? ' is-active' : ''}`}
            aria-pressed={locale === 'en'}
            onClick={() => controller.setLocale('en')}
          >
            {t('language.en')}
          </button>
        </div>

        <p class="title-footnote">{t('title.testnetNotice')}</p>
      </div>
    </section>
  );
}
