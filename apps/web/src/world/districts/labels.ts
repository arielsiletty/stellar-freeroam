import { Vector3, type PerspectiveCamera } from 'three';
import { config } from '@core/config';
import { formatInteger, formatXlm, type I18n } from '@core/i18n';
import type { CityLayout, LayoutLabel } from '@world/layout';
import { CITY_LAYOUT } from '@world/layout';
import { formatShortAddress, type DistrictWorldState } from './state';

const HALF = 0.5;
const SCREEN_MIN = -1.15;
const SCREEN_MAX = 1.15;
const POSITION_EPSILON_SQ = 0.25;
const MAX_WIDTH = 320;
const BACKGROUND = 'rgba(11, 16, 32, 0.82)';
const TEXT_COLOR = '#ffffff';
const SUBTLE_COLOR = 'rgba(255, 255, 255, 0.78)';
const BASE_FONT = '600 12px/1.3 ui-sans-serif, system-ui, sans-serif';
const SUB_FONT = '500 11px/1.3 ui-sans-serif, system-ui, sans-serif';

export interface DistrictLabelOverlayOptions {
  readonly camera: PerspectiveCamera;
  readonly i18n: I18n;
  readonly state: DistrictWorldState;
  readonly layout?: CityLayout;
  readonly parent?: HTMLElement;
}

interface LabelEntry {
  readonly element: HTMLDivElement;
  readonly glyph: HTMLSpanElement;
  readonly title: HTMLSpanElement;
  readonly line: HTMLSpanElement;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly maxDistance: number;
  readonly maxDistanceSq: number;
  readonly kind: 'district' | 'sign';
  readonly districtKey: string | null;
  visible: boolean;
  lastLeft: number;
  lastTop: number;
}

function createLabelEntry(
  parent: HTMLElement,
  anchor: LayoutLabel,
  accent: string,
  kind: 'district' | 'sign',
  glyphText: string,
  maxDistance: number,
  districtKey: string | null,
  signId: string | null = null,
): LabelEntry {
  const element = document.createElement('div');
  element.className = `world-label world-label--${kind}`;
  element.dataset['kind'] = kind;
  if (districtKey !== null) element.dataset['district'] = districtKey;
  if (signId !== null) element.dataset['sign'] = signId;
  element.style.position = 'absolute';
  element.style.left = '0';
  element.style.top = '0';
  element.style.display = 'none';
  element.style.pointerEvents = 'none';
  element.style.userSelect = 'none';
  element.style.maxWidth = `${MAX_WIDTH}px`;
  element.style.whiteSpace = 'normal';
  element.style.textAlign = 'center';
  element.style.padding = '3px 8px';
  element.style.borderRadius = '6px';
  element.style.border = `1px solid ${accent}`;
  element.style.background = BACKGROUND;
  element.style.color = TEXT_COLOR;
  element.style.font = BASE_FONT;
  element.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.35)';
  element.style.willChange = 'transform';

  const glyph = document.createElement('span');
  glyph.className = 'world-label__glyph';
  glyph.textContent = glyphText;
  glyph.style.display = 'inline-block';
  glyph.style.marginRight = '4px';
  glyph.style.color = accent;
  glyph.style.fontWeight = '700';

  const title = document.createElement('span');
  title.className = 'world-label__title';
  title.style.display = 'inline';

  const line = document.createElement('span');
  line.className = 'world-label__line';
  line.style.display = 'block';
  line.style.color = SUBTLE_COLOR;
  line.style.font = SUB_FONT;

  element.appendChild(glyph);
  element.appendChild(title);
  element.appendChild(line);
  parent.appendChild(element);

  return {
    element,
    glyph,
    title,
    line,
    x: anchor.x,
    y: anchor.y,
    z: anchor.z,
    maxDistance,
    maxDistanceSq: maxDistance * maxDistance,
    kind,
    districtKey,
    visible: false,
    lastLeft: Number.NaN,
    lastTop: Number.NaN,
  };
}

/**
 * DOM label overlay projected from the 3D camera: district names and icons
 * (never colour alone) plus live signs derived from world state.
 *
 * Text updates only when `state.revision` changes or the locale changes;
 * projection updates are throttled to `config.districtWorld.labelUpdateSeconds`
 * and reuse a single vector so the render loop allocates nothing.
 */
