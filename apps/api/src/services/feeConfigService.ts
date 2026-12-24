import { apiConfig } from '@kudi/config';
import { prisma } from '../lib/prisma';
import type { Server as SocketIOServer } from 'socket.io';

export const FEE_CONFIG_KEY = 'fee_config';

export interface FiatWithdrawalFeeConfig {
  /** Flat fee in NGN (e.g. 20 = ₦20). */
  flatNGN: number;
  /** Percentage fee (0–25, e.g. 0.5 = 0.5%). */
  percent: number;
  /** Minimum fee in NGN (0 = no minimum). */
  minNGN: number;
  /** Maximum fee cap in NGN (null = uncapped). */
  maxNGN: number | null;
}

export interface ChainCryptoFeeOverride {
  flatUSDC?: number;
  percent?: number;
}

export interface CryptoWithdrawalFeeConfig {
  /** Default flat fee in USDC (e.g. 0.01 = $0.01). */
  flatUSDC: number;
  /** Default percentage fee (0–25, e.g. 0.1 = 0.1%). */
  percent: number;
  /** Minimum fee in USDC (0 = no minimum). */
  minUSDC: number;
  /** Maximum fee cap in USDC (null = uncapped). */
  maxUSDC: number | null;
  /** Optional per-chain overrides keyed by chain slug (e.g. solana, monad, stellar). */
  chainOverrides?: Record<string, ChainCryptoFeeOverride>;
}

export interface FeeConfig {
  fiatWithdrawal: FiatWithdrawalFeeConfig;
  cryptoWithdrawal: CryptoWithdrawalFeeConfig;
  updatedAt?: string;
}

export function getDefaultFeeConfig(): FeeConfig {
  const rawFee = Number(process.env.USDC_FEE);
  return {
    fiatWithdrawal: {
      flatNGN: 20,
      percent: 0,
      minNGN: 0,
      maxNGN: null
    },
    cryptoWithdrawal: {
      flatUSDC: Number.isFinite(rawFee) && rawFee > 0 ? rawFee : 0.01,
      percent: 0,
      minUSDC: 0,
      maxUSDC: null,
      chainOverrides: {}
    }
  };
}

function clampNonNegative(value: unknown, fallback: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(n, max);
}

function normalizeFeeConfig(raw: unknown): FeeConfig {
  const defaults = getDefaultFeeConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, any>;
  const fiatRaw = obj.fiatWithdrawal || {};
  const cryptoRaw = obj.cryptoWithdrawal || {};

  const fiatMaxRaw = fiatRaw.maxNGN;
  const fiatMax =
    fiatMaxRaw === null || fiatMaxRaw === undefined || fiatMaxRaw === ''
      ? null
      : clampNonNegative(fiatMaxRaw, 0, 1_000_000);

  const cryptoMaxRaw = cryptoRaw.maxUSDC;
  const cryptoMax =
    cryptoMaxRaw === null || cryptoMaxRaw === undefined || cryptoMaxRaw === ''
      ? null
      : clampNonNegative(cryptoMaxRaw, 0, 10_000);

  const overrides: Record<string, ChainCryptoFeeOverride> = {};
  if (cryptoRaw.chainOverrides && typeof cryptoRaw.chainOverrides === 'object') {
    for (const [key, val] of Object.entries(cryptoRaw.chainOverrides)) {
      if (!val || typeof val !== 'object') continue;
      const slug = key.trim().toLowerCase();
      if (!slug) continue;
      const v = val as Record<string, unknown>;
      const entry: ChainCryptoFeeOverride = {};
      if (v.flatUSDC !== undefined && v.flatUSDC !== null && v.flatUSDC !== '') {
        entry.flatUSDC = clampNonNegative(v.flatUSDC, defaults.cryptoWithdrawal.flatUSDC, 1000);
      }
      if (v.percent !== undefined && v.percent !== null && v.percent !== '') {
        entry.percent = clampNonNegative(v.percent, 0, 25);
      }
      if (entry.flatUSDC !== undefined || entry.percent !== undefined) {
        overrides[slug] = entry;
      }
    }
  }

  return {
    fiatWithdrawal: {
      flatNGN: clampNonNegative(fiatRaw.flatNGN, defaults.fiatWithdrawal.flatNGN, 100_000),
      percent: clampNonNegative(fiatRaw.percent, defaults.fiatWithdrawal.percent, 25),
      minNGN: clampNonNegative(fiatRaw.minNGN, defaults.fiatWithdrawal.minNGN, 100_000),
      maxNGN: fiatMax
    },
    cryptoWithdrawal: {
      flatUSDC: clampNonNegative(cryptoRaw.flatUSDC, defaults.cryptoWithdrawal.flatUSDC, 1000),
      percent: clampNonNegative(cryptoRaw.percent, defaults.cryptoWithdrawal.percent, 25),
      minUSDC: clampNonNegative(cryptoRaw.minUSDC, defaults.cryptoWithdrawal.minUSDC, 1000),
      maxUSDC: cryptoMax,
      chainOverrides: overrides
    },
    ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {})
  };
}

