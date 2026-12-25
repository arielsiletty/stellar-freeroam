import type { JSX } from 'preact';
import { config } from '@core/config';
import { formatInteger, formatXlm } from '@core/i18n';
import { useT, useUi } from '../UiContext';
import { DISTRICT_ORDER, formatKeyCode } from '../constants';
import type { MissionHint, PlayerMode, UiCatalogs } from '../models';
import { CloseIcon } from './Icon';
import { Minimap } from './Minimap';

type Translate = (key: string, values?: Readonly<Record<string, string | number>>) => string;

const HUD_ASSET_BASE = import.meta.env.BASE_URL || '/';

const CARDINALS = [
  { key: 'hud.compass.n', angle: 0, cardinal: true },
  { key: 'hud.compass.ne', angle: 45, cardinal: false },
  { key: 'hud.compass.e', angle: 90, cardinal: true },
  { key: 'hud.compass.se', angle: 135, cardinal: false },
  { key: 'hud.compass.s', angle: 180, cardinal: true },
  { key: 'hud.compass.sw', angle: 225, cardinal: false },
  { key: 'hud.compass.w', angle: 270, cardinal: true },
  { key: 'hud.compass.nw', angle: 315, cardinal: false },
] as const;

function cardinalAt(angle: number): boolean {
  for (let i = 0; i < CARDINALS.length; i += 1) {
    if (CARDINALS[i]?.angle === angle) return true;
  }
  return false;
}

function relativeAngle(angle: number, heading: number): number {
  return ((angle - heading + 540) % 360) - 180;
}

function Compass(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const heading = controller.cameraHeading.value;
  const headingDeg = (((heading * 180) / Math.PI) % 360 + 360) % 360;
  const halfWindow = config.exploration.compassWindowDeg;
  const tickStep = config.exploration.compassTickDeg;

  const items: JSX.Element[] = [];
  for (const cardinal of CARDINALS) {
    const delta = relativeAngle(cardinal.angle, headingDeg);
    if (Math.abs(delta) > halfWindow) continue;
    const left = 50 + (delta / halfWindow) * 50;
    items.push(
      <span
        key={cardinal.key}
        class={`hud-compass__label${cardinal.cardinal ? ' is-cardinal' : ''}`}
        style={{ left: `${left}%` }}
      >
        {t(cardinal.key)}
      </span>,
    );
  }
  for (let angle = 0; angle < 360; angle += tickStep) {
    if (cardinalAt(angle)) continue;
    const delta = relativeAngle(angle, headingDeg);
    if (Math.abs(delta) > halfWindow) continue;
    const left = 50 + (delta / halfWindow) * 50;
    items.push(
      <span
        key={`tick-${angle}`}
        class="hud-compass__tick"
        style={{ left: `${left}%` }}
        aria-hidden="true"
      />,
    );
  }

  return (
    <div
      class="hud-compass"
      role="img"
      aria-label={t('hud.compassLabel')}
      data-testid="hud-compass"
      data-heading={Math.round(headingDeg)}
    >
      <div class="hud-compass__strip">{items}</div>
      <span class="hud-compass__pointer" aria-hidden="true" />
    </div>
  );
}

function actionHints(
  mode: PlayerMode,
  bindings: Readonly<Record<string, string>>,
): { readonly keyCode: string; readonly labelKey: string }[] {
  const flyKey = formatKeyCode(bindings['fly'] ?? 'KeyF');
  const mountKey = formatKeyCode(bindings['mount'] ?? 'KeyR');
  const jumpKey = formatKeyCode(bindings['jump'] ?? 'Space');
  const runKey = formatKeyCode(bindings['run'] ?? 'ShiftLeft');
  if (mode === 'flying') {
    return [
      { keyCode: flyKey, labelKey: 'hud.action.land' },
      { keyCode: jumpKey, labelKey: 'hud.action.ascend' },
      { keyCode: runKey, labelKey: 'hud.action.descend' },
    ];
  }
  if (mode === 'riding') {
    return [{ keyCode: mountKey, labelKey: 'hud.action.dismount' }];
  }
  return [
    { keyCode: flyKey, labelKey: 'hud.action.fly' },
    { keyCode: mountKey, labelKey: 'hud.action.mount' },
  ];
}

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
  const mode = controller.playerMode.value;
  const place = controller.currentPlace.value;
  const placeLabel = place === null ? t('hud.wilds') : t(`district.${place}.name`);
  const discovered = controller.discoveredPlaces.value.length;
  const totalPlaces = DISTRICT_ORDER.length;
  const hints = actionHints(mode, bindings);

  const performanceMode = controller.performanceMode.value;

  return (
    <div class="hud">
      <div class="hud-vignette" aria-hidden="true" />
      <p class="sr-only" data-testid="world-limitation">
        {t('a11y.worldDescription')}
      </p>
      <Compass />

      <div class="hud-discoveries" aria-label={t('hud.discoveriesLabel')}>
        <span class="hud-discoveries__place" data-testid="hud-place">
          {placeLabel}
        </span>
        <span class="hud-discoveries__count" data-testid="hud-discoveries">
          {t('hud.discoveriesValue', { found: discovered, total: totalPlaces })}
        </span>
      </div>

      <section class="hud-panel hud-top-left" aria-label={t('hud.walletLabel')}>
        <div class="hud-brand">
          <img
            class="hud-brand__logo"
            src={`${HUD_ASSET_BASE}brand/logo-384.png`}
            alt={t('app.name')}
            width="384"
            height="256"
          />
        </div>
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
        <div class="hud-status" aria-label={t('hud.statusLabel')}>
          <span class="hud-status__mode" data-testid="hud-mode">
            {t(`hud.mode.${mode}`)}
          </span>
          {performanceMode === '30' ? (
            <span class="hud-performance" data-testid="hud-performance" role="status">
              {t('hud.performance30')}
            </span>
          ) : null}
          <span class="hud-status__actions" data-testid="hud-action-hint">
            {hints.map((entry) => (
              <span key={entry.labelKey} class="hud-status__action">
                <kbd class="keycap">{entry.keyCode}</kbd>
                <span>{t(entry.labelKey)}</span>
              </span>
            ))}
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
            <span class="hud-notifications__empty" data-testid="hud-notifications-empty">
              {t('hud.noNotifications')}
            </span>
          ) : (
            notices.map((notice) => (
              <div
                key={notice.id}
                class={`tx-notice tx-notice--${notice.level}`}
                role="status"
                data-testid="tx-notice"
                data-cue={
                  notice.state === 'success'
                    ? 'success'
                    : notice.state === 'failed' ||
                        notice.state === 'timeout' ||
                        notice.state === 'unknown' ||
                        notice.level === 'error'
                      ? 'fail'
                      : notice.level === 'warn'
                        ? 'warn'
                        : 'info'
                }
              >
                <span
                  class="tx-notice__cue"
                  aria-hidden="true"
                  data-cue={
                    notice.state === 'success'
                      ? 'success'
                      : notice.state === 'failed' ||
                          notice.state === 'timeout' ||
                          notice.state === 'unknown' ||
                          notice.level === 'error'
                        ? 'fail'
                        : notice.level === 'warn'
                          ? 'warn'
                          : 'info'
                  }
                >
                  {notice.state === 'success'
                    ? '✓'
                    : notice.state === 'failed' ||
                        notice.state === 'timeout' ||
                        notice.state === 'unknown' ||
                        notice.level === 'error'
                      ? '✕'
                      : notice.level === 'warn'
                        ? '!'
                        : '•'}
                </span>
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
