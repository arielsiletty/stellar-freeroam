/**
 * Lazy SDK boundary. Importing this module never loads `@stellar/stellar-sdk`;
 * the dynamic import runs only when a live service is created after the world
 * is visible. The browser bundles it as a separate chunk.
 */
import type { StellarSdk } from './config';

let sdkPromise: Promise<StellarSdk> | null = null;

export function loadStellarSdk(): Promise<StellarSdk> {
  sdkPromise ??= import('@stellar/stellar-sdk');
  return sdkPromise;
}

/** Test-only reset so a loader can be verified from a clean state. */
export function resetStellarSdkLoaderForTests(): void {
  sdkPromise = null;
}
