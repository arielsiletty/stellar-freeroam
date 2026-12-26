import { PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { EventBus } from '@core/events';
import { I18n } from '@core/i18n';
import { DistrictLabelOverlay } from '@world/districts/labels';
import { DistrictWorldState } from '@world/districts/state';
import { CITY_LAYOUT, type LayoutLabel } from '@world/layout';
import en from '../../../public/content/en.json';
import id from '../../../public/content/id.json';

const EN = en as Readonly<Record<string, string>>;
const ID = id as Readonly<Record<string, string>>;

function makeI18n(): I18n {
  return new I18n({ id: ID, en: EN }, 'en');
}

function makeOverlay(): {
  overlay: DistrictLabelOverlay;
  state: DistrictWorldState;
  camera: PerspectiveCamera;
  i18n: I18n;
  bus: EventBus;
  container: HTMLElement;
} {
  const i18n = makeI18n();
  const bus = new EventBus();
  const state = new DistrictWorldState({ bus, plots: CITY_LAYOUT.contractPlots });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 300);
  const overlay = new DistrictLabelOverlay({ camera, i18n, state });
  const container = document.querySelector('.world-labels');
  if (!(container instanceof HTMLElement)) throw new Error('missing labels container');
  return { overlay, state, camera, i18n, bus, container };
}

function aimAt(camera: PerspectiveCamera, target: LayoutLabel, eyeZOffset = 6): void {
  camera.position.set(target.x, target.y, target.z + eyeZOffset);
  camera.lookAt(target.x, target.y, target.z);
  camera.updateMatrixWorld(true);
}

function labels(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.world-label'));
}

function districtLabel(container: HTMLElement, key: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    `.world-label--district[data-district="${key}"]`,
  );
  if (!found) throw new Error(`missing district label ${key}`);
  return found;
}

function signLabel(container: HTMLElement, sign: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`.world-label--sign[data-sign="${sign}"]`);
  if (!found) throw new Error(`missing sign label ${sign}`);
  return found;
}

afterEach(() => {
  document.querySelectorAll('.world-labels').forEach((node) => node.remove());
  document.querySelectorAll('.world-label').forEach((node) => node.remove());
});

