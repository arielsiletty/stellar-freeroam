import { signal, type ReadonlySignal } from '@preact/signals';
import { config } from '@core/config';
import type { EventBus, EventOf } from '@core/events';
import type { ActionRequestLike } from '@actions/types';
import type {
  DeployedContract,
  PreviewOptions,
  PreviewResult,
  SorobanValue,
} from '@stellar/StellarService';
import {
  createFormState,
  encodeInvokePreviewArgs,
  setFormValue,
  touchFormField,
  validateFormState,
  type FormState,
} from './form';
import {
  DEFAULT_CONTRACTS_BASE_URL,
  fetchTemplateManifest,
  fetchTemplateSource,
  getTemplate,
  loadVerifiedTemplateWasm,
} from './manifest';
import { NearbyContractCache } from './nearby';
import { buildSourcePreview, sourceHighlightTerms, type SourcePreview } from './source';
import {
  defaultFunctionName,
  findFunction,
  liveValueArgs,
  liveValueFunction,
} from './templates';
import {
  WorkshopError,
  type FormValidation,
  type NearbyContractValue,
  type PreviewState,
  type ReadbackState,
  type TemplateDefinition,
  type TemplateField,
  type TemplateFunction,
  type TemplateManifest,
  type WorkshopFetcher,
  type WorkshopServicePort,
  type WasmBundle,
} from './types';

export interface ManifestLoadState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly errorKey?: string;
}

export type WasmState =
  | { readonly status: 'idle' }
  | { readonly status: 'checking' }
  | { readonly status: 'verified'; readonly hash: string; readonly size: number }
  | { readonly status: 'error'; readonly errorKey: string };

export type SourceState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly preview: SourcePreview; readonly raw: string }
  | { readonly status: 'error'; readonly errorKey: string };

export interface WorkshopUiPort {
  openAction(request: ActionRequestLike): void;
}

export interface WorkshopRuntimeOptions {
  readonly bus: EventBus;
  readonly service: WorkshopServicePort;
  readonly ui: WorkshopUiPort;
  readonly fetcher?: WorkshopFetcher;
  readonly baseUrl?: string;
  readonly translate?: (key: string) => string;
  readonly getContractPosition?: (
    contract: DeployedContract,
    index: number,
  ) => { readonly x: number; readonly z: number } | null;
  readonly readRadius?: number;
}

export interface ContractValueState {
  readonly value?: SorobanValue;
  readonly errorKey?: string;
}

function errorKeyOf(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const key = (error as Record<string, unknown>)['errorKey'];
    if (typeof key === 'string' && key.length > 0) return key;
  }
  return fallback;
}

export function stroopsToXlm(stroops: string | null | undefined): string {
  const trimmed = (stroops ?? '').trim();
  if (!/^\d+$/.test(trimmed)) return '0';
  const decimals = config.network.xlmStroopDecimals;
  const value = BigInt(trimmed);
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, '0').replace(/0+$/u, '');
  return fraction.length > 0 ? `${whole.toString()}.${fraction}` : whole.toString();
}

function shortenContract(contractId: string): string {
  const chars = config.districtWorld.shortAddressChars;
  if (contractId.length <= chars * 2 + 1) return contractId;
  return `${contractId.slice(0, chars)}…${contractId.slice(-chars)}`;
}

/**
 * Reactive workshop state: manifest/template shelf, deploy and invoke forms,
 * source preview, simulation previews, readback and ledger-cached nearby
 * contract values. All transactions flow through the WP08 action panel.
 */
export class WorkshopRuntime {
  readonly manifestState: ReadonlySignal<ManifestLoadState>;
  readonly templates: ReadonlySignal<readonly TemplateDefinition[]>;
  readonly selectedTemplateId: ReadonlySignal<string | null>;
  readonly deployForm: ReadonlySignal<FormState | null>;
  readonly deployShowAll: ReadonlySignal<boolean>;
  readonly deployPreview: ReadonlySignal<PreviewState>;
  readonly wasmState: ReadonlySignal<WasmState>;
  readonly sourceState: ReadonlySignal<SourceState>;
  readonly deploySubmitError: ReadonlySignal<string | null>;
  readonly selectedContractId: ReadonlySignal<string | null>;
  readonly contracts: ReadonlySignal<readonly DeployedContract[]>;
  readonly selectedFunctionName: ReadonlySignal<string | null>;
  readonly invokeForm: ReadonlySignal<FormState | null>;
  readonly invokeShowAll: ReadonlySignal<boolean>;
  readonly invokePreview: ReadonlySignal<PreviewState>;
  readonly readback: ReadonlySignal<ReadbackState>;
  readonly contractValues: ReadonlySignal<Readonly<Record<string, ContractValueState>>>;
  readonly nearby: ReadonlySignal<readonly NearbyContractValue[]>;

