import { FastifyReply, FastifyRequest } from 'fastify';
import { CustodyManager, computeUnbackedExposure, UNBACKED_CASHOUT_STATUSES } from '@kudi/chains';
import { PaymentProviderRegistry } from '@kudi/payment-providers';
import { KYCTier } from '@kudi/types';
import { apiConfig } from '@kudi/config';
import { prisma } from '../../lib/prisma';
import { MaintenanceService } from '../../services/maintenanceService';
import { ChainRegistryService } from '../../services/chainRegistryService';
import { RateService } from '../../services/rateService';
import { getFeeConfig, type FeeConfig } from '../../services/feeConfigService';
import { dailyLimitForTier, loadComplianceLimitOverrides } from '../../utils/dailyLimits';

interface PublicStatsPayload {
  activeChains: Array<{
    id: string;
    name: string;
    shortName: string;
    type: string;
    tokenSymbol: string;
    tokens: Array<{ symbol: string; name?: string; enabled: boolean }>;
    speed?: string;
  }>;
  activeChainCount: number;
  rate: {
    currentRateNGN: number;
    spreadPercentage: number;
    lastUpdated: string;
    isStale: boolean;
    paused?: boolean;
  };
  transactions: {
    totalCompleted: number;
    completedPayouts: number;
    confirmedDeposits: number;
    completedWithdrawals: number;
  };
  railReliabilityPct: number;
  medianSettlementSeconds: number;
  supportedBanksCount: number;
  activePaymentProvider: string;
  fiatFeeNGN: number;
  fees: FeeConfig;
  tier1DailyLimitNGN: number;
  tier2DailyLimitNGN: number;
  updatedAt: string;
}

export class HealthController {
  private publicStatsCache: { data: PublicStatsPayload; expiresAt: number } | null = null;
  private cachedBanksCount: { count: number; expiresAt: number } | null = null;

  constructor(
    private custodyManager: CustodyManager,
    private paymentRegistry: PaymentProviderRegistry,
    private maintenanceService?: MaintenanceService,
    private chainRegistryService?: ChainRegistryService,
    private rateService?: RateService
  ) {}

  public getHealth = async (_request: FastifyRequest, reply: FastifyReply) => {
    return reply.send({
      status: 'ok',
      service: 'kudi-api',
      custodyTrack: this.custodyManager.getActiveTrack(),
      activePaymentProvider: this.paymentRegistry.getActiveProviderId(),
      sentryEnabled: Boolean(apiConfig.SENTRY_DSN),
      timestamp: new Date().toISOString(),
    });
  };

  public getHealthConfig = async (_request: FastifyRequest, reply: FastifyReply) => {
    let maintenance = {
      enabled: false,
      message: '',
      estimatedMinutes: null as number | null,
      updatedAt: null as string | null
    };

    if (this.maintenanceService) {
      maintenance = await this.maintenanceService.getMaintenanceConfig();
    } else {
      try {
        const config = await prisma.appConfig.findUnique({
          where: { key: 'maintenance' }
        });
        if (config?.value) {
          try {
            const parsed = JSON.parse(config.value);
            maintenance = {
              enabled: Boolean(parsed.enabled),
              message: parsed.message || '',
              estimatedMinutes: parsed.estimatedMinutes ?? null,
              updatedAt: parsed.updatedAt || config.updatedAt?.toISOString?.() || null
            };
          } catch {
            // ignore parse error
          }
        }
      } catch {
        // Safe fallback if database is not reachable
      }
    }

    const chains = this.chainRegistryService
      ? await this.chainRegistryService.getPublicChains()
      : [];
    const fees = await getFeeConfig();

    return reply.send({
      success: true,
      message: 'App config fetched',
      data: { maintenance, chains, fees }
    });
  };

  public getPublicChains = async (_request: FastifyRequest, reply: FastifyReply) => {
    const publicChains = this.chainRegistryService
      ? await this.chainRegistryService.getPublicChains()
      : [];
    const enabledChains = publicChains.filter((c) => c.enabled);

    return reply.send({
      success: true,
      message: 'Chains fetched',
      data: {
        chains: publicChains,
        enabledChains
      }
    });
  };