describe('district label overlay (T07.13, T07.2–T07.8)', () => {
  it('creates district names/icons and all live sign labels', () => {
    const { overlay, container, state } = makeOverlay();
    const all = labels(container);
    expect(all.length).toBe(CITY_LAYOUT.districts.length + 5);
    for (const district of CITY_LAYOUT.districts) {
      const label = districtLabel(container, district.key);
      expect(label.querySelector('.world-label__glyph')?.textContent).toBe(district.glyph);
      expect(label.querySelector('.world-label__title')?.textContent).toBe(
        EN[`district.${district.key}.name`],
      );
      expect(label.querySelector('.world-label__line')?.textContent).toContain(
        EN[`district.${district.key}.role`] ?? '',
      );
    }
    for (const sign of ['wallet', 'ledger', 'fee', 'observatory', 'soroswap']) {
      expect(signLabel(container, sign)).toBeDefined();
    }
    // Text is populated immediately, before the first projection pass.
    expect(signLabel(container, 'ledger').textContent).toContain(EN['hud.ledgerLabel'] ?? '');
    overlay.dispose();
    state.dispose();
  });

  it('projects visible district labels inside the max distance and hides far ones', () => {
    const { overlay, container, camera, state } = makeOverlay();
    const fountainLabel = CITY_LAYOUT.districtLabels.find((entry) => entry.key === 'friendbot');
    expect(fountainLabel).toBeDefined();
    if (!fountainLabel) return;
    aimAt(camera, fountainLabel);
    overlay.update(0.1, 0, 0, 1280, 720);
    const visible = districtLabel(container, 'friendbot');
    expect(visible.style.display).toBe('block');
    expect(visible.style.transform).toMatch(/^translate3d\(/);

    // Move the player beyond the 80 m display radius.
    overlay.update(0.1, 200, 200, 1280, 720);
    expect(visible.style.display).toBe('none');
    // Wallet district name is hidden at spawn (> 80 m).
    expect(districtLabel(container, 'wallet').style.display).toBe('none');
    overlay.dispose();
    state.dispose();
  });

  it('hides labels behind the camera', () => {
    const { overlay, container, camera, state } = makeOverlay();
    const fountainLabel = CITY_LAYOUT.districtLabels.find((entry) => entry.key === 'friendbot');
    if (!fountainLabel) return;
    camera.position.set(fountainLabel.x, fountainLabel.y, fountainLabel.z - 4);
    camera.lookAt(fountainLabel.x, fountainLabel.y, fountainLabel.z - 20);
    camera.updateMatrixWorld(true);
    overlay.update(0.1, 0, 0, 1280, 720);
    expect(districtLabel(container, 'friendbot').style.display).toBe('none');
    overlay.dispose();
    state.dispose();
  });

  it('updates the wallet sign from wallet and balance events', () => {
    const { overlay, container, state, bus } = makeOverlay();
    const wallet = signLabel(container, 'wallet');
    expect(wallet.querySelector('.world-label__title')?.textContent).toBe('-');
    bus.emit({
      type: 'wallet',
      address: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567890ABCDEFGHIJKLMNOPQ',
      funded: true,
    });
    bus.emit({ type: 'balance', xlm: '250.5' });
    overlay.update(0.1, -86, 80, 1280, 720);
    expect(wallet.querySelector('.world-label__title')?.textContent).toBe('GABC…NOPQ');
    expect(wallet.querySelector('.world-label__line')?.textContent).toContain('250.5 XLM');
    overlay.dispose();
    state.dispose();
  });

  it('updates the ledger sign, fee booth and observatory from live events', () => {
    const { overlay, container, state, bus } = makeOverlay();
    const ledger = signLabel(container, 'ledger');
    const fee = signLabel(container, 'fee');
    const observatory = signLabel(container, 'observatory');

    bus.emit({ type: 'ledger', sequence: 1234, closedAt: new Date().toISOString() });
    overlay.update(0.1, 0, -20, 1280, 720);
    expect(ledger.querySelector('.world-label__line')?.textContent).toContain('1,234');

    state.setFeeBooth('100', '9');
    bus.emit({
      type: 'tx',
      kind: 'payment',
      state: 'success',
      detail: { hash: 'abc123', kind: 'payment', feeStroops: '100' },
    });
    overlay.update(0.1, 80, 80, 1280, 720);
    expect(fee.querySelector('.world-label__line')?.textContent).toContain('100 stroops');
    expect(fee.querySelector('.world-label__line')?.textContent).toContain('Sequence number: 9');
    expect(observatory.querySelector('.world-label__line')?.textContent).toContain(
      '1 transactions',
    );
    expect(observatory.querySelector('.world-label__line')?.textContent).toContain(
      'Open in testnet explorer',
    );

    const soroswap = signLabel(container, 'soroswap');
    expect(soroswap.textContent).toContain(EN['district.soroswap.role'] ?? '');
    expect(soroswap.textContent).not.toContain(EN['map.locked'] ?? '');
    expect(soroswap.textContent).toContain(EN['district.soroswap.description'] ?? '');

    overlay.dispose();
    state.dispose();
  });

  it('refreshes text when the locale changes', () => {
    const { overlay, container, i18n, state } = makeOverlay();
    const walletLabel = districtLabel(container, 'wallet');
    expect(walletLabel.querySelector('.world-label__title')?.textContent).toBe(
      EN['district.wallet.name'],
    );
    i18n.setLocale('id');
    overlay.refresh();
    overlay.update(0.1, 0, 0, 1280, 720);
    expect(walletLabel.querySelector('.world-label__title')?.textContent).toBe(
      ID['district.wallet.name'],
    );
    overlay.dispose();
    state.dispose();
  });

  it('throttles projections to labelUpdateSeconds and toggles with setVisible', () => {
    const { overlay, container, camera, state } = makeOverlay();
    expect(container.style.display).toBe('');
    overlay.setVisible(false);
    expect(overlay.isVisible).toBe(false);
    expect(container.style.display).toBe('none');
    overlay.setVisible(true);
    expect(overlay.isVisible).toBe(true);
    expect(container.style.display).toBe('block');
    // A tiny delta is ignored until the interval elapses.
    const target = cityLabelForTest('friendbot');
    const targetLabel = CITY_LAYOUT.districtLabels.find((entry) => entry.key === target);
    if (!targetLabel) return;
    aimAt(camera, targetLabel);
    overlay.update(config.districtWorld.labelUpdateSeconds, 0, 0, 1280, 720);
    const element = districtLabel(container, target);
    const transformBefore = element.style.transform;
    expect(transformBefore).toMatch(/^translate3d\(/);
    element.style.transform = 'translate3d(999px, 999px, 0px)';
    // Shift the camera so a real projection update would produce a new transform.
    camera.position.x += 2;
    camera.updateMatrixWorld(true);
    overlay.update(0.001, 0, 0, 1280, 720);
    expect(element.style.transform).toBe('translate3d(999px, 999px, 0px)');
    overlay.update(config.districtWorld.labelUpdateSeconds, 0, 0, 1280, 720);
    expect(element.style.transform).not.toBe('translate3d(999px, 999px, 0px)');
    overlay.dispose();
    state.dispose();
    expect(document.querySelector('.world-labels')).toBeNull();
  });
});

function cityLabelForTest(key: string): string {
  expect(CITY_LAYOUT.districts.some((district) => district.key === key)).toBe(true);
  return key;
}
