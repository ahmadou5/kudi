/**
 * Pure, side-effect-free worker domain helpers shared across processors
 * and directly exercised by unit tests.
 */

export interface P2PRateQuote {
  source: string;
  bidRate: number;
  askRate: number;
}

export interface BlendedRateResult {
  source: string;
  bidRate: number;
  askRate: number;
  midRate: number;
  sourceCount: number;
}

export const DEFAULT_MIN_DEPOSIT_USDC = 0.1;
export const DEFAULT_RATE_SPREAD_PCT = 1.0;
export const SWEEP_CLAIM_MIN_AGE_SECONDS = 30;
export const SWEEP_CLAIM_BATCH_LIMIT = 10;

export const SWEEP_ELIGIBLE_CASHOUT_STATUSES = ['PENDING', 'FAILED'] as const;

export const RECONCILIATION_UNBACKED_STATUSES = [
  'PENDING',
  'FAILED',
  'SWEEP_PENDING',
  'SWEEP_PROCESSING',
  'SWEEP_FAILED',
  'FLOAT_EXPOSURE',
  'SWEEP_UNSUPPORTED',
  'BLOCKED'
] as const;

/**
 * Safely parse a JSON metadata field (string or pre-parsed object) into a plain record.
 * Never throws on malformed JSON, null, primitives, or arrays.
 */
export function safeParseMetadata(metadata: unknown): Record<string, any> | null {
  if (!metadata) return null;
  if (typeof metadata === 'object') {
    return Array.isArray(metadata) ? null : (metadata as Record<string, any>);
  }
  if (typeof metadata !== 'string') return null;
  const trimmed = metadata.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, any>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extract `privyWalletId` from a Wallet row, checking the dedicated column first
 * and safely falling back to parsed `Wallet.metadata` JSON.
 */
export function extractPrivyWalletId(
  wallet: { privyWalletId?: string | null; metadata?: unknown } | null | undefined
): string | null {
  if (!wallet) return null;
  if (typeof wallet.privyWalletId === 'string' && wallet.privyWalletId.trim().length > 0) {
    return wallet.privyWalletId.trim();
  }
  const meta = safeParseMetadata(wallet.metadata);
  const metaId = meta?.privyWalletId;
  if (typeof metaId === 'string' && metaId.trim().length > 0) {
    return metaId.trim();
  }
  return null;
}

/**
 * Compute the median of finite positive numbers.
 * Median protects P2P orderbooks from single outlier/spoofed merchant ads.
 */
export function computeMedian(values: number[]): number | null {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (valid.length === 0) return null;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid];
  }
  return (valid[mid - 1] + valid[mid]) / 2;
}

/**
 * Extract valid positive NGN unit prices from a Binance P2P adv/search payload.
 */
export function extractBinanceP2PAdPrices(payload: unknown, minValidRate = 500): number[] {
  const rows = (payload as { data?: Array<{ adv?: { price?: string | number } }> } | null)?.data;
  if (!Array.isArray(rows)) return [];
  const prices: number[] = [];
  for (const row of rows) {
    const price = Number(row?.adv?.price);
    if (Number.isFinite(price) && price >= minValidRate) {
      prices.push(price);
    }
  }
  return prices;
}

/**
 * Extract valid positive NGN unit prices from a Bybit P2P fiat/otc/item/online payload.
 */
export function extractBybitP2PAdPrices(payload: unknown, minValidRate = 500): number[] {
  const items = (payload as { result?: { items?: Array<{ price?: string | number }> } } | null)?.result?.items;
  if (!Array.isArray(items)) return [];
  const prices: number[] = [];
  for (const item of items) {
    const price = Number(item?.price);
    if (Number.isFinite(price) && price >= minValidRate) {
      prices.push(price);
    }
  }
  return prices;
}

/**
 * Compute a true blended average across all responding P2P quotes, preserving
 * real bidRate and askRate (never fabricating an artificial ask offset).
 */
export function blendP2PQuotes(quotes: P2PRateQuote[]): BlendedRateResult | null {
  const valid = quotes.filter(
    (q) =>
      Boolean(q?.source) &&
      Number.isFinite(q.bidRate) &&
      q.bidRate > 0 &&
      Number.isFinite(q.askRate) &&
      q.askRate > 0
  );
  if (valid.length === 0) return null;

  const avgBid = valid.reduce((sum, q) => sum + q.bidRate, 0) / valid.length;
  const avgAsk = valid.reduce((sum, q) => sum + q.askRate, 0) / valid.length;
  const round2 = (n: number) => Math.round(n * 100) / 100;

  const bidRate = round2(avgBid);
  const askRate = round2(avgAsk);
  const midRate = round2((bidRate + askRate) / 2);

  return {
    source: valid.map((q) => q.source).join('+'),
    bidRate,
    askRate,
    midRate,
    sourceCount: valid.length
  };
}

