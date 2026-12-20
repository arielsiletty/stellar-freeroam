import { config } from '@core/config';

/**
 * A point in world space. The fields are readonly so interacting systems cannot
 * mutate shared positions by accident.
 */
export interface InteractablePosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Anything the player can interact with in the world.
 *
 * Frozen contract (ADR-0005). `verbKey` is an i18n key resolved through
 * `core/i18n.ts`; player-facing labels never live in module code. `radius`
 * defaults to `config.interaction.radius` (2.5 m in the PRD); `requiresHold` is
 * true for actions that send a testnet transaction, so they cannot fire on a
 * stray tap.
 */
export interface Interactable {
  readonly id: string;
  readonly position: InteractablePosition;
  readonly radius: number;
  readonly verbKey: string;
  readonly requiresHold: boolean;
}

/** Default proximity radius for interactables, sourced from `core/config.ts`. */
export const DEFAULT_INTERACTABLE_RADIUS = config.interaction.radius;
