import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { formatInteger } from '@core/i18n';
import { useT, useUi } from '../UiContext';
import { CloseIcon } from './Icon';

export function LearningCard(): JSX.Element | null {
  const { controller, store } = useUi();
  const t = useT();
  const active = controller.learning.value;
  const [behindOpen, setBehindOpen] = useState(false);
  if (active === null) return null;

  const { card, collapsed } = active;
  const locale = store.settings.value.locale;

  if (collapsed) {
    return (
      <aside class="learning-card learning-card--collapsed" aria-label={t('learning.cardLabel')}>
        <span class="learning-card__title">{t(card.titleKey)}</span>
        <button
          type="button"
          class="icon-button"
          aria-label={t('learning.close')}
          onClick={() => controller.closeLearningCard()}
        >
          <CloseIcon />
        </button>
      </aside>
    );
  }

  const links = (card.links ?? []).slice(0, 2);
  const termIds = (card.termIds ?? []).slice(0, 3);
  const behind = card.behind;

  return (
    <aside class="learning-card" aria-label={t('learning.cardLabel')} data-testid="learning-card">
      <header class="learning-card__header">
        <h2 class="panel-title">{t(card.titleKey)}</h2>
        <button
          type="button"
          class="icon-button"
          aria-label={t('learning.close')}
          onClick={() => controller.closeLearningCard()}
        >
          <CloseIcon />
        </button>
      </header>
      <p class="learning-card__body">{t(card.bodyKey)}</p>

      {behind ? (
        <div class="learning-card__behind">
          <button
            type="button"
            class="text-button"
            aria-expanded={behindOpen}
            onClick={() => setBehindOpen((open) => !open)}
          >
            {t('learning.behindTheScenes')}
          </button>
          {behindOpen ? (
            <dl class="behind-list">
              <div class="behind-list__row">
                <dt>{t('learning.behind.operation')}</dt>
                <dd>{t(behind.operationKey)}</dd>
              </div>
              {behind.feeStroops !== undefined ? (
                <div class="behind-list__row">
                  <dt>{t('learning.behind.fee')}</dt>
                  <dd>
                    {t('learning.behind.feeValue', {
                      fee: Number.isFinite(Number(behind.feeStroops))
                        ? formatInteger(locale, Number(behind.feeStroops))
                        : behind.feeStroops,
                    })}
                  </dd>
                </div>
              ) : null}
              {behind.sequence !== undefined ? (
                <div class="behind-list__row">
                  <dt>{t('learning.behind.sequence')}</dt>
                  <dd>{behind.sequence}</dd>
                </div>
              ) : null}
              {behind.hash !== undefined ? (
                <div class="behind-list__row">
                  <dt>{t('learning.behind.hash')}</dt>
                  <dd>
                    <code class="hash-inline">{behind.hash}</code>
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      ) : null}

      {links.length > 0 ? (
        <div class="learning-card__section">
          <span class="hud-panel__eyebrow">{t('learning.tryIt')}</span>
          <div class="chip-row">
            {links.map((link) =>
              link.screen !== undefined ? (
                <button
                  key={`${link.labelKey}-${link.screen}`}
                  type="button"
                  class="button button--secondary button--small"
                  onClick={() => {
                    const target = link.screen;
                    controller.closeLearningCard();
                    if (target !== undefined) controller.navigate(target);
                  }}
                >
                  {t(link.labelKey)}
                </button>
              ) : link.url !== undefined ? (
                <a
                  key={`${link.labelKey}-${link.url}`}
                  class="button button--secondary button--small"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t(link.labelKey)}
                </a>
              ) : null,
            )}
          </div>
        </div>
      ) : null}

      {termIds.length > 0 ? (
        <div class="learning-card__section">
          <span class="hud-panel__eyebrow">{t('learning.newWords')}</span>
          <div class="chip-row">
            {termIds.map((termId) => {
              const term = controller.catalogs.glossary?.find((entry) => entry.id === termId);
              return (
                <button
                  key={termId}
                  type="button"
                  class="chip"
                  onClick={() => controller.openGlossaryTerm(termId)}
                >
                  {term ? t(term.termKey) : termId}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
