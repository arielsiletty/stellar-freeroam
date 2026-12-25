import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';
import { DISPLAY_KEY_BY_ACTION, INPUT_ACTIONS, formatKeyCode } from '../constants';
import { ExternalIcon } from '../components/Icon';

export function AboutScreen(): JSX.Element {
  const { controller, store } = useUi();
  const t = useT();
  const credits = controller.catalogs.credits ?? [];
  const bindings = store.settings.value.controls.bindings;

  return (
    <section class="screen overlay-screen about-screen" data-screen="about">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel about-panel">
        <img
          class="brand-lockup"
          src={`${import.meta.env.BASE_URL || '/'}brand/logo-384.png`}
          alt={t('app.name')}
          width="384"
          height="256"
        />
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('about.title')}</h1>
            <p class="panel-hint">{t('about.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            {t('common.back')}
          </button>
        </header>

        <div class="about-sections">
          <section class="about-section">
            <h2 class="settings-section__title">{t('about.whatTitle')}</h2>
            <p>{t('about.whatBody')}</p>
          </section>

          <section class="about-section about-section--warning">
            <h2 class="settings-section__title">{t('about.testnetTitle')}</h2>
            <p>{t('about.testnetBody')}</p>
          </section>

          <section class="about-section">
            <h2 class="settings-section__title">{t('about.controlsTitle')}</h2>
            <p class="panel-hint">{t('about.controlsBody')}</p>
            <dl class="about-controls">
              {INPUT_ACTIONS.map((action) => (
                <div key={action} class="about-controls__row">
                  <dt>{t(DISPLAY_KEY_BY_ACTION[action])}</dt>
                  <dd>
                    <kbd class="keycap">{formatKeyCode(bindings[action] ?? '')}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
            <p class="panel-hint">{t('about.gamepadHint')}</p>
            <p class="panel-hint">{t('about.menuKeysHint')}</p>
            <p class="panel-hint" data-testid="world-limitation">
              {t('a11y.worldDescription')}
            </p>
          </section>

          <section class="about-section">
            <h2 class="settings-section__title">{t('about.dataTitle')}</h2>
            <p>{t('about.dataBody')}</p>
          </section>

          <section class="about-section">
            <h2 class="settings-section__title">{t('about.creditsTitle')}</h2>
            {credits.length === 0 ? (
              <p class="panel-hint">{t('about.creditsEmpty')}</p>
            ) : (
              <ul class="credit-list">
                {credits.map((credit) => (
                  <li key={`${credit.name}-${credit.url ?? ''}`} class="credit-row">
                    <span class="credit-row__name">{credit.name}</span>
                    {credit.creator ? <span class="credit-row__creator">{credit.creator}</span> : null}
                    {credit.license ? <span class="credit-row__license">{credit.license}</span> : null}
                    {credit.url ? (
                      <a
                        class="credit-row__link"
                        href={credit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t('about.visitLink')}
                        <ExternalIcon />
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
