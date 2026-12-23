import type { ComponentType, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { config } from '@core/config';
import type { ScreenId } from '@core/events';
import type { I18n } from '@core/i18n';
import type { Store } from '@core/store';
import type { UiController } from './controller';
import type { UiCatalogs, UiClipboard } from './models';
import { UiProvider } from './UiContext';
import { GamepadNavigator } from './gamepad';
import { GAMEPAD_POLL_MS } from './constants';
import { ActionPanel } from './components/ActionPanel';
import { GameHud } from './components/GameHud';
import { LearningCard } from './components/LearningCard';
import { ResetOfferDialog } from './components/ResetOfferDialog';
import { BootScreen } from './screens/BootScreen';
import { TitleScreen } from './screens/TitleScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { PauseScreen } from './screens/PauseScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { JournalScreen } from './screens/JournalScreen';
import { MapScreen } from './screens/MapScreen';
import { GlossaryScreen } from './screens/GlossaryScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { AboutScreen } from './screens/AboutScreen';
import { OfflineScreen } from './screens/OfflineScreen';
import { WorkshopPlaceholderScreen } from './screens/WorkshopPlaceholderScreen';

export interface UiRootProps {
  readonly controller: UiController;
  readonly i18n?: I18n;
  readonly catalogs?: UiCatalogs;
  readonly clipboard?: UiClipboard;
  /** Disable the gamepad poll timer (tests drive the navigator directly). */
  readonly gamepadPolling?: boolean;
  /** Injected workshop screen (composition root), falling back to a placeholder. */
  readonly renderWorkshop?: () => JSX.Element;
  /** Injected HUD overlay for nearby contract live values. */
  readonly nearbyContracts?: ComponentType;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function renderScreen(
  screen: ScreenId,
  renderWorkshop: (() => JSX.Element) | undefined,
): JSX.Element {
  switch (screen) {
    case 'boot':
      return <BootScreen />;
    case 'title':
      return <TitleScreen />;
    case 'onboarding':
      return <OnboardingScreen />;
    case 'game':
      return <GameHud />;
    case 'pause':
      return <PauseScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'journal':
      return <JournalScreen />;
    case 'map':
      return <MapScreen />;
    case 'glossary':
      return <GlossaryScreen />;
    case 'workshop':
      return renderWorkshop ? renderWorkshop() : <WorkshopPlaceholderScreen />;
    case 'history':
      return <HistoryScreen />;
    case 'about':
      return <AboutScreen />;
    case 'offline':
      return <OfflineScreen />;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return target.getAttribute('role') === 'textbox';
}

/**
 * Preact UI shell mounted over the 3D canvas: screen router, accessibility
 * tokens, global keyboard/gamepad navigation and offline hooks.
 */
export function UiRoot({
  controller,
  i18n = controller.i18n,
  catalogs = controller.catalogs,
  clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined,
  gamepadPolling = true,
  renderWorkshop,
  nearbyContracts,
}: UiRootProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const screen = controller.screen.value;
  const settings = controller.store.settings.value;

  // Settings-driven CSS custom properties and accessibility classes.
  useEffect(() => {
    const root = rootRef.current;
    if (root) {
      root.style.setProperty('--ui-transition-ms', `${config.ui.transitionMs}ms`);
      root.style.setProperty('--ui-base-font', `${config.ui.baseFontSize}px`);
      root.style.setProperty('--ui-text-scale', String(settings.accessibility.textScale));
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = settings.locale;
      document.title = i18n.t('app.name');
    }
  }, [settings.accessibility.textScale, settings.locale, i18n]);

  // Global Esc back-out and in-game menu shortcuts.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape' || event.code === 'Escape') {
        event.preventDefault();
        controller.handleEscape();
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const current = controller.screen.value;
      if (current !== 'game') return;
      const bindings = controller.store.settings.value.controls.bindings;
      if (event.code === bindings['journal']) {
        event.preventDefault();
        controller.navigate('journal');
      } else if (event.code === bindings['map']) {
        event.preventDefault();
        controller.navigate('map');
      } else if (event.code === bindings['pause']) {
        event.preventDefault();
        controller.handleEscape();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controller]);

  // Offline browser event -> offline screen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = (): void => {
      if (controller.screen.value === 'title' || controller.screen.value === 'boot') {
        // Offline at the title screen is surfaced on demand by network actions.
        return;
      }
      controller.openOffline();
    };
    window.addEventListener('offline', onOffline);
    return () => window.removeEventListener('offline', onOffline);
  }, [controller]);

  // Gamepad polling for DOM menu navigation (not coupled to the game loop).
  useEffect(() => {
    if (!gamepadPolling || typeof window === 'undefined') return;
    const navigator = new GamepadNavigator(controller);
    const timer = window.setInterval(() => navigator.poll(), GAMEPAD_POLL_MS);
    return () => window.clearInterval(timer);
  }, [controller, gamepadPolling]);

  // Move focus to the active screen's first control so keyboard users start inside it.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (screen === 'game') return;
    const layer = root.querySelector<HTMLElement>('.screen-layer[data-active="true"]');
    if (!layer) return;
    const preferred = layer.querySelector<HTMLElement>('[data-autofocus]');
    const target = preferred ?? layer.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    if (target) target.focus();
  }, [screen]);

  const rootClass = [
    'ui-root',
    settings.accessibility.reduceMotion || prefersReducedMotion() ? 'reduce-motion' : '',
    settings.accessibility.highContrast ? 'high-contrast' : '',
    `text-scale-${String(settings.accessibility.textScale).replace('.', '-')}`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <UiProvider
      value={{
        controller,
        store: controller.store,
        i18n,
        catalogs,
        clipboard,
        ...(nearbyContracts !== undefined ? { NearbyContracts: nearbyContracts } : {}),
      }}
    >
      <div
        ref={rootRef}
        class={rootClass}
        data-screen={screen}
        data-locale={settings.locale}
        style={{ '--ui-transition-ms': `${config.ui.transitionMs}ms` }}
      >
        <div class="screen-layer" data-active="true" data-screen={screen} key={screen}>
          <div class="screen-frame" data-screen={screen}>
            {renderScreen(screen, renderWorkshop)}
          </div>
        </div>
        {screen !== 'title' && screen !== 'boot' ? <ActionPanel /> : null}
        {screen !== 'title' && screen !== 'boot' && screen !== 'offline' ? <LearningCard /> : null}
        <ResetOfferDialog />
      </div>
    </UiProvider>
  );
}

export type MountedUi = {
  readonly controller: UiController;
  readonly store: Store;
};
