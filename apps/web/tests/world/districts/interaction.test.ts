import { describe, expect, it, vi } from 'vitest';
import { config, DEG2RAD } from '@core/config';
import { EventBus, type GameEvent } from '@core/events';
import type { Interactable } from '@world/Interactable';
import { CITY_LAYOUT } from '@world/layout';
import {
  createContractInteractable,
  createDistrictInteractables,
  facingFromYaw,
  InteractionDetector,
  InteractableRegistry,
  INTERACTABLE_IDS,
  isInteractableEligible,
  markerInteractableId,
  selectInteractable,
  DistrictInteractionRuntime,
} from '@world/interactables';

function item(
  id: string,
  x: number,
  z: number,
  radius: number = config.interaction.radius,
  requiresHold = false,
  verbKey = 'verb.sign',
): Interactable {
  return { id, position: { x, y: 0.85, z }, radius, verbKey, requiresHold };
}

describe('interaction detection (T07.10)', () => {
  it('derives forward vectors from yaw (0 faces -Z)', () => {
    const out = { x: 0, z: 0 };
    facingFromYaw(0, out);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.z).toBeCloseTo(-1, 6);
    facingFromYaw(Math.PI / 2, out);
    expect(out.x).toBeCloseTo(1, 6);
    expect(out.z).toBeCloseTo(0, 6);
  });

  it('accepts objects inside the 2.5 m radius and rejects beyond it', () => {
    const inside = item('inside', 0, -2.5);
    const outside = item('outside', 0, -2.5001);
    expect(isInteractableEligible(inside, 0, 0, 0, -1)).toBe(true);
    expect(isInteractableEligible(outside, 0, 0, 0, -1)).toBe(false);
    expect(config.interaction.radius).toBe(2.5);
  });

  it('accepts items within ±70° of facing and rejects outside the cone', () => {
    const half = config.interaction.facingHalfAngleDeg * DEG2RAD;
    expect(half).toBeCloseTo((70 * Math.PI) / 180, 8);
    const radius = 2.4;
    const insideAngle = half - 0.02;
    const outsideAngle = half + 0.02;
    const inside = item(
      'inside-angle',
      Math.sin(insideAngle) * radius,
      -Math.cos(insideAngle) * radius,
      2.5,
    );
    const outside = item(
      'outside-angle',
      Math.sin(outsideAngle) * radius,
      -Math.cos(outsideAngle) * radius,
      2.5,
    );
    expect(isInteractableEligible(inside, 0, 0, 0, -1)).toBe(true);
    expect(isInteractableEligible(outside, 0, 0, 0, -1)).toBe(false);
    // Behind the player is outside the cone.
    expect(isInteractableEligible(item('behind', 0, 2), 0, 0, 0, -1)).toBe(false);
  });

  it('treats standing directly on an interactable as eligible', () => {
    expect(isInteractableEligible(item('origin', 0, 0), 0, 0, 0, -1)).toBe(true);
  });

  it('picks the nearest eligible object, ignoring closer ineligible ones', () => {
    const nearOutsideCone = item('near-outside', 2.2, 0);
    const farInCone = item('far-in-cone', 0, -2);
    const nearestInCone = item('nearest', 0.4, -0.8);
    const chosen = selectInteractable(
      [nearOutsideCone, farInCone, nearestInCone],
      0,
      0,
      0,
      -1,
    );
    expect(chosen).toBe(nearestInCone);
  });

  it('returns null when nothing is eligible', () => {
    expect(selectInteractable([item('far', 0, -30)], 0, 0, 0, -1)).toBeNull();
    expect(selectInteractable([], 0, 0, 0, -1)).toBeNull();
  });

  it('reuses its result slot in InteractionDetector and supports yaw scans', () => {
    const detector = new InteractionDetector();
    const target = item('target', 0, -2);
    expect(detector.scan([target], 0, 0, 0, -1)).toBe(target);
    expect(detector.current).toBe(target);
    expect(detector.scanYaw([target], 0, 0, 0)).toBe(target);
    expect(detector.scan([target], 0, 0, 0, 1)).toBeNull();
    expect(detector.current).toBeNull();
    detector.clear();
    expect(detector.current).toBeNull();
  });
});