  private readonly manifestStateSignal = signal<ManifestLoadState>({ status: 'loading' });
  private readonly templatesSignal = signal<readonly TemplateDefinition[]>([]);
  private readonly selectedTemplateIdSignal = signal<string | null>(null);
  private readonly deployFormSignal = signal<FormState | null>(null);
  private readonly deployShowAllSignal = signal(false);
  private readonly deployPreviewSignal = signal<PreviewState>({ status: 'idle' });
  private readonly wasmStateSignal = signal<WasmState>({ status: 'idle' });
  private readonly sourceStateSignal = signal<SourceState>({ status: 'idle' });
  private readonly deploySubmitErrorSignal = signal<string | null>(null);
  private readonly selectedContractIdSignal = signal<string | null>(null);
  private readonly contractsSignal = signal<readonly DeployedContract[]>([]);
  private readonly selectedFunctionNameSignal = signal<string | null>(null);
  private readonly invokeFormSignal = signal<FormState | null>(null);
  private readonly invokeShowAllSignal = signal(false);
  private readonly invokePreviewSignal = signal<PreviewState>({ status: 'idle' });
  private readonly readbackSignal = signal<ReadbackState>({ status: 'idle' });
  private readonly contractValuesSignal = signal<Readonly<Record<string, ContractValueState>>>({});
  private readonly nearbySignal = signal<readonly NearbyContractValue[]>([]);

  private readonly bus: EventBus;
  private readonly service: WorkshopServicePort;
  private readonly ui: WorkshopUiPort;
  private readonly fetcher: WorkshopFetcher | undefined;
  private readonly baseUrl: string;
  private readonly translate: (key: string) => string;
  private readonly loaderOptions: { readonly baseUrl: string; readonly fetcher?: WorkshopFetcher };
  private readonly nearbyCache: NearbyContractCache;
  private readonly unsubscribers: (() => void)[] = [];
  private readonly verifiedWasm = new Map<string, WasmBundle>();

  private templateToken = 0;
  private previewToken = 0;
  private invokePreviewToken = 0;
  private readbackToken = 0;
  private disposed = false;
  private ledgerSequence = 0;

  constructor(options: WorkshopRuntimeOptions) {
    this.bus = options.bus;
    this.service = options.service;
    this.ui = options.ui;
    this.fetcher = options.fetcher;
    this.baseUrl = options.baseUrl ?? DEFAULT_CONTRACTS_BASE_URL;
    this.translate = options.translate ?? ((key) => key);
    this.loaderOptions =
      options.fetcher !== undefined
        ? { baseUrl: this.baseUrl, fetcher: options.fetcher }
        : { baseUrl: this.baseUrl };

    this.manifestState = this.manifestStateSignal;
    this.templates = this.templatesSignal;
    this.selectedTemplateId = this.selectedTemplateIdSignal;
    this.deployForm = this.deployFormSignal;
    this.deployShowAll = this.deployShowAllSignal;
    this.deployPreview = this.deployPreviewSignal;
    this.wasmState = this.wasmStateSignal;
    this.sourceState = this.sourceStateSignal;
    this.deploySubmitError = this.deploySubmitErrorSignal;
    this.selectedContractId = this.selectedContractIdSignal;
    this.contracts = this.contractsSignal;
    this.selectedFunctionName = this.selectedFunctionNameSignal;
    this.invokeForm = this.invokeFormSignal;
    this.invokeShowAll = this.invokeShowAllSignal;
    this.invokePreview = this.invokePreviewSignal;
    this.readback = this.readbackSignal;
    this.contractValues = this.contractValuesSignal;
    this.nearby = this.nearbySignal;

    this.nearbyCache = new NearbyContractCache({
      read: (contractId, fn, args) => this.service.readContract(contractId, fn, args),
      getPosition: options.getContractPosition ?? (() => null),
      ...(options.readRadius !== undefined ? { radius: options.readRadius } : {}),
      onChange: (values) => {
        this.nearbySignal.value = values;
      },
    });

    this.unsubscribers.push(
      this.bus.on('tx', (event) => this.handleTx(event)),
      this.bus.on('contract-deployed', () => this.refreshContracts()),
      this.bus.on('ledger', (event) => this.handleLedger(event.sequence)),
      this.bus.on('wallet', (event) => this.applyWalletDefaults(event.address)),
    );
    this.refreshContracts();
    void this.loadLedger();
  }

