import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useT, useUi } from '../UiContext';
import {
  CHARACTER_ACCESSORIES,
  CHARACTER_COLORS,
  DEFAULT_CHARACTER_COLOR,
  NICKNAME_MAX_LENGTH,
} from '../constants';
import { StarMark } from '../components/Icon';

function colorHex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function OnboardingScreen(): JSX.Element {
  const { controller, store } = useUi();
  const t = useT();
  const currentProfile = store.player.value;
  const initialColor = CHARACTER_COLORS.some((entry) => entry.color === currentProfile.bodyColor)
    ? currentProfile.bodyColor
    : DEFAULT_CHARACTER_COLOR;
  const initialAccessory = CHARACTER_ACCESSORIES.some(
    (entry) => entry.id === currentProfile.accessory,
  )
    ? currentProfile.accessory
    : 'none';
  const [nickname, setNickname] = useState(currentProfile.nickname);
  const [bodyColor, setBodyColor] = useState(initialColor);
  const [accessory, setAccessory] = useState(initialAccessory);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const submit = (): void => {
    const trimmed = nickname.trim();
    if (trimmed.length === 0) {
      setErrorKey('onboarding.nicknameRequired');
      return;
    }
    setErrorKey(null);
    controller.completeOnboarding({ nickname: trimmed, bodyColor, accessory });
  };

  return (
    <section class="screen onboarding-screen" data-screen="onboarding">
      <div class="panel onboarding-panel">
        <img
          class="brand-lockup"
          src={`${import.meta.env.BASE_URL || '/'}brand/logo-384.png`}
          alt={t('app.name')}
          width="384"
          height="256"
        />
        <header class="panel-header">
          <div>
            <span class="hud-panel__eyebrow">{t('onboarding.eyebrow')}</span>
            <h1 class="screen-title">{t('onboarding.title')}</h1>
            <p class="panel-hint">{t('onboarding.subtitle')}</p>
          </div>
          <button
            type="button"
            class="button button--ghost button--small"
            onClick={() => controller.back()}
          >
            {t('common.back')}
          </button>
        </header>

        <form
          class="onboarding-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label class="field">
            <span class="field__label">{t('onboarding.nicknameLabel')}</span>
            <input
              type="text"
              class="text-input"
              value={nickname}
              maxLength={NICKNAME_MAX_LENGTH}
              placeholder={t('onboarding.nicknamePlaceholder')}
              autoComplete="off"
              onInput={(event) => {
                setNickname((event.currentTarget as HTMLInputElement).value);
                if (errorKey !== null) setErrorKey(null);
              }}
            />
            <span class="field__hint">{t('onboarding.nicknameHint')}</span>
          </label>
          {errorKey !== null ? (
            <p class="form-error" role="alert">
              {t(errorKey)}
            </p>
          ) : null}

          <fieldset class="field field--group">
            <legend class="field__label">{t('onboarding.colorLabel')}</legend>
            <div class="color-grid">
              {CHARACTER_COLORS.map((option) => {
                const selected = option.color === bodyColor;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={t(option.labelKey)}
                    class={`color-swatch${selected ? ' is-selected' : ''}`}
                    style={{ backgroundColor: colorHex(option.color) }}
                    onClick={() => setBodyColor(option.color)}
                  >
                    <span class="color-swatch__check" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label class="field">
            <span class="field__label">{t('onboarding.accessoryLabel')}</span>
            <select
              class="select-input"
              value={accessory}
              onChange={(event) => setAccessory((event.currentTarget as HTMLSelectElement).value)}
            >
              {CHARACTER_ACCESSORIES.map((option) => (
                <option key={option.id} value={option.id}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </label>

          <div class="notice-panel">
            <StarMark small />
            <p>{t('onboarding.walletNotice')}</p>
          </div>

          <div class="panel-actions">
            <button type="submit" class="button button--primary button--large">
              {t('onboarding.start')}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