describe('interactable definitions and registry (T07.9)', () => {
  it('builds fixed district interactables with stable IDs, verbs, radius and hold', () => {
    const items = createDistrictInteractables(CITY_LAYOUT);
    const byId = new Map(items.map((entry) => [entry.id, entry]));
    const expectedIds = [
      INTERACTABLE_IDS.walletSign,
      INTERACTABLE_IDS.friendbotFountain,
      INTERACTABLE_IDS.ledgerTower,
      INTERACTABLE_IDS.postOffice,
      INTERACTABLE_IDS.feeBooth,
      INTERACTABLE_IDS.workshop,
      INTERACTABLE_IDS.observatory,
      INTERACTABLE_IDS.soroswapGate,
      markerInteractableId(0),
      markerInteractableId(1),
      markerInteractableId(2),
    ];
    for (const id of expectedIds) {
      const entry = byId.get(id);
      expect(entry).toBeDefined();
      expect(entry?.radius).toBe(config.interaction.radius);
      expect(entry?.verbKey.startsWith('verb.')).toBe(true);
    }
    expect(byId.get(INTERACTABLE_IDS.friendbotFountain)?.requiresHold).toBe(true);
    expect(byId.get(INTERACTABLE_IDS.postOffice)?.requiresHold).toBe(true);
    expect(byId.get(INTERACTABLE_IDS.walletSign)?.requiresHold).toBe(false);
    expect(byId.get(INTERACTABLE_IDS.soroswapGate)?.verbKey).toBe('verb.swap');
    expect(byId.get(INTERACTABLE_IDS.soroswapGate)?.requiresHold).toBe(true);
    expect(items.length).toBe(11);
  });

  it('creates a hold-to-confirm contract interactable on a park plot', () => {
    const plot = CITY_LAYOUT.contractPlots[2];
    expect(plot).toBeDefined();
    if (!plot) return;
    const entry = createContractInteractable('CABC123', plot);
    expect(entry.id).toBe('contract-CABC123');
    expect(entry.position.x).toBe(plot.x);
    expect(entry.position.z).toBe(plot.z);
    expect(entry.verbKey).toBe('verb.invoke');
    expect(entry.requiresHold).toBe(true);
  });

  it('replaces by id, removes and clears entries in the registry', () => {
    const registry = new InteractableRegistry([item('a', 0, -1), item('b', 1, 0)]);
    expect(registry.size).toBe(2);
    expect(registry.has('a')).toBe(true);
    const replacement = item('a', 2, 2, 2.5, true);
    registry.add(replacement);
    expect(registry.size).toBe(2);
    expect(registry.get('a')).toBe(replacement);
    expect(registry.remove('missing')).toBe(false);
    expect(registry.remove('b')).toBe(true);
    expect(registry.size).toBe(1);
    expect(registry.toArray().map((entry) => entry.id)).toEqual(['a']);
    registry.clear();
    expect(registry.size).toBe(0);
  });
});

