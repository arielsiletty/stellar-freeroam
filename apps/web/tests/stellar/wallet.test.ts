// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as StellarSdk from '@stellar/stellar-sdk';
import { StellarError } from '@stellar/errors';
import { LocalSigner, type LocalCredentialSource } from '@stellar/signer';
import { LocalWallet, WALLET_STORAGE_KEY, type WalletStorage } from '@stellar/wallet';

const PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;
const SECRET_KEY_PATTERN = /^S[A-Z2-7]{55}$/;
const TESTNET_PASSPHRASE = StellarSdk.Networks.TESTNET;

/** In-memory WalletStorage that records calls for assertions. */
class MemoryStorage implements WalletStorage {
  readonly items = new Map<string, string>();
  getCalls = 0;
  setCalls = 0;

  getItem(key: string): string | null {
    this.getCalls += 1;
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1;
    this.items.set(key, value);
  }
}

/** Storage whose getItem or setItem always throws. */
class FailingStorage implements WalletStorage {
  constructor(private readonly mode: 'get' | 'set') {}

  getItem(): string | null {
    if (this.mode === 'get') throw new Error('storage read blocked');
    return null;
  }

  setItem(): void {
    if (this.mode === 'set') throw new Error('storage write blocked');
  }
}

function captureStellarError(run: () => unknown): StellarError {
  try {
    run();
  } catch (error) {
    if (error instanceof StellarError) return error;
    throw error;
  }
  throw new Error('Expected a StellarError to be thrown');
}

async function captureStellarRejection(run: () => Promise<unknown>): Promise<StellarError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof StellarError) return error;
    throw error;
  }
  throw new Error('Expected a StellarError rejection');
}

function decodeStoredRecord(raw: string): { version: number; secret: string } {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Expected a stored wallet object');
  const record = parsed as Record<string, unknown>;
  const version = record['version'];
  const secret = record['secret'];
  if (typeof version !== 'number' || typeof secret !== 'string') {
    throw new Error('Expected a versioned stored wallet record');
  }
  return { version, secret };
}

function buildUnsignedPayment(sourceAddress: string): string {
  const account = new StellarSdk.Account(sourceAddress, '1');
  const destination = StellarSdk.Keypair.random().publicKey();
  return new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      StellarSdk.Operation.payment({
        destination,
        asset: StellarSdk.Asset.native(),
        amount: '1',
      }),
    )
    .setTimeout(30)
    .build()
    .toXDR();
}

describe('LocalWallet', () => {
  it('starts without a wallet and reads storage once', () => {
    const storage = new MemoryStorage();
    const wallet = new LocalWallet(StellarSdk, storage);
    expect(wallet.hasWallet()).toBe(false);
    expect(storage.getCalls).toBe(1);
    expect(storage.items.size).toBe(0);
  });

  it('creates a wallet and persists a versioned JSON record', () => {
    const storage = new MemoryStorage();
    const wallet = new LocalWallet(StellarSdk, storage);

    const address = wallet.createWallet();
    expect(wallet.hasWallet()).toBe(true);
    expect(address).toMatch(PUBLIC_KEY_PATTERN);

    const raw = storage.getItem(WALLET_STORAGE_KEY);
    expect(typeof raw).toBe('string');
    if (typeof raw !== 'string') throw new Error('Expected the wallet record to be persisted');
    const record = decodeStoredRecord(raw);
    expect(record.version).toBe(1);
    expect(record.secret).toBe(wallet.getSecret());
    expect(record.secret).toMatch(SECRET_KEY_PATTERN);
  });

  it('is idempotent across repeated createWallet calls', () => {
    const storage = new MemoryStorage();
    const wallet = new LocalWallet(StellarSdk, storage);

    const first = wallet.createWallet();
    const second = wallet.createWallet();
    expect(second).toBe(first);
    expect(storage.setCalls).toBe(1);
  });

  it('auto-creates a wallet from getAddress', () => {
    const storage = new MemoryStorage();
    const wallet = new LocalWallet(StellarSdk, storage);
    expect(wallet.hasWallet()).toBe(false);

    const address = wallet.getAddress();
    expect(address).toMatch(PUBLIC_KEY_PATTERN);
    expect(wallet.hasWallet()).toBe(true);
    expect(storage.items.has(WALLET_STORAGE_KEY)).toBe(true);
  });

  it('auto-creates a wallet from getSecret', () => {
    const storage = new MemoryStorage();
    const wallet = new LocalWallet(StellarSdk, storage);
    expect(wallet.hasWallet()).toBe(false);

    const secret = wallet.getSecret();
    expect(secret).toMatch(SECRET_KEY_PATTERN);
    expect(wallet.hasWallet()).toBe(true);
    expect(storage.items.has(WALLET_STORAGE_KEY)).toBe(true);
  });

  it('restores the same address and secret from the same storage', () => {
    const storage = new MemoryStorage();
    const first = new LocalWallet(StellarSdk, storage);
    const address = first.createWallet();
    const secret = first.getSecret();
    const writesAfterCreate = storage.setCalls;

    const second = new LocalWallet(StellarSdk, storage);
    expect(second.hasWallet()).toBe(true);
    expect(second.getAddress()).toBe(address);
    expect(second.getSecret()).toBe(secret);
    expect(storage.setCalls).toBe(writesAfterCreate);
  });

  it.each([
    ['malformed JSON', '{not json'],
    ['wrong version', JSON.stringify({ version: 2, secret: StellarSdk.Keypair.random().secret() })],
    ['non-string secret', JSON.stringify({ version: 1, secret: 42 })],
    ['missing secret', JSON.stringify({ version: 1 })],
    ['null record', 'null'],
    ['invalid secret', JSON.stringify({ version: 1, secret: 'SINVALID' })],
  ])('throws wallet-invalid for %s', (_label: string, raw: string) => {
    const storage = new MemoryStorage();
    storage.items.set(WALLET_STORAGE_KEY, raw);

    const error = captureStellarError(() => new LocalWallet(StellarSdk, storage));
    expect(error.code).toBe('wallet-invalid');
    expect(error.retryable).toBe(false);
  });

  it('throws wallet-storage when reading storage fails', () => {
    const storage = new FailingStorage('get');
    const error = captureStellarError(() => new LocalWallet(StellarSdk, storage));
    expect(error.code).toBe('wallet-storage');
    expect(error.retryable).toBe(false);
  });

  it('throws wallet-storage when writing storage fails and keeps no wallet', () => {
    const storage = new FailingStorage('set');
    const wallet = new LocalWallet(StellarSdk, storage);
    expect(wallet.hasWallet()).toBe(false);

    const createError = captureStellarError(() => wallet.createWallet());
    expect(createError.code).toBe('wallet-storage');
    expect(wallet.hasWallet()).toBe(false);

    // A retry must fail again instead of exposing an unpersisted wallet.
    const retryError = captureStellarError(() => wallet.getAddress());
    expect(retryError.code).toBe('wallet-storage');
    expect(wallet.hasWallet()).toBe(false);
  });

  it('works in memory with null storage', () => {
    const wallet = new LocalWallet(StellarSdk, null);
    expect(wallet.hasWallet()).toBe(false);

    const address = wallet.createWallet();
    expect(address).toMatch(PUBLIC_KEY_PATTERN);
    expect(wallet.getAddress()).toBe(address);
    expect(wallet.getSecret()).toMatch(SECRET_KEY_PATTERN);
    expect(wallet.hasWallet()).toBe(true);
  });

  it('keeps null-storage wallets unpersisted across instances', () => {
    const first = new LocalWallet(StellarSdk, null);
    first.createWallet();
    const second = new LocalWallet(StellarSdk, null);
    expect(second.hasWallet()).toBe(false);
  });
});

