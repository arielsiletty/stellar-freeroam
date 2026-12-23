import type { ComponentChildren, JSX } from 'preact';
import { useT, useUi, type Translate } from '@ui/UiContext';
import type { WorkshopRuntime } from '../runtime';
import { stroopsToXlm } from '../runtime';
import { formatSorobanValue } from '../templates';
import type {
  TemplateDefinition,
  TemplateField,
  TemplateFunction,
} from '../types';
import { visibleFieldErrors } from '../form';

export interface WorkshopScreenProps {
  readonly workshop: WorkshopRuntime | null;
}

function constraintText(field: TemplateField, t: Translate): string | null {
  if (field.type === 'number') {
    if (field.min !== undefined && field.max !== undefined) {
      return t('workshop.constraint.range', { value: `${field.min}..${field.max}` });
    }
    if (field.min !== undefined) return t('workshop.constraint.min', { value: field.min });
    if (field.max !== undefined) return t('workshop.constraint.max', { value: field.max });
    return null;
  }
  if (field.type === 'string') {
    if (field.minLength !== undefined && field.maxLength !== undefined) {
      return t('workshop.constraint.length', {
        value: `${field.minLength}..${field.maxLength}`,
      });
    }
    if (field.minLength !== undefined) {
      return t('workshop.constraint.minLength', { value: String(field.minLength) });
    }
    if (field.maxLength !== undefined) {
      return t('workshop.constraint.maxLength', { value: String(field.maxLength) });
    }
  }
  return null;
}

function hintText(field: TemplateField, t: Translate): string {
  switch (field.type) {
    case 'address':
      return field.defaultSource === 'wallet'
        ? `${t('workshop.hint.address')} ${t('workshop.hint.walletDefault')}`
        : t('workshop.hint.address');
    case 'number':
      return t('workshop.hint.number');
    case 'string':
      return t('workshop.hint.string');
    case 'bool':
      return t('workshop.hint.bool');
  }
}

interface FormFieldProps {
  readonly field: TemplateField;
  readonly value: string;
  readonly error: string | undefined;
  readonly idPrefix: string;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
}

