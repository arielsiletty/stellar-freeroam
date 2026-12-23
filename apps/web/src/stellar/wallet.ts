/**
 * Browser-local testnet wallet. The secret key is generated once, persisted in
 * a versioned localStorage key, and never transmitted or logged. Only the
 * public address leaves this module; the secret is read solely to sign.
 */
import type { StellarSdk } from './config';
import { StellarError } from './errors';

/** Versioned storage key; bump only with a migration. */
export const WALLET_STORAGE_KEY = 'stellar-freeroam.wallet.v1';

export interface WalletStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

interface StoredWallet {
  readonly version: 1;
  readonly secret: string;
}

function parseStored(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1 || typeof record.secret !== 'string') return null;
    return record.secret;
  } catch {
    return null;
  }
}

export class LocalWallet {
  private secret: string | null = null;
  private address: string | null = null;

  constructor(
    private readonly sdk: StellarSdk,
    private readonly storage: WalletStorage | null,
  ) {
    this.restore();
  }

  private restore(): void {
    if (!this.storage) return;
    let raw: string | null;
    try {
      raw = this.storage.getItem(WALLET_STORAGE_KEY);
    } catch (error) {
      throw new StellarError('wallet-storage', 'Unable to read the local wallet', { cause: error, retryable: false });
    }
    if (raw === null) return;
    const secret = parseStored(raw);
    if (secret === null) {
      throw new StellarError('wallet-invalid', 'Stored wallet record is malformed', { retryable: false });
    }
    try {
      const keypair = this.sdk.Keypair.fromSecret(secret);
      this.secret = keypair.secret();
      this.address = keypair.publicKey();
    } catch (error) {
      throw new StellarError('wallet-invalid', 'Stored wallet secret is invalid', { cause: error, retryable: false });
    }
  }

  hasWallet(): boolean {
    return this.address !== null;
  }

  getAddress(): string {
    if (!this.address) this.createWallet();
    return this.address as string;
  }

  getSecret(): string {
    if (!this.secret) this.createWallet();
    return this.secret as string;
  }

  createWallet(): string {
    if (this.address) return this.address;
    let keypair: ReturnType<StellarSdk['Keypair']['random']>;
    try {
      keypair = this.sdk.Keypair.random();
    } catch (error) {
      throw new StellarError('wallet-invalid', 'Unable to generate a wallet keypair', { cause: error, retryable: false });
    }
    const secret = keypair.secret();
    const address = keypair.publicKey();
    if (this.storage) {
      const record: StoredWallet = { version: 1, secret };
      try {
        this.storage.setItem(WALLET_STORAGE_KEY, JSON.stringify(record));
      } catch (error) {
        // Do not keep an unpersisted wallet: a reload would silently lose it.
        throw new StellarError('wallet-storage', 'Unable to persist the local wallet', { cause: error, retryable: false });
      }
    }
    this.secret = secret;
    this.address = address;
    return address;
  }

  clear(): void {
    this.secret = null;
    this.address = null;
    if (!this.storage) return;
    try {
      this.storage.removeItem?.(WALLET_STORAGE_KEY);
    } catch {
      // Storage may be blocked; the in-memory key is still discarded.
    }
  }
}
