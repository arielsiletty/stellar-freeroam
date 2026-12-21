import type { JSX } from 'preact';
import { formatInteger, formatXlm } from '@core/i18n';
import { useT, useUi } from '../UiContext';
import { formatKeyCode } from '../constants';
import { CloseIcon } from './Icon';
import { Minimap } from './Minimap';

export function GameHud(): JSX.Element {
  const { controller, store } = useUi();
  const t = useT();
  const locale = store.settings.value.locale;
  const wallet = store.wallet.value;
  const ledger = store.ledger.value;
  const missions = store.missions.value;
  const prompt = controller.interactionPrompt.value;
  const notices = controller.notices.value;
  const bindings = store.settings.value.controls.bindings;
  const interactKey = formatKeyCode(bindings['interact'] ?? 'KeyE');
  const activeMissionId = controller.trackedMissionId.value ?? missions.active;
  const activeMission =
    activeMissionId !== null
      ? controller.catalogs.missions?.find((mission) => mission.id === activeMissionId)
      : undefined;

  return (
    <div class="hud">
      <section class="hud-panel hud-top-left" aria-label={t('hud.walletLabel')}>
        <div class="hud-stat">
          <span class="hud-stat__label">{t('hud.balanceLabel')}</span>
          <span class="hud-stat__value" data-testid="hud-balance">
            {t('hud.balanceValue', { amount: formatXlm(locale, wallet.balanceXlm) })}
          </span>
        </div>
        <div class="hud-stat">
          <span class="hud-stat__label">{t('hud.ledgerLabel')}</span>
          <span class="hud-stat__value" data-testid="hud-ledger">
            {t('hud.ledgerValue', { sequence: formatInteger(locale, ledger) })}
          </span>
        </div>
      </section>

      <div class="hud-top-right">
        <Minimap />
      </div>

      {prompt !== null ? (
        <div class="hud-prompt" role="status" data-testid="hud-prompt">
          <kbd class="keycap">{interactKey}</kbd>
          <span>{t(prompt.verbKey)}</span>
          {prompt.requiresHold ? (
            <span class="hud-prompt__hint">{t('hud.holdHint')}</span>
          ) : null}
        </div>
      ) : null}

      <section class="hud-panel hud-bottom-left" aria-label={t('hud.missionLabel')}>
        <span class="hud-panel__eyebrow">{t('hud.missionLabel')}</span>
        {activeMission ? (
          <>
            <strong class="hud-mission__title">{t(activeMission.titleKey)}</strong>
            {activeMission.descriptionKey ? (
              <span class="hud-mission__hint">{t(activeMission.descriptionKey)}</span>
            ) : null}
          </>
        ) : (
          <span class="hud-mission__hint">{t('hud.noMission')}</span>
        )}
      </section>

      <section class="hud-notifications" aria-label={t('hud.notificationsLabel')}>
        <div class="hud-notifications__header">
          <span class="hud-panel__eyebrow">{t('hud.notificationsLabel')}</span>
          <button
            type="button"
            class="text-button"
            onClick={() => controller.navigate('history')}
          >
            {t('hud.historyButton')}
          </button>
        </div>
        <div class="hud-notifications__list" aria-live="polite">
          {notices.length === 0 ? (
            <span class="hud-notifications__empty">{t('hud.noNotifications')}</span>
          ) : (
            notices.map((notice) => (
              <div
                key={notice.id}
                class={`tx-notice tx-notice--${notice.level}`}
                role="status"
                data-testid="tx-notice"
              >
                <span class="tx-notice__text">
                  {notice.kind && notice.state
                    ? `${t(`tx.kind.${notice.kind}`)} — ${t(`action.state.${notice.state}`)}`
                    : t(notice.key)}
                  {notice.errorKey ? `: ${t(notice.errorKey)}` : ''}
                </span>
                <button
                  type="button"
                  class="icon-button"
                  aria-label={t('hud.dismissNotice')}
                  onClick={() => controller.dismissNotice(notice.id)}
                >
                  <CloseIcon />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
