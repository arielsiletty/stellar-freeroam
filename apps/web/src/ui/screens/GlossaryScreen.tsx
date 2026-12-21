import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useT, useUi } from '../UiContext';
import { CloseIcon } from '../components/Icon';

export function GlossaryScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const terms = controller.catalogs.glossary ?? [];
  const focusedId = controller.glossaryFocus.value;
  const [query, setQuery] = useState('');
  const focusedRef = useRef<HTMLDivElement | null>(null);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    if (normalizedQuery.length === 0) return terms;
    return terms.filter((term) => {
      const label = t(term.termKey).toLocaleLowerCase();
      const definition = t(term.definitionKey).toLocaleLowerCase();
      return label.includes(normalizedQuery) || definition.includes(normalizedQuery);
    });
  }, [terms, normalizedQuery, t]);

  useEffect(() => {
    const target = focusedRef.current;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center' });
    }
  }, [focusedId, filtered.length]);

  return (
    <section class="screen overlay-screen glossary-screen" data-screen="glossary">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel glossary-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('glossary.title')}</h1>
            <p class="panel-hint">{t('glossary.subtitle')}</p>
          </div>
          <button
            type="button"
            class="button button--ghost button--small"
            onClick={() => {
              controller.clearGlossaryFocus();
              controller.back();
            }}
          >
            <CloseIcon />
            {t('common.close')}
          </button>
        </header>

        <div class="glossary-search">
          <label class="field">
            <span class="field__label">{t('glossary.searchLabel')}</span>
            <input
              type="search"
              class="text-input"
              value={query}
              placeholder={t('glossary.searchPlaceholder')}
              onInput={(event) => setQuery((event.currentTarget as HTMLInputElement).value)}
            />
          </label>
          {query.length > 0 ? (
            <button type="button" class="button button--ghost button--small" onClick={() => setQuery('')}>
              {t('glossary.clearSearch')}
            </button>
          ) : null}
        </div>

        <p class="panel-hint glossary-count" role="status" data-testid="glossary-count">
          {t('glossary.results', { count: filtered.length })}
        </p>

        {filtered.length === 0 ? (
          <p class="glossary-empty" data-testid="glossary-empty">
            {t('glossary.empty')}
          </p>
        ) : (
          <dl class="glossary-list">
            {filtered.map((term) => {
              const isFocused = term.id === focusedId;
              return (
                <div
                  key={term.id}
                  id={`glossary-term-${term.id}`}
                  ref={isFocused ? focusedRef : null}
                  class={`glossary-entry${isFocused ? ' is-focused' : ''}`}
                  data-testid={`glossary-term-${term.id}`}
                  tabIndex={-1}
                >
                  <dt class="glossary-entry__term">{t(term.termKey)}</dt>
                  <dd class="glossary-entry__definition">{t(term.definitionKey)}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </section>
  );
}
