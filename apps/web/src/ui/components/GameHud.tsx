import type { JSX } from 'preact';
import { config } from '@core/config';
import { formatInteger, formatXlm } from '@core/i18n';
import { useT, useUi } from '../UiContext';
import { formatKeyCode } from '../constants';
import type { MissionHint, UiCatalogs } from '../models';
import { CloseIcon } from './Icon';
import { Minimap } from './Minimap';

type Translate = (key: string, values?: Readonly<Record<string, string | number>>) => string;

function badgeName(
  controller: { readonly catalogs: UiCatalogs },
  badgeId: string,
  t: Translate,
): string {
  const badge = controller.catalogs.badges?.find((entry) => entry.id === badgeId);
  return badge ? t(badge.nameKey) : badgeId;
}

function HintTarget({
  hint,
  player,
  t,
}: {
  readonly hint: MissionHint;
  readonly player: { readonly x: number; readonly z: number };
  readonly t: Translate;
}): JSX.Element {
  const dx = hint.x - player.x;
  const dz = hint.z - player.z;
  const bearing = Math.atan2(dx, -dz);
  return (
    <div class="hud-hint-target" data-testid="mission-hint-marker">
      <span class="hud-hint-target__arrow" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" style={{ transform: `rotate(${bearing}rad)` }}>
          <path d="M12 2 20 20 12 16 4 20Z" fill="currentColor" />
        </svg>
      </span>
      <span class="hud-hint-target__text">
        <span class="hud-hint-target__label">{t(hint.labelKey)}</span>
        {hint.shortHintKey !== null ? (
          <span class="hud-hint-target__short" data-testid="mission-short-hint">
            {t(hint.shortHintKey)}
          </span>
        ) : null}
      </span>
    </div>
  );
}

export function GameHud(): JSX.Element {
  const { controller, store, NearbyContracts } = useUi();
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
  const hint = controller.missionHint.value;
  const hintDistance =
    hint !== null
      ? Math.hypot(hint.x - controller.playerPosition.value.x, hint.z - controller.playerPosition.value.z)
      : null;
  const showFullHint = hintDistance === null || hintDistance <= config.missions.hintNearDistance;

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
        {NearbyContracts ? <NearbyContracts /> : null}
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
            {hint !== null ? (
              <HintTarget
                hint={hint}
                player={controller.playerPosition.value}
                t={t}
              />
            ) : null}
            {showFullHint && activeMission.descriptionKey ? (
              <span class="hud-mission__hint">{t(activeMission.descriptionKey)}</span>
            ) : null}
          </>
        ) : (
          <span class="hud-mission__hint">{t('hud.noMission')}</span>
        )}
      </section>

      {controller.badgeCelebration.value !== null ? (
        <div class="hud-badge-celebration" role="status" data-testid="badge-celebration">
          <span class="hud-badge-celebration__text">
            {t('hud.badgeCelebration', {
              name: badgeName(controller, controller.badgeCelebration.value.badgeId, t),
            })}
          </span>
          <button
            type="button"
            class="icon-button"
            aria-label={t('hud.dismissNotice')}
            onClick={() => controller.dismissBadgeCelebration()}
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}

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
