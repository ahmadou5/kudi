import { KYCTier } from '@kudi/types';
import { prisma } from '@kudi/database';

const DEFAULT_DAILY_LIMITS_NGN: Record<KYCTier, number> = {
  [KYCTier.UNVERIFIED]: 0,
  [KYCTier.TIER_1]: 100_000,
  [KYCTier.TIER_2]: 5_000_000
};

const DEFAULT_SINGLE_LIMITS_NGN: Record<KYCTier, number> = {
  [KYCTier.UNVERIFIED]: 0,
  [KYCTier.TIER_1]: 100_000,
  [KYCTier.TIER_2]: 2_000_000
};

export interface ComplianceLimitsConfig {
  tier1DailyLimitNGN?: number;
  tier2DailyLimitNGN?: number;
  tier1SingleLimitNGN?: number;
  tier2SingleLimitNGN?: number;
}

let liveDailyLimits: Record<KYCTier, number> = { ...DEFAULT_DAILY_LIMITS_NGN };
let liveSingleLimits: Record<KYCTier, number> = { ...DEFAULT_SINGLE_LIMITS_NGN };
let lastLoadedAt = 0;
const OVERRIDES_TTL_MS = 30_000;

export function setComplianceLimitOverrides(config: ComplianceLimitsConfig): void {
  const tier1Daily =
    typeof config.tier1DailyLimitNGN === 'number' && Number.isFinite(config.tier1DailyLimitNGN) && config.tier1DailyLimitNGN > 0
      ? Math.floor(config.tier1DailyLimitNGN)
      : DEFAULT_DAILY_LIMITS_NGN[KYCTier.TIER_1];

  const tier2Daily =
    typeof config.tier2DailyLimitNGN === 'number' && Number.isFinite(config.tier2DailyLimitNGN) && config.tier2DailyLimitNGN > 0
      ? Math.floor(config.tier2DailyLimitNGN)
      : DEFAULT_DAILY_LIMITS_NGN[KYCTier.TIER_2];

  const rawTier1Single =
    typeof config.tier1SingleLimitNGN === 'number' && Number.isFinite(config.tier1SingleLimitNGN) && config.tier1SingleLimitNGN > 0
      ? Math.floor(config.tier1SingleLimitNGN)
      : Math.min(DEFAULT_SINGLE_LIMITS_NGN[KYCTier.TIER_1], tier1Daily);

  const rawTier2Single =
    typeof config.tier2SingleLimitNGN === 'number' && Number.isFinite(config.tier2SingleLimitNGN) && config.tier2SingleLimitNGN > 0
      ? Math.floor(config.tier2SingleLimitNGN)
      : Math.min(DEFAULT_SINGLE_LIMITS_NGN[KYCTier.TIER_2], tier2Daily);

  liveDailyLimits = {
    [KYCTier.UNVERIFIED]: 0,
    [KYCTier.TIER_1]: tier1Daily,
    [KYCTier.TIER_2]: tier2Daily,
  };
  liveSingleLimits = {
    [KYCTier.UNVERIFIED]: 0,
    [KYCTier.TIER_1]: Math.min(rawTier1Single, tier1Daily),
    [KYCTier.TIER_2]: Math.min(rawTier2Single, tier2Daily),
  };
  lastLoadedAt = Date.now();
}

export function resetComplianceLimitOverrides(): void {
  liveDailyLimits = { ...DEFAULT_DAILY_LIMITS_NGN };
  liveSingleLimits = { ...DEFAULT_SINGLE_LIMITS_NGN };
  lastLoadedAt = 0;
}

export async function loadComplianceLimitOverrides(force = false): Promise<{
  tier1DailyLimitNGN: number;
  tier2DailyLimitNGN: number;
  tier1SingleLimitNGN: number;
  tier2SingleLimitNGN: number;
}> {
  if (!force && lastLoadedAt > 0 && Date.now() - lastLoadedAt < OVERRIDES_TTL_MS) {
    return {
      tier1DailyLimitNGN: liveDailyLimits[KYCTier.TIER_1],
      tier2DailyLimitNGN: liveDailyLimits[KYCTier.TIER_2],
      tier1SingleLimitNGN: liveSingleLimits[KYCTier.TIER_1],
      tier2SingleLimitNGN: liveSingleLimits[KYCTier.TIER_2],
    };
  }

  try {
    const row = await prisma.appConfig.findUnique({ where: { key: 'compliance_limits' } });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as ComplianceLimitsConfig;
      setComplianceLimitOverrides(parsed);
    } else {
      lastLoadedAt = Date.now();
    }
  } catch {
    // Keep current in-memory limits if DB is unavailable
  }

  return {
    tier1DailyLimitNGN: liveDailyLimits[KYCTier.TIER_1],
    tier2DailyLimitNGN: liveDailyLimits[KYCTier.TIER_2],
    tier1SingleLimitNGN: liveSingleLimits[KYCTier.TIER_1],
    tier2SingleLimitNGN: liveSingleLimits[KYCTier.TIER_2],
  };
}

interface DailyLimitCheck {
  amountNGN: number;
  limitNGN: number;
}

export function dailyLimitForTier(tier: KYCTier): number {
  return liveDailyLimits[tier] ?? 0;
}

export function singleLimitForTier(tier: KYCTier): number {
  return liveSingleLimits[tier] ?? 0;
}

export function buildSingleLimitCheck(tier: KYCTier, amountNGN: number): { amountNGN: number; singleLimitNGN: number } {
  const safeAmount = Math.max(0, Math.floor(amountNGN));
  return { amountNGN: safeAmount, singleLimitNGN: singleLimitForTier(tier) };
}

export function exceedsSingleLimit(tier: KYCTier, amountNGN: number): boolean {
  const check = buildSingleLimitCheck(tier, amountNGN);
  return check.singleLimitNGN <= 0 || check.amountNGN > check.singleLimitNGN;
}

export function formatSingleLimitMessage(amountNGN: number, singleLimitNGN: number, tier: KYCTier): string {
  return `Transaction amount ₦${amountNGN.toLocaleString()} NGN exceeds your ${tier} single transaction limit of ₦${singleLimitNGN.toLocaleString()} NGN.`;
}

export function buildDailyLimitCheck(tier: KYCTier, amountUSDC: number, exchangeRateNGN: number): DailyLimitCheck {
  return {
    amountNGN: Math.floor(amountUSDC * exchangeRateNGN),
    limitNGN: dailyLimitForTier(tier)
  };
}

export function formatDailyLimitMessage(amountNGN: number, spentTodayNGN: number, limitNGN: number, tier: KYCTier): string {
  return `Transaction amount ₦${amountNGN.toLocaleString()} NGN plus today's spend ₦${spentTodayNGN.toLocaleString()} NGN exceeds your ${tier} daily limit of ₦${limitNGN.toLocaleString()} NGN.`;
}

export function parseDailyLimitError(message: string): { spentTodayNGN: number; limitNGN: number; amountNGN: number } | null {
  if (!message.startsWith('DAILY_LIMIT_EXCEEDED:')) return null;
  const [, spentTodayNGN, limitNGN, amountNGN] = message.split(':');
  return {
    spentTodayNGN: Number(spentTodayNGN || 0),
    limitNGN: Number(limitNGN || 0),
    amountNGN: Number(amountNGN || 0)
  };
}
