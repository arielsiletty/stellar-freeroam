import { createContext, type ComponentType } from 'preact';
import { useContext } from 'preact/hooks';
import type { I18n, InterpolationValues } from '@core/i18n';
import type { Store } from '@core/store';
import type { UiController } from './controller';
import type { UiCatalogs, UiClipboard } from './models';

export interface UiContextValue {
  readonly controller: UiController;
  readonly store: Store;
  readonly i18n: I18n;
  readonly catalogs: UiCatalogs;
  readonly clipboard: UiClipboard | undefined;
  /** Optional injected overlay showing live values of nearby contracts. */
  readonly NearbyContracts?: ComponentType;
}

const UiContext = createContext<UiContextValue | null>(null);

export const UiProvider = UiContext.Provider;

export function useUi(): UiContextValue {
  const value = useContext(UiContext);
  if (value === null) throw new Error('UI components must be rendered inside the UI shell.');
  return value;
}

export type Translate = (key: string, values?: InterpolationValues) => string;

/** Translation helper that re-renders whenever the store locale changes. */
export function useT(): Translate {
  const { i18n, store } = useUi();
  const locale = store.settings.value.locale;
  if (i18n.currentLocale !== locale) i18n.setLocale(locale);
  return (key: string, values?: InterpolationValues): string => i18n.t(key, values);
}

export async function copyToClipboard(text: string, clipboard: UiClipboard | undefined): Promise<boolean> {
  try {
    if (clipboard) {
      await clipboard.writeText(text);
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
