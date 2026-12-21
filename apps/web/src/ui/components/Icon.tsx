import type { JSX } from 'preact';

export type DistrictIconKey =
  | 'wallet'
  | 'friendbot'
  | 'ledger'
  | 'post'
  | 'workshop'
  | 'observatory'
  | 'soroswap';

export function DistrictIcon({ district }: { readonly district: DistrictIconKey }): JSX.Element {
  switch (district) {
    case 'wallet':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h14a2 2 0 0 1 2 2v9H6a2 2 0 0 1-2-2V7z" />
          <path d="M4 7l2-3h10l2 3" />
          <circle cx="16" cy="13" r="1.4" />
        </svg>
      );
    case 'friendbot':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" />
          <path d="M9 20h6" />
        </svg>
      );
    case 'ledger':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l8 4-8 4-8-4 8-4z" />
          <path d="M4 11l8 4 8-4" />
          <path d="M4 15l8 4 8-4" />
        </svg>
      );
    case 'post':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="6" width="16" height="12" rx="1.5" />
          <path d="M4 8l8 5 8-5" />
        </svg>
      );
    case 'workshop':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 20l7-14 5 8 4-4v10H4z" />
          <path d="M11 6l2 3" />
        </svg>
      );
    case 'observatory':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 20h14" />
          <path d="M12 20V9" />
          <path d="M8 9a4 4 0 0 1 8 0" />
          <path d="M12 9l5-5" />
        </svg>
      );
    case 'soroswap':
      return (
        <svg class="district-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 9h14" />
          <path d="M15 5l4 4-4 4" />
          <path d="M19 15H5" />
          <path d="M9 11l-4 4 4 4" />
        </svg>
      );
  }
}

export function StarMark({ small = false }: { readonly small?: boolean }): JSX.Element {
  return (
    <svg class={`star-mark${small ? ' star-mark--small' : ''}`} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 4l7.5 19.5L59 31l-19.5 7.5L32 58l-7.5-19.5L5 31l19.5-7.5L32 4z" />
      <circle cx="32" cy="31" r="6" />
    </svg>
  );
}

export function CloseIcon(): JSX.Element {
  return (
    <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ExternalIcon(): JSX.Element {
  return (
    <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 5h5v5" />
      <path d="M19 5l-8 8" />
      <path d="M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
    </svg>
  );
}

export function CopyIcon(): JSX.Element {
  return (
    <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="8" y="8" width="11" height="11" rx="1.5" />
      <path d="M6 16H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}