  /** Fetch and validate `templates.json`, then select the first template. */
  async loadManifest(): Promise<void> {
    if (this.disposed) return;
    this.manifestStateSignal.value = { status: 'loading' };
    try {
      const manifest: TemplateManifest = await fetchTemplateManifest(this.baseUrl, this.fetcher);
      if (this.disposed) return;
      this.templatesSignal.value = manifest.templates;
      this.manifestStateSignal.value = { status: 'ready' };
      const first = manifest.templates[0];
      if (first) await this.selectTemplate(first.id);
    } catch (error: unknown) {
      if (this.disposed) return;
      this.manifestStateSignal.value = {
        status: 'error',
        errorKey: errorKeyOf(error, 'errors.workshop.manifest'),
      };
    }
  }

  /** Select a template and reset its deploy form, source preview and hash gate. */
  async selectTemplate(templateId: string): Promise<void> {
    if (this.disposed) return;
    const template = getTemplate(
      { schemaVersion: 1, network: 'testnet', templates: this.templatesSignal.value },
      templateId,
    );
    if (!template) return;
    this.templateToken += 1;
    this.previewToken += 1;
    const token = this.templateToken;
    this.selectedTemplateIdSignal.value = template.id;
    this.deployShowAllSignal.value = false;
    this.deploySubmitErrorSignal.value = null;
    this.deployPreviewSignal.value = { status: 'idle' };
    this.wasmStateSignal.value = { status: 'checking' };
    this.sourceStateSignal.value = { status: 'loading' };
    let walletAddress: string | null = null;
    try {
      walletAddress = this.service.hasWallet() ? this.service.getAddress() : null;
    } catch {
      walletAddress = null;
    }
    this.deployFormSignal.value = createFormState(template.schema.fields, walletAddress);
    const sourceTerms = sourceHighlightTerms(
      template.schema.fields.map((field) => field.name),
      template.schema.fields
        .map((field) => field.default)
        .filter((value): value is string | boolean => value !== undefined),
    );
    const sourcePromise = fetchTemplateSource(template, this.loaderOptions)
      .then((raw) => {
        if (this.disposed || token !== this.templateToken) return;
        this.sourceStateSignal.value = {
          status: 'ready',
          raw,
          preview: buildSourcePreview(raw, sourceTerms),
        };
      })
      .catch((error: unknown) => {
        if (this.disposed || token !== this.templateToken) return;
        this.sourceStateSignal.value = {
          status: 'error',
          errorKey: errorKeyOf(error, 'errors.workshop.source'),
        };
      });
    const wasmPromise = this.verifyWasm(template, token);
    await Promise.all([sourcePromise, wasmPromise]);
    if (this.disposed || token !== this.templateToken) return;
    await this.refreshDeployPreview();
  }

  /** Fill empty wallet-default fields once the wallet is created after the manifest loaded. */
  private applyWalletDefaults(address: string): void {
    if (address.length === 0) return;
    const fill = (fields: readonly TemplateField[], form: FormState): FormState => {
      let changed = false;
      const values = { ...form.values };
      for (const field of fields) {
        if (field.defaultSource !== 'wallet') continue;
        if ((values[field.name] ?? '').length > 0) continue;
        values[field.name] = address;
        changed = true;
      }
      return changed ? { values, touched: form.touched } : form;
    };
    const template = this.selectedTemplate();
    const deploy = this.deployFormSignal.value;
    if (template && deploy) {
      const next = fill(template.schema.fields, deploy);
      if (next !== deploy) {
        this.deployFormSignal.value = next;
        void this.refreshDeployPreview();
      }
    }
    const fn = this.selectedFunction();
    const invoke = this.invokeFormSignal.value;
    if (fn && invoke) {
      const next = fill(fn.args, invoke);
      if (next !== invoke) {
        this.invokeFormSignal.value = next;
        if (fn.mutates) void this.refreshInvokePreview();
      }
    }
  }