describe('LocalSigner', () => {
  it('exposes its kind and the wallet address', async () => {
    const wallet = new LocalWallet(StellarSdk, new MemoryStorage());
    const address = wallet.createWallet();
    const signer = new LocalSigner(wallet, StellarSdk);
    expect(signer.kind).toBe('local');
    expect(await signer.getAddress()).toBe(address);
  });

  it('signs a real transaction and the signature verifies', async () => {
    const wallet = new LocalWallet(StellarSdk, new MemoryStorage());
    const address = wallet.createWallet();
    const secret = wallet.getSecret();
    const unsigned = buildUnsignedPayment(address);

    const signer = new LocalSigner(wallet, StellarSdk);
    const signed = await signer.signTransaction(unsigned, TESTNET_PASSPHRASE);
    expect(signed).not.toBe(unsigned);

    const parsed = new StellarSdk.Transaction(signed, TESTNET_PASSPHRASE);
    expect(parsed.source).toBe(address);
    expect(parsed.signatures).toHaveLength(1);
    const signature = parsed.signatures[0];
    if (!signature) throw new Error('Expected a signature on the signed transaction');

    const keypair = StellarSdk.Keypair.fromSecret(secret);
    expect(keypair.verify(parsed.hash(), signature.signature)).toBe(true);
  });

  it('works with a minimal LocalCredentialSource', async () => {
    const keypair = StellarSdk.Keypair.random();
    const credentials: LocalCredentialSource = {
      getAddress: () => keypair.publicKey(),
      getSecret: () => keypair.secret(),
    };
    const unsigned = buildUnsignedPayment(credentials.getAddress());
    const signer = new LocalSigner(credentials, StellarSdk);

    const signed = await signer.signTransaction(unsigned, TESTNET_PASSPHRASE);
    const parsed = new StellarSdk.Transaction(signed, TESTNET_PASSPHRASE);
    const signature = parsed.signatures[0];
    if (!signature) throw new Error('Expected a signature on the signed transaction');
    expect(keypair.verify(parsed.hash(), signature.signature)).toBe(true);
  });

  it('rejects undecodable transaction XDR with tx-rejected', async () => {
    const wallet = new LocalWallet(StellarSdk, null);
    wallet.createWallet();
    const signer = new LocalSigner(wallet, StellarSdk);

    const error = await captureStellarRejection(() => signer.signTransaction('not-a-transaction', TESTNET_PASSPHRASE));
    expect(error.code).toBe('tx-rejected');
    expect(error.retryable).toBe(false);
  });

  it('rejects an invalid local secret with wallet-invalid', async () => {
    const keypair = StellarSdk.Keypair.random();
    const credentials: LocalCredentialSource = {
      getAddress: () => keypair.publicKey(),
      getSecret: () => 'SINVALID',
    };
    const unsigned = buildUnsignedPayment(credentials.getAddress());
    const signer = new LocalSigner(credentials, StellarSdk);

    const error = await captureStellarRejection(() => signer.signTransaction(unsigned, TESTNET_PASSPHRASE));
    expect(error.code).toBe('wallet-invalid');
    expect(error.retryable).toBe(false);
  });
});
