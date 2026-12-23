import type { JSX } from 'preact';
import { useT } from '@ui/UiContext';
import type { WorkshopRuntime } from '../runtime';
import { formatSorobanValue } from '../templates';

export interface NearbyContractValuesProps {
  readonly workshop: WorkshopRuntime;
}

/**
 * Live values for deployed contracts whose buildings stand within 30 m of the
 * player. Reads are ledger-cached by `NearbyContractCache`; this component only
 * renders the reactive snapshot.
 */
export function NearbyContractValues({
  workshop,
}: NearbyContractValuesProps): JSX.Element | null {
  const t = useT();
  const values = workshop.nearby.value;
  if (values.length === 0) return null;
  const templates = workshop.templates.value;
  return (
    <section
      class="hud-panel hud-nearby"
      aria-label={t('workshop.nearby.label')}
      data-testid="nearby-contracts"
    >
      <span class="hud-panel__eyebrow">{t('workshop.nearby.label')}</span>
      <div class="hud-nearby__list">
        {values.map((entry) => {
          const template = templates.find((candidate) => candidate.id === entry.templateId);
          const name = template ? t(template.nameKey) : entry.templateId;
          return (
            <div
              class="hud-nearby__row"
              key={entry.contractId}
              data-testid={`nearby-contract-${entry.contractId}`}
            >
              <span class="hud-nearby__name">{name}</span>
              {entry.errorKey !== undefined ? (
                <span class="hud-nearby__value hud-nearby__value--error">
                  {t(entry.errorKey)}
                </span>
              ) : (
                <strong class="hud-nearby__value">
                  {formatSorobanValue(entry.value)}
                </strong>
              )}
              <span class="hud-nearby__distance">
                {t('workshop.nearby.distance', { value: Math.round(entry.distance) })}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