export class DistrictLabelOverlay {
  private readonly camera: PerspectiveCamera;
  private readonly i18n: I18n;
  private readonly state: DistrictWorldState;
  private readonly layout: CityLayout;
  private readonly container: HTMLDivElement;
  private readonly entries: LabelEntry[] = [];
  private walletEntry: LabelEntry | null = null;
  private ledgerEntry: LabelEntry | null = null;
  private feeEntry: LabelEntry | null = null;
  private observatoryEntry: LabelEntry | null = null;
  private soroswapEntry: LabelEntry | null = null;
  private readonly projection = new Vector3();
  private lastRevision = -1;
  private lastLocale: string | null = null;
  private timer = 0;
  private visible = true;
  private disposed = false;

  constructor(options: DistrictLabelOverlayOptions) {
    this.camera = options.camera;
    this.i18n = options.i18n;
    this.state = options.state;
    this.layout = options.layout ?? CITY_LAYOUT;

    const parent = options.parent ?? document.body;
    this.container = document.createElement('div');
    this.container.className = 'world-labels';
    this.container.style.position = 'fixed';
    this.container.style.inset = '0';
    this.container.style.zIndex = '5';
    this.container.style.overflow = 'hidden';
    this.container.style.pointerEvents = 'none';
    parent.appendChild(this.container);

    const d = config.districtWorld;
    for (const district of this.layout.districts) {
      const label = this.layout.districtLabels.find((entry) => entry.key === district.key);
      if (!label) continue;
      this.entries.push(
        createLabelEntry(
          this.container,
          label,
          `#${district.accent.getHexString()}`,
          'district',
          district.glyph,
          d.districtLabelMaxDistance,
          district.key,
        ),
      );
    }

    this.walletEntry = this.addSign(
      'wallet',
      this.layout.wallet.signLabel,
      this.districtAccent('wallet'),
      '⌂',
      d.signLabelMaxDistance,
    );
    this.ledgerEntry = this.addSign(
      'ledger',
      this.layout.ledger.sign,
      this.districtAccent('ledger'),
      '▲',
      d.signLabelMaxDistance,
    );
    this.feeEntry = this.addSign(
      'fee',
      this.layout.post.feeBoothSign,
      this.districtAccent('post'),
      '✉',
      d.signLabelMaxDistance,
    );
    const observatorySign: LayoutLabel = {
      x: this.layout.observatory.x,
      y: d.observatoryHeight * 0.6,
      z:
        this.layout.observatory.z +
        d.observatoryDepth * HALF +
        d.observatoryRoofOverhang,
    };
    this.observatoryEntry = this.addSign(
      'observatory',
      observatorySign,
      this.districtAccent('observatory'),
      '◎',
      d.signLabelMaxDistance,
    );
    this.soroswapEntry = this.addSign(
      'soroswap',
      this.layout.soroswap.boardLabel,
      this.districtAccent('soroswap'),
      '⊘',
      d.signLabelMaxDistance,
    );

    this.refreshText();
  }

  /** Force text refresh on the next update (for example after a locale change). */
  refresh(): void {
    this.lastLocale = null;
    this.lastRevision = -1;
  }

