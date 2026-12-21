import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { InputAction } from '@core/input';
import type { PixelRatioSetting, QualityTierSetting, TextScale } from '@core/store';
import { copyToClipboard, useT, useUi } from '../UiContext';
import {
  AUDIO_STEP,
  DISPLAY_KEY_BY_ACTION,
  INPUT_ACTIONS,
  SECRET_NOTICE_MS,
  SENSITIVITY_MAX,
  SENSITIVITY_MIN,
  SENSITIVITY_STEP,
  formatKeyCode,
} from '../constants';

const QUALITY_OPTIONS: readonly QualityTierSetting[] = ['auto', 'low', 'medium', 'high'];
const PIXEL_RATIO_OPTIONS: readonly PixelRatioSetting[] = ['auto', '0.75', '1', '1.5', '2'];
const TEXT_SCALE_OPTIONS: readonly { readonly value: TextScale; readonly key: string }[] = [
  { value: 1, key: 'settings.textScale.100' },
  { value: 1.25, key: 'settings.textScale.125' },
  { value: 1.5, key: 'settings.textScale.150' },
];

export function SettingsScreen(): JSX.Element {
  const { controller, store, clipboard } = useUi();
  const t = useT();
  const settings = store.settings.value;
  const locale = settings.locale;
  const [capturing, setCapturing] = useState<InputAction | null>(null);
  const [showAddress, setShowAddress] = useState(false);
  const [secretStage, setSecretStage] = useState<'idle' | 'warn' | 'copied' | 'failed'>('idle');
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const secretTimer = useRef<number | null>(null);

  useEffect(() => {
    if (capturing === null || typeof window === 'undefined') return;
    const listener = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape' || event.key === 'Escape') {
        setCapturing(null);
        return;
      }
      const bindings = { ...store.settings.value.controls.bindings, [capturing]: event.code };
      store.patchSettings({ controls: { bindings } });
      setCapturing(null);
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [capturing, store]);

  useEffect(() => {
    return () => {
      if (secretTimer.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(secretTimer.current);
      }
    };
  }, []);

  const address = controller.accountAdapter?.getAddress?.() ?? store.wallet.value.address;

  const copySecret = async (): Promise<void> => {
    const secret = controller.accountAdapter?.getSecret?.() ?? null;
    if (secret === null || secret.length === 0) {
      setSecretStage('failed');
      return;
    }
    const ok = await copyToClipboard(secret, clipboard);
    if (!ok) {
      setSecretStage('failed');
      return;
    }
    setSecretStage('copied');
    if (typeof window !== 'undefined') {
      if (secretTimer.current !== null) window.clearTimeout(secretTimer.current);
      secretTimer.current = window.setTimeout(() => {
        setSecretStage('idle');
        secretTimer.current = null;
      }, SECRET_NOTICE_MS);
    }
  };

  return (
    <section class="screen overlay-screen settings-screen" data-screen="settings">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel settings-panel">
        <header class="panel-header">
          <h1 class="screen-title">{t('settings.title')}</h1>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            {t('common.back')}
          </button>
        </header>

        <div class="settings-sections">
          <section class="settings-section" aria-labelledby="settings-graphics-heading">
            <h2 id="settings-graphics-heading" class="settings-section__title">
              {t('settings.section.graphics')}
            </h2>
            <label class="field">
              <span class="field__label">{t('settings.quality')}</span>
              <select
                name="quality"
                class="select-input"
                value={settings.graphics.quality}
                onChange={(event) => {
                  const value = (event.currentTarget as HTMLSelectElement).value as QualityTierSetting;
                  store.patchSettings({ graphics: { quality: value } });
                }}
              >
                {QUALITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {t(`settings.quality.${option}`)}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span class="field__label">{t('settings.pixelRatio')}</span>
              <select
                name="pixelRatio"
                class="select-input"
                value={settings.graphics.pixelRatio}
                onChange={(event) => {
                  const value = (event.currentTarget as HTMLSelectElement).value as PixelRatioSetting;
                  store.patchSettings({ graphics: { pixelRatio: value } });
                }}
              >
                {PIXEL_RATIO_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option === 'auto'
                      ? t('settings.pixelRatio.auto')
                      : t('settings.pixelRatio.option', { value: option })}
                  </option>
                ))}
              </select>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="shadows"
                checked={settings.graphics.shadows}
                onChange={(event) => {
                  store.patchSettings({ graphics: { shadows: (event.currentTarget as HTMLInputElement).checked } });
                }}
              />
              <span>{t('settings.shadows')}</span>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="showFps"
                checked={settings.graphics.showFps}
                onChange={(event) => {
                  store.patchSettings({ graphics: { showFps: (event.currentTarget as HTMLInputElement).checked } });
                }}
              />
              <span>{t('settings.showFps')}</span>
            </label>
          </section>

          <section class="settings-section" aria-labelledby="settings-audio-heading">
            <h2 id="settings-audio-heading" class="settings-section__title">
              {t('settings.section.audio')}
            </h2>
            {(
              [
                { key: 'master', labelKey: 'settings.audio.master', value: settings.audio.master },
                { key: 'music', labelKey: 'settings.audio.music', value: settings.audio.music },
                { key: 'sfx', labelKey: 'settings.audio.sfx', value: settings.audio.sfx },
              ] as const
            ).map((entry) => (
              <label key={entry.key} class="field">
                <span class="field__label">
                  {t(entry.labelKey)}{' '}
                  <span class="field__value">
                    {t('settings.percentValue', { value: Math.round(entry.value * 100) })}
                  </span>
                </span>
                <input
                  type="range"
                  name={`audio-${entry.key}`}
                  min={0}
                  max={1}
                  step={AUDIO_STEP}
                  value={entry.value}
                  aria-valuetext={t('settings.percentValue', { value: Math.round(entry.value * 100) })}
                  onChange={(event) => {
                    const value = Number((event.currentTarget as HTMLInputElement).value);
                    store.patchSettings({ audio: { [entry.key]: value } });
                  }}
                />
              </label>
            ))}
          </section>

          <section class="settings-section" aria-labelledby="settings-controls-heading">
            <h2 id="settings-controls-heading" class="settings-section__title">
              {t('settings.section.controls')}
            </h2>
            <p class="panel-hint">
              {capturing !== null ? t('settings.pressKeyHint') : t('settings.bindingsHint')}
            </p>
            <div class="binding-grid">
              {INPUT_ACTIONS.map((action) => {
                const isCapturing = capturing === action;
                return (
                  <div key={action} class="binding-row">
                    <span class="field__label">{t(DISPLAY_KEY_BY_ACTION[action])}</span>
                    <button
                      type="button"
                      class={`key-button${isCapturing ? ' is-capturing' : ''}`}
                      aria-label={t('settings.remapAction', {
                        action: t(DISPLAY_KEY_BY_ACTION[action]),
                      })}
                      onClick={() => setCapturing(isCapturing ? null : action)}
                    >
                      {isCapturing
                        ? t('settings.pressKey')
                        : formatKeyCode(settings.controls.bindings[action] ?? '')}
                    </button>
                  </div>
                );
              })}
            </div>
            <label class="field">
              <span class="field__label">
                {t('settings.sensitivity')}{' '}
                <span class="field__value">{settings.controls.sensitivity.toFixed(2)}</span>
              </span>
              <input
                type="range"
                name="sensitivity"
                min={SENSITIVITY_MIN}
                max={SENSITIVITY_MAX}
                step={SENSITIVITY_STEP}
                value={settings.controls.sensitivity}
                onChange={(event) => {
                  const value = Number((event.currentTarget as HTMLInputElement).value);
                  store.patchSettings({ controls: { sensitivity: value } });
                }}
              />
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="invertY"
                checked={settings.controls.invertY}
                onChange={(event) => {
                  store.patchSettings({ controls: { invertY: (event.currentTarget as HTMLInputElement).checked } });
                }}
              />
              <span>{t('settings.invertY')}</span>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="toggleRun"
                checked={settings.controls.toggleRun}
                onChange={(event) => {
                  store.patchSettings({ controls: { toggleRun: (event.currentTarget as HTMLInputElement).checked } });
                }}
              />
              <span>{t('settings.toggleRun')}</span>
            </label>
          </section>

          <section class="settings-section" aria-labelledby="settings-language-heading">
            <h2 id="settings-language-heading" class="settings-section__title">
              {t('settings.section.language')}
            </h2>
            <div class="segmented" role="group" aria-label={t('language.label')}>
              <button
                type="button"
                class={`chip${locale === 'id' ? ' is-active' : ''}`}
                aria-pressed={locale === 'id'}
                onClick={() => controller.setLocale('id')}
              >
                {t('language.id')}
              </button>
              <button
                type="button"
                class={`chip${locale === 'en' ? ' is-active' : ''}`}
                aria-pressed={locale === 'en'}
                onClick={() => controller.setLocale('en')}
              >
                {t('language.en')}
              </button>
            </div>
          </section>

          <section class="settings-section" aria-labelledby="settings-accessibility-heading">
            <h2 id="settings-accessibility-heading" class="settings-section__title">
              {t('settings.section.accessibility')}
            </h2>
            <div class="field field--group">
              <span class="field__label">{t('settings.textSize')}</span>
              <div class="segmented" role="group" aria-label={t('settings.textSize')}>
                {TEXT_SCALE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    class={`chip${settings.accessibility.textScale === option.value ? ' is-active' : ''}`}
                    aria-pressed={settings.accessibility.textScale === option.value}
                    onClick={() => store.patchSettings({ accessibility: { textScale: option.value } })}
                  >
                    {t(option.key)}
                  </button>
                ))}
              </div>
            </div>
            <label class="check-field">
              <input
                type="checkbox"
                name="reduceMotion"
                checked={settings.accessibility.reduceMotion}
                onChange={(event) => {
                  store.patchSettings({
                    accessibility: { reduceMotion: (event.currentTarget as HTMLInputElement).checked },
                  });
                }}
              />
              <span>{t('settings.reduceMotion')}</span>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="highContrast"
                checked={settings.accessibility.highContrast}
                onChange={(event) => {
                  store.patchSettings({
                    accessibility: { highContrast: (event.currentTarget as HTMLInputElement).checked },
                  });
                }}
              />
              <span>{t('settings.highContrast')}</span>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="visualSoundCues"
                checked={settings.accessibility.visualSoundCues}
                onChange={(event) => {
                  store.patchSettings({
                    accessibility: { visualSoundCues: (event.currentTarget as HTMLInputElement).checked },
                  });
                }}
              />
              <span>{t('settings.visualSoundCues')}</span>
            </label>
          </section>

          <section class="settings-section" aria-labelledby="settings-account-heading">
            <h2 id="settings-account-heading" class="settings-section__title">
              {t('settings.section.account')}
            </h2>
            <div class="account-block">
              <button
                type="button"
                class="button button--secondary button--small"
                disabled={!address}
                onClick={() => setShowAddress((value) => !value)}
              >
                {showAddress ? t('settings.hideAddress') : t('settings.showAddress')}
              </button>
              {showAddress && address ? (
                <code class="address-value" data-testid="account-address">
                  {address}
                </code>
              ) : null}
              {!address ? <p class="panel-hint">{t('settings.noWallet')}</p> : null}
            </div>

            <div class="account-block">
              {secretStage === 'warn' ? (
                <div class="warning-panel" role="alert">
                  <p>{t('settings.secretWarning')}</p>
                  <div class="panel-actions">
                    <button
                      type="button"
                      class="button button--ghost button--small"
                      onClick={() => setSecretStage('idle')}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      class="button button--danger button--small"
                      onClick={() => {
                        void copySecret();
                      }}
                    >
                      {t('settings.secretConfirm')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  class="button button--secondary button--small"
                  onClick={() => setSecretStage('warn')}
                >
                  {t('settings.copySecret')}
                </button>
              )}
              {secretStage === 'copied' ? (
                <p class="panel-hint" role="status">
                  {t('settings.secretCopied')}
                </p>
              ) : null}
              {secretStage === 'failed' ? (
                <p class="form-error" role="alert">
                  {t('settings.copyFailed')}
                </p>
              ) : null}
            </div>

            <div class="account-block">
              {confirmRestart ? (
                <div class="warning-panel" role="alert">
                  <p>{t('settings.restartConfirm')}</p>
                  <div class="panel-actions">
                    <button
                      type="button"
                      class="button button--ghost button--small"
                      onClick={() => setConfirmRestart(false)}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      class="button button--danger button--small"
                      onClick={() => {
                        setConfirmRestart(false);
                        controller.restartAdventure();
                      }}
                    >
                      {t('settings.restartConfirmButton')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  class="button button--secondary button--small"
                  onClick={() => setConfirmRestart(true)}
                >
                  {t('settings.restartAdventure')}
                </button>
              )}
            </div>

            <div class="account-block">
              {confirmDelete ? (
                <div class="warning-panel" role="alert">
                  <p>{t('settings.deleteConfirm')}</p>
                  <div class="panel-actions">
                    <button
                      type="button"
                      class="button button--ghost button--small"
                      onClick={() => setConfirmDelete(false)}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      class="button button--danger button--small"
                      onClick={() => {
                        setConfirmDelete(false);
                        controller.deleteAllData();
                      }}
                    >
                      {t('settings.deleteConfirmButton')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  class="button button--secondary button--small"
                  onClick={() => setConfirmDelete(true)}
                >
                  {t('settings.deleteData')}
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
