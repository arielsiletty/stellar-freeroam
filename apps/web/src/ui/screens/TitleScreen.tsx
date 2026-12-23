import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';
import { StarMark } from '../components/Icon';

export function TitleScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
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

        <div class="title-ornament" aria-hidden="true">
          <span class="title-ornament__line" />
          <span class="title-ornament__diamond" />
          <StarMark small />
          <span class="title-ornament__diamond" />
          <span class="title-ornament__line" />
        </div>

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

        <p class="title-footnote">{t('title.testnetNotice')}</p>
      </div>
    </section>
  );
}
