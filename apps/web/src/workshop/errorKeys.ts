/**
 * Error keys raised by the contract workshop layer (manifest parsing, WASM
 * verification, source preview and typed field validation). Authored in
 * `public/content/errors.json` alongside the Stellar layer's error keys.
 */
export const WORKSHOP_ERROR_KEYS: readonly string[] = [
  'errors.workshop.manifest',
  'errors.workshop.wasm-load',
  'errors.workshop.wasm-size',
  'errors.workshop.wasm-hash',
  'errors.workshop.source',
  'errors.workshop.required',
  'errors.workshop.bool',
  'errors.workshop.address',
  'errors.workshop.number',
  'errors.workshop.range',
  'errors.workshop.length',
];
