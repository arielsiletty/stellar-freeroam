import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '@core/events';
import type { GameEvent } from '@core/events';

const ledgerEvent = (sequence: number): GameEvent => ({
  type: 'ledger',
  sequence,
  closedAt: '2026-01-01T00:00:00Z',
});

describe('EventBus', () => {
  it('delivers events to listeners registered with on', () => {
    const bus = new EventBus();
    const seen: number[] = [];
    bus.on('ledger', (event) => {
      seen.push(event.sequence);
    });

    bus.emit(ledgerEvent(1));
    bus.emit(ledgerEvent(2));

    expect(seen).toEqual([1, 2]);
  });

  it('does not deliver events to other event types', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('notice', fn);

    bus.emit(ledgerEvent(1));

    expect(fn).not.toHaveBeenCalled();
  });

  it('calls listeners in registration order', () => {
    const bus = new EventBus();
    const order: string[] = [];
    bus.on('ledger', () => order.push('a'));
    bus.on('ledger', () => order.push('b'));
    bus.on('ledger', () => order.push('c'));

    bus.emit(ledgerEvent(1));

    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('returns an unsubscribe function from on', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const unsubscribe = bus.on('ledger', fn);

    bus.emit(ledgerEvent(1));
    unsubscribe();
    bus.emit(ledgerEvent(2));

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('removes a listener with off', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('ledger', fn);

    bus.off('ledger', fn);
    bus.emit(ledgerEvent(1));

    expect(fn).not.toHaveBeenCalled();
  });

  it('fires once listeners exactly one time', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.once('ledger', fn);

    bus.emit(ledgerEvent(1));
    bus.emit(ledgerEvent(2));

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(ledgerEvent(1));
  });

  it('reports listener counts', () => {
    const bus = new EventBus();
    bus.on('ledger', () => undefined);
    bus.once('ledger', () => undefined);

    expect(bus.listenerCount('ledger')).toBe(2);
    expect(bus.listenerCount('notice')).toBe(0);
  });

  it('removes once listeners before invoking them', () => {
    const bus = new EventBus();
    let count = 0;
    bus.once('ledger', () => {
      count += 1;
      expect(bus.listenerCount('ledger')).toBe(0);
    });

    bus.emit(ledgerEvent(1));

    expect(count).toBe(1);
  });

  it('is safe when a listener unsubscribes during dispatch', () => {
    const bus = new EventBus();
    const order: string[] = [];
    const off = bus.on('ledger', () => {
      order.push('first');
      off();
    });
    bus.on('ledger', () => {
      order.push('second');
    });

    bus.emit(ledgerEvent(1));
    bus.emit(ledgerEvent(2));

    expect(order).toEqual(['first', 'second', 'second']);
  });
});
