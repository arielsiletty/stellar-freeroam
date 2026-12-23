import type { DeployedContract, SorobanValue } from '@stellar/StellarService';
import type { TemplateDefinition, TemplateFunction } from './types';

/** Read-only function used to display a contract's live value. */
const READ_FUNCTION_BY_TEMPLATE: Readonly<Record<string, string>> = {
  counter: 'get',
  'lock-door': 'is_open',
  'message-board': 'get_message',
  ballot: 'get_count',
};

export function liveValueFunction(templateId: string): string {
  return READ_FUNCTION_BY_TEMPLATE[templateId] ?? 'get';
}

/** Arguments required to read the live value for a template. */
export function liveValueArgs(templateId: string): readonly SorobanValue[] {
  if (templateId === 'ballot') {
    return [{ type: 'number', value: '1' }];
  }
  return [];
}

export function findFunction(
  template: TemplateDefinition,
  name: string,
): TemplateFunction | undefined {
  return template.functions.find((fn) => fn.name === name);
}

export function defaultFunctionName(template: TemplateDefinition): string {
  return template.invoke.fn;
}

export function defaultInvokeFields(
  template: TemplateDefinition,
  fnName: string,
): TemplateFunction['args'] {
  const fn = findFunction(template, fnName);
  return fn ? fn.args : template.invoke.args;
}

export function contractTemplateId(
  contracts: readonly DeployedContract[],
  contractId: string,
): string | null {
  return contracts.find((entry) => entry.contractId === contractId)?.templateId ?? null;
}

/** Format a Soroban return value for display without localising numbers. */
export function formatSorobanValue(value: SorobanValue | undefined): string {
  if (!value) return '—';
  switch (value.type) {
    case 'bool':
      return value.value ? 'true' : 'false';
    case 'number':
      return value.value;
    case 'string':
    case 'address':
      return value.value.length > 0 ? value.value : '—';
  }
}