  public getPublicStats = async (_request: FastifyRequest, reply: FastifyReply) => {
    const now = Date.now();
    if (this.publicStatsCache && this.publicStatsCache.expiresAt > now) {
      return reply
        .header('Cache-Control', 'public, max-age=30, s-maxage=60')
        .send({ success: true, data: this.publicStatsCache.data });
    }

    try {
      const [publicChains, rateState, txMetrics, banksCount, fees] = await Promise.all([
        this.chainRegistryService
          ? this.chainRegistryService.getPublicChains().catch(() => [])
          : Promise.resolve([]),
        (async () => {
          if (this.rateService) {
            await this.rateService.ensureFreshRate().catch(() => null);
            return this.rateService.getRateState();
          }
          return {
            currentRateNGN: 1585.5,
            rawP2PRateNGN: 1600,
            spreadPercentage: 0.9,
            lastUpdated: new Date().toISOString(),
            isStale: true,
            isManualOverride: false,
            paused: false,
          };
        })(),
        (async () => {
          try {
            const [payoutStats, depositCount, withdrawalCount, medianRows] = await Promise.all([
              prisma.$queryRaw<Array<{ completed: number; failed: number }>>`
                SELECT
                  COUNT(*) FILTER (WHERE UPPER(status) IN ('COMPLETED', 'SUCCESS'))::int AS completed,
                  COUNT(*) FILTER (WHERE UPPER(status) IN ('FAILED', 'REVERSED'))::int AS failed
                FROM "SpendTransaction"
              `,
              prisma.deposit.count().catch(() => 0),
              prisma.withdrawal
                .count({ where: { status: { in: ['COMPLETED', 'CONFIRMED'] } } })
                .catch(() => 0),
              prisma.$queryRaw<Array<{ median_sec: number | null }>>`
                SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (
                  ORDER BY EXTRACT(EPOCH FROM ("updatedAt" - "createdAt"))
                ) AS median_sec
                FROM "SpendTransaction"
                WHERE UPPER(status) IN ('COMPLETED', 'SUCCESS')
                  AND "updatedAt" >= "createdAt"
              `,
            ]);

            const completedPayouts = Number(payoutStats[0]?.completed ?? 0);
            const failedPayouts = Number(payoutStats[0]?.failed ?? 0);
            const terminalTotal = completedPayouts + failedPayouts;
            const railReliabilityPct =
              terminalTotal > 0
                ? Math.round((completedPayouts / terminalTotal) * 1000) / 10
                : 99.5;
            const rawMedian = medianRows[0]?.median_sec;
            const medianSettlementSeconds =
              rawMedian !== null && rawMedian !== undefined && Number.isFinite(Number(rawMedian)) && Number(rawMedian) > 0
                ? Math.max(1, Math.round(Number(rawMedian)))
                : 10;

            return {
              completedPayouts,
              confirmedDeposits: depositCount,
              completedWithdrawals: withdrawalCount,
              totalCompleted: completedPayouts + depositCount + withdrawalCount,
              railReliabilityPct,
              medianSettlementSeconds,
            };
          } catch {
            return {
              completedPayouts: 0,
              confirmedDeposits: 0,
              completedWithdrawals: 0,
              totalCompleted: 0,
              railReliabilityPct: 99.5,
              medianSettlementSeconds: 10,
            };
          }
        })(),
        (async () => {
          if (this.cachedBanksCount && this.cachedBanksCount.expiresAt > now) {
            return this.cachedBanksCount.count;
          }
          try {
            const provider = this.paymentRegistry.getActiveProvider();
            const list = await provider.listSupportedBanks();
            if (Array.isArray(list) && list.length > 0) {
              this.cachedBanksCount = { count: list.length, expiresAt: now + 5 * 60_000 };
              return list.length;
            }
          } catch {
            // Fall back to known NIP bank directory count
          }
          return 284;
        })(),
        getFeeConfig(),
      ]);

      await loadComplianceLimitOverrides();

      const enabledChains = publicChains
        .filter((c) => c.enabled)
        .map((c) => ({
          id: c.id,
          name: c.name,
          shortName: c.shortName,
          type: c.type,
          tokenSymbol: c.tokenSymbol,
          tokens: (c.tokens || [])
            .filter((t) => t.enabled)
            .map((t) => ({ symbol: t.symbol, name: t.name, enabled: t.enabled })),
          speed: c.speed,
        }));

      const payload: PublicStatsPayload = {
        activeChains: enabledChains,
        activeChainCount: enabledChains.length || 3,
        rate: {
          currentRateNGN: rateState.currentRateNGN,
          spreadPercentage: rateState.spreadPercentage,
          lastUpdated: rateState.lastUpdated,
          isStale: rateState.isStale,
          paused: Boolean((rateState as any).paused),
        },
        transactions: {
          totalCompleted: txMetrics.totalCompleted,
          completedPayouts: txMetrics.completedPayouts,
          confirmedDeposits: txMetrics.confirmedDeposits,
          completedWithdrawals: txMetrics.completedWithdrawals,
        },
        railReliabilityPct: txMetrics.railReliabilityPct,
        medianSettlementSeconds: txMetrics.medianSettlementSeconds,
        supportedBanksCount: banksCount,
        activePaymentProvider: this.paymentRegistry.getActiveProviderId().toUpperCase(),
        fiatFeeNGN: fees.fiatWithdrawal.flatNGN,
        fees,
        tier1DailyLimitNGN: dailyLimitForTier(KYCTier.TIER_1),
        tier2DailyLimitNGN: dailyLimitForTier(KYCTier.TIER_2),
        updatedAt: new Date().toISOString(),
      };

      this.publicStatsCache = { data: payload, expiresAt: now + 60_000 };
      return reply
        .header('Cache-Control', 'public, max-age=30, s-maxage=60')
        .send({ success: true, data: payload });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: 'Failed to fetch public stats',
        message: err?.message || String(err),
      });
    }
  };

  public getSweepHealth = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const rows: Array<{ cashOutStatus: string; amountUSDC: number | string | null }> = await prisma.$queryRaw`
        SELECT "cashOutStatus", "amountUSDC"
        FROM "Deposit"
        WHERE "cashOutStatus" = ANY(${UNBACKED_CASHOUT_STATUSES})
      `;

      const { totalUSDC, byStatus } = computeUnbackedExposure(rows);

      const statusCounts: Array<{ cashOutStatus: string | null; count: number }> = await prisma.$queryRaw`
        SELECT "cashOutStatus", COUNT(*)::int AS count
        FROM "Deposit"
        GROUP BY "cashOutStatus"
      `;

      const counts: Record<string, number> = {};
      for (const r of statusCounts) {
        const key = String(r.cashOutStatus || 'NULL').toUpperCase();
        counts[key] = Number(r.count || 0);
      }

      // Read unbackedExposureUSDC column directly (NOT metadata->> on TEXT column)
      const latestSnapshot: Array<{ unbackedExposureUSDC: number; createdAt: Date }> = await prisma.$queryRaw`
        SELECT "unbackedExposureUSDC", "createdAt"
        FROM "ReconciliationSnapshot"
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;

      const latestUnbacked = latestSnapshot[0] ? Number(latestSnapshot[0].unbackedExposureUSDC) : null;

      return reply.send({
        success: true,
        data: {
          sweepQueue: {
            pending: counts['PENDING'] ?? 0,
            processing: counts['PROCESSING'] ?? 0,
            failed: counts['FAILED'] ?? 0,
            blocked: counts['BLOCKED'] ?? 0,
            swept: counts['CONFIRMED'] ?? 0,
            floatExposure: counts['FLOAT_MODEL'] ?? 0,
            unsupported: counts['SWEEP_UNSUPPORTED'] ?? 0,
          },
          unbackedExposureUSDC: totalUSDC,
          unbackedByStatus: byStatus,
          latestSnapshotUnbackedUSDC: latestUnbacked,
          alertThresholdUSDC: apiConfig.RECONCILIATION_ALERT_THRESHOLD_USDC ?? 10000,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: 'Failed to fetch sweep health',
        message: err?.message || String(err)
      });
    }
  };
}