  /** Show or hide the whole overlay (for example when a menu covers the game). */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (this.disposed) return;
    this.container.style.display = visible ? 'block' : 'none';
    if (!visible) {
      for (const entry of this.entries) {
        entry.visible = false;
        entry.element.style.display = 'none';
      }
    }
  }

  /** True when the overlay is currently shown. */
  get isVisible(): boolean {
    return this.visible;
  }

  /** Throttled per-frame update; allocation occurs only at the DOM boundary. */
  update(
    deltaSeconds: number,
    playerX: number,
    playerZ: number,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.disposed) return;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) return;
    this.timer -= deltaSeconds;
    if (this.timer > 0) return;
    this.timer = config.districtWorld.labelUpdateSeconds;

    if (!this.visible) return;
    if (this.lastLocale !== this.i18n.currentLocale || this.lastRevision !== this.state.revision) {
      this.refreshText();
    }
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    const camera = this.camera;
    const halfWidth = viewportWidth * HALF;
    const halfHeight = viewportHeight * HALF;
    for (let i = 0; i < this.entries.length; i += 1) {
      const entry = this.entries[i];
      if (!entry) continue;
      const dx = entry.x - playerX;
      const dz = entry.z - playerZ;
      if (dx * dx + dz * dz > entry.maxDistanceSq) {
        this.setEntryVisible(entry, false);
        continue;
      }
      this.projection.set(entry.x, entry.y, entry.z);
      this.projection.project(camera);
      const nx = this.projection.x;
      const ny = this.projection.y;
      const nz = this.projection.z;
      if (
        nz < -1 ||
        nz > 1 ||
        nx < SCREEN_MIN ||
        nx > SCREEN_MAX ||
        ny < SCREEN_MIN ||
        ny > SCREEN_MAX
      ) {
        this.setEntryVisible(entry, false);
        continue;
      }
      this.setEntryVisible(entry, true);
      const left = (nx + 1) * halfWidth;
      const top = (1 - ny) * halfHeight;
      const deltaX = left - entry.lastLeft;
      const deltaY = top - entry.lastTop;
      const deltaSq = deltaX * deltaX + deltaY * deltaY;
      if (!(deltaSq <= POSITION_EPSILON_SQ)) {
        entry.lastLeft = left;
        entry.lastTop = top;
        entry.element.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = 0; i < this.entries.length; i += 1) {
      const entry = this.entries[i];
      entry?.element.remove();
    }
    this.entries.length = 0;
    this.container.remove();
  }

  private addSign(
    signId: string,
    anchor: LayoutLabel,
    accent: string,
    glyphText: string,
    maxDistance: number,
  ): LabelEntry {
    const entry = createLabelEntry(
      this.container,
      anchor,
      accent,
      'sign',
      glyphText,
      maxDistance,
      null,
      signId,
    );
    this.entries.push(entry);
    return entry;
  }

  private districtAccent(key: 'wallet' | 'ledger' | 'post' | 'observatory' | 'soroswap'): string {
    const district = this.layout.districts.find((entry) => entry.key === key);
    return district ? `#${district.accent.getHexString()}` : '#ffffff';
  }

  private setEntryVisible(entry: LabelEntry, show: boolean): void {
    if (entry.visible === show) return;
    entry.visible = show;
    entry.element.style.display = show ? 'block' : 'none';
    if (show) {
      entry.lastLeft = Number.NaN;
      entry.lastTop = Number.NaN;
    }
  }

  private refreshText(): void {
    this.lastLocale = this.i18n.currentLocale;
    this.lastRevision = this.state.revision;
    const t = this.i18n;
    const locale = t.currentLocale;
    const state = this.state;

    for (let i = 0; i < this.entries.length; i += 1) {
      const entry = this.entries[i];
      if (!entry || entry.kind !== 'district' || entry.districtKey === null) continue;
      const prefix = `district.${entry.districtKey}`;
      entry.title.textContent = t.t(`${prefix}.name`);
      let detail = t.t(`${prefix}.role`);
      if (entry.districtKey === 'observatory') {
        detail = `${detail} · ${t.t('history.count', { count: state.txCount })}`;
      }
      entry.line.textContent = detail;
    }

    // Wallet sign: short address and testnet balance.
    const walletEntry = this.walletEntry;
    if (walletEntry) {
      walletEntry.title.textContent = formatShortAddress(state.address);
      walletEntry.line.textContent = `${t.t('hud.balanceLabel')}: ${t.t('hud.balanceValue', {
        amount: formatXlm(locale, state.balanceXlm),
      })}`;
    }

    // Ledger sign: live ledger sequence.
    const ledgerEntry = this.ledgerEntry;
    if (ledgerEntry) {
      ledgerEntry.title.textContent = t.t('hud.ledgerLabel');
      ledgerEntry.line.textContent = t.t('hud.ledgerValue', {
        sequence: formatInteger(locale, state.ledger.sequence),
      });
    }

    // Fee booth sign: fee in stroops and the account sequence number.
    const feeEntry = this.feeEntry;
    if (feeEntry) {
      const fee = state.feeStroops ?? '—';
      const sequence = state.sequence ?? '—';
      feeEntry.title.textContent = t.t('learning.behind.fee');
      feeEntry.line.textContent =
        `${t.t('learning.behind.feeValue', { fee })} · ` +
        `${t.t('learning.behind.sequence')}: ${sequence}`;
    }

    // Observatory sign: session transaction history count.
    const observatoryEntry = this.observatoryEntry;
    if (observatoryEntry) {
      observatoryEntry.title.textContent = t.t('history.title');
      observatoryEntry.line.textContent =
        `${t.t('history.count', { count: state.txCount })} · ` +
        t.t('history.openExplorer');
    }

    // Soroswap gate board: coming soon + explanation, not colour alone.
    const soroswapEntry = this.soroswapEntry;
    if (soroswapEntry) {
      soroswapEntry.title.textContent =
        `${t.t('district.soroswap.role')} · ${t.t('map.locked')}`;
      soroswapEntry.line.textContent = t.t('district.soroswap.description');
    }
  }
}
