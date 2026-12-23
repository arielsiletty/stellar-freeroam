import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatDateTime, formatInteger, formatXlm } from '@core/i18n';
import { copyToClipboard, useT, useUi } from '../UiContext';
import { COPY_FEEDBACK_MS, TX_EXPLORER_BASE_URL } from '../constants';
import type { TxHistoryEntry } from '../models';
import { CopyIcon, ExternalIcon } from '../components/Icon';


export function HistoryScreen(): JSX.Element {
  const { controller, store, clipboard } = useUi();
  const t = useT();
  const locale = store.settings.value.locale;
  const history = controller.history.value;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const toggleDetails = (entry: TxHistoryEntry): void => {
    const next = expandedId === entry.id ? null : entry.id;
    setExpandedId(next);
    if (next !== null) {
      controller.bus.emit({ type: 'tx-detail-opened', kind: entry.kind });
    }
  };

  const copyHash = async (id: string, hash: string): Promise<void> => {
    const ok = await copyToClipboard(hash, clipboard);
    if (!ok) return;
    setCopiedId(id);
    if (typeof window !== 'undefined') {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        timerRef.current = null;
      }, COPY_FEEDBACK_MS);
    }
  };

  return (
    <section class="screen overlay-screen history-screen" data-screen="history">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel history-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('history.title')}</h1>
            <p class="panel-hint">{t('history.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            {t('common.close')}
          </button>
        </header>

        {history.length === 0 ? (
          <p class="panel-hint history-empty" data-testid="history-empty">
            {t('history.empty')}
          </p>
        ) : (
          <>
            <div class="history-toolbar">
              <span class="panel-hint">{t('history.count', { count: history.length })}</span>
              <button
                type="button"
                class="button button--ghost button--small"
                onClick={() => controller.clearHistory()}
              >
                {t('history.clear')}
              </button>
            </div>
            <ul class="history-list">
              {history.map((entry) => (
                <li
                  key={entry.id}
                  class={`history-row history-row--${entry.state}`}
                  data-testid="history-row"
                >
                  <div class="history-row__main">
                    <span class="history-row__time">{formatDateTime(locale, entry.createdAt)}</span>
                    <span class="history-row__kind">{t(`tx.kind.${entry.kind}`)}</span>
                    <span class="history-row__state">{t(`action.state.${entry.state}`)}</span>
                    {entry.amountXlm !== undefined ? (
                      <span class="history-row__amount">
                        {t('history.amount', { amount: formatXlm(locale, entry.amountXlm) })}
                      </span>
                    ) : null}
                  </div>
                  {entry.errorKey !== undefined ? (
                    <p class="form-error" role="alert">
                      {t(entry.errorKey)}
                    </p>
                  ) : null}
                  {entry.hash.length > 0 ? (
                    <div class="history-row__hash">
                      <code class="hash-inline" data-testid="history-hash">
                        {entry.hash}
                      </code>
                      <button
                        type="button"
                        class="icon-button"
                        aria-label={
                          copiedId === entry.id ? t('history.copied') : t('history.copyHash')
                        }
                        onClick={() => {
                          void copyHash(entry.id, entry.hash);
                        }}
                      >
                        <CopyIcon />
                      </button>
                      <a
                        class="icon-button"
                        href={`${TX_EXPLORER_BASE_URL}${encodeURIComponent(entry.hash)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t('history.openExplorer')}
                      >
                        <ExternalIcon />
                      </a>
                      {copiedId === entry.id ? (
                        <span class="copy-feedback" role="status">
                          {t('history.copied')}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span class="panel-hint">{t('history.noHash')}</span>
                  )}
                  <div class="history-row__details-toggle">
                    <button
                      type="button"
                      class="text-button"
                      aria-expanded={expandedId === entry.id}
                      onClick={() => toggleDetails(entry)}
                    >
                      {expandedId === entry.id
                        ? t('history.detailsHide')
                        : t('history.detailsShow')}
                    </button>
                  </div>
                  {expandedId === entry.id ? (
                    <dl class="history-row__details" data-testid="history-details">
                      {entry.ledger !== undefined ? (
                        <div class="history-row__detail">
                          <dt>{t('history.ledgerLabel')}</dt>
                          <dd>
                            {t('history.detailLedger', {
                              sequence: formatInteger(locale, entry.ledger),
                            })}
                          </dd>
                        </div>
                      ) : null}
                      {entry.feeStroops !== undefined ? (
                        <div class="history-row__detail">
                          <dt>{t('history.feeLabel')}</dt>
                          <dd>
                            {t('history.detailFee', {
                              fee: formatInteger(locale, Number(entry.feeStroops)),
                            })}
                          </dd>
                        </div>
                      ) : null}
                      {entry.ledger === undefined && entry.feeStroops === undefined ? (
                        <p class="panel-hint">{t('history.noDetails')}</p>
                      ) : null}
                    </dl>
                  ) : null}
              </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
