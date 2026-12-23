import { describe, expect, it } from 'vitest';
import {
  fieldConstraintHint,
  isValidStellarAddress,
  parseFieldValue,
  utf8ByteLength,
  validateFields,
  validateSingleField,
} from '@workshop/validation';
import {
  createFormState,
  createFormValues,
  encodeInvokeArgs,
  encodeInvokePreviewArgs,
  setFormValue,
  touchFormField,
  validateFormState,
  visibleFieldErrors,
} from '@workshop/form';
import type { TemplateField } from '@workshop/types';

const ACCOUNT = 'GBDTU7CBYVF7FMINOOEGWAY5N6HAZHESLUSXRCMQXRG6PUI7HJNLGQ6H';
const CONTRACT = 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR';

const addressField: TemplateField = {
  name: 'owner',
  type: 'address',
  labelKey: 'workshop.param.owner',
  required: true,
  format: 'stellar-address',
};

const numberField: TemplateField = {
  name: 'initial_value',
  type: 'number',
  labelKey: 'workshop.param.initialValue',
  required: true,
  min: '0',
  max: '1000000000000',
  default: '0',
};

const stringField: TemplateField = {
  name: 'message',
  type: 'string',
  labelKey: 'workshop.param.message',
  required: true,
  minLength: 1,
  maxLength: 64,
  lengthUnit: 'utf8-bytes',
  default: 'Hello, testnet!',
};

const boolField: TemplateField = {
  name: 'enabled',
  type: 'bool',
  labelKey: 'workshop.param.enabled',
  required: true,
  default: true,
};

describe('address validation', () => {
  it('accepts valid account and contract StrKeys and rejects altered payloads', () => {
    expect(isValidStellarAddress(ACCOUNT)).toBe(true);
    expect(isValidStellarAddress(CONTRACT)).toBe(true);
    expect(isValidStellarAddress(` ${ACCOUNT} `)).toBe(true);
    expect(isValidStellarAddress(ACCOUNT.slice(0, -1) + 'A')).toBe(false);
    expect(isValidStellarAddress(CONTRACT.replace(/^C/u, 'G'))).toBe(false);
    expect(isValidStellarAddress('GADDRESS')).toBe(false);
    expect(isValidStellarAddress('')).toBe(false);
  });
});

