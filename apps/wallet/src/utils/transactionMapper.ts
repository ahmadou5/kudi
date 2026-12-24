import { TransactionItem } from '../hooks/useTransactions';
import { TransactionData } from '../components/TransactionCard';
import { formatIntelligentTimestamp } from './timeUtils';

export type TransactionDirection = 'deposit' | 'send' | 'payout' | 'convert';

export interface MappedTransaction extends TransactionData {
  direction: TransactionDirection;
  /** Canonical USDC value for consistent sorting/aggregation. */
  amountValue: number;
  /** Transaction value in USDC. */
  amountUSDC: number;
  /** Transaction value in NGN (uses exact metadata.amountNGN when available). */
  amountNGN: number;
  timestampMs: number;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  USDC: '$',
  AUSD: '$',
  USDT: '$',
  NGN: '₦',
  GBP: '£',
  EUR: '€',
};

const fmtCurrencyAmount = (amount: number, code: string) => {
  const sym = CURRENCY_SYMBOLS[code.toUpperCase()] || '';
  return `${sym}${Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export interface TransactionFxRates {
  USDC?: number;
  USD?: number;
  EUR?: number;
  GBP?: number;
  NGN?: number;
}

const toUsdEquivalent = (
  amount: number,
  asset: string,
  rateNGN: number,
  fxRates?: TransactionFxRates
): number => {
  const code = asset.toUpperCase();
  if (!Number.isFinite(amount) || amount === 0) return 0;
  if (code === 'USDC' || code === 'USD' || code === 'AUSD' || code === 'USDT') return amount;
  if (code === 'NGN') {
    const ngnRate = fxRates?.NGN && fxRates.NGN > 0 ? fxRates.NGN : rateNGN;
    return ngnRate > 0 ? amount / ngnRate : 0;
  }
  const perUsd = fxRates?.[code as keyof TransactionFxRates];
  if (typeof perUsd === 'number' && perUsd > 0) return amount / perUsd;
  if (code === 'EUR') return amount / 0.92;
  if (code === 'GBP') return amount / 0.79;
  return amount;
};

/**
 * Maps raw API transaction items (ledger shape) into display-ready
 * TransactionCard data, classified by direction for filtering/sorting.
 * Shared by Home, Activities tab, Insights, and Settings History.
 */
export function mapApiTransactions(
  apiTxs: TransactionItem[] | null | undefined,
  userId: string | undefined,
  rateNGN: number,
  fxRates?: TransactionFxRates
): MappedTransaction[] {
  return (apiTxs || []).map((tx: any, idx: number): MappedTransaction => {
    const metaType = String(tx.metadata?.type || '').toUpperCase();
    const ref = String(tx.reference || '');

    const isConvert =
      metaType === 'FX_CONVERT' ||
      tx.toUserId === 'FX_CONVERT' ||
      ref.startsWith('CONV') ||
      Boolean(tx.metadata?.fromAsset && tx.metadata?.toAsset);

    const isDeposit =
      !isConvert &&
      (tx.toUserId === userId ||
        tx.fromUserId === 'CHAIN_DEPOSIT' ||
        metaType === 'DEPOSIT' ||
        metaType === 'DEPOSIT_CREDIT' ||
        metaType === 'DEPOSIT_ONCHAIN');

    const isCryptoSend =
      !isConvert &&
      !isDeposit &&
      (metaType === 'CRYPTO_SEND_DEBIT' ||
        metaType === 'SPEND_ONCHAIN' ||
        ref.startsWith('KUDI_ONCHAIN'));

    const direction: TransactionDirection = isConvert
      ? 'convert'
      : isDeposit
        ? 'deposit'
        : isCryptoSend
          ? 'send'
          : 'payout';

    const timestampMs = tx.timestamp ? new Date(tx.timestamp).getTime() || 0 : 0;

    if (isConvert) {
      const fromAsset = String(tx.metadata?.fromAsset || 'USDC').toUpperCase();
      const toAsset = String(tx.metadata?.toAsset || tx.currency || 'USD').toUpperCase();
      const fromAmount = Math.abs(Number(tx.metadata?.fromAmount ?? tx.amount ?? 0)) || 0;
      const toAmount = Math.abs(Number(tx.metadata?.toAmount ?? tx.amount ?? 0)) || 0;
      const amountUSDC =
        fromAsset === 'USDC'
          ? fromAmount
          : toAsset === 'USDC'
            ? toAmount
            : toAsset === 'USD'
              ? toAmount
              : fromAsset === 'USD'
                ? fromAmount
                : toUsdEquivalent(fromAmount, fromAsset, rateNGN, fxRates);
      const amountNGN =
        fromAsset === 'NGN'
          ? fromAmount
          : toAsset === 'NGN'
            ? toAmount
            : amountUSDC * rateNGN;

      return {
        id: ref || `tx_${idx}`,
        ref,
        txHash: ref,
        title: `Convert ${fromAsset} → ${toAsset}`,
        subtitle: `${fromAsset} → ${toAsset}`,
        amount: `+${fmtCurrencyAmount(toAmount, toAsset)} ${toAsset}`,
        secondaryAmount: `From ${fmtCurrencyAmount(fromAmount, fromAsset)} ${fromAsset}`,
        status: 'CONFIRMED',
        date: formatIntelligentTimestamp(tx.timestamp),
        isDeposit: true,
        chain: '',
        tokenSymbol: toAsset,
        provider: toAsset.toLowerCase(),
        metadata: {
          ...tx.metadata,
          type: 'FX_CONVERT',
          fromAsset,
          toAsset,
          fromAmount,
          toAmount,
        },
        direction: 'convert',
        amountValue: amountUSDC,
        amountUSDC,
        amountNGN,
        timestampMs,
      };
    }

    const rawChain = (tx.metadata?.chain || tx.chain || '').toLowerCase();
    const isStellar = rawChain.includes('stellar') || rawChain === 'xlm';
    const isMonad =
      !isStellar &&
      (rawChain.includes('monad') ||
        tx.currency === 'AUSD' ||
        tx.metadata?.tokenSymbol === 'AUSD' ||
        String(tx.metadata?.title || '').includes('AUSD'));
    const isCustomChain =
      !isStellar &&
      !isMonad &&
      rawChain.length > 0 &&
      !rawChain.includes('solana');
    const isSolana =
      !isStellar &&
      !isMonad &&
      !isCustomChain &&
      (rawChain.includes('solana') || tx.currency === 'USDC' || isDeposit);

    const isBankPayout = direction === 'payout';
    const payoutCurrency = String(tx.metadata?.currency || tx.currency || 'NGN').toUpperCase();
    const tokenSymbol = isBankPayout
      ? (['USD', 'GBP', 'EUR', 'NGN'].includes(payoutCurrency) ? payoutCurrency : 'NGN')
      : tx.metadata?.tokenSymbol || (isMonad ? 'AUSD' : tx.currency || 'USDC');

    const chainName = isBankPayout
      ? ''
      : isStellar
        ? 'stellar'
        : isMonad
          ? 'monad'
          : isCustomChain
            ? rawChain
            : isSolana
              ? 'solana'
              : '';

    const rawAmount =
      typeof tx.amount === 'number' ? tx.amount.toFixed(6) : String(tx.amount || '0.00');
    const rawNumericAmount = Math.abs(parseFloat(rawAmount) || 0);
    const isGlobalFiatPayout = isBankPayout && ['USD', 'GBP', 'EUR'].includes(tokenSymbol);
    const amountUSDC = isGlobalFiatPayout
      ? toUsdEquivalent(rawNumericAmount, tokenSymbol, rateNGN, fxRates)
      : rawNumericAmount;
    const metaAmountNGN = Number(tx.metadata?.amountNGN);
    const amountNGN =
      Number.isFinite(metaAmountNGN) && metaAmountNGN > 0
        ? metaAmountNGN
        : amountUSDC * rateNGN;
    const amountValue = amountUSDC;

    const defaultTitle = isDeposit
      ? `${tokenSymbol} Deposit`
      : isCryptoSend
        ? `Send to ${(tx.metadata?.chain || chainName || 'solana').toUpperCase()}`
        : `${tokenSymbol} Payout`;

    const defaultDepositSubtitle = isStellar
      ? 'Stellar Network'
      : isMonad
        ? 'Monad Network'
        : isCustomChain
          ? `${rawChain.toUpperCase()} Network`
          : 'Solana Network';

    const payoutDisplayAmount =
      tokenSymbol === 'NGN'
        ? `-₦${amountNGN.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : `-${fmtCurrencyAmount(rawNumericAmount, tokenSymbol)} ${tokenSymbol}`;

    return {
      id: ref || `tx_${idx}`,
      ref,
      txHash: tx.metadata?.txHash || ref,
      title: tx.metadata?.title || defaultTitle,
      subtitle:
        tx.metadata?.subtitle ||
        (isDeposit
          ? defaultDepositSubtitle
          : isCryptoSend && tx.metadata?.toAddress
            ? `${String(tx.metadata.toAddress).slice(0, 6)}...${String(tx.metadata.toAddress).slice(-4)}`
            : `${tokenSymbol} Transfer`),
      amount: isBankPayout
        ? payoutDisplayAmount
        : `${isDeposit ? '+' : '-'}$${amountUSDC.toFixed(2)} ${tokenSymbol}`,
      secondaryAmount: isBankPayout
        ? tokenSymbol === 'NGN'
          ? `≈ $${amountUSDC.toFixed(2)} USDC`
          : `≈ $${amountUSDC.toFixed(2)} USDC`
        : `≈ ₦${amountNGN.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NGN`,
      status:
        tx.metadata?.status && ['SUCCESS', 'COMPLETED'].includes(String(tx.metadata.status).toUpperCase())
          ? 'CONFIRMED'
          : tx.metadata?.status || (isDeposit ? 'CONFIRMED' : 'PENDING'),
      date: formatIntelligentTimestamp(tx.timestamp),
      isDeposit,
      chain: chainName,
      tokenSymbol,
      metadata: tx.metadata,
      direction,
      amountValue,
      amountUSDC,
      amountNGN,
      timestampMs,
    };
  });
}