describe('DistrictInteractionRuntime', () => {
  function setup(options?: {
    offline?: boolean;
    items?: readonly Interactable[];
  }): {
    bus: EventBus;
    runtime: DistrictInteractionRuntime;
    prompts: unknown[];
    setOffline(value: boolean): void;
  } {
    const bus = new EventBus();
    let offline = options?.offline ?? false;
    const prompts: unknown[] = [];
    const runtime = new DistrictInteractionRuntime(
      new InteractableRegistry(options?.items ?? createDistrictInteractables(CITY_LAYOUT)),
      {
        bus,
        isOffline: () => offline,
        onPromptChange: (prompt) => prompts.push(prompt),
      },
    );
    return {
      bus,
      runtime,
      prompts,
      setOffline: (value: boolean) => {
        offline = value;
      },
    };
  }

  it('updates the prompt only when the focused item changes', () => {
    const { runtime, prompts } = setup({ items: [item('sign', 0, -2)] });
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current?.id).toBe('sign');
    expect(prompts.length).toBe(1);
    expect(runtime.currentPrompt).toEqual({
      id: 'sign',
      verbKey: 'verb.sign',
      requiresHold: false,
    });

    runtime.scanNow(0, 0, 0, -1);
    expect(prompts.length).toBe(1);
    runtime.scanNow(0, 0, 0, 1);
    expect(runtime.current).toBeNull();
    expect(runtime.currentPrompt).toBeNull();
    expect(prompts.length).toBe(2);
    expect(prompts[1]).toBeNull();
  });

  it('throttles scans by scanInterval but scanNow forces a refresh', () => {
    const { runtime } = setup({ items: [item('sign', 0, -2)] });
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current?.id).toBe('sign');
    // Move away: update before the interval elapses keeps the cached item.
    expect(runtime.update(0.01, 20, 20, 0, -1)).toBe(runtime.current);
    expect(runtime.current?.id).toBe('sign');
    // Once the interval elapses, the stale focus is dropped.
    const result = runtime.update(config.interaction.scanInterval, 20, 20, 0, -1);
    expect(result).toBeNull();
    expect(runtime.current).toBeNull();
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current?.id).toBe('sign');
    expect(runtime.update(-1, 20, 20, 0, -1)?.id).toBe('sign');
  });

  it('emits interact with the focused id and verb', () => {
    const { bus, runtime } = setup({
      items: [item('sign', 0, -2, 2.5, false, 'verb.sign')],
    });
    const events: GameEvent[] = [];
    bus.on('interact', (event) => events.push(event));
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.trigger()?.id).toBe('sign');
    expect(events).toEqual([{ type: 'interact', id: 'sign', verbKey: 'verb.sign' }]);
  });

  it('does nothing when no interactable is focused', () => {
    const { bus, runtime } = setup({ items: [] });
    const listener = vi.fn();
    bus.on('interact', listener);
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.trigger()).toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it('blocks hold-to-confirm actions offline with a clear notice', () => {
    const { bus, runtime, setOffline } = setup({
      items: [item('fountain', 0, -2, 2.5, true, 'verb.fund')],
    });
    const interactions: GameEvent[] = [];
    const notices: GameEvent[] = [];
    bus.on('interact', (event) => interactions.push(event));
    bus.on('notice', (event) => notices.push(event));
    runtime.scanNow(0, 0, 0, -1);
    setOffline(true);
    expect(runtime.trigger()).toBeNull();
    expect(interactions.length).toBe(0);
    expect(notices).toEqual([
      {
        type: 'notice',
        level: 'warn',
        key: config.districtWorld.offlineNoticeKey,
      },
    ]);
  });

  it('allows read-only interactions offline', () => {
    const { bus, runtime } = setup({
      offline: true,
      items: [item('fees', 0, -2, 2.5, false, 'verb.sign')],
    });
    const listener = vi.fn();
    bus.on('interact', listener);
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.trigger()?.id).toBe('fees');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('explains the locked Soroswap gate with a notice', () => {
    const { bus, runtime } = setup({
      items: [item('soroswap', 0, -2, 2.5, false, 'verb.locked')],
    });
    const notices: GameEvent[] = [];
    const interactions: GameEvent[] = [];
    bus.on('notice', (event) => notices.push(event));
    bus.on('interact', (event) => interactions.push(event));
    runtime.scanNow(0, 0, 0, -1);
    runtime.trigger();
    expect(interactions.length).toBe(1);
    expect(notices).toEqual([
      { type: 'notice', level: 'info', key: 'map.lockedHint' },
    ]);
  });

  it('adds and removes interactables dynamically at runtime', () => {
    const { runtime } = setup({ items: [] });
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current).toBeNull();
    runtime.addInteractable(item('deployed', 0, -2));
    expect(runtime.registry.has('deployed')).toBe(true);
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current?.id).toBe('deployed');
    runtime.removeInteractable('deployed');
    // Removing the focused item clears it on the next scan.
    runtime.scanNow(0, 0, 0, -1);
    expect(runtime.current).toBeNull();
  });
});
