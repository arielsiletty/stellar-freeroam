import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { config } from '@core/config';
import { useT, useUi } from '../UiContext';
import { HoldToConfirmButton } from './HoldToConfirmButton';

export function ActionPanel(): JSX.Element | null {
  const { controller } = useUi();
  const t = useT();
  const active = controller.action.value;
  const panelRef = useRef<HTMLDivElement>(null);
  const open = active !== null;

  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  if (active === null) return null;
  const { request, phase, state, hash, errorKey, checkState } = active;
  const values = request.values ?? {};
  const isPreview = phase === 'preview';
  const isRunning = phase === 'running';
  const needsRecheck = state === 'timeout' || state === 'unknown';
  const cue = state === 'success' ? 'success' : state === 'failed' ? 'fail' : needsRecheck ? 'warn' : 'pending';
  const cueSymbol = cue === 'success' ? '✓' : cue === 'fail' ? '✕' : cue === 'warn' ? '!' : '…';

  return (
    <div
      ref={panelRef}
      class="action-panel"
      role="dialog"
      aria-labelledby="action-panel-title"
      aria-modal="true"
      tabIndex={-1}
      data-action-phase={phase}
      data-action-state={state}
    >
      <h2 id="action-panel-title" class="panel-title">
        {t(request.titleKey, values)}
      </h2>

      {isPreview ? (
        <>
          <dl class="action-preview">
            <div class="action-preview__row">
              <dt>{t('action.effectLabel')}</dt>
              <dd>{t(request.effectKey, values)}</dd>
            </div>
            <div class="action-preview__row">
              <dt>{t('action.costLabel')}</dt>
              <dd>{t(request.costKey, values)}</dd>
            </div>
            <div class="action-preview__row">
              <dt>{t('action.changeLabel')}</dt>
              <dd>{t(request.changeKey, values)}</dd>
            </div>
          </dl>
          {request.previewErrorKey !== undefined ? (
            <p class="form-error" role="alert">
              {t(request.previewErrorKey, values)}
            </p>
          ) : null}
          <p class="panel-hint">{t('action.holdHint', { seconds: String(config.interaction.holdSeconds) })}</p>
          <div class="panel-actions">
            <button type="button" class="button button--ghost" onClick={() => controller.closeAction()}>
              {t('common.cancel')}
            </button>
            <HoldToConfirmButton
              label={t('action.holdToConfirm')}
              holdLabel={t('action.holding')}
              progressLabel={t('action.holdProgress')}
              disabled={request.previewErrorKey !== undefined}
              onConfirm={() => {
                void controller.startAction();
              }}
            />
          </div>
        </>
      ) : (
        <>
          <div
            class={`action-status action-status--${state}`}
            role="status"
            aria-live="polite"
            data-cue={cue}
          >
            <span class="action-status__dot" aria-hidden="true" />
            <span class="action-status__icon" aria-hidden="true">
              {cueSymbol}
            </span>
            <span>{t(`action.state.${state}`)}</span>
          </div>
          {hash !== null ? (
            <div class="hash-row">
              <span class="hash-row__label">{t('action.hashLabel')}</span>
              <code class="hash-row__value">{hash}</code>
            </div>
          ) : null}
          {errorKey !== null ? (
            <p class="form-error" role="alert">
              {t(errorKey)}
            </p>
          ) : null}
          {state === 'failed' ? <p class="panel-hint">{t('action.failedHint')}</p> : null}
          {state === 'success' ? <p class="panel-hint">{t('action.successHint')}</p> : null}
          {needsRecheck ? (
            <div class="action-recheck">
              <p class="panel-hint">{t('action.timeoutHint')}</p>
              {hash !== null && request.onCheckStatus ? (
                <button
                  type="button"
                  class="button button--secondary"
                  disabled={checkState === 'checking'}
                  onClick={() => {
                    void controller.checkActionStatus();
                  }}
                >
                  {checkState === 'checking' ? t('action.checking') : t('action.checkStatus')}
                </button>
              ) : null}
              {checkState === 'checked' && needsRecheck ? (
                <p class="panel-hint">{t('action.checkedHint')}</p>
              ) : null}
            </div>
          ) : null}
          <div class="panel-actions">
            <button
              type="button"
              class="button button--ghost"
              onClick={() => controller.closeAction()}
            >
              {isRunning ? t('action.cancel') : t('common.close')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