/**
 * Parse admin-configured rate spread percentage from `AppConfig('rate_spread_pct')`.
 * Supports JSON `{ spreadPercentage: 1.5 }` as well as bare numeric strings.
 */
export function parseRateSpreadConfig(
  rawValue: string | null | undefined,
  defaultPct = DEFAULT_RATE_SPREAD_PCT
): number {
  if (!rawValue || typeof rawValue !== 'string') return defaultPct;
  const trimmed = rawValue.trim();
  if (!trimmed) return defaultPct;

  let candidate: unknown = Number(trimmed);
  if (!Number.isFinite(candidate as number)) {
    const parsed = safeParseMetadata(trimmed);
    candidate = parsed?.spreadPercentage ?? parsed?.spreadPct ?? parsed?.value;
  }

  const num = Number(candidate);
  if (!Number.isFinite(num) || num < 0 || num > 15) {
    return defaultPct;
  }
  return num;
}

/**
 * Parse admin-configured pause flag from `AppConfig('rate_engine_paused')`.
 */
export function parseRateEnginePausedConfig(rawValue: string | null | undefined): boolean {
  if (!rawValue || typeof rawValue !== 'string') return false;
  const trimmed = rawValue.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed === 'true' || trimmed === '1') return true;
  if (trimmed === 'false' || trimmed === '0') return false;
  const parsed = safeParseMetadata(rawValue);
  if (!parsed) return false;
  if (typeof parsed.paused === 'boolean') return parsed.paused;
  if (typeof parsed.enabled === 'boolean') return parsed.enabled;
  return false;
}

/**
 * Apply configured spread percentage to a raw market rate, rounded to 2 decimals.
 */
export function applySpreadToRate(rawRate: number, spreadPercentage: number): number {
  if (!Number.isFinite(rawRate) || rawRate <= 0) {
    throw new Error(`Invalid raw rate: ${String(rawRate)}`);
  }
  const safeSpread =
    Number.isFinite(spreadPercentage) && spreadPercentage >= 0 && spreadPercentage <= 15
      ? spreadPercentage
      : DEFAULT_RATE_SPREAD_PCT;
  return Math.round(rawRate * (1 - safeSpread / 100) * 100) / 100;
}

/**
 * Resolve per-chain minimum deposit threshold (defaults to 0.10 USDC per SRS FR-2.4).
 */
export function resolveMinDepositThreshold(
  chainConfig?: { minDeposit?: string | number | null } | null,
  defaultMin = DEFAULT_MIN_DEPOSIT_USDC
): number {
  if (!chainConfig || chainConfig.minDeposit === undefined || chainConfig.minDeposit === null) {
    return defaultMin;
  }
  const parsed = Number(chainConfig.minDeposit);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return defaultMin;
  }
  return parsed;
}

/**
 * Normalize two wallet addresses for equality comparison.
 * EVM (`0x...`) addresses are compared case-insensitively; base58/StrKey addresses are exact.
 */
export function addressesEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const trimA = a.trim();
  const trimB = b.trim();
  if (trimA.startsWith('0x') && trimB.startsWith('0x')) {
    return trimA.toLowerCase() === trimB.toLowerCase();
  }
  return trimA === trimB;
}

/**
 * Format a unique deposit signature that prevents batch/multi-transfer transactions
 * to two Kudi users from dropping the second user on `ProcessedSignature` / `Deposit.signature`.
 *
 * - Stellar: preserves `${txHash}:${operationId}` emitted by `StellarListener`.
 * - EVM: `${txHash}:${logIndex}` when logIndex is present, else `${txHash}:${walletAddress.toLowerCase()}`.
 * - Solana: `${signature}:${walletAddress}`.
 */
export function formatDepositUniqueSignature(params: {
  chainType: 'EVM' | 'SOLANA' | 'STELLAR';
  signature: string;
  userWalletAddress: string;
  logIndex?: number | null;
}): string {
  const sig = params.signature.trim();
  if (params.chainType === 'STELLAR') {
    return sig;
  }
  if (params.chainType === 'EVM') {
    if (typeof params.logIndex === 'number' && Number.isInteger(params.logIndex) && params.logIndex >= 0) {
      return `${sig}:${params.logIndex}`;
    }
    return `${sig}:${params.userWalletAddress.trim().toLowerCase()}`;
  }
  return `${sig}:${params.userWalletAddress.trim()}`;
}

