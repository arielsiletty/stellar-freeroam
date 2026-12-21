import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { config, type DistrictKey } from '@core/config';
import { useT, useUi } from '../UiContext';
import { DISTRICT_ORDER } from '../constants';
import { CloseIcon, DistrictIcon } from '../components/Icon';
import { worldToMapPercent } from '../components/Minimap';

export function MapScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const destination = controller.destination.value;
  const position = controller.playerPosition.value;
  const [selectedKey, setSelectedKey] = useState<DistrictKey>(destination !== null ? (destination as DistrictKey) : 'friendbot');

  const anchors = config.districts.anchors;
  const selected = anchors.find((anchor) => anchor.key === selectedKey) ?? anchors[0];
  const player = worldToMapPercent(position.x, position.z);

  return (
    <section class="screen overlay-screen map-screen" data-screen="map">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel map-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('map.title')}</h1>
            <p class="panel-hint">{t('map.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            <CloseIcon />
            {t('common.close')}
          </button>
        </header>

        <div class="map-layout">
          <div class="map-canvas" role="group" aria-label={t('map.planLabel')}>
            <svg class="map-canvas__plan" viewBox="0 0 320 320" aria-hidden="true">
              <rect x="4" y="4" width="312" height="312" rx="20" class="map-plan__ground" />
              <path d="M160 10V310M10 160H310" class="map-plan__road" />
              <circle cx="160" cy="160" r="88" class="map-plan__ring" />
              <circle cx="160" cy="160" r="12" class="map-plan__plaza" />
              <text x="16" y="24" class="map-plan__label">
                N
              </text>
            </svg>
            {DISTRICT_ORDER.map((key) => {
              const anchor = anchors.find((entry) => entry.key === key);
              if (!anchor) return null;
              const point = worldToMapPercent(anchor.x, anchor.z);
              const isDestination = destination === key;
              const isSelected = selectedKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  class={`map-marker map-marker--${key}${anchor.locked ? ' is-locked' : ''}${isSelected ? ' is-selected' : ''}${isDestination ? ' is-destination' : ''}`}
                  style={{ left: `${point.left}%`, top: `${point.top}%` }}
                  aria-pressed={isSelected}
                  aria-label={t('map.markerLabel', { name: t(`district.${key}.name`) })}
                  onClick={() => setSelectedKey(key)}
                >
                  <span class="map-marker__icon">
                    <DistrictIcon district={key} />
                  </span>
                  <span class="map-marker__name">{t(`district.${key}.name`)}</span>
                </button>
              );
            })}
            <span
              class="map-player"
              style={{ left: `${player.left}%`, top: `${player.top}%` }}
              role="img"
              aria-label={t('map.playerLabel')}
              data-testid="map-player"
            >
              <span class="map-player__dot" aria-hidden="true" />
            </span>
          </div>

          <div class="map-side">
            {selected ? (
              <article class={`district-card${selected.locked ? ' is-locked' : ''}`} data-testid="map-selected">
                <div class="district-card__header">
                  <span class={`district-card__icon district-card__icon--${selected.key}`}>
                    <DistrictIcon district={selected.key} />
                  </span>
                  <div>
                    <h2 class="panel-title">{t(`district.${selected.key}.name`)}</h2>
                    <span class="hud-panel__eyebrow">{t(`district.${selected.key}.role`)}</span>
                  </div>
                </div>
                <p class="panel-hint">{t(`district.${selected.key}.description`)}</p>
                {selected.locked ? (
                  <p class="locked-note" role="note">
                    {t('map.lockedHint')}
                  </p>
                ) : null}
                <div class="panel-actions">
                  {destination === selected.key ? (
                    <button
                      type="button"
                      class="button button--secondary button--small"
                      onClick={() => controller.clearDestination()}
                    >
                      {t('map.clearDestination')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="button button--primary button--small"
                      disabled={selected.locked}
                      onClick={() => controller.setDestination(selected.key)}
                    >
                      {t('map.setDestination')}
                    </button>
                  )}
                </div>
              </article>
            ) : null}

            <div class="map-destination" role="status" data-testid="map-destination">
              <span class="hud-panel__eyebrow">{t('map.destinationLabel')}</span>
              <span>
                {destination !== null
                  ? t('map.destinationActive', { name: t(`district.${destination}.name`) })
                  : t('map.noDestination')}
              </span>
            </div>

            <ul class="map-list" aria-label={t('map.districtListLabel')}>
              {DISTRICT_ORDER.map((key) => {
                const anchor = anchors.find((entry) => entry.key === key);
                if (!anchor) return null;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      class="map-list__item"
                      aria-current={selectedKey === key ? 'true' : undefined}
                      onClick={() => setSelectedKey(key)}
                    >
                      <span class={`map-list__swatch map-list__swatch--${key}`} aria-hidden="true" />
                      <span>{t(`district.${key}.name`)}</span>
                      {anchor.locked ? <span class="map-list__lock">{t('map.locked')}</span> : null}
                      {destination === key ? <span class="map-list__dest">{t('map.destinationLabel')}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
