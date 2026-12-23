import type { InputAction } from '@core/input';
import type { DistrictKey } from '@core/config';

/** UI-only presentation constants (not movement, camera, render or network tuning). */

export interface CharacterColorOption {
  readonly id: string;
  readonly color: number;
  readonly labelKey: string;
}

export const CHARACTER_COLORS: readonly CharacterColorOption[] = [
  { id: 'teal', color: 0x3fb7a0, labelKey: 'onboarding.color.teal' },
  { id: 'sky', color: 0x4a90d9, labelKey: 'onboarding.color.sky' },
  { id: 'amber', color: 0xf2c14e, labelKey: 'onboarding.color.amber' },
  { id: 'clay', color: 0xe0605a, labelKey: 'onboarding.color.clay' },
  { id: 'violet', color: 0x8d6fe0, labelKey: 'onboarding.color.violet' },
  { id: 'mint', color: 0x6ecf9a, labelKey: 'onboarding.color.mint' },
];

export const DEFAULT_CHARACTER_COLOR = 0x4a90d9;

export interface AccessoryOption {
  readonly id: string;
  readonly labelKey: string;
}

export const CHARACTER_ACCESSORIES: readonly AccessoryOption[] = [
  { id: 'none', labelKey: 'onboarding.accessory.none' },
  { id: 'cap', labelKey: 'onboarding.accessory.cap' },
  { id: 'scarf', labelKey: 'onboarding.accessory.scarf' },
  { id: 'pack', labelKey: 'onboarding.accessory.pack' },
];

export const NICKNAME_MAX_LENGTH = 20;
export const SENSITIVITY_MIN = 0.2;
export const SENSITIVITY_MAX = 3;
export const SENSITIVITY_STEP = 0.05;
export const AUDIO_STEP = 0.05;
export const MAX_NOTICES = 4;
export const MAX_HISTORY_ENTRIES = 50;
export const GAMEPAD_POLL_MS = 50;
export const PLAYER_POSITION_POLL_MS = 200;
export const SECRET_NOTICE_MS = 6000;
export const COPY_FEEDBACK_MS = 1800;

export const STORAGE_KEYS = {
  learningSeen: 'sf:ui:learning-seen:v1',
  trackedMission: 'sf:ui:tracked-mission:v1',
} as const;

export const TX_EXPLORER_BASE_URL = 'https://stellar.expert/explorer/testnet/tx/';

export const INPUT_ACTIONS: readonly InputAction[] = [
  'forward',
  'back',
  'left',
  'right',
  'jump',
  'run',
  'interact',
  'journal',
  'map',
  'pause',
  'fly',
  'mount',
];

export const DISTRICT_ORDER: readonly DistrictKey[] = [
  'friendbot',
  'ledger',
  'wallet',
  'post',
  'workshop',
  'observatory',
  'soroswap',
];

export const DISPLAY_KEY_BY_ACTION: Readonly<Record<InputAction, string>> = {
  forward: 'input.forward',
  back: 'input.back',
  left: 'input.left',
  right: 'input.right',
  jump: 'input.jump',
  run: 'input.run',
  interact: 'input.interact',
  journal: 'input.journal',
  map: 'input.map',
  pause: 'input.pause',
  fly: 'input.fly',
  mount: 'input.mount',
};

/** Short keycap labels derived from KeyboardEvent.code. */
export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'Escape') return 'Esc';
  return code;
}