  setDeployField(name: string, value: string): void {
    const form = this.deployFormSignal.value;
    if (!form) return;
    this.deployFormSignal.value = setFormValue(form, name, value);
    this.deploySubmitErrorSignal.value = null;
    void this.refreshDeployPreview();
  }

  touchDeployField(name: string): void {
    const form = this.deployFormSignal.value;
    if (!form) return;
    this.deployFormSignal.value = touchFormField(form, name);
  }

  deployValidation(): FormValidation {
    const template = this.selectedTemplate();
    const form = this.deployFormSignal.value;
    if (!template || !form) {
      return { ok: false, errors: {}, values: {}, args: [] };
    }
    return validateFormState(template.schema.fields, form);
  }

  /** Verify the selected template's WASM size and SHA-256 against the manifest. */
  async verifyWasm(
    template: TemplateDefinition | undefined = this.selectedTemplate(),
    token = this.templateToken,
  ): Promise<boolean> {
    if (!template) return false;
    this.wasmStateSignal.value = { status: 'checking' };
    try {
      let bundle = this.verifiedWasm.get(template.id);
      if (!bundle) {
        bundle = await loadVerifiedTemplateWasm(template, this.loaderOptions);
        this.verifiedWasm.set(template.id, bundle);
      }
      if (this.disposed || token !== this.templateToken) return false;
      this.wasmStateSignal.value = {
        status: 'verified',
        hash: bundle.hash,
        size: bundle.bytes.byteLength,
      };
      return true;
    } catch (error: unknown) {
      if (this.disposed || token !== this.templateToken) return false;
      const errorKey = errorKeyOf(error, 'errors.workshop.wasm-load');
      this.wasmStateSignal.value = { status: 'error', errorKey };
      return false;
    }
  }

  /** Simulate the deploy for fee preview and surface simulation errors inline. */
  async refreshDeployPreview(): Promise<PreviewState> {
    const template = this.selectedTemplate();
    const token = (this.previewToken += 1);
    if (!template) {
      this.deployPreviewSignal.value = { status: 'idle' };
      return { status: 'idle' };
    }
    const validation = this.deployValidation();
    if (!validation.ok) {
      this.deployPreviewSignal.value = { status: 'idle' };
      return { status: 'idle' };
    }
    const bundle = this.verifiedWasm.get(template.id);
    if (!bundle) {
      this.deployPreviewSignal.value = { status: 'idle' };
      return { status: 'idle' };
    }
    this.deployPreviewSignal.value = { status: 'loading' };
    const state = await this.simulatePreview(
      'deploy',
      template.id,
      validation.args,
      token,
      this.deployPreviewSignal,
      { wasmHash: template.wasmHash, wasmBase64: bundle.base64 },
    );
    return state;
  }

  /**
   * Validate inputs, verify the hash gate, simulate and open the WP08 action
   * panel for hold-to-confirm deployment. Returns false when blocked inline.
   */
  async requestDeploy(): Promise<boolean> {
    const template = this.selectedTemplate();
    const form = this.deployFormSignal.value;
    if (!template || !form) return false;
    const validation = validateFormState(template.schema.fields, form);
    if (!validation.ok) {
      this.deployShowAllSignal.value = true;
      return false;
    }
    const wasm = this.wasmStateSignal.value;
    if (wasm.status !== 'verified') {
      this.deploySubmitErrorSignal.value =
        wasm.status === 'error' ? wasm.errorKey : 'errors.workshop.wasm-load';
      return false;
    }
    if (!this.verifiedWasm.has(template.id)) {
      const ok = await this.verifyWasm(template);
      if (!ok) {
        const current = this.wasmStateSignal.value;
        this.deploySubmitErrorSignal.value =
          current.status === 'error' ? current.errorKey : 'errors.workshop.wasm-load';
        return false;
      }
    }
    this.deploySubmitErrorSignal.value = null;
    const preview = await this.refreshDeployPreview();
    const feeStroops =
      preview.feeStroops !== undefined && preview.feeStroops !== null
        ? preview.feeStroops
        : config.network.baseFeeStroops;
    const values = {
      template: this.translate(template.nameKey),
      fee: stroopsToXlm(feeStroops),
    };
    const args = validation.args;
    const request: ActionRequestLike = {
      kind: 'deploy',
      titleKey: 'action.deploy.title',
      effectKey: 'action.deploy.effect',
      costKey: 'action.deploy.cost',
      changeKey: 'action.deploy.change',
      values,
      ...(preview.errorKey !== undefined ? { previewErrorKey: preview.errorKey } : {}),
      run: async () => {
        const bundle = await loadVerifiedTemplateWasm(template, this.loaderOptions);
        return this.service.deployTemplate(template.id, template.wasmHash, bundle.base64, args);
      },
    };
    this.ui.openAction(request);
    return true;
  }

