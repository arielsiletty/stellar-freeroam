import { afterEach, describe, expect, it } from 'vitest';
import type { ActionRequestLike } from '@actions/types';
import { WorkshopScreen } from '@workshop/screens/WorkshopScreen';
import { NearbyContractValues } from '@workshop/components/NearbyContractValues';
import { byTestId, flush, setup } from '../ui/fixtures';
import { createWorkshopHarness, settle, type WorkshopHarness } from './helpers';

const harnesses: WorkshopHarness[] = [];

function harness(...args: Parameters<typeof createWorkshopHarness>): WorkshopHarness {
  const created = createWorkshopHarness(...args);
  harnesses.push(created);
  return created;
}

async function waitFor(predicate: () => boolean, turns = 80): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    if (predicate()) return;
    await settle(1);
  }
  throw new Error('condition not reached');
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function blurInput(input: HTMLInputElement): void {
  input.dispatchEvent(new FocusEvent('blur'));
}

afterEach(() => {
  while (harnesses.length > 0) harnesses.pop()?.dispose();
});

describe('WorkshopScreen', () => {
  it('renders the shelf, privacy warning, source highlights and validated deploy form', async () => {
    const h = harness();
    await h.runtime.loadManifest();
    const ui = setup({
      renderWorkshop: () => <WorkshopScreen workshop={h.runtime} />,
      nearbyContracts: () => <NearbyContractValues workshop={h.runtime} />,
    });
    ui.controller.navigate('workshop');
    await flush();

    const screen = ui.container.querySelector('.workshop-screen');
    expect(screen).not.toBeNull();
    for (const id of ['counter', 'lock-door', 'message-board', 'ballot']) {
      expect(byTestId(ui.container, `workshop-template-${id}`)).toBeTruthy();
    }
    expect(ui.container.querySelector('.workshop-privacy')?.textContent).toContain(
      'en:workshop.privacyWarning',
    );
    expect(byTestId(ui.container, 'workshop-wasm-state').dataset['status']).toBe('verified');
    expect(ui.container.querySelectorAll('.source-line__highlight').length).toBeGreaterThan(0);
    expect(ui.container.querySelector('.workshop-building-preview')?.textContent).toContain(
      'en:workshop.model.counter-tower',
    );
    expect(ui.container.querySelector('.workshop-contracts')).toBeNull();

    const templateButton = byTestId<HTMLButtonElement>(ui.container, 'workshop-template-lock-door');
    templateButton.click();
    await waitFor(
      () =>
        h.runtime.selectedTemplateId.value === 'lock-door' &&
        h.runtime.wasmState.value.status === 'verified',
    );
    await flush();
    expect(byTestId(ui.container, 'workshop-wasm-state').dataset['status']).toBe('verified');

    const doorInput = ui.container.querySelector<HTMLInputElement>('#deploy-lock-door-door_name');
    if (!doorInput) throw new Error('door name input missing');
    setInputValue(doorInput, 'é'.repeat(33));
    await settle(2);
    blurInput(doorInput);
    await flush();
    const error = ui.container.querySelector('.workshop-form .form-error[role="alert"]');
    expect(error?.textContent).toContain('errors.workshop.length');
    const submit = ui.container.querySelector<HTMLButtonElement>('.workshop-form button[type="submit"]');
    if (!submit) throw new Error('deploy button missing');
    expect(submit.disabled).toBe(false);
    submit.click();
    await flush();
    expect(h.opened).toHaveLength(0);

    setInputValue(doorInput, 'Kota Gate');
    await settle(2);
    await flush();
    submit.click();
    await settle(4);
    expect(h.opened).toHaveLength(1);
    expect(h.opened[0]?.kind).toBe('deploy');
    expect(ui.container.querySelector('.workshop-form .form-error[role="alert"]')).toBeNull();
  });

  it('shows the empty invoke state and lets a user submit a read-only call', async () => {
    const h = harness();
    await h.service.fundWithFriendbot().then((handle) => handle.result);
    await h.runtime.loadManifest();
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    const handle = await request.run();
    expect(await handle.result).toBe('success');
    await settle(2);
    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('contract missing');
    h.runtime.selectContract(deployed.contractId);

    const ui = setup({
      renderWorkshop: () => <WorkshopScreen workshop={h.runtime} />,
    });
    ui.controller.navigate('workshop');
    await flush();

    const option = byTestId(ui.container, 'workshop-contract-option');
    expect(option.textContent).toContain(deployed.contractId);
    expect(option.textContent).toContain('en:workshop.template.counter.name');
    expect(byTestId(ui.container, 'workshop-function-increment').textContent).toContain(
      'en:workshop.function.counter.increment',
    );

    const getButton = byTestId<HTMLButtonElement>(ui.container, 'workshop-function-get');
    getButton.click();
    await flush();
    const readButton = byTestId<HTMLButtonElement>(ui.container, 'workshop-invoke-button');
    expect(readButton.textContent).toContain('en:workshop.invoke.readButton');
    readButton.click();
    await waitFor(() => h.runtime.readback.value.status === 'ready');
    await flush();
    expect(ui.container.querySelector('.workshop-readback')?.textContent).toContain('0');
  });

  it('shows the placeholder when no workshop runtime is connected', async () => {
    const ui = setup();
    ui.controller.navigate('workshop');
    await flush();
    expect(ui.container.querySelector('.workshop-screen')).not.toBeNull();
  });
});

describe('NearbyContractValues HUD', () => {
  it('renders live values for contracts within 30 m inside the game HUD', async () => {
    const h = harness();
    const fundHandle = await h.service.fundWithFriendbot();
    expect(await fundHandle.result).toBe('success');
    await h.runtime.loadManifest();
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0] as ActionRequestLike | undefined;
    if (!request) throw new Error('deploy request missing');
    const tx = await request.run();
    expect(await tx.result).toBe('success');
    await settle(2);
    h.runtime.setPlayerPosition(1, 1);
    h.service.tickLedger();
    await waitFor(() => h.runtime.nearby.value.length === 1);

    const Near = (): ReturnType<typeof NearbyContractValues> =>
      h.runtime ? <NearbyContractValues workshop={h.runtime} /> : null;
    const ui = setup({ nearbyContracts: Near });
    ui.controller.goToRoot('game');
    await flush();

    const panel = byTestId(ui.container, 'nearby-contracts');
    expect(panel.textContent).toContain('en:workshop.nearby.label');
    expect(panel.textContent).toContain('en:workshop.template.counter.name');
    expect(panel.textContent).toContain('0');
    const contractId = h.runtime.contracts.value[0]?.contractId;
    if (!contractId) throw new Error('contract missing');
    expect(byTestId(ui.container, `nearby-contract-${contractId}`).textContent).toContain(
      'en:workshop.nearby.distance',
    );
  });
});