/**
 * Given the recipient's desired NGN payout (`netAmountNGN`), compute the fee in NGN.
 */
export function calculateFiatFeeNGN(netAmountNGN: number, config: FeeConfig): number {
  if (!Number.isFinite(netAmountNGN) || netAmountNGN <= 0) return 0;
  const { flatNGN, percent, minNGN, maxNGN } = config.fiatWithdrawal;
  let fee = flatNGN + netAmountNGN * (percent / 100);
  if (minNGN > 0) fee = Math.max(fee, minNGN);
  if (maxNGN !== null && maxNGN >= 0) fee = Math.min(fee, maxNGN);
  return Math.round(fee * 100) / 100;
}

/**
 * Given a gross NGN total (which already includes the fee added by the client),
 * invert `gross = net + fee` cleanly so `netAmountNGN` matches the recipient's target.
 */
export function extractFiatFeeFromGrossNGN(
  grossAmountNGN: number,
  config: FeeConfig
): { feeNGN: number; netAmountNGN: number } {
  if (!Number.isFinite(grossAmountNGN) || grossAmountNGN <= 0) {
    return { feeNGN: 0, netAmountNGN: 0 };
  }
  const { flatNGN, percent, minNGN, maxNGN } = config.fiatWithdrawal;
  const pctRate = percent / 100;
  const rawNet = (grossAmountNGN - flatNGN) / (1 + pctRate);
  let fee = grossAmountNGN - rawNet;
  if (minNGN > 0) fee = Math.max(fee, minNGN);
  if (maxNGN !== null && maxNGN >= 0) fee = Math.min(fee, maxNGN);
  fee = Math.min(Math.max(0, Math.round(fee)), Math.max(0, grossAmountNGN));
  return {
    feeNGN: fee,
    netAmountNGN: Math.max(0, Math.round(grossAmountNGN - fee))
  };
}

/**
 * Compute the crypto withdrawal fee in USDC for a given send amount and chain slug.
 */
export function calculateCryptoFeeUSDC(
  amountUSDC: number,
  chain: string,
  config: FeeConfig
): number {
  if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) return 0;
  const { flatUSDC, percent, minUSDC, maxUSDC, chainOverrides } = config.cryptoWithdrawal;
  const slug = (chain || '').trim().toLowerCase();
  const normalizedSlug = slug === 'monad-testnet' ? 'monad' : slug.startsWith('stellar') ? 'stellar' : slug;
  const override = chainOverrides?.[normalizedSlug] || chainOverrides?.[slug];

  const effectiveFlat = override?.flatUSDC ?? flatUSDC;
  const effectivePct = override?.percent ?? percent;

  let fee = effectiveFlat + amountUSDC * (effectivePct / 100);
  if (minUSDC > 0) fee = Math.max(fee, minUSDC);
  if (maxUSDC !== null && maxUSDC >= 0) fee = Math.min(fee, maxUSDC);
  return Math.round(fee * 1e4) / 1e4;
}

let cachedFeeConfig: FeeConfig | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 15_000;
let socketServer: SocketIOServer | undefined;

export function setFeeConfigSocketServer(io: SocketIOServer): void {
  socketServer = io;
}

export async function getFeeConfig(forceRefresh = false): Promise<FeeConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedFeeConfig && now - cachedAt < CACHE_TTL_MS) {
    return cachedFeeConfig;
  }

  try {
    const row = await prisma.appConfig.findUnique({ where: { key: FEE_CONFIG_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      cachedFeeConfig = normalizeFeeConfig({
        ...parsed,
        updatedAt: parsed?.updatedAt || row.updatedAt?.toISOString?.()
      });
      cachedAt = now;
      return cachedFeeConfig;
    }
  } catch (err) {
    console.warn('[FeeConfigService] Failed to read fee_config from DB, using defaults:', err instanceof Error ? err.message : err);
  }

  cachedFeeConfig = getDefaultFeeConfig();
  cachedAt = now;
  return cachedFeeConfig;
}

export async function updateFeeConfig(input: Partial<FeeConfig>): Promise<FeeConfig> {
  const current = await getFeeConfig(true);
  const merged = normalizeFeeConfig({
    fiatWithdrawal: { ...current.fiatWithdrawal, ...(input.fiatWithdrawal || {}) },
    cryptoWithdrawal: {
      ...current.cryptoWithdrawal,
      ...(input.cryptoWithdrawal || {}),
      chainOverrides:
        input.cryptoWithdrawal?.chainOverrides !== undefined
          ? input.cryptoWithdrawal.chainOverrides
          : current.cryptoWithdrawal.chainOverrides
    },
    updatedAt: new Date().toISOString()
  });

  await prisma.appConfig.upsert({
    where: { key: FEE_CONFIG_KEY },
    update: { value: JSON.stringify(merged) },
    create: { key: FEE_CONFIG_KEY, value: JSON.stringify(merged) }
  });

  cachedFeeConfig = merged;
  cachedAt = Date.now();

  if (socketServer) {
    socketServer.emit('system:fees', merged);
  }

  return merged;
}

