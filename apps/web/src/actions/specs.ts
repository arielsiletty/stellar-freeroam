import { config } from '@core/config';
import type { TxKind, TxState } from '@core/events';
import { errorKeyFromUnknown, shortenAddress, stroopsToXlmDecimal } from './format';
import type {
  ActionRequestLike,
  ActionServicePort,
  ActionSorobanArg,
  ActionSwapQuote,
} from './types';

/** Learning card shown after a successful transaction of each kind. */
export const ACTION_LEARNING_CARD: Readonly<Record<TxKind, string>> = {
  fund: 'lm.account',
  payment: 'lm.payment',
  deploy: 'lm.deploy',
  invoke: 'lm.invoke',
  swap: 'lm.swap',
};

function statusChecker(
  service: ActionServicePort,
): ((hash: string) => Promise<TxState | undefined>) | undefined {
  const lookup = service.checkTransaction;
  if (!lookup) return undefined;
  return async (hash: string): Promise<TxState | undefined> => {
    const status = await lookup.call(service, hash);
    return status?.state;
  };
}

function withCheckStatus(request: ActionRequestLike, service: ActionServicePort): ActionRequestLike {
  const checker = statusChecker(service);
  if (!checker) return request;
  return { ...request, onCheckStatus: checker };
}

/** Build the Friendbot funding action preview + runner. */
export function createFundRequest(service: ActionServicePort): ActionRequestLike {
  const base: ActionRequestLike = {
    kind: 'fund',
    titleKey: 'action.fund.title',
    effectKey: 'action.fund.effect',
    costKey: 'action.fund.cost',
    changeKey: 'action.fund.change',
    values: { amount: config.network.friendbotAmountXlm },
    run: () => service.fundWithFriendbot(),
  };
  return withCheckStatus(base, service);
}

/** Build the Post Office payment preview after preflighting with simulation. */
export async function createPaymentRequest(
  service: ActionServicePort,
): Promise<ActionRequestLike> {
  const amount = config.missions.paymentAmountXlm;
  const recipient = config.missions.paymentRecipient;
  let feeStroops = config.network.baseFeeStroops;
  let previewErrorKey: string | undefined;
  try {
    const args: readonly ActionSorobanArg[] = [{ type: 'string', value: amount }];
    const preview = await service.preview('payment', recipient, args);
    if (preview.ok) {
      if (preview.feeStroops !== null && preview.feeStroops.length > 0) {
        feeStroops = preview.feeStroops;
      }
    } else {
      previewErrorKey = preview.errorKey ?? 'errors.tx.failed';
    }
  } catch (error: unknown) {
    previewErrorKey = errorKeyFromUnknown(error, 'errors.tx.failed');
  }

  const values = {
    amount,
    recipient: shortenAddress(recipient, config.missions.paymentRecipientDisplayChars),
    fee: stroopsToXlmDecimal(feeStroops, config.network.xlmStroopDecimals),
  };
  const base: ActionRequestLike = {
    kind: 'payment',
    titleKey: 'action.payment.title',
    effectKey: 'action.payment.effect',
    costKey: 'action.payment.cost',
    changeKey: 'action.payment.change',
    values,
    amountXlm: amount,
    ...(previewErrorKey !== undefined ? { previewErrorKey } : {}),
    run: () => service.sendPayment(recipient, amount),
  };
  return withCheckStatus(base, service);
}

/**
 * Build the Soroswap swap preview from a live or mock router quote.
 * The quote runs before the panel opens so the minimum receive amount is
 * visible; a failed quote disables confirmation with its error key.
 */
export async function createSwapRequest(
  service: ActionServicePort,
): Promise<ActionRequestLike> {
  const amount = config.soroswap.defaultAmountXlm;
  let feeStroops = config.network.baseFeeStroops;
  let previewErrorKey: string | undefined;
  let quote: ActionSwapQuote | undefined;
  try {
    quote = await service.quoteSwap(amount);
    if (quote.ok) {
      if (quote.feeStroops !== null && quote.feeStroops.length > 0) {
        feeStroops = quote.feeStroops;
      }
    } else {
      previewErrorKey = quote.errorKey ?? 'errors.swap.failed';
    }
  } catch (error: unknown) {
    previewErrorKey = errorKeyFromUnknown(error, 'errors.swap.failed');
  }

  const values = {
    amount: quote?.amountIn && quote.amountIn.length > 0 ? quote.amountIn : amount,
    amountOut: quote?.ok ? quote.amountOut : '—',
    minAmountOut: quote?.ok ? quote.minAmountOut : '—',
    fee: stroopsToXlmDecimal(feeStroops, config.network.xlmStroopDecimals),
  };
  const base: ActionRequestLike = {
    kind: 'swap',
    titleKey: 'action.swap.title',
    effectKey: 'action.swap.effect',
    costKey: 'action.swap.cost',
    changeKey: 'action.swap.change',
    values,
    amountXlm: amount,
    ...(previewErrorKey !== undefined ? { previewErrorKey } : {}),
    run: () => service.swap(amount),
  };
  return withCheckStatus(base, service);
}
