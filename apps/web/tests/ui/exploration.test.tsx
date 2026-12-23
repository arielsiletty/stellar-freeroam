import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { setup, flush } from './fixtures';

describe('UiController English lock, telemetry and exploration', () => {
  it('keeps the runtime UI and document language English-only', async () => {
    const ui = setup();
    await flush();
    expect(ui.i18n.currentLocale).toBe('en');
    expect(ui.store.settings.value.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Stellar Freeroam');
  });

  it('tracks compass heading with wraparound and an epsilon deadband', async () => {
    const ui = setup();
    await flush();
    expect(ui.controller.cameraHeading.value).toBe(0);

    ui.controller.setCameraHeading(Math.PI * 2 + 0.5);
    expect(ui.controller.cameraHeading.value).toBeCloseTo(0.5, 9);

    ui.controller.setCameraHeading(0.5 + config.exploration.headingEpsilon * 0.5);
    expect(ui.controller.cameraHeading.value).toBeCloseTo(0.5, 9);

    ui.controller.setCameraHeading(-Math.PI / 2);
    expect(ui.controller.cameraHeading.value).toBeCloseTo((Math.PI * 3) / 2, 9);

    ui.controller.setCameraHeading((Math.PI * 3) / 2 + config.exploration.headingEpsilon * 2);
    expect(ui.controller.cameraHeading.value).toBeGreaterThan((Math.PI * 3) / 2);
  });

  it('reports travel mode changes', async () => {
    const ui = setup();
    await flush();
    expect(ui.controller.playerMode.value).toBe('onFoot');
    ui.controller.setPlayerMode('riding');
    expect(ui.controller.playerMode.value).toBe('riding');
    ui.controller.setPlayerMode('flying');
    expect(ui.controller.playerMode.value).toBe('flying');
    ui.controller.setPlayerMode('onFoot');
    expect(ui.controller.playerMode.value).toBe('onFoot');
  });

  it('discovers districts within the discover radius without duplicates', async () => {
    const ui = setup();
    await flush();
    const anchors = config.districts.anchors;
    const radius = config.exploration.discoverRadius;
    expect(anchors.length).toBe(7);
    expect(ui.controller.currentPlace.value).toBe('friendbot');
    expect(ui.controller.discoveredPlaces.value).toEqual(['friendbot']);

    const ledger = anchors.find((anchor) => anchor.key === 'ledger');
    if (!ledger) throw new Error('ledger anchor missing');
    ui.controller.setPlayerPosition(ledger.x + radius - 1, ledger.z);
    expect(ui.controller.currentPlace.value).toBe('ledger');
    expect(ui.controller.discoveredPlaces.value.filter((key) => key === 'ledger').length).toBe(1);

    ui.controller.setPlayerPosition(ledger.x + 1, ledger.z);
    expect(ui.controller.currentPlace.value).toBe('ledger');
    expect(ui.controller.discoveredPlaces.value.filter((key) => key === 'ledger').length).toBe(1);

    ui.controller.setPlayerPosition(ledger.x + radius + 2, ledger.z);
    expect(ui.controller.currentPlace.value).toBeNull();
    expect(ui.controller.discoveredPlaces.value).toContain('ledger');

    for (const anchor of anchors) {
      ui.controller.setPlayerPosition(anchor.x, anchor.z);
    }
    expect(ui.controller.discoveredPlaces.value.length).toBe(anchors.length);
    expect(new Set(ui.controller.discoveredPlaces.value).size).toBe(anchors.length);
  });
});
