import { TransactionItem } from '../hooks/useTransactions';
import { TransactionData } from '../components/TransactionCard';
import { formatIntelligentTimestamp } from './timeUtils';

export type TransactionDirection = 'deposit' | 'send' | 'payout';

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

/**
 * Maps raw API transaction items (ledger shape) into display-ready
 * TransactionCard data, classified by direction for filtering/sorting.
 * Shared by the tab Activities screen and the settings history screen.
 */
export function mapApiTransactions(
  apiTxs: TransactionItem[] | null | undefined,
  userId: string | undefined,
  rateNGN: number
): MappedTransaction[] {
  return (apiTxs || []).map((tx: any, idx: number): MappedTransaction => {
    const metaType = String(tx.metadata?.type || '');
    const ref = String(tx.reference || '');

    const isDeposit =
      tx.toUserId === userId ||
      tx.fromUserId === 'CHAIN_DEPOSIT' ||
      metaType === 'DEPOSIT' ||
      metaType === 'DEPOSIT_CREDIT' ||
      metaType === 'DEPOSIT_ONCHAIN';

    const isCryptoSend =
      !isDeposit &&
      (metaType === 'CRYPTO_SEND_DEBIT' ||
        metaType === 'SPEND_ONCHAIN' ||
        ref.startsWith('KUDI_ONCHAIN'));

    const direction: TransactionDirection = isDeposit
      ? 'deposit'
      : isCryptoSend
        ? 'send'
        : 'payout';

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
    const tokenSymbol = isBankPayout
      ? 'NGN'
      : tx.metadata?.tokenSymbol || (isMonad ? 'AUSD' : tx.currency || 'USDC');
    const chainName = isStellar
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
    const amountUSDC = Math.abs(parseFloat(rawAmount) || 0);
    const metaAmountNGN = Number(tx.metadata?.amountNGN);
    const amountNGN =
      Number.isFinite(metaAmountNGN) && metaAmountNGN > 0
        ? metaAmountNGN
        : amountUSDC * rateNGN;
    const amountValue = amountUSDC;

    const timestampMs = tx.timestamp ? new Date(tx.timestamp).getTime() || 0 : 0;

    const defaultTitle = isDeposit
      ? `${tokenSymbol} Deposit`
      : isCryptoSend
        ? `Send to ${(tx.metadata?.chain || chainName || 'solana').toUpperCase()}`
        : 'Bank Payout';

    const defaultDepositSubtitle = isStellar
      ? 'Stellar Network'
      : isMonad
        ? 'Monad Testnet'
        : isCustomChain
          ? `${rawChain.toUpperCase()} Network`
          : 'Solana Network';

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
            : `${tx.currency || 'NGN'} Transfer`),
      amount: isBankPayout
        ? `${isDeposit ? '+' : '-'}₦${amountNGN.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : `${isDeposit ? '+' : '-'}$${amountUSDC.toFixed(2)} ${tokenSymbol}`,
      secondaryAmount: isBankPayout
        ? `Via ${String(tx.metadata?.subtitle || tx.metadata?.title || 'Bank Transfer').split('(')[0].trim() || 'Bank Transfer'}`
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
      timestampMs
    };
  });
}
