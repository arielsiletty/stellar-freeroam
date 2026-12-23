/**
 * Signer boundary. The local implementation uses the persisted testnet
 * keypair; a future Freighter phase-2 adapter can implement the same contract
 * without touching the transaction pipeline.
 */
import type { StellarSdk } from './config';
import { StellarError } from './errors';

export interface Signer {
  readonly kind: 'local' | 'freighter';
  getAddress(): Promise<string>;
  /** Sign an unsigned transaction XDR and return the signed envelope XDR. */
  signTransaction(txXdr: string, networkPassphrase: string): Promise<string>;
  /**
   * Sign a Soroban authorization entry preimage hash. Optional so read-only
   * signers keep working; contract calls that need address credentials require it.
   */
  signAuthEntry?(payload: Uint8Array): Promise<{ signature: Uint8Array; publicKey: string }>;
}

/** Source of the local key material. The wallet creates the key on first use. */
export interface LocalCredentialSource {
  getAddress(): string;
  getSecret(): string;
}

/** Signer for the local wallet secret stored only in localStorage. */
export class LocalSigner implements Signer {
  readonly kind = 'local' as const;

  constructor(
    private readonly credentials: LocalCredentialSource,
    private readonly sdk: StellarSdk,
  ) {}

  async getAddress(): Promise<string> {
    return this.credentials.getAddress();
  }

  async signTransaction(txXdr: string, networkPassphrase: string): Promise<string> {
    let tx: ReturnType<StellarSdk['TransactionBuilder']['fromXDR']>;
    try {
      tx = this.sdk.TransactionBuilder.fromXDR(txXdr, networkPassphrase);
    } catch (error) {
      throw new StellarError('tx-rejected', 'Unable to decode transaction for signing', {
        cause: error,
        retryable: false,
      });
    }
    if ('innerTransaction' in tx) {
      throw new StellarError('tx-rejected', 'Fee-bump signing is not supported', { retryable: false });
    }
    try {
      tx.sign(this.sdk.Keypair.fromSecret(this.credentials.getSecret()));
    } catch (error) {
      throw new StellarError('wallet-invalid', 'Unable to sign transaction', {
        cause: error,
        retryable: false,
      });
    }
    return tx.toXDR();
  }

  async signAuthEntry(
    payload: Uint8Array,
  ): Promise<{ signature: Uint8Array; publicKey: string }> {
    try {
      const keypair = this.sdk.Keypair.fromSecret(this.credentials.getSecret());
      return { signature: keypair.sign(payload), publicKey: keypair.publicKey() };
    } catch (error) {
      throw new StellarError('wallet-invalid', 'Unable to sign authorization entry', {
        cause: error,
        retryable: false,
      });
    }
  }
}