  selectContract(contractId: string): void {
    this.selectedContractIdSignal.value = contractId;
    this.invokeShowAllSignal.value = false;
    this.invokePreviewSignal.value = { status: 'idle' };
    this.readbackSignal.value = { status: 'loading' };
    const contract = this.contractsSignal.value.find((entry) => entry.contractId === contractId);
    const template = contract ? this.findTemplate(contract.templateId) : undefined;
    let walletAddress: string | null = null;
    try {
      walletAddress = this.service.hasWallet() ? this.service.getAddress() : null;
    } catch {
      walletAddress = null;
    }
    if (!template) {
      this.selectedFunctionNameSignal.value = null;
      this.invokeFormSignal.value = null;
      this.readbackSignal.value = { status: 'error', errorKey: 'errors.contract.not-found' };
      return;
    }
    const fnName = defaultFunctionName(template);
    const fn = findFunction(template, fnName);
    this.selectedFunctionNameSignal.value = fnName;
    this.invokeFormSignal.value = fn ? createFormState(fn.args, walletAddress) : null;
    void this.refreshReadback();
    if (fn && fn.mutates) void this.refreshInvokePreview();
  }

  focusContract(contractId: string | null): void {
    if (contractId === null) {
      this.selectedContractIdSignal.value = null;
      return;
    }
    const contract = this.contractsSignal.value.find((entry) => entry.contractId === contractId);
    if (!contract) {
      this.refreshContracts();
    }
    this.selectContract(contractId);
  }

  selectFunction(fnName: string): void {
    const template = this.selectedContractTemplate();
    if (!template) return;
    const fn = findFunction(template, fnName);
    if (!fn) return;
    let walletAddress: string | null = null;
    try {
      walletAddress = this.service.hasWallet() ? this.service.getAddress() : null;
    } catch {
      walletAddress = null;
    }
    this.selectedFunctionNameSignal.value = fn.name;
    this.invokeShowAllSignal.value = false;
    this.invokeFormSignal.value = createFormState(fn.args, walletAddress);
    this.invokePreviewSignal.value = { status: 'idle' };
    if (fn.mutates) void this.refreshInvokePreview();
  }

  setInvokeField(name: string, value: string): void {
    const form = this.invokeFormSignal.value;
    if (!form) return;
    this.invokeFormSignal.value = setFormValue(form, name, value);
    const fn = this.selectedFunction();
    if (fn?.mutates) void this.refreshInvokePreview();
  }

  touchInvokeField(name: string): void {
    const form = this.invokeFormSignal.value;
    if (!form) return;
    this.invokeFormSignal.value = touchFormField(form, name);
  }

  invokeValidation(): FormValidation {
    const fn = this.selectedFunction();
    const form = this.invokeFormSignal.value;
    if (!fn || !form) return { ok: false, errors: {}, values: {}, args: [] };
    return validateFormState(fn.args, form);
  }

  async refreshInvokePreview(): Promise<PreviewState> {
    const contractId = this.selectedContractIdSignal.value;
    const fn = this.selectedFunction();
    const token = (this.invokePreviewToken += 1);
    if (!contractId || !fn) {
      this.invokePreviewSignal.value = { status: 'idle' };
      return { status: 'idle' };
    }
    const validation = this.invokeValidation();
    if (!validation.ok) {
      this.invokePreviewSignal.value = { status: 'idle' };
      return { status: 'idle' };
    }
    this.invokePreviewSignal.value = { status: 'loading' };
    const previewArgs = encodeInvokePreviewArgs(fn.name, validation.args);
    return this.simulatePreview(
      'invoke',
      contractId,
      previewArgs,
      token,
      this.invokePreviewSignal,
    );
  }

