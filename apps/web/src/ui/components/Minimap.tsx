import type { JSX } from 'preact';
import { config } from '@core/config';
import { useT, useUi } from '../UiContext';
import { DISTRICT_ORDER } from '../constants';

/** Map world X/Z to a percentage inside the city plan (north = -Z at top). */
export function worldToMapPercent(x: number, z: number): { readonly left: number; readonly top: number } {
  const half = config.world.citySize / 2;
  const left = Math.min(100, Math.max(0, ((x + half) / config.world.citySize) * 100));
  const top = Math.min(100, Math.max(0, ((z + half) / config.world.citySize) * 100));
  return { left, top };
}

export function Minimap(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const position = controller.playerPosition.value;
  const anchors = config.districts.anchors;
  const player = worldToMapPercent(position.x, position.z);
  const hint = controller.missionHint.value;
  const hintPoint = hint !== null ? worldToMapPercent(hint.x, hint.z) : null;
  return (
    <div class="minimap" role="img" aria-label={t('hud.minimapLabel')}>
      <svg viewBox="0 0 120 120" class="minimap__svg" aria-hidden="true">
        <rect x="2" y="2" width="116" height="116" rx="12" class="minimap__ground" />
        <path d="M60 6V114M6 60H114" class="minimap__road" />
        {hintPoint !== null ? (
          <circle
            cx={(hintPoint.left / 100) * 120}
            cy={(hintPoint.top / 100) * 120}
            r="7"
            class="minimap__hint"
          />
        ) : null}
        {DISTRICT_ORDER.map((key) => {
          const anchor = anchors.find((entry) => entry.key === key);
          if (!anchor) return null;
          const point = worldToMapPercent(anchor.x, anchor.z);
          return (
            <circle
              key={key}
              cx={(point.left / 100) * 120}
              cy={(point.top / 100) * 120}
              r={anchor.locked ? 3 : 4}
              class={`minimap__district minimap__district--${key}${anchor.locked ? ' is-locked' : ''}${controller.destination.value === key ? ' is-destination' : ''}`}
            />
          );
        })}
        <circle
          cx={(player.left / 100) * 120}
          cy={(player.top / 100) * 120}
          r="4.5"
          class="minimap__player"
        />
      </svg>
      <span class="minimap__north" aria-hidden="true">
        {t('hud.north')}
      </span>
    </div>
  );
}
