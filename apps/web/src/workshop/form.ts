import { validateFields, type FieldValueParse } from './validation';
import type { FormValidation, SorobanValue, TemplateField } from './types';
import { parseFieldValue } from './validation';

/** Build initial form values from manifest defaults and the connected wallet. */
export function createFormValues(
  fields: readonly TemplateField[],
  walletAddress: string | null,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    if (field.defaultSource === 'wallet') {
      values[field.name] = walletAddress ?? '';
    } else if (typeof field.default === 'boolean') {
      values[field.name] = field.default ? 'true' : 'false';
    } else if (typeof field.default === 'string') {
      values[field.name] = field.default;
    } else {
      values[field.name] = '';
    }
  }
  return values;
}

export interface FormState {
  readonly values: Readonly<Record<string, string>>;
  readonly touched: Readonly<Record<string, boolean>>;
}

export function createFormState(
  fields: readonly TemplateField[],
  walletAddress: string | null,
): FormState {
  return { values: createFormValues(fields, walletAddress), touched: {} };
}

export function setFormValue(state: FormState, name: string, value: string): FormState {
  return {
    values: { ...state.values, [name]: value },
    touched: state.touched,
  };
}

export function touchFormField(state: FormState, name: string): FormState {
  if (state.touched[name]) return state;
  return { ...state, touched: { ...state.touched, [name]: true } };
}

/** Visible errors appear only for touched fields; submit validates everything. */
export function visibleFieldErrors(
  fields: readonly TemplateField[],
  state: FormState,
  showAll: boolean,
): Readonly<Record<string, string>> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (!showAll && !state.touched[field.name]) continue;
    const parsed: FieldValueParse = parseFieldValue(field, state.values[field.name] ?? '');
    if (!parsed.ok) errors[field.name] = parsed.errorKey;
  }
  return errors;
}

export function validateFormState(
  fields: readonly TemplateField[],
  state: FormState,
): FormValidation {
  return validateFields(fields, state.values);
}

/** Encode a function call: `args` excludes the function name selector. */
export function encodeInvokeArgs(validation: FormValidation): readonly SorobanValue[] {
  return validation.ok ? validation.args : [];
}

/** Build preview arguments for `service.preview('invoke', ...)`: `[fn, ...args]`. */
export function encodeInvokePreviewArgs(
  fnName: string,
  args: readonly SorobanValue[],
): readonly SorobanValue[] {
  return [{ type: 'string', value: fnName }, ...args];
}