  /** Simulate and open the WP08 action panel for hold-to-confirm invocation. */
  async requestInvoke(): Promise<boolean> {
    const contractId = this.selectedContractIdSignal.value;
    const template = this.selectedContractTemplate();
    const fn = this.selectedFunction();
    const form = this.invokeFormSignal.value;
    if (!contractId || !template || !fn || !form) return false;
    const validation = validateFormState(fn.args, form);
    if (!validation.ok) {
      this.invokeShowAllSignal.value = true;
      return false;
    }
    const previewArgs = encodeInvokePreviewArgs(fn.name, validation.args);
    const previewState = await this.simulatePreview(
      'invoke',
      contractId,
      previewArgs,
      (this.invokePreviewToken += 1),
      this.invokePreviewSignal,
    );
    const feeStroops =
      previewState.feeStroops !== undefined && previewState.feeStroops !== null
        ? previewState.feeStroops
        : config.network.baseFeeStroops;
    const args = validation.args;
    const fnName = fn.name;
    const request: ActionRequestLike = {
      kind: 'invoke',
      titleKey: 'action.invoke.title',
      effectKey: 'action.invoke.effect',
      costKey: 'action.invoke.cost',
      changeKey: 'action.invoke.change',
      values: {
        contract: shortenContract(contractId),
        function: this.translate(fn.labelKey),
        fee: stroopsToXlm(feeStroops),
      },
      ...(previewState.errorKey !== undefined ? { previewErrorKey: previewState.errorKey } : {}),
      run: () => this.service.invoke(contractId, fnName, args),
    };
    this.ui.openAction(request);
    return true;
  }

  /** Read a read-only function without submitting a transaction. */
  async readSelectedFunction(): Promise<boolean> {
    const contractId = this.selectedContractIdSignal.value;
    const fn = this.selectedFunction();
    const form = this.invokeFormSignal.value;
    if (!contractId || !fn || !form) return false;
    const validation = validateFormState(fn.args, form);
    if (!validation.ok) {
      this.invokeShowAllSignal.value = true;
      return false;
    }
    this.readbackSignal.value = { status: 'loading' };
    const token = (this.readbackToken += 1);
    try {
      const result = await this.service.readContract(contractId, fn.name, validation.args);
      if (this.disposed || token !== this.readbackToken) return false;
      if (result.ok) {
        this.readbackSignal.value = {
          status: 'ready',
          ...(result.value !== undefined ? { value: result.value } : {}),
        };
        this.setContractValue(contractId, result.value);
        return true;
      }
      const errorKey = result.errorKey ?? 'errors.simulation.failed';
      this.readbackSignal.value = { status: 'error', errorKey };
      return false;
    } catch (error: unknown) {
      if (this.disposed || token !== this.readbackToken) return false;
      const errorKey = errorKeyOf(error, 'errors.network.unreachable');
      this.readbackSignal.value = { status: 'error', errorKey };
      return false;
    }
  }

  /** Read the template's live value function for the selected contract. */
  async refreshReadback(silent = false): Promise<void> {
    const contractId = this.selectedContractIdSignal.value;
    if (!contractId) return;
    const contract = this.contractsSignal.value.find((entry) => entry.contractId === contractId);
    const templateId = contract?.templateId;
    if (!templateId) {
      this.readbackSignal.value = { status: 'error', errorKey: 'errors.contract.not-found' };
      return;
    }
    const token = (this.readbackToken += 1);
    if (!silent) this.readbackSignal.value = { status: 'loading' };
    try {
      const result = await this.service.readContract(
        contractId,
        liveValueFunction(templateId),
        liveValueArgs(templateId),
      );
      if (this.disposed || token !== this.readbackToken) return;
      if (result.ok) {
        this.readbackSignal.value = {
          status: 'ready',
          ...(result.value !== undefined ? { value: result.value } : {}),
        };
        this.setContractValue(contractId, result.value);
      } else {
        const errorKey = result.errorKey ?? 'errors.simulation.failed';
        this.readbackSignal.value = { status: 'error', errorKey };
        this.mergeContractValue(contractId, { errorKey });
      }
    } catch (error: unknown) {
      if (this.disposed || token !== this.readbackToken) return;
      const errorKey = errorKeyOf(error, 'errors.network.unreachable');
      this.readbackSignal.value = { status: 'error', errorKey };
      this.mergeContractValue(contractId, { errorKey });
    }
  }

  /** Refresh the deployed contract list from the service. */
  refreshContracts(): void {
    if (this.disposed) return;
    let contracts: readonly DeployedContract[];
    try {
      contracts = this.service.getDeployedContracts().slice();
    } catch {
      contracts = [];
    }
    this.contractsSignal.value = contracts;
    this.nearbyCache.setContracts(contracts);
    const selected = this.selectedContractIdSignal.value;
    if (selected === null && contracts.length > 0) {
      const first = contracts[0];
      if (first) this.selectContract(first.contractId);
    }
  }

