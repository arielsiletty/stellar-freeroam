import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import type { ActionRequestLike } from '@actions/types';
import { createWorkshopHarness, readContractsBytes, readContractsFile, settle, type WorkshopHarness } from './helpers';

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

async function fund(h: WorkshopHarness): Promise<void> {
  const handle = await h.service.fundWithFriendbot();
  expect(await handle.result).toBe('success');
}

async function runRequest(request: ActionRequestLike): Promise<string> {
  const handle = await request.run();
  return await handle.result;
}

async function waitTemplateReady(h: WorkshopHarness): Promise<void> {
  await waitFor(
    () =>
      h.runtime.wasmState.value.status !== 'checking' &&
      h.runtime.sourceState.value.status !== 'loading' &&
      h.runtime.selectedTemplateId.value !== null,
  );
}

afterEach(() => {
  while (harnesses.length > 0) harnesses.pop()?.dispose();
});

describe('WorkshopRuntime manifest and template shelf', () => {
  it('loads the manifest, selects the first template and prepares deploy data', async () => {
    const h = harness();
    const previewSpy = vi.spyOn(h.service, 'preview');
    await h.runtime.loadManifest();
    expect(h.runtime.manifestState.value).toEqual({ status: 'ready' });
    expect(h.runtime.templates.value.map((template) => template.id)).toEqual([
      'counter',
      'lock-door',
      'message-board',
      'ballot',
    ]);
    expect(h.runtime.selectedTemplateId.value).toBe('counter');
    expect(h.runtime.wasmState.value).toMatchObject({
      status: 'verified',
      hash: '9cdbee764d04d42abeecbcc6c27be14ce15c142d22d08f901fea954419442ef5',
      size: 2472,
    });
    const source = h.runtime.sourceState.value;
    expect(source.status).toBe('ready');
    if (source.status === 'ready') {
      expect(source.preview.highlightCount).toBeGreaterThan(0);
      expect(source.raw).toContain('pub fn __constructor');
    }
    expect(h.runtime.deployForm.value?.values).toMatchObject({
      owner: h.service.getAddress(),
      initial_value: '0',
      step: '1',
    });
    expect(h.runtime.deployPreview.value).toEqual({
      status: 'ready',
      feeStroops: config.network.baseFeeStroops,
    });
    expect(previewSpy).toHaveBeenCalledWith(
      'deploy',
      'counter',
      expect.any(Array),
      expect.objectContaining({
        wasmHash: '9cdbee764d04d42abeecbcc6c27be14ce15c142d22d08f901fea954419442ef5',
        wasmBase64: expect.any(String),
      }),
    );
  });

  it('fills wallet-default fields when the wallet is created after the manifest loads', async () => {
    const h = harness({ createWallet: false });
    await h.runtime.loadManifest();
    expect(h.runtime.deployForm.value?.values).toMatchObject({ owner: '' });
    const address = h.service.createWallet();
    h.bus.emit({ type: 'wallet', address, funded: false });
    expect(h.runtime.deployForm.value?.values.owner).toBe(address);
    await settle();
    expect(h.runtime.deployPreview.value.status).toBe('ready');
  });

  it('reports manifest load failures', async () => {
    const h = harness({
      fetcherOptions: { failures: new Set(['templates.json']) },
    });
    await h.runtime.loadManifest();
    expect(h.runtime.manifestState.value).toEqual({
      status: 'error',
      errorKey: 'errors.workshop.manifest',
    });
    expect(h.runtime.selectedTemplateId.value).toBeNull();
  });

  it('switches templates, resets forms and loads the selected source and WASM', async () => {
    const h = harness();
    await h.runtime.loadManifest();
    await h.runtime.selectTemplate('lock-door');
    expect(h.runtime.selectedTemplateId.value).toBe('lock-door');
    expect(h.runtime.deployForm.value?.values).toEqual({
      owner: h.service.getAddress(),
      door_name: 'Kota Gate',
    });
    const source = h.runtime.sourceState.value;
    expect(source.status).toBe('ready');
    if (source.status === 'ready') {
      expect(source.raw).toContain('pub fn open');
    }
    expect(h.runtime.wasmState.value).toMatchObject({ status: 'verified', size: 1866 });
  });

  it('blocks deployment when WASM fails the size gate', async () => {
    const h = harness({
      fetcherOptions: {
        overrides: { 'counter.wasm': readContractsBytes('counter.wasm').slice(1) },
      },
    });
    await h.runtime.loadManifest();
    expect(h.runtime.wasmState.value).toEqual({
      status: 'error',
      errorKey: 'errors.workshop.wasm-size',
    });
    expect(await h.runtime.requestDeploy()).toBe(false);
    expect(h.opened).toHaveLength(0);
    expect(h.runtime.deploySubmitError.value).toBe('errors.workshop.wasm-size');
  });

  it('blocks deployment when WASM fails the hash gate', async () => {
    const h = harness({
      fetcherOptions: {
        overrides: { 'templates.json': mutatedCounterHash() },
      },
    });
    await h.runtime.loadManifest();
    expect(h.runtime.wasmState.value).toEqual({
      status: 'error',
      errorKey: 'errors.workshop.wasm-hash',
    });
    expect(await h.runtime.requestDeploy()).toBe(false);
    expect(h.opened).toHaveLength(0);
  });

  it('shows inline validation errors and blocks deploy for bad parameters', async () => {
    const h = harness();
    await h.runtime.loadManifest();
    h.runtime.setDeployField('step', '0');
    expect(h.runtime.deployPreview.value).toEqual({ status: 'idle' });
    expect(await h.runtime.requestDeploy()).toBe(false);
    expect(h.runtime.deployShowAll.value).toBe(true);
    expect(h.runtime.deployValidation().errors).toEqual({
      step: 'errors.workshop.range',
    });
    expect(h.opened).toHaveLength(0);
    h.runtime.setDeployField('owner', 'not-an-address');
    expect(h.runtime.deployValidation().errors).toEqual({
      owner: 'errors.workshop.address',
      step: 'errors.workshop.range',
    });
  });

  it('surfaces simulation failure previews on the deploy request', async () => {
    const h = harness();
    await h.runtime.loadManifest();
    h.service.failNext('simulation-failed');
    expect(await h.runtime.requestDeploy()).toBe(true);
    expect(h.runtime.deployPreview.value).toEqual({
      status: 'error',
      feeStroops: null,
      errorKey: 'errors.simulation.failed',
    });
    const request = h.opened[0];
    expect(request?.kind).toBe('deploy');
    expect(request?.previewErrorKey).toBe('errors.simulation.failed');
    expect(request?.values).toEqual({
      template: 'workshop.template.counter.name',
      fee: '0.00001',
    });
  });

  it('fails the deploy transaction when the account is unfunded', async () => {
    const h = harness();
    await h.runtime.loadManifest();
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    expect(await runRequest(request)).toBe('failed');
    expect(h.service.getDeployedContracts()).toEqual([]);
  });
});

