import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@core/events';
import type { MissionTrigger } from '@content/schema';
import {
  MARKER_ID_PREFIX,
  evaluateTrigger,
  isMarkerInteractable,
  type TriggerContext,
} from '@missions/triggers';

function makeContext(
  options: {
    readonly markers?: readonly string[];
    readonly counts?: Readonly<Record<string, number>>;
  } = {},
): TriggerContext {
  const markers = new Set(options.markers ?? []);
  const counts = new Map(Object.entries(options.counts ?? {}));
  return {
    markers,
    markerCount: markers.size,
    interactCounts: counts,
    interactCount: (id) => counts.get(id) ?? 0,
  };
}

const EMPTY_CONTEXT = makeContext();

function matches(trigger: MissionTrigger, event: GameEvent, context = EMPTY_CONTEXT): boolean {
  return evaluateTrigger(trigger, event, context);
}

describe('mission triggers', () => {
  it('recognises guide marker interactables by prefix', () => {
    expect(MARKER_ID_PREFIX).toBe('marker-');
    expect(isMarkerInteractable('marker-1')).toBe(true);
    expect(isMarkerInteractable('friendbot-fountain')).toBe(false);
    expect(isMarkerInteractable('')).toBe(false);
  });

  it('matches transaction events by kind and state', () => {
    const trigger: MissionTrigger = { event: 'tx', kind: 'fund', state: 'success' };
    expect(
      matches(trigger, { type: 'tx', kind: 'fund', state: 'success' }),
    ).toBe(true);
    expect(matches(trigger, { type: 'tx', kind: 'fund', state: 'failed' })).toBe(false);
    expect(matches(trigger, { type: 'tx', kind: 'payment', state: 'success' })).toBe(false);
    expect(
      matches(trigger, { type: 'interact', id: 'fund', verbKey: 'interact.use' }),
    ).toBe(false);
  });

  it('matches interact events by id and optional count threshold', () => {
    const anyCount: MissionTrigger = { event: 'interact', id: 'lever' };
    expect(matches(anyCount, { type: 'interact', id: 'lever', verbKey: 'interact.use' })).toBe(
      true,
    );
    expect(matches(anyCount, { type: 'interact', id: 'door', verbKey: 'interact.use' })).toBe(
      false,
    );

    const twice: MissionTrigger = { event: 'interact', id: 'lever', count: 2 };
    const context = makeContext({ counts: { lever: 2 } });
    expect(matches(twice, { type: 'interact', id: 'lever', verbKey: 'interact.use' }, context)).toBe(
      true,
    );
    expect(
      matches(
        twice,
        { type: 'interact', id: 'lever', verbKey: 'interact.use' },
        makeContext({ counts: { lever: 1 } }),
      ),
    ).toBe(false);
  });

  it('matches marker triggers only once enough distinct markers were touched', () => {
    const trigger: MissionTrigger = { event: 'markers', count: 3 };
    const twoTouched = makeContext({ markers: ['marker-1', 'marker-2'] });
    const threeTouched = makeContext({ markers: ['marker-1', 'marker-2', 'marker-3'] });

    expect(
      matches(trigger, { type: 'interact', id: 'marker-2', verbKey: 'interact.use' }, twoTouched),
    ).toBe(false);
    expect(
      matches(
        trigger,
        { type: 'interact', id: 'marker-3', verbKey: 'interact.use' },
        threeTouched,
      ),
    ).toBe(true);
    expect(
      matches(
        trigger,
        { type: 'interact', id: 'marker-4', verbKey: 'interact.use' },
        threeTouched,
      ),
    ).toBe(false);
    expect(
      matches(
        trigger,
        { type: 'interact', id: 'friendbot-fountain', verbKey: 'interact.use' },
        threeTouched,
      ),
    ).toBe(false);
  });

  it('matches wallet funding events', () => {
    const funded: MissionTrigger = { event: 'wallet', funded: true };
    const unfunded: MissionTrigger = { event: 'wallet', funded: false };
    const event: GameEvent = { type: 'wallet', address: 'GABC', funded: true };
    expect(matches(funded, event)).toBe(true);
    expect(matches(unfunded, event)).toBe(false);
    expect(matches(funded, { type: 'balance', xlm: '10' })).toBe(false);
  });

  it('matches contract deployments with an optional template filter', () => {
    const event: GameEvent = {
      type: 'contract-deployed',
      contractId: 'C123',
      templateId: 'counter',
    };
    expect(matches({ event: 'contract-deployed' }, event)).toBe(true);
    expect(matches({ event: 'contract-deployed', templateId: 'counter' }, event)).toBe(true);
    expect(matches({ event: 'contract-deployed', templateId: 'ballot' }, event)).toBe(false);
    expect(matches({ event: 'contract-deployed' }, { type: 'tx', kind: 'deploy', state: 'success' })).toBe(
      false,
    );
  });

  it('matches screen transitions', () => {
    expect(
      matches({ event: 'screen', screen: 'history' }, { type: 'screen', screen: 'history' }),
    ).toBe(true);
    expect(
      matches({ event: 'screen', screen: 'history' }, { type: 'screen', screen: 'game' }),
    ).toBe(false);
  });

  it('matches opened transaction details with an optional kind filter', () => {
    expect(matches({ event: 'tx-detail-opened' }, { type: 'tx-detail-opened' })).toBe(true);
    expect(
      matches({ event: 'tx-detail-opened', kind: 'payment' }, { type: 'tx-detail-opened', kind: 'payment' }),
    ).toBe(true);
    expect(
      matches({ event: 'tx-detail-opened', kind: 'payment' }, { type: 'tx-detail-opened', kind: 'fund' }),
    ).toBe(false);
    expect(matches({ event: 'tx-detail-opened' }, { type: 'tx-detail-opened', kind: 'fund' })).toBe(
      true,
    );
    expect(matches({ event: 'tx-detail-opened' }, { type: 'screen', screen: 'history' })).toBe(false);
  });
});