  /** Throttled player position feed used for range-based live value reads. */
  setPlayerPosition(x: number, z: number): void {
    this.nearbyCache.setPlayerPosition(x, z);
  }

  /** Force an immediate nearby evaluation (used after deploy/ledger events). */
  refreshNearby(): void {
    this.nearbyCache.setContracts(this.contractsSignal.value);
  }

  selectedTemplate(): TemplateDefinition | undefined {
    const id = this.selectedTemplateIdSignal.value;
    return id === null ? undefined : this.findTemplate(id);
  }

  selectedContractTemplate(): TemplateDefinition | undefined {
    const contractId = this.selectedContractIdSignal.value;
    if (contractId === null) return undefined;
    const contract = this.contractsSignal.value.find((entry) => entry.contractId === contractId);
    return contract ? this.findTemplate(contract.templateId) : undefined;
  }

  selectedFunction(): TemplateFunction | undefined {
    const template = this.selectedContractTemplate();
    const fnName = this.selectedFunctionNameSignal.value;
    if (!template || fnName === null) return undefined;
    return findFunction(template, fnName);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    this.nearbyCache.dispose();
  }

  private findTemplate(templateId: string): TemplateDefinition | undefined {
    return this.templatesSignal.value.find((template) => template.id === templateId);
  }

  private async loadLedger(): Promise<void> {
    if (!this.service.getLedger) return;
    try {
      const snapshot = await this.service.getLedger();
      if (!this.disposed) this.handleLedger(snapshot.sequence);
    } catch {
      // Ledger events will populate the cache when available.
    }
  }

  private handleLedger(sequence: number): void {
    if (!Number.isFinite(sequence) || sequence === this.ledgerSequence) return;
    this.ledgerSequence = sequence;
    this.nearbyCache.setLedger(sequence);
    // A read issued immediately after an invocation can observe the previous
    // ledger on a lagging RPC; refresh silently once the new ledger arrives.
    if (this.selectedContractIdSignal.value !== null) {
      void this.refreshReadback(true);
    }
  }

  private handleTx(event: EventOf<'tx'>): void {
    if (event.state !== 'success') return;
    if (event.kind === 'deploy') {
      this.refreshContracts();
      this.refreshNearby();
      return;
    }
    if (event.kind === 'invoke') {
      const contractId = this.selectedContractIdSignal.value;
      if (contractId !== null) {
        void this.refreshReadback();
      }
      this.refreshNearby();
    }
  }

  private setContractValue(contractId: string, value: SorobanValue | undefined): void {
    if (value === undefined) {
      this.mergeContractValue(contractId, {});
      return;
    }
    this.mergeContractValue(contractId, { value });
  }

  private mergeContractValue(contractId: string, state: ContractValueState): void {
    this.contractValuesSignal.value = {
      ...this.contractValuesSignal.value,
      [contractId]: state,
    };
  }

  private async simulatePreview(
    kind: 'deploy' | 'invoke',
    target: string,
    args: readonly SorobanValue[],
    token: number,
    signalRef: {
      value: PreviewState;
    },
    options?: PreviewOptions,
  ): Promise<PreviewState> {
    let result: PreviewResult;
    try {
      result =
        options === undefined
          ? await this.service.preview(kind, target, args)
          : await this.service.preview(kind, target, args, options);
    } catch (error: unknown) {
      const errorKey = errorKeyOf(error, 'errors.simulation.failed');
      const state: PreviewState = { status: 'error', feeStroops: null, errorKey };
      if (!this.disposed && token === (kind === 'deploy' ? this.previewToken : this.invokePreviewToken)) {
        signalRef.value = state;
      }
      return state;
    }
    if (this.disposed || token !== (kind === 'deploy' ? this.previewToken : this.invokePreviewToken)) {
      return signalRef.value;
    }
    if (result.ok) {
      const state: PreviewState = {
        status: 'ready',
        feeStroops: result.feeStroops,
        ...(result.errorKey !== undefined ? { errorKey: result.errorKey } : {}),
      };
      signalRef.value = state;
      return state;
    }
    const state: PreviewState = {
      status: 'error',
      feeStroops: result.feeStroops,
      errorKey: result.errorKey ?? 'errors.simulation.failed',
    };
    signalRef.value = state;
    return state;
  }
}

export { WorkshopError };