describe('typed field validation', () => {
  it('mirrors numeric range and integer constraints exactly', () => {
    expect(parseFieldValue(numberField, '0')).toEqual({
      ok: true,
      value: { type: 'number', value: '0' },
      normalized: '0',
    });
    expect(parseFieldValue(numberField, '1000000000000')).toMatchObject({ ok: true });
    expect(parseFieldValue(numberField, '-1')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.range',
    });
    expect(parseFieldValue(numberField, '1000000000001')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.range',
    });
    expect(parseFieldValue(numberField, '1.5')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.number',
    });
    expect(parseFieldValue(numberField, '00')).toMatchObject({
      ok: true,
      value: { type: 'number', value: '0' },
      normalized: '0',
    });
  });

  it('counts string limits in UTF-8 bytes', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('🇮🇩')).toBe(8);
    expect(parseFieldValue(stringField, 'é'.repeat(32))).toMatchObject({ ok: true });
    expect(parseFieldValue(stringField, 'é'.repeat(33))).toEqual({
      ok: false,
      errorKey: 'errors.workshop.length',
    });
    expect(parseFieldValue(stringField, '')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.required',
    });
    const optionalEmpty: TemplateField = { ...stringField, minLength: 0 };
    expect(parseFieldValue(optionalEmpty, '')).toEqual({
      ok: true,
      value: { type: 'string', value: '' },
      normalized: '',
    });
  });

  it('validates addresses, booleans and required values', () => {
    expect(parseFieldValue(addressField, ACCOUNT)).toMatchObject({
      ok: true,
      value: { type: 'address', value: ACCOUNT },
    });
    expect(parseFieldValue(addressField, 'GNOTVALID')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.address',
    });
    expect(parseFieldValue(addressField, '')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.required',
    });
    expect(parseFieldValue(addressField, '')).toMatchObject({ ok: false });
    expect(parseFieldValue(boolField, 'true')).toEqual({
      ok: true,
      value: { type: 'bool', value: true },
      normalized: 'true',
    });
    expect(parseFieldValue(boolField, 'false')).toEqual({
      ok: true,
      value: { type: 'bool', value: false },
      normalized: 'false',
    });
    expect(parseFieldValue(boolField, '')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.required',
    });
    expect(validateSingleField(boolField, 'yes')).toEqual({
      ok: false,
      errorKey: 'errors.workshop.bool',
    });
  });

  it('validates whole field sets in declaration order and reports per-field errors', () => {
    const result = validateFields(
      [addressField, numberField, stringField],
      { owner: ACCOUNT, initial_value: '5', message: 'hi' },
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.args).toEqual([
      { type: 'address', value: ACCOUNT },
      { type: 'number', value: '5' },
      { type: 'string', value: 'hi' },
    ]);

    const broken = validateFields(
      [addressField, numberField, stringField],
      { owner: ACCOUNT, initial_value: '5.5', message: '' },
    );
    expect(broken.ok).toBe(false);
    expect(broken.args).toEqual([]);
    expect(broken.errors).toEqual({
      initial_value: 'errors.workshop.number',
      message: 'errors.workshop.required',
    });
  });

  it('builds plain constraint hints for labels', () => {
    expect(fieldConstraintHint(numberField)).toBe('0..1000000000000');
    const { max: _max, ...numberWithoutMax } = numberField;
    const { min: _min, ...numberWithoutMin } = numberField;
    const { maxLength: _maxLength, ...stringWithoutMax } = stringField;
    expect(fieldConstraintHint(numberWithoutMax)).toBe('>= 0');
    expect(fieldConstraintHint(numberWithoutMin)).toBe('<= 1000000000000');
    expect(fieldConstraintHint(stringField)).toBe('1..64 bytes');
    expect(fieldConstraintHint(stringWithoutMax)).toBe('>= 1 bytes');
    expect(fieldConstraintHint(addressField)).toBeNull();
    expect(fieldConstraintHint({ ...addressField, defaultSource: 'wallet' })).toBe('wallet');
    expect(fieldConstraintHint(boolField)).toBeNull();
  });
});

describe('form state and encoding', () => {
  const fields: readonly TemplateField[] = [
    { ...addressField, defaultSource: 'wallet' },
    numberField,
    stringField,
    boolField,
  ];

  it('initializes values from wallet and defaults', () => {
    expect(createFormValues(fields, ACCOUNT)).toEqual({
      owner: ACCOUNT,
      initial_value: '0',
      message: 'Hello, testnet!',
      enabled: 'true',
    });
    expect(createFormValues(fields, null)).toMatchObject({ owner: '' });
    expect(createFormValues([{ ...boolField, default: false }], null)).toEqual({
      enabled: 'false',
    });
  });

  it('hides validation errors until a field is touched or submission reveals all', () => {
    let state = createFormState(fields, ACCOUNT);
    state = setFormValue(state, 'initial_value', '-5');
    expect(visibleFieldErrors(fields, state, false)).toEqual({});
    state = touchFormField(state, 'initial_value');
    expect(visibleFieldErrors(fields, state, false)).toEqual({
      initial_value: 'errors.workshop.range',
    });
    expect(visibleFieldErrors(fields, state, true)).toEqual({
      initial_value: 'errors.workshop.range',
    });
    const validated = validateFormState(fields, state);
    expect(validated.ok).toBe(false);
    expect(validated.errors).toEqual({ initial_value: 'errors.workshop.range' });
  });

  it('encodes invoke args and prepends the function name for simulation', () => {
    let state = createFormState(fields, ACCOUNT);
    const validation = validateFormState(fields, state);
    expect(validation.ok).toBe(true);
    const args = encodeInvokeArgs(validation);
    expect(args).toHaveLength(4);
    expect(encodeInvokePreviewArgs('open', args)).toEqual([
      { type: 'string', value: 'open' },
      ...args,
    ]);
    state = setFormValue(state, 'owner', 'bad');
    expect(encodeInvokeArgs(validateFormState(fields, state))).toEqual([]);
  });
});
