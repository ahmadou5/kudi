import { PaymentProviderId } from '@kudi/types';

export type ReceiptCurrency = 'NGN' | 'USD' | 'GBP' | 'EUR' | 'USDC' | (string & {});

export interface ReceiptData {
  reference: string;
  timestamp: string;
  amountUSDC: string;
  exchangeRateNGN: number;
  amountNGN: number;
  feeNGN: number;
  recipientBank: string;
  recipientAccountNumber: string;
  recipientAccountName: string;
  payoutProvider: PaymentProviderId | string;
  status: string;
  /** Optional display currency (defaults to 'NGN' for backwards compatibility). */
  currency?: ReceiptCurrency;
  /** Optional on-chain transaction hash for crypto/bridge settlement receipts. */
  txHash?: string;
  /** Optional blockchain network name/slug (e.g. 'solana', 'monad', 'stellar'). */
  chain?: string;
}

const CURRENCY_LOCALES: Record<string, string> = {
  NGN: 'en-NG',
  USD: 'en-US',
  GBP: 'en-GB',
  EUR: 'en-IE'
};

/**
 * Escapes HTML special characters to prevent XSS / markup injection when
 * interpolating user- or provider-supplied values into HTML receipts.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(amount: number, currency: string): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const normalizedCurrency = currency.trim().toUpperCase() || 'NGN';

  if (normalizedCurrency === 'USDC') {
    return `${safeAmount.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 6
    })} USDC`;
  }

  const locale = CURRENCY_LOCALES[normalizedCurrency] || 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: normalizedCurrency
    }).format(safeAmount);
  } catch {
    return `${normalizedCurrency} ${safeAmount.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }
}

function maskAccountNumber(accountNumber: string): string {
  const clean = String(accountNumber || '').trim();
  if (!clean) return '******';
  if (clean.length <= 4) return `******${clean}`;
  return `******${clean.slice(-4)}`;
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return String(timestamp || '');
  }
  return date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

export class ReceiptGenerator {
  public static generateHTML(data: ReceiptData): string {
    const currency = (data.currency || 'NGN').trim().toUpperCase();
    const numericAmountUSDC = Number(data.amountUSDC);
    const primaryAmountFormatted =
      currency === 'USDC'
        ? formatMoney(Number.isFinite(numericAmountUSDC) ? numericAmountUSDC : data.amountNGN, 'USDC')
        : formatMoney(data.amountNGN, currency);

    const safeFeeAmount = Number.isFinite(data.feeNGN) ? data.feeNGN : 0;
    const formattedFee = formatMoney(safeFeeAmount, currency);
    const maskedAccount = maskAccountNumber(data.recipientAccountNumber);
    const formattedRate = Number.isFinite(data.exchangeRateNGN)
      ? data.exchangeRateNGN.toLocaleString('en-US')
      : '0';
    const rateLabel =
      currency === 'NGN'
        ? `₦${formattedRate} / USDC`
        : `${currency} ${formattedRate} / USDC`;

    const safeReference = escapeHtml(data.reference);
    const safeStatus = escapeHtml(String(data.status || '').toUpperCase());
    const safeRecipientName = escapeHtml(data.recipientAccountName);
    const safeRecipientBank = escapeHtml(data.recipientBank);
    const safeMaskedAccount = escapeHtml(maskedAccount);
    const safeAmountUSDC = escapeHtml(data.amountUSDC);
    const safePrimaryAmount = escapeHtml(primaryAmountFormatted);
    const safeFee = escapeHtml(formattedFee);
    const safeRate = escapeHtml(rateLabel);
    const safeProvider = escapeHtml(String(data.payoutProvider || '').toUpperCase());
    const safeTimestamp = escapeHtml(formatTimestamp(data.timestamp));
    const safeCurrency = escapeHtml(currency);
    const safeChain = data.chain ? escapeHtml(data.chain.toUpperCase()) : '';
    const safeTxHash = data.txHash ? escapeHtml(data.txHash) : '';

    const subtitle =
      currency === 'USDC' || data.txHash
        ? 'Kudi On-Chain Settlement Receipt'
        : `Kudi Instant ${safeCurrency} Payout`;

    const chainRow = safeChain
      ? `
    <div class="row">
      <span class="label">Network</span>
      <span class="value">${safeChain}</span>
    </div>`
      : '';

    const txHashRow = safeTxHash
      ? `
    <div class="row">
      <span class="label">Transaction Hash</span>
      <span class="value mono">${safeTxHash}</span>
    </div>`
      : '';

    const rateRow =
      currency === 'USDC'
        ? ''
        : `
    <div class="row">
      <span class="label">Exchange Rate</span>
      <span class="value">${safeRate}</span>
    </div>`;

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Kudi Transaction Receipt - ${safeReference}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #090a0f; color: #fff; padding: 40px; }
    .receipt-card { max-width: 480px; margin: 0 auto; background: #161b26; border-radius: 20px; padding: 32px; border: 1px solid rgba(255,255,255,0.1); }
    .logo-badge { width: 48px; height: 48px; border-radius: 14px; background: linear-gradient(135deg, #8b5cf6, #06b6d4); display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold; margin: 0 auto 16px; }
    .title { text-align: center; font-size: 20px; font-weight: bold; margin-bottom: 4px; }
    .subtitle { text-align: center; font-size: 13px; color: #9ca3af; margin-bottom: 24px; }
    .amount-box { text-align: center; background: rgba(139, 92, 246, 0.15); border: 1px solid rgba(139, 92, 246, 0.3); border-radius: 14px; padding: 16px; margin-bottom: 24px; }
    .amount-ngn { font-size: 32px; font-weight: bold; color: #10b981; }
    .amount-usdc { font-size: 14px; color: #a78bfa; margin-top: 4px; }
    .row { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 14px; }
    .label { color: #9ca3af; flex-shrink: 0; }
    .value { font-weight: 500; text-align: right; word-break: break-word; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; }
    .status-tag { display: inline-block; padding: 4px 12px; border-radius: 20px; background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight: bold; font-size: 12px; }
    .footer { text-align: center; margin-top: 24px; font-size: 12px; color: #6b7280; }
  </style>
</head>
<body>
  <div class="receipt-card">
    <div class="logo-badge">K</div>
    <div class="title">Transaction Receipt</div>
    <div class="subtitle">${subtitle}</div>

    <div class="amount-box">
      <div class="amount-ngn">${safePrimaryAmount}</div>
      <div class="amount-usdc">Sent via ${safeAmountUSDC} USDC Float</div>
    </div>

    <div class="row">
      <span class="label">Reference</span>
      <span class="value">${safeReference}</span>
    </div>
    <div class="row">
      <span class="label">Status</span>
      <span class="value"><span class="status-tag">${safeStatus}</span></span>
    </div>
    <div class="row">
      <span class="label">Recipient Account</span>
      <span class="value">${safeRecipientName}</span>
    </div>
    <div class="row">
      <span class="label">Bank &amp; Account Number</span>
      <span class="value">${safeRecipientBank} (${safeMaskedAccount})</span>
    </div>${rateRow}
    <div class="row">
      <span class="label">Service Fee</span>
      <span class="value">${safeFee}</span>
    </div>
    <div class="row">
      <span class="label">Payout Rail</span>
      <span class="value">${safeProvider}</span>
    </div>${chainRow}${txHashRow}
    <div class="row">
      <span class="label">Date &amp; Time</span>
      <span class="value">${safeTimestamp}</span>
    </div>

    <div class="footer">
      Kudi Financial &middot; Official Transaction Receipt
    </div>
  </div>
</body>
</html>
    `;
  }
}
