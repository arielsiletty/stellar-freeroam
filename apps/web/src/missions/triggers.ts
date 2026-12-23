import type { GameEvent } from '@core/events';
import type { MissionTrigger } from '@content/schema';

/** Interactable id prefix for the chapter 0 guide markers. */
export const MARKER_ID_PREFIX = 'marker-';

/** Current custom trigger context maintained by the mission engine. */
export interface TriggerContext {
  readonly markers: ReadonlySet<string>;
  readonly markerCount: number;
  readonly interactCounts: ReadonlyMap<string, number>;
  readonly interactCount: (id: string) => number;
}

export function isMarkerInteractable(id: string): boolean {
  return id.startsWith(MARKER_ID_PREFIX);
}

/**
 * Evaluate one mission trigger against a single event. Event-driven only: the
 * engine calls this from bus listeners, never from the frame loop.
 */
export function evaluateTrigger(
  trigger: MissionTrigger,
  event: GameEvent,
  context: TriggerContext,
): boolean {
  switch (trigger.event) {
    case 'tx':
      return event.type === 'tx' && event.kind === trigger.kind && event.state === trigger.state;
    case 'interact': {
      if (event.type !== 'interact' || event.id !== trigger.id) return false;
      if (trigger.count === undefined) return true;
      return context.interactCount(event.id) >= trigger.count;
    }
    case 'markers':
      if (event.type !== 'interact' || !isMarkerInteractable(event.id)) return false;
      return context.markers.has(event.id) && context.markerCount >= trigger.count;
    case 'wallet':
      return event.type === 'wallet' && event.funded === trigger.funded;
    case 'contract-deployed':
      return (
        event.type === 'contract-deployed' &&
        (trigger.templateId === undefined || event.templateId === trigger.templateId)
      );
    case 'screen':
      return event.type === 'screen' && event.screen === trigger.screen;
    case 'tx-detail-opened':
      return (
        event.type === 'tx-detail-opened' &&
        (trigger.kind === undefined || event.kind === trigger.kind)
      );
  }
}
