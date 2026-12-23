import { describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import type { TxKind } from '@core/events';
import { StellarError } from '@stellar/errors';
import {
  ACTION_LEARNING_CARD,
  createFundRequest,
  createPaymentRequest,
} from '@actions/specs';
import type {
  ActionPreview,
  ActionRequestLike,
  ActionServicePort,
  ActionTxHandle,
} from '@actions/types';

function fakeHandle(kind: TxKind = 'fund'): ActionTxHandle {
  return {
    hash: 'hash-1',
    state: 'success',
    kind,
    onState: () => () => undefined,
    result: Promise.resolve('success'),
    cancel: () => undefined,
  };
}

interface ServiceStubOptions {
  readonly preview?: ActionServicePort['preview'];
  readonly checkTransaction?: ActionServicePort['checkTransaction'];
  readonly fund?: ActionServicePort['fundWithFriendbot'];
  readonly payment?: ActionServicePort['sendPayment'];
}

function makeService(options: ServiceStubOptions = {}): ActionServicePort {
  const base: ActionServicePort = {
    hasWallet: () => true,
    createWallet: () => 'GADDRESS',
    getAddress: () => 'GADDRESS',
    getAccount: async () => ({
      address: 'GADDRESS',
      funded: true,
      balanceXlm: '10',
      sequence: '7',
    }),
    fundWithFriendbot: options.fund ?? (async () => fakeHandle('fund')),
    sendPayment: options.payment ?? (async () => fakeHandle('payment')),
    preview:
      options.preview ??
      (async () => ({ feeStroops: config.network.baseFeeStroops, ok: true })),
    getLedger: async () => ({ sequence: 100, closedAt: '2026-01-01T00:00:00Z' }),
    networkStatus: async () => ({ reachable: true, latencyMs: 12 }),
  };
  if (options.checkTransaction) {
    return { ...base, checkTransaction: options.checkTransaction };
  }
  return base;
}

describe('action request specs', () => {
  it('maps each transaction kind to its learning card', () => {
    expect(ACTION_LEARNING_CARD).toEqual({
      fund: 'lm.account',
      payment: 'lm.payment',
      deploy: 'lm.deploy',
      invoke: 'lm.invoke',
    });
  });

  it('builds the Friendbot funding request with amount and status re-check', async () => {
    const fund = vi.fn(async () => fakeHandle('fund'));
    const checkTransaction = vi.fn(async () => ({
      state: 'success' as const,
      ledger: 12,
      feeStroops: '100',
    }));
    const service = makeService({ fund, checkTransaction });
    const request = createFundRequest(service);

    expect(request.kind).toBe('fund');
    expect(request.titleKey).toBe('action.fund.title');
    expect(request.effectKey).toBe('action.fund.effect');
    expect(request.costKey).toBe('action.fund.cost');
    expect(request.changeKey).toBe('action.fund.change');
    expect(request.values).toEqual({ amount: config.network.friendbotAmountXlm });
    expect(request.previewErrorKey).toBeUndefined();
    expect(typeof request.onCheckStatus).toBe('function');

    const handle = request.run();
    await expect(handle).resolves.toMatchObject({ kind: 'fund', state: 'success' });
    expect(fund).toHaveBeenCalledTimes(1);

    await expect(request.onCheckStatus?.('abc')).resolves.toBe('success');
    expect(checkTransaction).toHaveBeenCalledWith('abc');
  });

  it('returns undefined from the status check when the service cannot look up hashes', async () => {
    const lookup = vi.fn(async () => undefined);
    const service = makeService({ checkTransaction: lookup });
    const request = createFundRequest(service);
    await expect(request.onCheckStatus?.('missing')).resolves.toBeUndefined();
    expect(lookup).toHaveBeenCalledWith('missing');

    const withoutLookup = makeService();
    expect(withoutLookup.checkTransaction).toBeUndefined();
    expect(createFundRequest(withoutLookup).onCheckStatus).toBeUndefined();
  });

  it('builds the Post Office payment preview from simulation results', async () => {
    const preview = vi.fn(
      async (): Promise<ActionPreview> => ({
        feeStroops: '250',
        ok: true,
      }),
    );
    const payment = vi.fn(async () => fakeHandle('payment'));
    const checkTransaction = vi.fn(async () => ({ state: 'success' as const }));
    const service = makeService({ preview, payment, checkTransaction });
    const request = await createPaymentRequest(service);

    expect(preview).toHaveBeenCalledWith('payment', config.missions.paymentRecipient, [
      { type: 'string', value: config.missions.paymentAmountXlm },
    ]);
    expect(request.kind).toBe('payment');
    expect(request.titleKey).toBe('action.payment.title');
    expect(request.amountXlm).toBe(config.missions.paymentAmountXlm);
    expect(request.previewErrorKey).toBeUndefined();
    expect(request.values).toEqual({
      amount: config.missions.paymentAmountXlm,
      recipient: `${config.missions.paymentRecipient.slice(
        0,
        config.missions.paymentRecipientDisplayChars,
      )}\u2026${config.missions.paymentRecipient.slice(
        -config.missions.paymentRecipientDisplayChars,
      )}`,
      fee: '0.000025',
    });
    expect(typeof request.onCheckStatus).toBe('function');
    await expect(request.onCheckStatus?.('payment-hash')).resolves.toBe('success');
    expect(checkTransaction).toHaveBeenCalledWith('payment-hash');

    await request.run();
    expect(payment).toHaveBeenCalledWith(
      config.missions.paymentRecipient,
      config.missions.paymentAmountXlm,
    );
  });

  it('uses the protocol base fee when simulation omits a fee', async () => {
    const service = makeService({
      preview: async () => ({ feeStroops: null, ok: true }),
    });
    const request = await createPaymentRequest(service);
    expect(request.values?.['fee']).toBe('0.00001');
    expect(request.previewErrorKey).toBeUndefined();
  });

  it('surfaces preview failures as a cause on the payment request', async () => {
    const failed = await createPaymentRequest(
      makeService({
        preview: async () => ({
          feeStroops: null,
          ok: false,
          errorKey: 'errors.simulation.failed',
        }),
      }),
    );
    expect(failed.previewErrorKey).toBe('errors.simulation.failed');
    expect(failed.values?.['fee']).toBe('0.00001');

    const noKey = await createPaymentRequest(
      makeService({
        preview: async () => ({ feeStroops: null, ok: false }),
      }),
    );
    expect(noKey.previewErrorKey).toBe('errors.tx.failed');

    const thrown = await createPaymentRequest(
      makeService({
        preview: async () => {
          throw new StellarError('simulation-failed');
        },
      }),
    );
    expect(thrown.previewErrorKey).toBe('errors.simulation.failed');

    const unknownError = await createPaymentRequest(
      makeService({
        preview: async () => {
          throw new Error('boom');
        },
      }),
    );
    expect(unknownError.previewErrorKey).toBe('errors.tx.failed');
  });

  it('reads the base fee from config and shortens the recipient for display', async () => {
    const request: ActionRequestLike = await createPaymentRequest(makeService());
    expect(request.values?.['amount']).toBe(config.missions.paymentAmountXlm);
    expect(String(request.values?.['recipient'])).toContain('\u2026');
    expect(request.values?.['fee']).toBe('0.00001');
  });
});