function FormField({
  field,
  value,
  error,
  idPrefix,
  onChange,
  onBlur,
}: FormFieldProps): JSX.Element {
  const t = useT();
  const inputId = `${idPrefix}-${field.name}`;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const constraint = constraintText(field, t);
  const describedBy = error !== undefined ? `${hintId} ${errorId}` : hintId;

  return (
    <div class={`field${error !== undefined ? ' field--error' : ''}`}>
      <label class="field__label" for={inputId}>
        <span>{t(field.labelKey)}</span>
        {constraint !== null ? <span class="field__value">{constraint}</span> : null}
      </label>
      {field.type === 'bool' ? (
        <label class="check-field">
          <input
            id={inputId}
            type="checkbox"
            checked={value === 'true'}
            aria-invalid={error !== undefined}
            aria-describedby={describedBy}
            onBlur={onBlur}
            onChange={(event) => {
              onChange(event.currentTarget.checked ? 'true' : 'false');
            }}
          />
          <span>{t('workshop.hint.boolValue')}</span>
        </label>
      ) : (
        <input
          id={inputId}
          class="text-input"
          type="text"
          value={value}
          autocomplete="off"
          spellcheck={false}
          inputMode={field.type === 'number' ? 'numeric' : 'text'}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy}
          onInput={(event) => {
            onChange(event.currentTarget.value);
          }}
          onBlur={onBlur}
        />
      )}
      <span id={hintId} class="field__hint">
        {hintText(field, t)}
      </span>
      {error !== undefined ? (
        <p id={errorId} class="form-error" role="alert">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}

interface FieldListProps {
  readonly fields: readonly TemplateField[];
  readonly values: Readonly<Record<string, string>>;
  readonly errors: Readonly<Record<string, string>>;
  readonly idPrefix: string;
  readonly onChange: (name: string, value: string) => void;
  readonly onBlur: (name: string) => void;
}

function FieldList({
  fields,
  values,
  errors,
  idPrefix,
  onChange,
  onBlur,
}: FieldListProps): JSX.Element {
  return (
    <div class="workshop-fields">
      {fields.map((field) => (
        <FormField
          key={field.name}
          field={field}
          value={values[field.name] ?? ''}
          error={errors[field.name]}
          idPrefix={idPrefix}
          onChange={(value) => onChange(field.name, value)}
          onBlur={() => onBlur(field.name)}
        />
      ))}
    </div>
  );
}

interface PreviewSummaryProps {
  readonly preview: {
    readonly status: 'idle' | 'loading' | 'ready' | 'error';
    readonly feeStroops?: string | null;
    readonly errorKey?: string;
  };
  readonly labelKey: string;
}

function PreviewSummary({ preview, labelKey }: PreviewSummaryProps): JSX.Element | null {
  const t = useT();
  if (preview.status === 'idle') return null;
  return (
    <div class={`workshop-preview workshop-preview--${preview.status}`} role="status">
      <span class="workshop-preview__label">{t(labelKey)}</span>
      {preview.status === 'loading' ? (
        <span class="panel-hint">{t('workshop.previewLoading')}</span>
      ) : preview.status === 'error' ? (
        <p class="form-error" role="alert">
          {t(preview.errorKey ?? 'errors.simulation.failed')}
        </p>
      ) : (
        <span class="workshop-preview__fee">
          {t('workshop.previewFeeValue', { fee: stroopsToXlm(preview.feeStroops) })}
        </span>
      )}
    </div>
  );
}

function BuildingPreview({ template }: { readonly template: TemplateDefinition }): JSX.Element {
  const t = useT();
  const modelLabel = t(`workshop.model.${template.buildingModel}`);
  return (
    <div
      class={`workshop-building-preview workshop-building-preview--${template.buildingModel}`}
      role="img"
      aria-label={`${t('workshop.buildingPreview')}: ${modelLabel}`}
      data-testid="workshop-building-preview"
      data-model={template.buildingModel}
    >
      <span class="workshop-building-preview__shape" aria-hidden="true" />
      <div class="workshop-building-preview__text">
        <span class="hud-panel__eyebrow">{t('workshop.buildingPreview')}</span>
        <strong>{modelLabel}</strong>
        <span class="panel-hint">{t('workshop.buildingPreview.hint')}</span>
      </div>
    </div>
  );
}

function SourcePreviewPanel({
  workshop,
}: {
  readonly workshop: WorkshopRuntime;
}): JSX.Element {
  const t = useT();
  const state = workshop.sourceState.value;
  return (
    <section class="workshop-section" aria-labelledby="workshop-source-title">
      <h2 id="workshop-source-title" class="panel-title">
        {t('workshop.section.source')}
      </h2>
      {state.status === 'loading' || state.status === 'idle' ? (
        <p class="panel-hint">{t('workshop.source.loading')}</p>
      ) : state.status === 'error' ? (
        <p class="form-error" role="alert">
          {t(state.errorKey)}
        </p>
      ) : (
        <>
          <p class="panel-hint">{t('workshop.source.highlightHint')}</p>
          <div class="workshop-source" tabIndex={0} role="region" aria-label={t('workshop.section.source')}>
            {state.preview.lines.map((line) => (
              <div class="source-line" key={line.number}>
                <span class="source-line__num" aria-hidden="true">
                  {line.number}
                </span>
                <span class="source-line__text">
                  {line.segments.length === 0
                    ? '\u00a0'
                    : line.segments.map((segment, index) =>
                        segment.highlighted ? (
                          <mark class="source-line__highlight" key={index}>
                            {segment.text}
                          </mark>
                        ) : (
                          <span key={index}>{segment.text}</span>
                        ),
                      )}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function DeploySection({ workshop }: { readonly workshop: WorkshopRuntime }): JSX.Element | null {
  const t = useT();
  const template = workshop.selectedTemplate();
  const form = workshop.deployForm.value;
  if (template === undefined || form === null) return null;
  const showAll = workshop.deployShowAll.value;
  const errors = visibleFieldErrors(template.schema.fields, form, showAll);
  const wasm = workshop.wasmState.value;
  const deployError = workshop.deploySubmitError.value;
  const wasmBlocked = wasm.status === 'checking' || wasm.status === 'error' || wasm.status === 'idle';
  const selectedTemplateId = workshop.selectedTemplateId.value;

  return (
    <section class="workshop-section" aria-labelledby="workshop-deploy-title">
      <h2 id="workshop-deploy-title" class="panel-title">
        {t('workshop.section.deploy')}
      </h2>
      <p class="workshop-privacy" role="note">
        {t('workshop.privacyWarning')}
      </p>
      <form
        class="workshop-form"
        onSubmit={(event) => {
          event.preventDefault();
          void workshop.requestDeploy();
        }}
      >
        <FieldList
          fields={template.schema.fields}
          values={form.values}
          errors={errors}
          idPrefix={`deploy-${selectedTemplateId ?? 'template'}`}
          onChange={(name, value) => workshop.setDeployField(name, value)}
          onBlur={(name) => workshop.touchDeployField(name)}
        />
        <BuildingPreview template={template} />
        <PreviewSummary preview={workshop.deployPreview.value} labelKey="workshop.section.preview" />
        <div class="workshop-wasm" data-testid="workshop-wasm-state" data-status={wasm.status}>
          {wasm.status === 'checking' ? (
            <span class="panel-hint">{t('workshop.wasmVerifying')}</span>
          ) : wasm.status === 'verified' ? (
            <span class="workshop-wasm__ok">
              <span>{t('workshop.wasmVerified')}</span>
              <code class="hash-inline">{wasm.hash}</code>
            </span>
          ) : wasm.status === 'error' ? (
            <p class="form-error" role="alert">
              {t(wasm.errorKey)}
            </p>
          ) : null}
        </div>
        {deployError !== null ? (
          <p class="form-error" role="alert">
            {t(deployError)}
          </p>
        ) : null}
        <div class="panel-actions">
          <button type="submit" class="button button--primary" disabled={wasmBlocked}>
            {t('workshop.deployButton')}
          </button>
        </div>
      </form>
    </section>
  );
}

function ContractOption({
  workshop,
  contractId,
  templateId,
  selected,
}: {
  readonly workshop: WorkshopRuntime;
  readonly contractId: string;
  readonly templateId: string;
  readonly selected: boolean;
}): JSX.Element {
  const t = useT();
  const template = workshop.templates.value.find((entry) => entry.id === templateId);
  const valueState = workshop.contractValues.value[contractId];
  let valueText = t('workshop.invoke.noValue');
  let valueError: string | null = null;
  if (valueState?.errorKey !== undefined) valueError = valueState.errorKey;
  else if (valueState?.value !== undefined) valueText = formatSorobanValue(valueState.value);

  return (
    <li>
      <button
        type="button"
        class={`workshop-contract${selected ? ' is-active' : ''}`}
        aria-pressed={selected}
        data-testid="workshop-contract-option"
        onClick={() => workshop.selectContract(contractId)}
      >
        <span class="workshop-contract__name">
          {template ? t(template.nameKey) : templateId}
        </span>
        <code class="workshop-contract__id">{contractId}</code>
        <span class="workshop-contract__value">
          {valueError !== null ? t(valueError) : valueText}
        </span>
      </button>
    </li>
  );
}

function InvokeSection({ workshop }: { readonly workshop: WorkshopRuntime }): JSX.Element {
  const t = useT();
  const contracts = workshop.contracts.value;
  const selectedContractId = workshop.selectedContractId.value;
  const template = workshop.selectedContractTemplate();
  const fn = workshop.selectedFunction();
  const form = workshop.invokeForm.value;
  const showAll = workshop.invokeShowAll.value;
  const readback = workshop.readback.value;

  let invokeBody: ComponentChildren = null;
  if (contracts.length === 0) {
    invokeBody = (
      <p class="panel-hint" data-testid="workshop-no-contracts">
        {t('workshop.contracts.empty')}
      </p>
    );
  } else if (selectedContractId === null) {
    invokeBody = <p class="panel-hint">{t('workshop.invoke.selectContract')}</p>;
  } else if (template === undefined || fn === undefined || form === null) {
    invokeBody = (
      <p class="form-error" role="alert">
        {t('errors.contract.not-found')}
      </p>
    );
  } else {
    const errors =
      form !== null
        ? visibleFieldErrors(fn.args, form, showAll)
        : {};
    const selectedFnName = workshop.selectedFunctionName.value;
    invokeBody = (
      <>
        <div class="workshop-functions" role="group" aria-label={t('workshop.invoke.functionsLabel')}>
          {template.functions.map((entry: TemplateFunction) => (
            <button
              key={entry.name}
              type="button"
              class={`chip${entry.name === selectedFnName ? ' is-active' : ''}`}
              aria-pressed={entry.name === selectedFnName}
              data-testid={`workshop-function-${entry.name}`}
              onClick={() => workshop.selectFunction(entry.name)}
            >
              {t(entry.labelKey)}
            </button>
          ))}
        </div>
        <p class="panel-hint">
          {fn.mutates ? t('workshop.invoke.mutatingBadge') : t('workshop.invoke.readOnlyBadge')}
          {' · '}
          {t(`workshop.invoke.auth.${fn.auth}`)}
        </p>
        <form
          class="workshop-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (fn.mutates) void workshop.requestInvoke();
            else void workshop.readSelectedFunction();
          }}
        >
          {fn.args.length > 0 ? (
            <FieldList
              fields={fn.args}
              values={form.values}
              errors={errors}
              idPrefix={`invoke-${selectedContractId}-${fn.name}`}
              onChange={(name, value) => workshop.setInvokeField(name, value)}
              onBlur={(name) => workshop.touchInvokeField(name)}
            />
          ) : (
            <p class="panel-hint">{t('workshop.invoke.noArgs')}</p>
          )}
          {fn.mutates ? (
            <PreviewSummary preview={workshop.invokePreview.value} labelKey="workshop.section.preview" />
          ) : null}
          <div class="panel-actions">
            <button type="submit" class="button button--primary" data-testid="workshop-invoke-button">
              {fn.mutates
                ? t('workshop.invoke.invokeButton', { function: t(fn.labelKey) })
                : t('workshop.invoke.readButton')}
            </button>
          </div>
        </form>
        <div class="workshop-readback" role="status" aria-live="polite" data-testid="workshop-readback">
          <span class="workshop-readback__label">{t('workshop.invoke.readbackLabel')}</span>
          {readback.status === 'loading' ? (
            <span class="panel-hint">{t('workshop.invoke.reading')}</span>
          ) : readback.status === 'error' ? (
            <p class="form-error" role="alert">
              {t(readback.errorKey ?? 'errors.simulation.failed')}
            </p>
          ) : readback.status === 'ready' ? (
            <strong class="workshop-readback__value">{formatSorobanValue(readback.value)}</strong>
          ) : (
            <span class="panel-hint">{t('workshop.invoke.noValue')}</span>
          )}
        </div>
      </>
    );
  }

  return (
    <section class="workshop-section" aria-labelledby="workshop-invoke-title">
      <h2 id="workshop-invoke-title" class="panel-title">
        {t('workshop.section.invoke')}
      </h2>
      <div class="workshop-panel__sub">
        <h3 class="workshop-subtitle">{t('workshop.section.contracts')}</h3>
        {contracts.length > 0 ? (
          <ul class="workshop-contracts" aria-label={t('workshop.section.contracts')}>
            {contracts.map((contract) => (
              <ContractOption
                key={contract.contractId}
                workshop={workshop}
                contractId={contract.contractId}
                templateId={contract.templateId}
                selected={contract.contractId === selectedContractId}
              />
            ))}
          </ul>
        ) : null}
      </div>
      <div class="workshop-panel__sub">
        <h3 class="workshop-subtitle">{t('workshop.section.invoke')}</h3>
        {invokeBody}
      </div>
    </section>
  );
}

/** Full Contract Workshop screen: templates, deploy, source, invoke. */
export function WorkshopScreen({ workshop }: WorkshopScreenProps): JSX.Element {
  const { controller } = useUi();
  const t = useT();

  if (workshop === null) {
    return (
      <section class="screen overlay-screen workshop-screen" data-screen="workshop">
        <div class="pause-backdrop" aria-hidden="true" />
        <div class="panel workshop-panel">
          <header class="panel-header">
            <div>
              <h1 class="screen-title">{t('workshop.title')}</h1>
              <p class="panel-hint">{t('workshop.subtitle')}</p>
            </div>
            <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
              {t('common.back')}
            </button>
          </header>
          <p class="panel-hint">{t('workshop.placeholder')}</p>
        </div>
      </section>
    );
  }

  const manifest = workshop.manifestState.value;
  const templates = workshop.templates.value;
  const selectedId = workshop.selectedTemplateId.value;

  return (
    <section class="screen overlay-screen workshop-screen" data-screen="workshop">
      <div class="pause-backdrop" aria-hidden="true" />
      <div class="panel workshop-panel">
        <header class="panel-header">
          <div>
            <h1 class="screen-title">{t('workshop.title')}</h1>
            <p class="panel-hint">{t('workshop.subtitle')}</p>
          </div>
          <button type="button" class="button button--ghost button--small" onClick={() => controller.back()}>
            {t('common.back')}
          </button>
        </header>

        {manifest.status === 'loading' ? (
          <p class="panel-hint" data-testid="workshop-loading">
            {t('workshop.loading')}
          </p>
        ) : manifest.status === 'error' ? (
          <div class="workshop-error" role="alert">
            <p class="form-error">{t(manifest.errorKey ?? 'errors.workshop.manifest')}</p>
            <button type="button" class="button button--secondary" onClick={() => void workshop.loadManifest()}>
              {t('workshop.retry')}
            </button>
          </div>
        ) : (
          <div class="workshop-layout">
            <section class="workshop-section" aria-labelledby="workshop-templates-title">
              <h2 id="workshop-templates-title" class="panel-title">
                {t('workshop.section.templates')}
              </h2>
              <div class="workshop-templates" role="group" aria-label={t('workshop.section.templates')}>
                {templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    class={`workshop-template${template.id === selectedId ? ' is-active' : ''}`}
                    aria-pressed={template.id === selectedId}
                    data-testid={`workshop-template-${template.id}`}
                    onClick={() => void workshop.selectTemplate(template.id)}
                  >
                    <strong class="workshop-template__name">{t(template.nameKey)}</strong>
                    <span class="workshop-template__description">{t(template.descriptionKey)}</span>
                    <span class="workshop-template__functions">
                      {t('workshop.template.functionsLabel')}{' '}
                      {template.functions.map((fn) => t(fn.labelKey)).join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <div class="workshop-grid">
              <div class="workshop-column">
                <DeploySection workshop={workshop} />
                <SourcePreviewPanel workshop={workshop} />
              </div>
              <div class="workshop-column">
                <InvokeSection workshop={workshop} />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
