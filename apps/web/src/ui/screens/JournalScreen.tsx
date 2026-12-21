import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';
import { CloseIcon } from '../components/Icon';

export function JournalScreen(): JSX.Element {
  const { controller, store } = useUi();
  const t = useT();
  const missions = controller.catalogs.missions ?? [];
  const badges = controller.catalogs.badges ?? [];
  const progress = store.missions.value;
  const tracked = controller.trackedMissionId.value;
  const completed = new Set(progress.completed);
  const activeId = tracked ?? progress.active;

  const chapters = new Map<number, typeof missions>();
  for (const mission of missions) {
    const list = chapters.get(mission.chapter);
    if (list) (list as typeof missions[number][]).push(mission);
    else chapters.set(mission.chapter, [mission]);
  }
  const sortedChapters = [...chapters.entries()].sort((a, b) => a[0] - b[0]);

  const activeMission = activeId !== null ? missions.find((mission) => mission.id === activeId) : undefined;

  return (
    <section class="screen overlay-screen journal-screen" data-screen="journal">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel journal-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('journal.title')}</h1>
            <p class="panel-hint">{t('journal.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            <CloseIcon />
            {t('common.close')}
          </button>
        </header>

        <div class="journal-active" data-testid="journal-active">
          <span class="hud-panel__eyebrow">{t('journal.activeLabel')}</span>
          {activeMission ? (
            <>
              <strong class="journal-active__title">{t(activeMission.titleKey)}</strong>
              {activeMission.descriptionKey ? (
                <p class="panel-hint">{t(activeMission.descriptionKey)}</p>
              ) : null}
              <span class="badge-chip">
                {completed.has(activeMission.id) ? t('journal.status.completed') : t('journal.status.active')}
              </span>
            </>
          ) : (
            <p class="panel-hint">{t('journal.noActive')}</p>
          )}
        </div>

        <div class="journal-body">
          <div class="journal-chapters">
            {sortedChapters.length === 0 ? (
              <p class="panel-hint">{t('journal.empty')}</p>
            ) : (
              sortedChapters.map(([chapter, list]) => (
                <section key={chapter} class="journal-chapter" aria-labelledby={`journal-chapter-${chapter}`}>
                  <h2 id={`journal-chapter-${chapter}`} class="settings-section__title">
                    {t('journal.chapter', { chapter })}
                  </h2>
                  <ul class="journal-mission-list">
                    {list.map((mission) => {
                      const isCompleted = completed.has(mission.id);
                      const requirementsMet = mission.requires.every((id) => completed.has(id));
                      const locked = !isCompleted && !requirementsMet;
                      const isActive = mission.id === activeId;
                      const isTracked = mission.id === tracked;
                      return (
                        <li
                          key={mission.id}
                          class={`journal-mission${isCompleted ? ' is-completed' : ''}${isActive ? ' is-active' : ''}${locked ? ' is-locked' : ''}`}
                          data-testid={`journal-mission-${mission.id}`}
                        >
                          <div class="journal-mission__info">
                            <span class="journal-mission__title">{t(mission.titleKey)}</span>
                            {mission.descriptionKey ? (
                              <span class="journal-mission__desc">{t(mission.descriptionKey)}</span>
                            ) : null}
                            <span class="journal-mission__status">
                              {isCompleted
                                ? t('journal.status.completed')
                                : locked
                                  ? t('journal.status.locked')
                                  : isTracked
                                    ? t('journal.status.tracked')
                                    : progress.active === mission.id
                                      ? t('journal.status.active')
                                      : t('journal.status.available')}
                            </span>
                          </div>
                          {!isCompleted && !locked ? (
                            <button
                              type="button"
                              class={`button button--small ${isTracked ? 'button--primary' : 'button--secondary'}`}
                              aria-pressed={isTracked}
                              onClick={() => controller.setTrackedMission(isTracked ? null : mission.id)}
                            >
                              {isTracked ? t('journal.untrack') : t('journal.track')}
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
          </div>

          <aside class="journal-badges" aria-labelledby="journal-badges-heading">
            <h2 id="journal-badges-heading" class="settings-section__title">
              {t('journal.badgesTitle')}
            </h2>
            {badges.length === 0 ? (
              <p class="panel-hint">{t('journal.noBadges')}</p>
            ) : (
              <ul class="badge-grid">
                {badges.map((badge) => {
                  const earned = progress.badges.includes(badge.id);
                  return (
                    <li
                      key={badge.id}
                      class={`badge-tile${earned ? ' is-earned' : ' is-locked'}`}
                      data-earned={earned ? 'true' : 'false'}
                    >
                      <span class="badge-tile__mark" aria-hidden="true" />
                      <span class="badge-tile__name">{t(badge.nameKey)}</span>
                      <span class="badge-tile__status">
                        {earned ? t('journal.badgeEarned') : t('journal.badgeLocked')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
