'use client';

import * as React from 'react';
import { SUPPORTED_CHAINS, type ChainInfo } from '@/components/ecosystem-logos';
import { API_BASE_URL } from '@/lib/site-config';

export interface FiatWithdrawalFeeConfig {
  flatNGN: number;
  percent: number;
  minNGN: number;
  maxNGN: number | null;
}

export interface LivePublicStats {
  activeChains: ChainInfo[];
  activeChainCount: number;
  rateNGN: number;
  spreadPercentage: number;
  fiatWithdrawalFee: FiatWithdrawalFeeConfig;
  activePaymentProvider: string;
  tier1DailyLimitNGN: number;
  tier2DailyLimitNGN: number;
  totalCompletedTransactions: number | null;
  completedPayouts: number | null;
  railReliabilityPct: number;
  medianSettlementSeconds: number;
  supportedBanksCount: number;
  isLive: boolean;
  updatedAt: string | null;
}

export const DEFAULT_FIAT_WITHDRAWAL_FEE: FiatWithdrawalFeeConfig = {
  flatNGN: 20,
  percent: 0,
  minNGN: 0,
  maxNGN: null,
};

export const DEFAULT_TIER_1_DAILY_LIMIT_NGN = 100_000;
export const DEFAULT_TIER_2_DAILY_LIMIT_NGN = 5_000_000;

const DEFAULT_STATS: LivePublicStats = {
  activeChains: SUPPORTED_CHAINS,
  activeChainCount: SUPPORTED_CHAINS.length,
  rateNGN: 1585.5,
  spreadPercentage: 0.9,
  fiatWithdrawalFee: DEFAULT_FIAT_WITHDRAWAL_FEE,
  activePaymentProvider: 'bachs',
  tier1DailyLimitNGN: DEFAULT_TIER_1_DAILY_LIMIT_NGN,
  tier2DailyLimitNGN: DEFAULT_TIER_2_DAILY_LIMIT_NGN,
  totalCompletedTransactions: null,
  completedPayouts: null,
  railReliabilityPct: 99.5,
  medianSettlementSeconds: 10,
  supportedBanksCount: 284,
  isLive: false,
  updatedAt: null,
};

const KNOWN_LOCAL_CHAIN_LOGOS: Record<string, { logo: string; invertInDark?: boolean }> = {
  solana: { logo: '/logos/solana.png' },
  monad: { logo: '/logos/monad.png' },
  stellar: { logo: '/logos/stellar.svg', invertInDark: true },
};

function sanitizeLogoUrl(rawLogo: unknown): string | null {
  if (typeof rawLogo !== 'string') return null;
  const trimmed = rawLogo.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/logos/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    // Ignore invalid URL
  }
  return null;
}

function normalizeChainSlug(rawId: string): string {
  const lower = rawId.trim().toLowerCase();
  if (lower === 'solana-devnet' || lower === 'solana-mainnet' || lower === 'solana-testnet') {
    return 'solana';
  }
  if (lower === 'monad-testnet' || lower === 'monad-mainnet') {
    return 'monad';
  }
  if (lower === 'stellar-testnet' || lower === 'stellar-public' || lower === 'stellar-mainnet') {
    return 'stellar';
  }
  return lower;
}

function humanizeSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function mapApiChainToChainInfo(raw: any): ChainInfo | null {
  if (!raw || typeof raw.id !== 'string') return null;
  const rawSlug = raw.id.trim().toLowerCase();
  if (!rawSlug) return null;

  const id = normalizeChainSlug(rawSlug);
  const typeUpper = String(raw.type || '').toUpperCase();

  let chainType: ChainInfo['chainType'];
  if (typeUpper === 'SOLANA' || id === 'solana' || id.startsWith('solana-')) {
    chainType = 'SOLANA';
  } else if (typeUpper === 'STELLAR' || id === 'stellar' || id.startsWith('stellar-')) {
    chainType = 'STELLAR';
  } else if (typeUpper === 'EVM' || id === 'monad' || id.startsWith('monad-')) {
    chainType = 'EVM';
  } else {
    chainType = 'EVM';
  }

  const enabledTokens: string[] =
    Array.isArray(raw.tokens) && raw.tokens.length > 0
      ? raw.tokens
          .filter((t: any) => t && t.enabled !== false && typeof t.symbol === 'string' && t.symbol.trim())
          .map((t: any) => t.symbol.trim().toUpperCase())
      : [];

  const fallbackSymbol =
    typeof raw.tokenSymbol === 'string' && raw.tokenSymbol.trim()
      ? raw.tokenSymbol.trim().toUpperCase()
      : id === 'monad'
      ? 'AUSD'
      : 'USDC';

  const tokens = Array.from(new Set(enabledTokens.length > 0 ? enabledTokens : [fallbackSymbol]));

  const tokenDisplay =
    tokens.length > 1
      ? tokens.join(' · ')
      : chainType === 'SOLANA'
      ? `${tokens[0]} (SPL)`
      : chainType === 'STELLAR'
      ? `${tokens[0]} (Stellar)`
      : tokens[0];

  const knownLocal = KNOWN_LOCAL_CHAIN_LOGOS[id];
  const logo = knownLocal?.logo ?? sanitizeLogoUrl(raw.logoUrl);

  const defaultName =
    id === 'solana'
      ? 'Solana'
      : id === 'monad'
      ? 'Monad'
      : id === 'stellar'
      ? 'Stellar'
      : humanizeSlug(id);

  return {
    id,
    name: (typeof raw.shortName === 'string' && raw.shortName.trim()) ||
      (typeof raw.name === 'string' && raw.name.trim()) ||
      defaultName,
    token: tokenDisplay,
    tokens,
    logo,
    chainType,
    ...(knownLocal?.invertInDark ? { invertInDark: true } : {}),
  };
}

