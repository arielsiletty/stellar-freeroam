import { config } from '@core/config';
import { DEFAULT_INTERACTABLE_RADIUS, type Interactable } from '@world/Interactable';
import type { CityLayout, ContractPlot } from '@world/layout';

const INTERACTABLE_HEIGHT = config.movement.capsuleHeight * 0.5;

/** Stable IDs for every interactive object in Kota Pertama. */
export const INTERACTABLE_IDS = Object.freeze({
  walletSign: 'wallet-sign',
  friendbotFountain: 'friendbot-fountain',
  ledgerTower: 'ledger-tower',
  postOffice: 'post-office',
  feeBooth: 'fee-booth',
  workshop: 'workshop',
  observatory: 'observatory',
  soroswapGate: 'soroswap-gate',
});

export const MARKER_ID_PREFIX = 'marker-';
export const CONTRACT_ID_PREFIX = 'contract-';

/** IDs of the three starter guide markers. */
export function markerInteractableId(index: number): string {
  return `${MARKER_ID_PREFIX}${index + 1}`;
}

/** Stable interactable ID for a deployed contract building. */
export function contractInteractableId(contractId: string): string {
  return `${CONTRACT_ID_PREFIX}${contractId}`;
}

function makeInteractable(
  id: string,
  x: number,
  z: number,
  verbKey: string,
  requiresHold: boolean,
  radius: number = DEFAULT_INTERACTABLE_RADIUS,
  y: number = INTERACTABLE_HEIGHT,
): Interactable {
  return {
    id,
    position: { x, y, z },
    radius,
    verbKey,
    requiresHold,
  };
}

/**
 * Build the fixed district/object interactables from the layout. Deployed
 * contract buildings are appended later when the world receives deployments.
 */
export function createDistrictInteractables(layout: CityLayout): readonly Interactable[] {
  const list: Interactable[] = [
    makeInteractable(
      INTERACTABLE_IDS.walletSign,
      layout.wallet.interact.x,
      layout.wallet.interact.z,
      'verb.sign',
      false,
    ),
    makeInteractable(
      INTERACTABLE_IDS.friendbotFountain,
      layout.fountain.interact.x,
      layout.fountain.interact.z,
      'verb.fund',
      true,
    ),
    makeInteractable(
      INTERACTABLE_IDS.ledgerTower,
      layout.ledger.interact.x,
      layout.ledger.interact.z,
      'verb.read',
      false,
    ),
    makeInteractable(
      INTERACTABLE_IDS.postOffice,
      layout.post.postInteract.x,
      layout.post.postInteract.z,
      'verb.send',
      true,
    ),
    makeInteractable(
      INTERACTABLE_IDS.feeBooth,
      layout.post.feeBoothInteract.x,
      layout.post.feeBoothInteract.z,
      'verb.sign',
      false,
    ),
    makeInteractable(
      INTERACTABLE_IDS.workshop,
      layout.workshop.interact.x,
      layout.workshop.interact.z,
      'verb.sign',
      false,
    ),
    makeInteractable(
      INTERACTABLE_IDS.observatory,
      layout.observatory.interact.x,
      layout.observatory.interact.z,
      'verb.read',
      false,
    ),
    makeInteractable(
      INTERACTABLE_IDS.soroswapGate,
      layout.soroswap.interact.x,
      layout.soroswap.interact.z,
      'verb.locked',
      false,
    ),
  ];

  for (const marker of layout.markers) {
    list.push(makeInteractable(marker.id, marker.x, marker.z, 'verb.sign', false));
  }

  return list;
}

/** Create the interactable for a deployed contract building on a plot. */
export function createContractInteractable(
  contractId: string,
  plot: ContractPlot,
): Interactable {
  return makeInteractable(
    contractInteractableId(contractId),
    plot.x,
    plot.z,
    'verb.invoke',
    true,
  );
}

/** Mutable registry of interactables with stable id lookup and replacement. */
export class InteractableRegistry {
  private readonly items: Interactable[] = [];
  private readonly byId = new Map<string, Interactable>();

  constructor(initial: readonly Interactable[] = []) {
    for (const item of initial) this.add(item);
  }

  get size(): number {
    return this.items.length;
  }

  /** Live backing list for allocation-free scanning. Do not mutate directly. */
  get list(): readonly Interactable[] {
    return this.items;
  }

  add(item: Interactable): void {
    const existing = this.byId.get(item.id);
    if (existing) {
      const index = this.items.indexOf(existing);
      if (index >= 0) this.items[index] = item;
      this.byId.set(item.id, item);
      return;
    }
    this.items.push(item);
    this.byId.set(item.id, item);
  }

  remove(id: string): boolean {
    const existing = this.byId.get(id);
    if (!existing) return false;
    const index = this.items.indexOf(existing);
    if (index >= 0) this.items.splice(index, 1);
    this.byId.delete(id);
    return true;
  }

  get(id: string): Interactable | undefined {
    return this.byId.get(id);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  clear(): void {
    this.items.length = 0;
    this.byId.clear();
  }

  /** Snapshot copy for diagnostics/tests (not for the frame loop). */
  toArray(): readonly Interactable[] {
    return this.items.slice();
  }
}