/**
 * Extract the per-wallet set of raw Solana transaction signatures that have already
 * been processed for `walletAddress`, supporting both legacy raw signatures and
 * composite `${sig}:${walletAddress}` signatures without blocking sibling recipients.
 */
export function extractProcessedSolanaSignaturesForWallet(
  storedSignatures: Iterable<string>,
  walletAddress: string
): Set<string> {
  const result = new Set<string>();
  const target = walletAddress.trim();
  for (const entry of storedSignatures) {
    if (!entry) continue;
    const colonIdx = entry.indexOf(':');
    if (colonIdx === -1) {
      // Legacy unscoped signature
      result.add(entry);
    } else {
      const baseSig = entry.slice(0, colonIdx);
      const suffix = entry.slice(colonIdx + 1);
      if (suffix === target) {
        result.add(baseSig);
        result.add(entry);
      }
    }
  }
  return result;
}

/**
 * Check whether a Deposit row matches the automated sweep claim eligibility rules.
 */
export function isDepositEligibleForSweep(
  deposit: {
    creditStatus?: string | null;
    privyWalletId?: string | null;
    cashOutStatus?: string | null;
    updatedAt?: Date | string | null;
  },
  nowMs = Date.now(),
  minAgeSeconds = SWEEP_CLAIM_MIN_AGE_SECONDS
): boolean {
  if (deposit.creditStatus !== 'CREDITED') return false;
  if (!deposit.privyWalletId || !deposit.privyWalletId.trim()) return false;
  const status = deposit.cashOutStatus ?? null;
  if (status !== null && status !== 'PENDING' && status !== 'FAILED') {
    return false;
  }
  if (!deposit.updatedAt) return false;
  const updatedMs =
    deposit.updatedAt instanceof Date
      ? deposit.updatedAt.getTime()
      : new Date(deposit.updatedAt).getTime();
  if (!Number.isFinite(updatedMs)) return false;
  return updatedMs <= nowMs - minAgeSeconds * 1000;
}

/**
 * Determine the safe sweep action & clamped amount given deposit amount,
 * live on-chain balance, wallet address, and target treasury address.
 */
export function computeClampedSweepAmount(params: {
  depositAmountUSDC: number;
  onChainBalance: number;
  walletAddress: string;
  treasuryAddress: string;
  dustThresholdUSDC?: number;
}): {
  action: 'ALREADY_AT_TREASURY' | 'DUST_OR_EMPTY' | 'SWEEP';
  sweepAmount: number;
  shortfallUSDC: number;
} {
  if (addressesEqual(params.walletAddress, params.treasuryAddress)) {
    return { action: 'ALREADY_AT_TREASURY', sweepAmount: 0, shortfallUSDC: 0 };
  }

  const detected = Number(params.depositAmountUSDC);
  const available = Number(params.onChainBalance);
  const dustThreshold = params.dustThresholdUSDC ?? 0.000001;

  if (!Number.isFinite(detected) || detected <= 0 || !Number.isFinite(available) || available <= dustThreshold) {
    return {
      action: 'DUST_OR_EMPTY',
      sweepAmount: 0,
      shortfallUSDC: Number.isFinite(detected) && detected > 0 ? detected : 0
    };
  }

  const clamped = Math.floor(Math.min(detected, available) * 1e6) / 1e6;
  if (clamped <= dustThreshold) {
    return {
      action: 'DUST_OR_EMPTY',
      sweepAmount: 0,
      shortfallUSDC: detected
    };
  }

  return {
    action: 'SWEEP',
    sweepAmount: clamped,
    shortfallUSDC: Math.max(0, Math.round((detected - clamped) * 1e6) / 1e6)
  };
}

/**
 * Canonical atomic PostgreSQL claim query for `ChainDepositProcessor.processSweepRetries`.
 * Uses an inner `SELECT ... FOR UPDATE SKIP LOCKED` subquery (no outer-join FOR UPDATE error).
 */
export const SWEEP_CLAIM_SQL_TEMPLATE = `
UPDATE "Deposit"
SET "cashOutStatus" = 'PENDING',
    "updatedAt" = NOW()
WHERE id IN (
  SELECT id
  FROM "Deposit"
  WHERE "creditStatus" = 'CREDITED'
    AND "privyWalletId" IS NOT NULL
    AND ("cashOutStatus" IS NULL OR "cashOutStatus" IN ('PENDING', 'FAILED'))
    AND "updatedAt" <= NOW() - INTERVAL '30 seconds'
  ORDER BY "createdAt" ASC
  LIMIT 10
  FOR UPDATE SKIP LOCKED
)
RETURNING id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "privyWalletId", "cashOutStatus", "createdAt", "updatedAt"
`.trim();