function dedupeChains(chains: ChainInfo[]): ChainInfo[] {
  const seen = new Set<string>();
  const result: ChainInfo[] = [];
  for (const chain of chains) {
    if (seen.has(chain.id)) continue;
    seen.add(chain.id);
    result.push(chain);
  }
  return result;
}

function parseFiatWithdrawalFee(raw: any): FiatWithdrawalFeeConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const flatNGN = Number(raw.flatNGN);
  const percent = Number(raw.percent ?? 0);
  const minNGN = Number(raw.minNGN ?? 0);
  const maxRaw = raw.maxNGN;
  const maxNGN =
    maxRaw === null || maxRaw === undefined || maxRaw === ''
      ? null
      : Number.isFinite(Number(maxRaw)) && Number(maxRaw) >= 0
      ? Number(maxRaw)
      : null;

  if (!Number.isFinite(flatNGN) || flatNGN < 0) return null;
  return {
    flatNGN,
    percent: Number.isFinite(percent) && percent >= 0 ? percent : 0,
    minNGN: Number.isFinite(minNGN) && minNGN >= 0 ? minNGN : 0,
    maxNGN,
  };
}

/**
 * Mirrors backend `extractFiatFeeFromGrossNGN` in `apps/api/src/services/feeConfigService.ts`
 * so the web Spend Calculator previews the exact settlement fee and net payout honestly.
 */
export function calculateFiatWithdrawalFeeNGN(
  grossAmountNGN: number,
  feeConfig: FiatWithdrawalFeeConfig
): { feeNGN: number; netAmountNGN: number } {
  if (!Number.isFinite(grossAmountNGN) || grossAmountNGN <= 0) {
    return { feeNGN: 0, netAmountNGN: 0 };
  }
  const { flatNGN, percent, minNGN, maxNGN } = feeConfig;
  const pctRate = Math.max(0, percent) / 100;
  const rawNet = (grossAmountNGN - Math.max(0, flatNGN)) / (1 + pctRate);
  let fee = grossAmountNGN - rawNet;
  if (minNGN > 0) fee = Math.max(fee, minNGN);
  if (maxNGN !== null && maxNGN >= 0) fee = Math.min(fee, maxNGN);
  fee = Math.min(Math.max(0, Math.round(fee * 100) / 100), grossAmountNGN);
  const netAmountNGN = Math.max(0, Math.round((grossAmountNGN - fee) * 100) / 100);
  return { feeNGN: fee, netAmountNGN };
}

export function formatPaymentProviderName(providerId: string | null | undefined): string {
  const key = (providerId || '').trim().toLowerCase();
  switch (key) {
    case 'bachs':
      return 'Bachs VA';
    case 'squad':
      return 'Squad GTCO';
    case 'monnify':
      return 'Monnify';
    case 'paystack':
      return 'Paystack';
    default:
      if (!key) return 'NIP Rails';
      return key.charAt(0).toUpperCase() + key.slice(1);
  }
}

export function formatPayoutRailLabel(providerId: string | null | undefined): string {
  const key = (providerId || '').trim().toLowerCase();
  switch (key) {
    case 'bachs':
      return 'Bachs VA → Squad GTCO';
    case 'squad':
      return 'Squad GTCO → Bachs VA';
    case 'monnify':
      return 'Monnify · Instant NIP';
    case 'paystack':
      return 'Paystack · Instant NIP';
    default:
      return `${formatPaymentProviderName(providerId)} · Instant NIP`;
  }
}

