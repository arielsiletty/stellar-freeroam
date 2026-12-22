import { config, DEG2RAD } from '@core/config';
import type { Interactable } from '@world/Interactable';

const ANGLE_EPSILON = 1e-9;
const DISTANCE_SQ_EPSILON = 1e-9;

/** Write the unit X/Z forward vector for a player yaw (0 faces -Z). */
export function facingFromYaw(
  yaw: number,
  out: { x: number; z: number },
): { x: number; z: number } {
  out.x = Math.sin(yaw);
  out.z = -Math.cos(yaw);
  return out;
}

/**
 * Return true when an interactable is within its radius and inside the facing
 * cone. Allocation-free; uses only scalar math.
 */
export function isInteractableEligible(
  interactable: Interactable,
  playerX: number,
  playerZ: number,
  forwardX: number,
  forwardZ: number,
  halfAngleRad: number = config.interaction.facingHalfAngleDeg * DEG2RAD,
): boolean {
  const dx = interactable.position.x - playerX;
  const dz = interactable.position.z - playerZ;
  const distSq = dx * dx + dz * dz;
  if (distSq > interactable.radius * interactable.radius) return false;
  if (distSq <= DISTANCE_SQ_EPSILON) return true;

  const forwardLength = Math.hypot(forwardX, forwardZ);
  if (forwardLength <= ANGLE_EPSILON) return false;
  const dist = Math.sqrt(distSq);
  const dot = (dx * forwardX + dz * forwardZ) / (dist * forwardLength);
  const clamped = dot < -1 ? -1 : dot > 1 ? 1 : dot;
  const angle = Math.acos(clamped);
  return angle <= halfAngleRad + ANGLE_EPSILON;
}

/**
 * Pick the nearest eligible interactable. Returns the existing item reference
 * (no allocation) or null.
 */
export function selectInteractable(
  interactables: readonly Interactable[],
  playerX: number,
  playerZ: number,
  forwardX: number,
  forwardZ: number,
  halfAngleRad: number = config.interaction.facingHalfAngleDeg * DEG2RAD,
): Interactable | null {
  let best: Interactable | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < interactables.length; i += 1) {
    const item = interactables[i];
    if (!item) continue;
    const dx = item.position.x - playerX;
    const dz = item.position.z - playerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > item.radius * item.radius) continue;
    if (distSq >= bestDistSq) continue;
    if (!isInteractableEligible(item, playerX, playerZ, forwardX, forwardZ, halfAngleRad)) {
      continue;
    }
    best = item;
    bestDistSq = distSq;
  }
  return best;
}

/**
 * Stateful detector that reuses its result slot across scans. The caller
 * supplies faces/positions; scanning never creates temporary objects.
 */
export class InteractionDetector {
  private currentItem: Interactable | null = null;

  get current(): Interactable | null {
    return this.currentItem;
  }

  /** Scan and cache the winning interactable. Allocation-free. */
  scan(
    interactables: readonly Interactable[],
    playerX: number,
    playerZ: number,
    forwardX: number,
    forwardZ: number,
  ): Interactable | null {
    this.currentItem = selectInteractable(
      interactables,
      playerX,
      playerZ,
      forwardX,
      forwardZ,
    );
    return this.currentItem;
  }

  /** Scan using a yaw angle instead of a precomputed forward vector. */
  scanYaw(
    interactables: readonly Interactable[],
    playerX: number,
    playerZ: number,
    yaw: number,
  ): Interactable | null {
    const forwardX = Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    return this.scan(interactables, playerX, playerZ, forwardX, forwardZ);
  }

  clear(): void {
    this.currentItem = null;
  }
}