describe('WorkshopRuntime deploy and invoke flows', () => {
  it('deploys and invokes one function for each of the four templates', async () => {
    const h = harness();
    await fund(h);
    await h.runtime.loadManifest();
    const scenarios = [
      {
        id: 'counter',
        invoke: 'increment',
        readFn: 'get',
        expected: { type: 'number', value: '1' },
      },
      {
        id: 'lock-door',
        invoke: 'open',
        readFn: 'is_open',
        expected: { type: 'bool', value: true },
      },
      {
        id: 'message-board',
        invoke: 'set_message',
        readFn: 'get_message',
        expected: { type: 'string', value: 'Hello, testnet!' },
      },
      {
        id: 'ballot',
        invoke: 'vote',
        readFn: 'get_count',
        expected: { type: 'number', value: '1' },
      },
    ] as const;

    let deployedCount = 0;
    for (const scenario of scenarios) {
      await h.runtime.selectTemplate(scenario.id);
      await waitTemplateReady(h);
      expect(h.runtime.selectedTemplateId.value).toBe(scenario.id);
      expect(h.runtime.wasmState.value.status).toBe('verified');

      expect(await h.runtime.requestDeploy()).toBe(true);
      const deployRequest = h.opened[h.opened.length - 1];
      expect(deployRequest?.kind).toBe('deploy');
      if (!deployRequest) throw new Error('deploy request missing');
      expect(deployRequest.previewErrorKey).toBeUndefined();
      expect(await runRequest(deployRequest)).toBe('success');
      deployedCount += 1;
      await settle(2);
      expect(h.runtime.contracts.value).toHaveLength(deployedCount);
      const deployed = h.runtime.contracts.value[deployedCount - 1];
      if (!deployed) throw new Error('deployed contract missing');
      expect(deployed.templateId).toBe(scenario.id);

      h.runtime.selectContract(deployed.contractId);
      expect(h.runtime.selectedContractId.value).toBe(deployed.contractId);
      expect(h.runtime.selectedFunctionName.value).toBe(scenario.invoke);
      await waitFor(() => h.runtime.readback.value.status === 'ready');

      expect(h.runtime.invokeValidation().ok).toBe(true);
      expect(await h.runtime.requestInvoke()).toBe(true);
      const invokeRequest = h.opened[h.opened.length - 1];
      expect(invokeRequest?.kind).toBe('invoke');
      if (!invokeRequest) throw new Error('invoke request missing');
      expect(invokeRequest.previewErrorKey).toBeUndefined();
      expect(await runRequest(invokeRequest)).toBe('success');
      await settle(2);

      h.runtime.selectFunction(scenario.readFn);
      expect(await h.runtime.readSelectedFunction()).toBe(true);
      expect(h.runtime.readback.value).toEqual({
        status: 'ready',
        value: scenario.expected,
      });
      expect(h.runtime.contractValues.value[deployed.contractId]).toEqual({
        value: scenario.expected,
      });
    }
    expect(h.runtime.contracts.value).toHaveLength(4);
    expect(h.opened.map((request) => request.kind)).toEqual([
      'deploy',
      'invoke',
      'deploy',
      'invoke',
      'deploy',
      'invoke',
      'deploy',
      'invoke',
    ]);
  });

  it('shows simulation errors on invoke requests and blocks bad invoke args', async () => {
    const h = harness();
    await fund(h);
    await h.runtime.loadManifest();
    await h.runtime.selectTemplate('ballot');
    await waitTemplateReady(h);
    expect(await h.runtime.requestDeploy()).toBe(true);
    const deployRequest = h.opened[0];
    if (!deployRequest) throw new Error('deploy request missing');
    expect(await runRequest(deployRequest)).toBe('success');
    await settle(2);
    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('deployed contract missing');

    h.runtime.selectContract(deployed.contractId);
    await waitFor(() => h.runtime.readback.value.status === 'ready');
    expect(h.runtime.selectedFunctionName.value).toBe('vote');

    h.runtime.setInvokeField('option', '3');
    expect(h.runtime.invokeValidation().errors).toEqual({ option: 'errors.workshop.range' });
    expect(await h.runtime.requestInvoke()).toBe(false);
    expect(h.runtime.invokeShowAll.value).toBe(true);
    expect(h.opened).toHaveLength(1);

    h.runtime.setInvokeField('option', '2');
    h.runtime.setInvokeField('voter', 'bad-address');
    expect(h.runtime.invokeValidation().errors).toEqual({ voter: 'errors.workshop.address' });
    expect(await h.runtime.requestInvoke()).toBe(false);
    expect(h.opened).toHaveLength(1);

    h.runtime.setInvokeField('voter', h.service.getAddress());
    await settle(2);
    h.service.failNext('simulation-failed');
    expect(await h.runtime.requestInvoke()).toBe(true);
    const invokeRequest = h.opened[1];
    expect(invokeRequest?.kind).toBe('invoke');
    expect(invokeRequest?.previewErrorKey).toBe('errors.simulation.failed');
    expect(h.runtime.invokePreview.value).toEqual({
      status: 'error',
      feeStroops: null,
      errorKey: 'errors.simulation.failed',
    });
  });

  it('reads read-only functions without opening a transaction and reports errors', async () => {
    const h = harness();
    await fund(h);
    await h.runtime.loadManifest();
    await h.runtime.selectTemplate('message-board');
    await waitTemplateReady(h);
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    expect(await runRequest(request)).toBe('success');
    await settle(2);
    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('deployed contract missing');
    h.runtime.selectContract(deployed.contractId);
    await waitFor(() => h.runtime.readback.value.status === 'ready');

    h.runtime.selectFunction('get_message');
    expect(h.runtime.selectedFunctionName.value).toBe('get_message');
    expect(await h.runtime.readSelectedFunction()).toBe(true);
    expect(h.runtime.readback.value).toEqual({
      status: 'ready',
      value: { type: 'string', value: 'Hello, testnet!' },
    });
    expect(h.opened).toHaveLength(1);

    h.service.setReachable(false);
    expect(await h.runtime.readSelectedFunction()).toBe(false);
    expect(h.runtime.readback.value).toEqual({
      status: 'error',
      errorKey: 'errors.network.offline',
    });
  });

  it('focuses a contract and refreshes readback on the ledger', async () => {
    const h = harness();
    await fund(h);
    await h.runtime.loadManifest();
    await waitTemplateReady(h);
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    expect(await runRequest(request)).toBe('success');
    await settle(2);
    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('deployed contract missing');
    h.runtime.focusContract(deployed.contractId);
    expect(h.runtime.selectedContractId.value).toBe(deployed.contractId);
    await waitFor(() => h.runtime.readback.value.status === 'ready');
    expect(h.runtime.readback.value).toEqual({
      status: 'ready',
      value: { type: 'number', value: '0' },
    });
    h.runtime.focusContract(null);
    expect(h.runtime.selectedContractId.value).toBeNull();
  });

  it('silently refreshes the selected readback when a new ledger arrives', async () => {
    const h = harness();
    await fund(h);
    await h.runtime.loadManifest();
    await waitTemplateReady(h);
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    expect(await runRequest(request)).toBe('success');
    await settle(2);
    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('deployed contract missing');
    h.runtime.focusContract(deployed.contractId);
    await waitFor(() => h.runtime.readback.value.status === 'ready');

    let reads = 0;
    h.service.readContract = async () => {
      reads += 1;
      return { ok: true, value: { type: 'number', value: '1' } };
    };
    h.bus.emit({
      type: 'ledger',
      sequence: 987654,
      closedAt: new Date().toISOString(),
    });
    await waitFor(
      () =>
        h.runtime.readback.value.status === 'ready' &&
        h.runtime.readback.value.value?.value === '1',
    );
    expect(reads).toBeGreaterThanOrEqual(1);
  });

  it('publishes ledger-cached live values for nearby contract buildings', async () => {
    const h = harness({
      contractPositions: {},
    });
    await fund(h);
    await h.runtime.loadManifest();
    await waitTemplateReady(h);
    expect(await h.runtime.requestDeploy()).toBe(true);
    const request = h.opened[0];
    if (!request) throw new Error('deploy request missing');
    expect(await runRequest(request)).toBe('success');
    await settle(2);

    h.runtime.setPlayerPosition(1, 1);
    h.service.tickLedger();
    await waitFor(() => h.runtime.nearby.value.length === 1);
    expect(h.runtime.nearby.value[0]).toMatchObject({
      contractId: h.runtime.contracts.value[0]?.contractId,
      templateId: 'counter',
      fn: 'get',
      value: { type: 'number', value: '0' },
      distance: 0,
    });

    const deployed = h.runtime.contracts.value[0];
    if (!deployed) throw new Error('deployed contract missing');
    h.runtime.selectContract(deployed.contractId);
    await waitFor(() => h.runtime.readback.value.status === 'ready');
    expect(await h.runtime.requestInvoke()).toBe(true);
    const invokeRequest = h.opened[1];
    if (!invokeRequest) throw new Error('invoke request missing');
    expect(await runRequest(invokeRequest)).toBe('success');
    h.service.tickLedger();
    await waitFor(
      () =>
        h.runtime.nearby.value[0]?.value?.type === 'number' &&
        h.runtime.nearby.value[0].value.value === '1',
    );
  });
});

function mutatedCounterHash(): string {
  const manifest = JSON.parse(readContractsFile('templates.json')) as {
    templates: { id: string; wasmHash: string }[];
  };
  const counter = manifest.templates.find((template) => template.id === 'counter');
  if (!counter) throw new Error('counter missing');
  counter.wasmHash = '0'.repeat(64);
  return JSON.stringify(manifest);
}