export function formatCompactNGN(amountNGN: number): string {
  if (!Number.isFinite(amountNGN) || amountNGN <= 0) return '₦0';
  if (amountNGN >= 1_000_000) {
    const millions = amountNGN / 1_000_000;
    const formatted = Number.isInteger(millions) ? String(millions) : millions.toFixed(1);
    return `₦${formatted}M`;
  }
  if (amountNGN >= 1_000) {
    const thousands = amountNGN / 1_000;
    const formatted = Number.isInteger(thousands) ? String(thousands) : thousands.toFixed(0);
    return `₦${formatted}K`;
  }
  return `₦${amountNGN.toLocaleString('en-NG')}`;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<any | null> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function usePublicStats() {
  const [stats, setStats] = React.useState<LivePublicStats>(DEFAULT_STATS);

  React.useEffect(() => {
    const apiBase = API_BASE_URL;
    if (!apiBase) return;

    let cancelled = false;

    const load = async () => {
      try {
        const [statsJson, configJson] = await Promise.all([
          fetchJsonWithTimeout(`${apiBase}/api/v1/public/stats`),
          fetchJsonWithTimeout(`${apiBase}/api/v1/health/config`),
        ]);

        if (cancelled) return;

        const d = statsJson?.data;
        const cfg = configJson?.data;

        const liveFee =
          parseFiatWithdrawalFee(d?.fees?.fiatWithdrawal) ??
          parseFiatWithdrawalFee(cfg?.fees?.fiatWithdrawal) ??
          DEFAULT_FIAT_WITHDRAWAL_FEE;

        if (d) {
          const mappedChains = Array.isArray(d.activeChains)
            ? dedupeChains(
                d.activeChains
                  .map(mapApiChainToChainInfo)
                  .filter((c: ChainInfo | null): c is ChainInfo => c !== null)
              )
            : [];

          const activeChains = mappedChains.length > 0 ? mappedChains : SUPPORTED_CHAINS;
          const activePaymentProvider =
            typeof d.activePaymentProvider === 'string' && d.activePaymentProvider.trim()
              ? d.activePaymentProvider.trim().toLowerCase()
              : DEFAULT_STATS.activePaymentProvider;

          const tier1Limit =
            typeof d.limits?.tier1DailyNGN === 'number' && d.limits.tier1DailyNGN > 0
              ? d.limits.tier1DailyNGN
              : DEFAULT_TIER_1_DAILY_LIMIT_NGN;

          const tier2Limit =
            typeof d.limits?.tier2DailyNGN === 'number' && d.limits.tier2DailyNGN > 0
              ? d.limits.tier2DailyNGN
              : DEFAULT_TIER_2_DAILY_LIMIT_NGN;

          setStats({
            activeChains,
            activeChainCount:
              typeof d.activeChainCount === 'number' && d.activeChainCount > 0
                ? d.activeChainCount
                : activeChains.length,
            rateNGN:
              typeof d.rate?.currentRateNGN === 'number' && d.rate.currentRateNGN > 0
                ? d.rate.currentRateNGN
                : DEFAULT_STATS.rateNGN,
            spreadPercentage:
              typeof d.rate?.spreadPercentage === 'number'
                ? d.rate.spreadPercentage
                : DEFAULT_STATS.spreadPercentage,
            fiatWithdrawalFee: liveFee,
            activePaymentProvider,
            tier1DailyLimitNGN: tier1Limit,
            tier2DailyLimitNGN: tier2Limit,
            totalCompletedTransactions:
              typeof d.transactions?.totalCompleted === 'number'
                ? d.transactions.totalCompleted
                : null,
            completedPayouts:
              typeof d.transactions?.completedPayouts === 'number'
                ? d.transactions.completedPayouts
                : null,
            railReliabilityPct:
              typeof d.railReliabilityPct === 'number'
                ? d.railReliabilityPct
                : DEFAULT_STATS.railReliabilityPct,
            medianSettlementSeconds:
              typeof d.medianSettlementSeconds === 'number' && d.medianSettlementSeconds > 0
                ? d.medianSettlementSeconds
                : DEFAULT_STATS.medianSettlementSeconds,
            supportedBanksCount:
              typeof d.supportedBanksCount === 'number' && d.supportedBanksCount > 0
                ? d.supportedBanksCount
                : DEFAULT_STATS.supportedBanksCount,
            isLive: true,
            updatedAt: d.updatedAt || null,
          });
          return;
        }

        // Graceful fallback to /api/v1/health/config chains or /api/v1/chains if /public/stats is unreachable
        const configChainsRaw = Array.isArray(cfg?.chains)
          ? cfg.chains.filter((c: any) => c && c.enabled !== false)
          : null;
        const chainsJson = configChainsRaw
          ? null
          : await fetchJsonWithTimeout(`${apiBase}/api/v1/chains`);

        if (cancelled) return;

        const enabledRaw = configChainsRaw ?? chainsJson?.data?.enabledChains;
        if (Array.isArray(enabledRaw) && enabledRaw.length > 0) {
          const mapped = dedupeChains(
            enabledRaw
              .map(mapApiChainToChainInfo)
              .filter((c: ChainInfo | null): c is ChainInfo => c !== null)
          );
          if (mapped.length > 0) {
            setStats((prev) => ({
              ...prev,
              activeChains: mapped,
              activeChainCount: mapped.length,
              fiatWithdrawalFee: liveFee,
              isLive: true,
            }));
            return;
          }
        }

        if (cfg?.fees?.fiatWithdrawal) {
          setStats((prev) => ({
            ...prev,
            fiatWithdrawalFee: liveFee,
          }));
        }
      } catch {
        // Keep clean defaults if API is unreachable
      }
    };

    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return stats;
}
