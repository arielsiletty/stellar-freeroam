import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';

/** Modal offer shown when a live testnet reset leaves saved progress without an account. */
export function ResetOfferDialog(): JSX.Element | null {
  const { controller } = useUi();
  const t = useT();
  if (!controller.testnetResetOffer.value) return null;
  return (
    <div class="hud-reset" data-testid="testnet-reset-offer">
      <div
        class="hud-reset__panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-offer-title"
      >
        <h2 id="reset-offer-title" class="panel-title">
          {t('reset.title')}
        </h2>
        <p class="panel-hint">{t('reset.body')}</p>
        <div class="panel-actions">
          <button
            type="button"
            class="button button--ghost"
            onClick={() => controller.dismissTestnetReset()}
          >
            {t('reset.dismiss')}
          </button>
          <button
            type="button"
            class="button button--primary"
            onClick={() => controller.restartAdventure()}
          >
            {t('reset.newAdventure')}
          </button>
        </div>
      </div>
    </div>
  );
}
