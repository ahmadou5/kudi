import { randomUUID } from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  CustodyManager,
  computeUnbackedExposure,
  getDripTuning,
  resolveGasPaymentMode,
  SelfCustodyProvider,
  StellarProvider,
  UNBACKED_CASHOUT_STATUSES
} from '@kudi/chains';
import { PaymentProviderRegistry, GlobalFiatProviderRegistry } from '@kudi/payment-providers';
import { ReceiptGenerator, escapeHtml } from '@kudi/receipts';
import { GlobalFiatCurrency, GlobalFiatProviderId, PaymentProviderId } from '@kudi/types';
import { apiConfig } from '@kudi/config';
import { RateService } from '../../services/rateService';
import { errorResponse, successResponse } from '../../utils/response';
import { escapeCsvCell } from '../../utils/csv';
import { prisma } from '@kudi/database';
import { getAuthenticatedUser } from '../../utils/authGuards';
import { MaintenanceService } from '../../services/maintenanceService';
import { LedgerService } from '../../services/ledgerService';
import {
  AddEvmChainInput,
  ChainMode,
  ChainRegistryError,
  ChainRegistryService,
  ToggleChainPatch,
  UpdateChainInput,
  validateRpcUrl
} from '../../services/chainRegistryService';
import {
  getIdentityProviderStatus,
  IDENTITY_PROVIDER_CONFIG_KEY,
  provisionVirtualAccountForExistingKyc
} from '../../lib/identityVerification';
import { sendBulkPushNotifications, sendPushNotification } from '../../lib/notifications';
import { sendTransactionalEmail } from '../../services/emailService';
import {
  getFeeConfig as loadFeeConfigFromDb,
  updateFeeConfig as saveFeeConfigToDb,
  type FeeConfig
} from '../../services/feeConfigService';
import {
  loadComplianceLimitOverrides,
  setComplianceLimitOverrides
} from '../../utils/dailyLimits';
import { resolveNigerianBankName } from '../payout/payout.controller';

const ADMIN_BROADCASTS_CONFIG_KEY = 'admin_broadcasts';
const VALID_BROADCAST_AUDIENCES = ['ALL', 'TIER_2', 'ACTIVE_DEPOSITORS'] as const;
const VALID_BROADCAST_CHANNELS = ['PUSH', 'EMAIL', 'IN_APP'] as const;
const NGN_PROVIDERS = ['monnify', 'squad', 'bachs'] as const;
type BroadcastAudience = (typeof VALID_BROADCAST_AUDIENCES)[number];
type BroadcastChannel = (typeof VALID_BROADCAST_CHANNELS)[number];

const RAIL_META: Record<string, { name: string; supportedRails: string[] }> = {
  monnify: { name: 'Monnify (Moniepoint)', supportedRails: ['NIP Interbank', 'Reserved Virtual Accounts', 'Bank Transfer'] },
  squad: { name: 'Squad GTCO Payout', supportedRails: ['GTCO Priority Rail', 'NIP Interbank', 'Dedicated Virtual Accounts'] },
  bachs: { name: 'Bachs Virtual Accounts', supportedRails: ['Virtual Accounts', 'Bank Transfer', 'Local Payout Rails'] },
};

export class AdminController {
  constructor(
    private custodyManager: CustodyManager,
    private paymentRegistry: PaymentProviderRegistry,
    private rateService: RateService,
    private maintenanceService?: MaintenanceService,
    private ledgerService?: LedgerService,
    private chainRegistryService?: ChainRegistryService,
    private globalFiatRegistry?: GlobalFiatProviderRegistry
  ) {}

  private async recordAdminAudit(
    request: FastifyRequest,
    params: { action: string; targetType: string; targetId: string; details?: Record<string, unknown> }
  ): Promise<string | null> {
    const actor = getAuthenticatedUser(request);
    try {
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "AdminAuditLog" (id, "actorId", "actorEmail", action, "targetType", "targetId", details, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${actor?.userId ?? null},
          ${actor?.email ?? (request.headers['x-admin-key'] ? 'admin-key' : null)},
          ${params.action},
          ${params.targetType},
          ${params.targetId},
          ${params.details ? JSON.stringify(params.details) : null},
          NOW()
        )
        RETURNING id
      `;
      return rows?.[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  private async upsertOperatorAlert(params: {
    type: string;
    severity: string;
    title: string;
    body: string;
    reference?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const reference = params.reference || params.type;
    await prisma.$executeRaw`
      INSERT INTO "OperatorAlert" (id, type, severity, status, title, body, reference, metadata, "createdAt", "updatedAt")
      VALUES (
        gen_random_uuid(),
        ${params.type},
        ${params.severity},
        'OPEN',
        ${params.title},
        ${params.body},
        ${reference},
        ${params.metadata ? JSON.stringify(params.metadata) : null},
        NOW(),
        NOW()
      )
      ON CONFLICT DO NOTHING
    `;
  }

  private async generateSweepAlerts(): Promise<void> {
    const exhaustedRows: any[] = await prisma.$queryRaw`
      SELECT signature, "amountUSDC", chain, "cashOutStatus", "createdAt"
      FROM "Deposit"
      WHERE "cashOutStatus" IN ('FAILED', 'BLOCKED')
      ORDER BY "updatedAt" DESC
      LIMIT 50
    `;

    for (const row of exhaustedRows) {
      await this.upsertOperatorAlert({
        type: 'SWEEP_EXHAUSTED',
        severity: 'HIGH',
        title: 'Deposit sweep retry exhausted',
        body: `${row.chain} deposit ${row.signature} is ${row.cashOutStatus}`,
        reference: row.signature,
        metadata: {
          amountUSDC: Number(row.amountUSDC || 0),
          chain: row.chain,
          sweepStatus: row.cashOutStatus
        }
      });
    }

    const driftRows: any[] = await prisma.$queryRaw`
      SELECT "totalLiabilityUSDC", "pendingCashOutUSDC", "failedCashOutUSDC", "unbackedExposureUSDC", "createdAt"
      FROM "ReconciliationSnapshot"
      ORDER BY "createdAt" DESC
      LIMIT 1
    `;
    const latest = driftRows[0];
    if (latest) {
      const exposed = Number(latest.unbackedExposureUSDC || 0);
      if (exposed > 0) {
        await this.upsertOperatorAlert({
          type: 'TREASURY_EXPOSURE',
          severity: exposed > 1000 ? 'HIGH' : 'MEDIUM',
          title: 'Treasury exposure detected',
          body: `${exposed.toFixed(2)} USDC is not yet confirmed as swept/backed by treasury`,
          reference: 'latest-reconciliation',
          metadata: {
            exposedUSDC: exposed,
            totalLiabilityUSDC: Number(latest.totalLiabilityUSDC || 0),
            snapshotAt: latest.createdAt
          }
        });
      }
    }
  }

  private async buildDbDerivedPayoutRails() {
    const statuses = this.paymentRegistry.getProviderStatus();

    type RailAggRow = {
      provider: string;
      totalCount: number;
      successCount: number;
      failedCount: number;
      volumeNGN: number;
      avgLatencyMs: number | null;
    };

    const dbRows: RailAggRow[] = await prisma.$queryRaw<RailAggRow[]>`
      SELECT
        LOWER("payoutProvider") AS provider,
        COUNT(*)::int AS "totalCount",
        COUNT(*) FILTER (WHERE UPPER(status) IN ('SUCCESS', 'COMPLETED'))::int AS "successCount",
        COUNT(*) FILTER (WHERE UPPER(status) IN ('FAILED', 'REVERSED'))::int AS "failedCount",
        COALESCE(SUM(CASE WHEN UPPER(status) NOT IN ('FAILED', 'REVERSED') THEN "amountNGN" ELSE 0 END), 0)::float AS "volumeNGN",
        AVG(CASE WHEN UPPER(status) IN ('SUCCESS', 'COMPLETED') AND "updatedAt" >= "createdAt"
          THEN EXTRACT(EPOCH FROM ("updatedAt" - "createdAt")) * 1000
          ELSE NULL END)::float AS "avgLatencyMs"
      FROM "SpendTransaction"
      WHERE COALESCE(currency, 'NGN') = 'NGN'
      GROUP BY LOWER("payoutProvider")
    `.catch(() => [] as RailAggRow[]);

    const byProvider = new Map(dbRows.map((r) => [String(r.provider || '').toLowerCase(), r]));

    return statuses.map((s) => {
      const key = String(s.id).toLowerCase();
      const stats = byProvider.get(key);
      const totalCount = Number(stats?.totalCount || 0);
      const successCount = Number(stats?.successCount || 0);
      const failedCount = Number(stats?.failedCount || 0);
      const terminal = successCount + failedCount;
      const successRate = terminal > 0 ? Math.round((successCount / terminal) * 1000) / 10 : null;
      const meta = RAIL_META[key] || { name: s.name, supportedRails: ['Bank Transfer'] };

      return {
        id: s.id.toUpperCase(),
        providerId: s.id,
        name: meta.name,
        active: s.active,
        configured: s.configured,
        failoverPriority: s.failoverPriority,
        volumeNGN: Math.round(Number(stats?.volumeNGN || 0)),
        transactionCount: totalCount,
        successCount,
        failedCount,
        latencyMs: stats?.avgLatencyMs ? Math.round(Number(stats.avgLatencyMs)) : null,
        successRate,
        supportedRails: meta.supportedRails,
      };
    });
  }

  public getCurrentRates = async (_request: FastifyRequest, _reply: FastifyReply) => {
    await this.rateService.ensureFreshRate().catch(() => null);
    return successResponse(this.rateService.getRateState());
  };

  public getFxRate = async (request: FastifyRequest, reply: FastifyReply) => {
    const { from = 'USD', to = 'USD' } = request.query as { from?: string; to?: string };
    if (!from || !to) {
      return reply.status(400).send(errorResponse('INVALID_PARAMS', '`from` and `to` query params are required', 400));
    }
    try {
      const result = await this.rateService.getFxRate(from, to);
      return successResponse(result);
    } catch (err: any) {
      return reply.status(502).send(errorResponse('FX_UNAVAILABLE', err?.message || 'FX rate unavailable', 502));
    }
  };

  public overrideRate = async (request: FastifyRequest, reply: FastifyReply) => {
    const { newRateNGN } = (request.body || {}) as { newRateNGN?: number };
    if (!newRateNGN || !Number.isFinite(newRateNGN) || newRateNGN <= 0) {
      return reply.status(400).send(errorResponse('INVALID_RATE', 'Rate must be a positive number', 400));
    }
    const oldState = this.rateService.getRateState();
    const state = this.rateService.setRateOverride(newRateNGN);
    await this.recordAdminAudit(request, {
      action: 'RATE_OVERRIDE',
      targetType: 'RATE_ENGINE',
      targetId: 'USD_NGN',
      details: {
        oldValue: { currentRateNGN: oldState.currentRateNGN, isManualOverride: oldState.isManualOverride },
        newValue: { currentRateNGN: state.currentRateNGN, isManualOverride: true },
      }
    });
    return successResponse({ rateState: state });
  };

  public clearRateOverride = async (request: FastifyRequest, _reply: FastifyReply) => {
    const oldState = this.rateService.getRateState();
    const state = await this.rateService.clearRateOverride();
    await this.recordAdminAudit(request, {
      action: 'RATE_OVERRIDE_CLEAR',
      targetType: 'RATE_ENGINE',
      targetId: 'USD_NGN',
      details: {
        oldValue: { currentRateNGN: oldState.currentRateNGN, isManualOverride: oldState.isManualOverride },
        newValue: { currentRateNGN: state.currentRateNGN, isManualOverride: false },
      }
    });
    return successResponse({ rateState: state }, 'Manual rate override cleared; live oracle resumed');
  };

  public updateRateSpread = async (request: FastifyRequest, reply: FastifyReply) => {
    const { spreadPercentage } = (request.body || {}) as { spreadPercentage?: number };
    if (typeof spreadPercentage !== 'number' || !Number.isFinite(spreadPercentage) || spreadPercentage < 0 || spreadPercentage > 15) {
      return reply.status(400).send(errorResponse('INVALID_SPREAD', 'spreadPercentage must be a number between 0 and 15', 400));
    }
    const oldState = this.rateService.getRateState();
    const state = this.rateService.setSpreadPercentage(spreadPercentage);
    await this.recordAdminAudit(request, {
      action: 'RATE_SPREAD_UPDATE',
      targetType: 'RATE_ENGINE',
      targetId: 'spread_margin',
      details: {
        oldValue: { spreadPercentage: oldState.spreadPercentage, currentRateNGN: oldState.currentRateNGN },
        newValue: { spreadPercentage: state.spreadPercentage, currentRateNGN: state.currentRateNGN },
      }
    });
    return successResponse({ rateState: state, spreadMarginPct: state.spreadPercentage }, 'Rate spread updated');
  };

  /**
   * POST /api/v1/admin/rates/pause — Pause or resume rate engine (SRS FR-4.3).
   */
  public pauseRateEngine = async (request: FastifyRequest, reply: FastifyReply) => {
    const { paused } = (request.body || {}) as { paused?: boolean };
    if (typeof paused !== 'boolean') {
      return reply.status(400).send(errorResponse('INVALID_BODY', 'Field "paused" boolean is required', 400));
    }
    const oldPaused = this.rateService.isPaused();
    const state = await this.rateService.setPaused(paused);
    await this.recordAdminAudit(request, {
      action: paused ? 'RATE_ENGINE_PAUSE' : 'RATE_ENGINE_RESUME',
      targetType: 'RATE_ENGINE',
      targetId: 'rate_engine_paused',
      details: {
        oldValue: { paused: oldPaused },
        newValue: { paused: state.paused },
      }
    });
    return successResponse(
      { rateState: state, paused: state.paused },
      paused ? 'Rate engine paused — fiat payouts halted' : 'Rate engine resumed'
    );
  };

  public getAdminRates = async (_request: FastifyRequest, _reply: FastifyReply) => {
    await this.rateService.ensureFreshRate();
    const state = this.rateService.getRateState();
    let history: Array<{ source: string; bidRate: number; askRate: number; blendedRate: number; createdAt: string }> = [];
    try {
      const logs = await prisma.rateFeedLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 24
      });
      history = logs.map((l) => ({
        source: l.source,
        bidRate: Number(l.bidRate),
        askRate: Number(l.askRate),
        blendedRate: Number(l.blendedRate),
        createdAt: l.createdAt.toISOString()
      }));
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch rate feed history:', err?.message || err);
    }

    const latest = history[0];
    return successResponse({
      currentRateNGN: state.currentRateNGN,
      rawP2PRateNGN: state.rawP2PRateNGN || state.currentRateNGN,
      blendedMarketRate: state.rawP2PRateNGN || state.currentRateNGN,
      binanceP2PRate: state.binanceP2PRate ?? (latest ? latest.bidRate : state.rawP2PRateNGN || state.currentRateNGN),
      bybitP2PRate: state.bybitP2PRate ?? (latest ? latest.askRate : state.rawP2PRateNGN || state.currentRateNGN),
      spreadPercentage: state.spreadPercentage,
      spreadMarginPct: state.spreadPercentage,
      isOverridden: state.isManualOverride,
      paused: state.paused,
      isStale: state.isStale,
      sources: state.sources,
      source: latest?.source || 'live-oracle',
      lastPolledAt: state.lastUpdated,
      history: history.reverse()
    });
  };

  public getConfig = async (_request: FastifyRequest, _reply: FastifyReply) => {
    return successResponse({
      activePaymentProvider: this.paymentRegistry.getActiveProviderId(),
      custodyTrack: this.custodyManager.getActiveTrack(),
      failoverOrder: this.paymentRegistry.getFailoverOrder(),
      autoFailoverEnabled: this.paymentRegistry.isAutoFailoverEnabled(),
      rateState: this.rateService.getRateState(),
      treasuryAddresses: {
        solana: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
        monad: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
        stellar: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
      }
    });
  };

  public getMaintenanceConfig = async (_request: FastifyRequest, _reply: FastifyReply) => {
    if (this.maintenanceService) {
      const config = await this.maintenanceService.getMaintenanceConfig();
      return successResponse(config, 'Maintenance mode config retrieved');
    }

    let maintenance = { enabled: false, message: '', estimatedMinutes: null as number | null, updatedAt: null as string | null };
    try {
      const config = await prisma.appConfig.findUnique({ where: { key: 'maintenance' } });
      if (config?.value) {
        const parsed = JSON.parse(config.value);
        maintenance = {
          enabled: Boolean(parsed.enabled),
          message: parsed.message || '',
          estimatedMinutes: parsed.estimatedMinutes ?? null,
          updatedAt: parsed.updatedAt || config.updatedAt?.toISOString?.() || null
        };
      }
    } catch {
      // ignore
    }

    return successResponse(maintenance, 'Maintenance mode config retrieved');
  };

  public setMaintenanceConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { enabled?: boolean; message?: string; estimatedMinutes?: number | null };
    if (typeof body?.enabled !== 'boolean') {
      return reply.status(400).send(errorResponse('INVALID_BODY', 'Field "enabled" is required as boolean', 400));
    }

    const oldState = this.maintenanceService ? await this.maintenanceService.getMaintenanceConfig() : null;
    let updated;
    if (this.maintenanceService) {
      updated = await this.maintenanceService.setMaintenanceConfig({
        enabled: body.enabled,
        message: body.message,
        estimatedMinutes: body.estimatedMinutes
      });
    } else {
      const payload = {
        enabled: body.enabled,
        message: body.message?.trim() || '',
        estimatedMinutes: typeof body.estimatedMinutes === 'number' ? body.estimatedMinutes : null,
        updatedAt: new Date().toISOString()
      };
      const configValue = JSON.stringify(payload);
      await prisma.appConfig.upsert({
        where: { key: 'maintenance' },
        update: { value: configValue },
        create: { key: 'maintenance', value: configValue }
      });
      updated = payload;
    }

    await this.recordAdminAudit(request, {
      action: updated.enabled ? 'MAINTENANCE_ENABLE' : 'MAINTENANCE_DISABLE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'maintenance',
      details: { oldValue: oldState, newValue: updated }
    });

    return successResponse(updated, 'Maintenance mode updated');
  };

  public getIdentityProviderConfig = async (_request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const status = await getIdentityProviderStatus();
      return successResponse(
        {
          provider: status.effective,
          selected: status.selected,
          source: status.source,
          configured: status.configured,
          updatedAt: status.updatedAt
        },
        'Identity verification provider config retrieved'
      );
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch identity provider config:', err?.message || err);
      return successResponse(
        { provider: null, selected: null, source: 'none', configured: { DOJAH: false, SUMSUB: false }, updatedAt: null },
        'Identity verification provider config retrieved'
      );
    }
  };

  public setIdentityProviderConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { provider?: string };
    const provider = typeof body?.provider === 'string' ? body.provider.trim().toUpperCase() : '';
    if (provider !== 'DOJAH' && provider !== 'SUMSUB') {
      return reply
        .status(400)
        .send(errorResponse('INVALID_BODY', 'Field "provider" must be one of: DOJAH, SUMSUB', 400));
    }

    const previous = await getIdentityProviderStatus();
    const payload = { provider, updatedAt: new Date().toISOString() };
    const configValue = JSON.stringify(payload);

    try {
      await prisma.appConfig.upsert({
        where: { key: IDENTITY_PROVIDER_CONFIG_KEY },
        update: { value: configValue },
        create: { key: IDENTITY_PROVIDER_CONFIG_KEY, value: configValue }
      });
    } catch (err: any) {
      console.warn('[AdminController] Failed to persist identity provider config:', err?.message || err);
      return reply.status(500).send(errorResponse('CONFIG_PERSIST_FAILED', 'Could not persist identity provider config', 500));
    }

    const auditId = await this.recordAdminAudit(request, {
      action: 'IDENTITY_PROVIDER_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: IDENTITY_PROVIDER_CONFIG_KEY,
      details: { oldValue: { provider: previous.selected ?? null }, newValue: { provider } }
    });

    const status = await getIdentityProviderStatus();
    const configured = status.configured[provider as keyof typeof status.configured];

    return successResponse(
      {
        provider: status.effective,
        selected: status.selected,
        source: status.source,
        configured: status.configured,
        updatedAt: payload.updatedAt,
        auditId,
        warning: configured
          ? null
          : `${provider} is now selected but its credentials are not configured — verification will fall back until keys are added`
      },
      `Identity verification provider switched to ${provider}`
    );
  };

  public getSweepConfig = async (_request: FastifyRequest, _reply: FastifyReply) => {
    let sweepConfig = { mode: 'AUTO', gasPaymentMode: 'TREASURY_FEE_PAYER', effectiveMode: 'TREASURY_FEE_PAYER', updatedAt: null as string | null };
    try {
      const config = await prisma.appConfig.findUnique({ where: { key: 'sweep_config' } });
      if (config?.value) {
        const parsed = JSON.parse(config.value);
        const storedGasMode = parsed.gasPaymentMode === 'TREASURY_FEE_PAYER' ? parsed.gasPaymentMode : 'TREASURY_FEE_PAYER';
        sweepConfig = {
          mode: parsed.mode || 'AUTO',
          gasPaymentMode: storedGasMode,
          effectiveMode: resolveGasPaymentMode(parsed.gasPaymentMode),
          updatedAt: parsed.updatedAt || config.updatedAt?.toISOString?.() || null
        };
      }
    } catch {
      // ignore
    }
    return successResponse(sweepConfig, 'Sweep configuration retrieved');
  };

  public setSweepConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { mode?: string; gasPaymentMode?: string };
    const validModes = ['AUTO', 'SPONSORED'];
    const validGasPaymentModes = ['TREASURY_FEE_PAYER'];
    if (!body?.mode || !validModes.includes(body.mode)) {
      return reply.status(400).send(errorResponse('INVALID_BODY', `Field "mode" must be one of: ${validModes.join(', ')}`, 400));
    }

    let previous = { mode: 'AUTO', gasPaymentMode: 'TREASURY_FEE_PAYER', updatedAt: null as string | null };
    try {
      const stored = await prisma.appConfig.findUnique({ where: { key: 'sweep_config' } });
      if (stored?.value) {
        const parsed = JSON.parse(stored.value);
        previous = {
          mode: parsed.mode || 'AUTO',
          gasPaymentMode: validGasPaymentModes.includes(parsed.gasPaymentMode) ? parsed.gasPaymentMode : 'TREASURY_FEE_PAYER',
          updatedAt: parsed.updatedAt || stored.updatedAt?.toISOString?.() || null
        };
      }
    } catch {}

    let gasPaymentMode = 'TREASURY_FEE_PAYER';
    if (body.gasPaymentMode !== undefined) {
      if (!validGasPaymentModes.includes(body.gasPaymentMode)) {
        return reply.status(400).send(errorResponse('INVALID_BODY', `Field "gasPaymentMode" must be one of: ${validGasPaymentModes.join(', ')}`, 400));
      }
      gasPaymentMode = body.gasPaymentMode;
    }

    const payload = { mode: body.mode, gasPaymentMode, updatedAt: new Date().toISOString() };
    await prisma.appConfig.upsert({
      where: { key: 'sweep_config' },
      update: { value: JSON.stringify(payload) },
      create: { key: 'sweep_config', value: JSON.stringify(payload) }
    });

    const effectiveMode = resolveGasPaymentMode(gasPaymentMode);
    const actor = getAuthenticatedUser(request);
    const changedBy = actor?.email ?? (request.headers['x-admin-key'] ? 'admin-key' : 'unknown');
    const auditId = await this.recordAdminAudit(request, {
      action: 'SWEEP_CONFIG_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'sweep_config',
      details: { oldValue: previous, newValue: { ...payload, effectiveMode }, changedBy }
    });

    return successResponse({
      ...payload,
      effectiveMode,
      auditId,
      receipt: {
        changedBy,
        changedAt: payload.updatedAt,
        previous: { ...previous, effectiveMode: resolveGasPaymentMode(previous.gasPaymentMode) },
        new: { mode: payload.mode, gasPaymentMode: payload.gasPaymentMode, effectiveMode }
      }
    }, 'Sweep configuration updated successfully');
  };

  private async probeRpcHealth(url: string, chainType: 'SOLANA' | 'EVM' | 'STELLAR'): Promise<'HEALTHY' | 'DEGRADED' | 'DOWN'> {
    if (!url) return 'DOWN';
    try {
      if (chainType === 'STELLAR') {
        const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        return res.ok ? 'HEALTHY' : 'DEGRADED';
      }
      const method = chainType === 'SOLANA' ? 'getHealth' : 'eth_blockNumber';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return 'DEGRADED';
      const json = (await res.json().catch(() => null)) as { result?: unknown; error?: unknown } | null;
      return json && !json.error ? 'HEALTHY' : 'DEGRADED';
    } catch {
      return 'DOWN';
    }
  }

  /**
   * GET /api/v1/admin/settings — Actually probes Postgres, Redis, and enabled chain RPCs.
   */
  public getSystemSettings = async (request: FastifyRequest, _reply: FastifyReply) => {
    let auditLogs: Array<{ id: string; adminEmail: string; action: string; details: string; timestamp: string }> = [];
    try {
      const rows: any[] = await prisma.$queryRaw`
        SELECT id, "actorEmail", action, details, "createdAt"
        FROM "AdminAuditLog"
        ORDER BY "createdAt" DESC
        LIMIT 50
      `;
      auditLogs = rows.map((row) => ({
        id: String(row.id),
        adminEmail: row.actorEmail || 'unknown',
        action: String(row.action || ''),
        details: typeof row.details === 'string' ? row.details : JSON.stringify(row.details ?? ''),
        timestamp: row.createdAt?.toISOString?.() || String(row.createdAt)
      }));
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch admin audit logs:', err?.message || err);
    }

    const limits = await loadComplianceLimitOverrides();
    let maintenanceMode = false;
    let autoFailoverEnabled = this.paymentRegistry.isAutoFailoverEnabled();
    try {
      const configs = await prisma.appConfig.findMany({
        where: { key: { in: ['maintenance', 'payout_failover_config'] } }
      });
      for (const cfg of configs) {
        try {
          const parsed = JSON.parse(cfg.value);
          if (cfg.key === 'maintenance') maintenanceMode = Boolean(parsed?.enabled);
          if (cfg.key === 'payout_failover_config' && typeof parsed?.autoFailoverEnabled === 'boolean') {
            autoFailoverEnabled = parsed.autoFailoverEnabled;
          }
        } catch {}
      }
    } catch {}

    // Live probes with 3s timeouts
    const [pgStatus, redisStatus, enabledChains] = await Promise.all([
      prisma.$queryRaw`SELECT 1`.then(() => 'HEALTHY' as const).catch(() => 'DOWN' as const),
      (async (): Promise<'HEALTHY' | 'DISABLED' | 'DOWN'> => {
        const redis = (request.server as any).redis;
        if (!redis) return 'DISABLED';
        try {
          const pong = await Promise.race<string>([
            redis.ping(),
            new Promise<string>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
          ]);
          return pong === 'PONG' ? 'HEALTHY' : 'DOWN';
        } catch {
          return 'DOWN';
        }
      })(),
      this.chainRegistryService ? this.chainRegistryService.getEnabledChains().catch(() => []) : Promise.resolve([]),
    ]);

    const chainHealthEntries = await Promise.all(
      enabledChains.map(async (chain) => ({
        id: chain.id,
        name: chain.name,
        status: await this.probeRpcHealth(chain.rpcUrl, chain.type),
      }))
    );
    const chainHealthMap = Object.fromEntries(chainHealthEntries.map((c) => [c.id, c.status]));

    return successResponse({
      maintenanceMode,
      autoFailoverEnabled,
      failoverOrder: this.paymentRegistry.getFailoverOrder(),
      maxDailySpendLimitNGN: limits.tier2DailyLimitNGN,
      tier1DailyLimitNGN: limits.tier1DailyLimitNGN,
      tier1SingleLimitNGN: limits.tier1SingleLimitNGN,
      tier2SingleLimitNGN: limits.tier2SingleLimitNGN,
      rateSpreadToleranceBps: Math.round(this.rateService.getRateState().spreadPercentage * 100),
      treasuryAddresses: {
        solana: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
        monad: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
        stellar: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
      },
      health: {
        fastifyApi: 'HEALTHY',
        postgresPrisma: pgStatus,
        redisBullmq: redisStatus,
        monadMetropolisRpc: chainHealthMap['monad'] ?? 'DISABLED',
        solanaRpc: chainHealthMap['solana'] ?? 'DISABLED',
        stellarHorizon: chainHealthMap['stellar'] ?? 'DISABLED',
        chains: chainHealthEntries,
      },
      fees: await loadFeeConfigFromDb(),
      auditLogs
    }, 'System settings retrieved');
  };

  public getFeeConfig = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const fees = await loadFeeConfigFromDb(true);
    return successResponse(fees, 'Fee configuration retrieved');
  };

  public updateFeeConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as Partial<FeeConfig>;
    if (!body.fiatWithdrawal && !body.cryptoWithdrawal) {
      return reply.status(400).send(errorResponse('INVALID_FEE_CONFIG', 'fiatWithdrawal or cryptoWithdrawal config is required', 400));
    }
    try {
      const oldValue = await loadFeeConfigFromDb(true);
      const updated = await saveFeeConfigToDb(body);
      await this.recordAdminAudit(request, {
        action: 'FEE_CONFIG_UPDATE',
        targetType: 'SYSTEM_CONFIG',
        targetId: 'fee_config',
        details: { oldValue, newValue: updated }
      });
      return successResponse(updated, 'Withdrawal fee configuration updated');
    } catch (err: any) {
      return reply.status(400).send(errorResponse('FEE_CONFIG_UPDATE_FAILED', err?.message || 'Failed to update fee config', 400));
    }
  };

  public updateComplianceLimits = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as {
      tier1DailyLimitNGN?: number;
      tier2DailyLimitNGN?: number;
      tier1SingleLimitNGN?: number;
      tier2SingleLimitNGN?: number;
    };
    const oldLimits = await loadComplianceLimitOverrides(true);
    const tier2 = Number(body.tier2DailyLimitNGN ?? oldLimits.tier2DailyLimitNGN);
    const tier1 = Number(body.tier1DailyLimitNGN ?? oldLimits.tier1DailyLimitNGN);
    const tier1Single = Number(body.tier1SingleLimitNGN ?? Math.min(oldLimits.tier1SingleLimitNGN, tier1));
    const tier2Single = Number(body.tier2SingleLimitNGN ?? Math.min(oldLimits.tier2SingleLimitNGN, tier2));

    if (!Number.isFinite(tier2) || tier2 <= 0 || !Number.isFinite(tier1) || tier1 <= 0) {
      return reply.status(400).send(errorResponse('INVALID_LIMITS', 'Daily limits must be positive numbers', 400));
    }
    if (!Number.isFinite(tier1Single) || tier1Single <= 0 || !Number.isFinite(tier2Single) || tier2Single <= 0) {
      return reply.status(400).send(errorResponse('INVALID_LIMITS', 'Single transaction limits must be positive numbers', 400));
    }

    const payload = {
      tier1DailyLimitNGN: Math.floor(tier1),
      tier2DailyLimitNGN: Math.floor(tier2),
      tier1SingleLimitNGN: Math.min(Math.floor(tier1Single), Math.floor(tier1)),
      tier2SingleLimitNGN: Math.min(Math.floor(tier2Single), Math.floor(tier2)),
      updatedAt: new Date().toISOString()
    };

    await prisma.appConfig.upsert({
      where: { key: 'compliance_limits' },
      update: { value: JSON.stringify(payload) },
      create: { key: 'compliance_limits', value: JSON.stringify(payload) }
    });

    // Immediately enforce live runtime overrides in dailyLimits.ts
    setComplianceLimitOverrides(payload);

    await this.recordAdminAudit(request, {
      action: 'COMPLIANCE_LIMITS_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'compliance_limits',
      details: { oldValue: oldLimits, newValue: payload }
    });
    return successResponse(payload, 'Compliance daily limits updated');
  };

  public updateFailoverConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as { autoFailoverEnabled?: boolean; failoverOrder?: string[] };
    if (typeof body.autoFailoverEnabled !== 'boolean') {
      return reply.status(400).send(errorResponse('INVALID_BODY', 'autoFailoverEnabled boolean is required', 400));
    }

    const oldValue = {
      autoFailoverEnabled: this.paymentRegistry.isAutoFailoverEnabled(),
      failoverOrder: this.paymentRegistry.getFailoverOrder(),
    };

    try {
      this.paymentRegistry.setAutoFailover(body.autoFailoverEnabled);
      if (Array.isArray(body.failoverOrder) && body.failoverOrder.length > 0) {
        this.paymentRegistry.setFailoverOrder(body.failoverOrder);
      }
    } catch (err: any) {
      return reply.status(400).send(errorResponse('INVALID_FAILOVER_CONFIG', err?.message || 'Invalid failover configuration', 400));
    }

    const payload = {
      autoFailoverEnabled: this.paymentRegistry.isAutoFailoverEnabled(),
      failoverOrder: this.paymentRegistry.getFailoverOrder(),
      updatedAt: new Date().toISOString()
    };

    await prisma.appConfig.upsert({
      where: { key: 'payout_failover_config' },
      update: { value: JSON.stringify(payload) },
      create: { key: 'payout_failover_config', value: JSON.stringify(payload) }
    });

    await this.recordAdminAudit(request, {
      action: 'FAILOVER_CONFIG_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'payout_failover_config',
      details: { oldValue, newValue: payload }
    });
    return successResponse(payload, 'Payout failover configuration updated');
  };

  public resolveOperatorAlert = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    if (!id) {
      return reply.status(400).send(errorResponse('INVALID_ID', 'Alert id is required', 400));
    }
    try {
      await prisma.$executeRaw`
        UPDATE "OperatorAlert"
        SET status = 'RESOLVED', "acknowledgedAt" = NOW(), "updatedAt" = NOW()
        WHERE id::text = ${id}
      `;
    } catch (err: any) {
      return reply.status(500).send(errorResponse('ALERT_RESOLVE_FAILED', err?.message || 'Failed to resolve alert', 500));
    }
    await this.recordAdminAudit(request, {
      action: 'OPERATOR_ALERT_RESOLVE',
      targetType: 'OPERATOR_ALERT',
      targetId: id,
      details: { status: 'RESOLVED' }
    });
    return successResponse({ id, status: 'RESOLVED' }, 'Operator alert resolved');
  };

  /**
   * POST /api/v1/admin/chains/test-rpc — SSRF-hardened RPC connectivity check.
   */
  public testChainRpc = async (request: FastifyRequest, reply: FastifyReply) => {
    const { rpcUrl, expectedChainId } = (request.body || {}) as { rpcUrl?: string; expectedChainId?: number };
    let safeRpcUrl: string;
    try {
      safeRpcUrl = validateRpcUrl(rpcUrl || '', 'rpcUrl');
    } catch (err) {
      if (err instanceof ChainRegistryError) {
        return reply.status(err.statusCode).send(errorResponse(err.code, err.message, err.statusCode));
      }
      return reply.status(400).send(errorResponse('INVALID_RPC_URL', 'A valid public http(s) rpcUrl is required', 400));
    }

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(safeRpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
        signal: controller.signal
      });
      const latencyMs = Date.now() - started;
      const json = (await res.json().catch(() => null)) as { result?: string; error?: { message?: string } } | null;
      if (!res.ok || !json?.result) {
        return successResponse({
          ok: false,
          latencyMs,
          error: json?.error?.message || `HTTP ${res.status}`
        });
      }
      const chainId = parseInt(json.result, 16);
      const matchesExpected = expectedChainId ? chainId === Number(expectedChainId) : true;
      return successResponse({
        ok: matchesExpected,
        chainId,
        latencyMs,
        error: matchesExpected ? null : `Chain ID mismatch: RPC returned ${chainId}, expected ${expectedChainId}`
      });
    } catch (err: any) {
      return successResponse({
        ok: false,
        latencyMs: Date.now() - started,
        error: err?.name === 'AbortError' ? 'RPC request timed out (5s)' : (err?.message || 'RPC unreachable')
      });
    } finally {
      clearTimeout(timer);
    }
  };

  private classifyDripFailure(row: { trigger?: unknown; status?: unknown }): string | null {
    const status = String(row.status || '').toUpperCase();
    if (status === 'CONFIRMED') return null;
    const text = `${String(row.trigger || '')} ${String(row.status || '')}`.toLowerCase();
    if (/treasury|floor|empty|balance.*unknown|refus/.test(text)) return 'TREASURY_EMPTY';
    if (/privy/.test(text)) return 'PRIVY_DOWN';
    if (/sponsor/.test(text)) return 'SPONSORSHIP_OFF';
    if (/timeout|rpc|blockhash|confirm|broadcast|expired/.test(text)) return 'RPC_TIMEOUT';
    if (status === 'TIMEOUT') return 'RPC_TIMEOUT';
    return 'UNKNOWN';
  }

  public getDrips = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as { chain?: string; limit?: string };
    let limit = parseInt(Array.isArray(query.limit) ? query.limit[0] : query.limit || '50', 10);
    if (!Number.isFinite(limit)) limit = 50;
    limit = Math.min(Math.max(limit, 1), 200);

    const chainParam = String(Array.isArray(query.chain) ? query.chain[0] : query.chain || '').toLowerCase();
    let chain: string | null = null;
    if (chainParam) {
      if (chainParam !== 'solana' && chainParam !== 'monad' && chainParam !== 'stellar') {
        return reply.status(400).send(errorResponse('INVALID_CHAIN', 'Query "chain" must be one of: solana, monad, stellar', 400));
      }
      chain = chainParam;
    }

    const rows: any[] = chain
      ? await prisma.$queryRaw`
          SELECT id, "walletAddress", chain, "amountNative", "txHash", trigger, status, "createdAt"
          FROM "GasDrip"
          WHERE chain = ${chain}
          ORDER BY "createdAt" DESC
          LIMIT ${limit}
        `
      : await prisma.$queryRaw`
          SELECT id, "walletAddress", chain, "amountNative", "txHash", trigger, status, "createdAt"
          FROM "GasDrip"
          ORDER BY "createdAt" DESC
          LIMIT ${limit}
        `;

    const totals: any[] = await prisma.$queryRaw`
      SELECT
        COUNT(*)::int AS count,
        COALESCE(SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END), 0)::int AS confirmed,
        COALESCE(SUM(CASE WHEN status = 'TIMEOUT' THEN 1 ELSE 0 END), 0)::int AS failed,
        COALESCE(SUM(CASE WHEN status = 'BROADCAST' THEN 1 ELSE 0 END), 0)::int AS pending,
        COALESCE(SUM(CASE WHEN chain = 'solana' THEN "amountNative" ELSE 0 END), 0)::float AS "solanaSpent",
        COALESCE(SUM(CASE WHEN chain = 'monad' THEN "amountNative" ELSE 0 END), 0)::float AS "monadSpent",
        COALESCE(SUM(CASE WHEN chain = 'stellar' THEN "amountNative" ELSE 0 END), 0)::float AS "stellarSpent"
      FROM "GasDrip"
      WHERE "createdAt" >= NOW() - INTERVAL '24 hours'
    `;
    const t = totals[0] || {};

    return successResponse({
      drips: rows.map((row) => ({
        id: String(row.id),
        time: row.createdAt?.toISOString?.() || String(row.createdAt),
        chain: String(row.chain),
        walletAddress: String(row.walletAddress),
        amountNative: Number(row.amountNative || 0),
        txHash: String(row.txHash),
        trigger: String(row.trigger || ''),
        status: String(row.status || ''),
        cause: this.classifyDripFailure(row)
      })),
      totals: {
        last24h: {
          count: Number(t.count || 0),
          confirmed: Number(t.confirmed || 0),
          failed: Number(t.failed || 0),
          pending: Number(t.pending || 0)
        },
        spentNativePerChain24h: {
          solana: Number(t.solanaSpent || 0),
          monad: Number(t.monadSpent || 0),
          stellar: Number(t.stellarSpent || 0),
        }
      }
    }, 'Drip ledger retrieved');
  };

  private async fetchTreasuryBalances() {
    const tuning = getDripTuning();
    const provider = new SelfCustodyProvider();
    const specs = [
      {
        chain: 'solana',
        nativeSymbol: 'SOL',
        treasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
        floatToken: 'USDC',
        floatTokenAddress: apiConfig.USDC_MINT_ADDRESS,
        dripAmount: tuning.solDripAmount,
        dripThreshold: tuning.solMinBalance
      },
      {
        chain: 'monad',
        nativeSymbol: 'MON',
        treasuryAddress: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
        floatToken: 'AUSD',
        floatTokenAddress: apiConfig.AUSD_TOKEN_ADDRESS,
        dripAmount: tuning.monDripAmount,
        dripThreshold: tuning.monMinBalance
      },
      {
        chain: 'stellar',
        nativeSymbol: 'XLM',
        treasuryAddress: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
        floatToken: 'USDC',
        floatTokenAddress: apiConfig.STELLAR_USDC_ISSUER,
        dripAmount: 1.5,
        dripThreshold: 15
      }
    ];

    const stellarProvider = new StellarProvider({
      gasWalletId: apiConfig.PRIVY_STELLAR_GAS_WALLET_ID || '',
      gasWalletPubkey: apiConfig.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
      network: apiConfig.STELLAR_NETWORK,
      horizonUrl: apiConfig.STELLAR_HORIZON_URL,
      horizonUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
    });

    return Promise.all(specs.map(async (spec) => {
      let nativeBalance: number | null = null;
      let nativeError: string | null = null;
      let floatBalance: number | null = null;
      let floatError: string | null = null;

      if (!spec.treasuryAddress) {
        nativeError = 'Treasury address not configured';
        floatError = 'Treasury address not configured';
      } else if (spec.chain === 'stellar') {
        try {
          const acct = await stellarProvider.getAccount(spec.treasuryAddress);
          if (!acct.exists) {
            nativeBalance = 0;
            floatBalance = 0;
          } else {
            const xlmRow = acct.balances.find((b) => b.asset_type === 'native');
            const usdcRow = acct.balances.find(
              (b) => b.asset_code?.toUpperCase() === 'USDC' && b.asset_issuer === spec.floatTokenAddress
            );
            nativeBalance = xlmRow ? Number(xlmRow.balance) : 0;
            floatBalance = usdcRow ? Number(usdcRow.balance) : 0;
            if (!Number.isFinite(nativeBalance)) nativeBalance = null;
            if (!Number.isFinite(floatBalance)) floatBalance = null;
          }
        } catch (err: any) {
          const msg = (err?.message || String(err)).slice(0, 300);
          nativeError = msg;
          floatError = msg;
        }
      } else {
        try {
          nativeBalance = Number(await provider.getWalletBalance(spec.treasuryAddress, spec.chain));
          if (!Number.isFinite(nativeBalance)) nativeBalance = null;
        } catch (err: any) {
          nativeError = (err?.message || String(err)).slice(0, 300);
        }
        if (!spec.floatTokenAddress) {
          floatError = 'Float token address not configured';
        } else {
          try {
            floatBalance = Number(await provider.getWalletBalance(spec.treasuryAddress, spec.chain, spec.floatTokenAddress, 6));
            if (!Number.isFinite(floatBalance)) floatBalance = null;
          } catch (err: any) {
            floatError = (err?.message || String(err)).slice(0, 300);
          }
        }
      }

      const dripsRemaining =
        nativeBalance !== null && Number.isFinite(spec.dripAmount) && spec.dripAmount > 0
          ? Math.max(0, Math.floor(nativeBalance / spec.dripAmount))
          : null;
      const lowRunway =
        nativeBalance !== null && Number.isFinite(spec.dripAmount) && spec.dripAmount > 0
          ? nativeBalance < 2 * spec.dripAmount
          : false;
      return { ...spec, nativeBalance, nativeError, floatBalance, floatError, dripsRemaining, lowRunway };
    }));
  }

  public getTreasury = async (_request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const chains = await this.fetchTreasuryBalances();
      return successResponse({ chains }, 'Treasury snapshot retrieved');
    } catch (err: any) {
      return successResponse({ chains: [], error: `Treasury snapshot error: ${err?.message || err}` });
    }
  };

  public getPayoutRails = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const rails = await this.buildDbDerivedPayoutRails();
    return successResponse(rails);
  };

  public setActiveProvider = async (request: FastifyRequest, reply: FastifyReply) => {
    const { providerId } = (request.body || {}) as { providerId?: PaymentProviderId | string };
    const normalized = String(providerId || '').trim().toLowerCase() as PaymentProviderId;
    if (!(NGN_PROVIDERS as readonly string[]).includes(normalized)) {
      return reply.status(400).send(
        errorResponse('INVALID_PROVIDER', `Provider must be one of: ${NGN_PROVIDERS.map((p) => p.toUpperCase()).join(', ')}`, 400)
      );
    }

    const previousProvider = this.paymentRegistry.getActiveProviderId();
    this.paymentRegistry.setActiveProvider(normalized);

    try {
      await prisma.providerConfiguration.upsert({
        where: { provider: normalized },
        update: { enabled: true, priority: 1 },
        create: {
          provider: normalized,
          name: normalized.toUpperCase(),
          enabled: true,
          priority: 1
        }
      });
      // Only demote OTHER NGN providers — never clobber global_usd / global_gbp / global_eur!
      await prisma.providerConfiguration.updateMany({
        where: {
          provider: {
            in: NGN_PROVIDERS.filter((p) => p !== normalized) as unknown as string[],
          }
        },
        data: { priority: 2 }
      });
      await this.recordAdminAudit(request, {
        action: 'FAILOVER_SWITCH',
        targetType: 'PAYMENT_RAIL',
        targetId: normalized,
        details: {
          oldValue: { activeProvider: previousProvider },
          newValue: { activeProvider: normalized },
        }
      });
    } catch (err: any) {
      console.warn('[AdminController] DB persist error for active provider:', err?.message || err);
    }

    return successResponse({
      activeProviderId: normalized.toUpperCase(),
      activeProvider: normalized,
      previousProvider,
      message: `Active payout rail successfully switched to ${normalized.toUpperCase()}`
    });
  };

  public getGlobalProviders = async (_request: FastifyRequest, reply: FastifyReply) => {
    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global fiat provider registry not initialized', 503));
    }
    return successResponse({
      activeByCurrency: this.globalFiatRegistry.getActiveMap(),
      providers: this.globalFiatRegistry.listProviderSummaries(),
    });
  };

  public setGlobalProvider = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global fiat provider registry not initialized', 503));
    }
    const body = (request.body || {}) as { currency?: string; providerId?: string };
    const currency = String(body.currency || '').toUpperCase() as GlobalFiatCurrency;
    const providerId = String(body.providerId || '').toLowerCase() as GlobalFiatProviderId;

    if (!(['USD', 'GBP', 'EUR'] as GlobalFiatCurrency[]).includes(currency)) {
      return reply.status(400).send(errorResponse('INVALID_CURRENCY', 'Currency must be USD, GBP, or EUR', 400));
    }

    const oldProvider = this.globalFiatRegistry.getActiveProviderId(currency);
    try {
      this.globalFiatRegistry.setActiveProvider(currency, providerId);
    } catch (err: any) {
      return reply.status(400).send(errorResponse('INVALID_PROVIDER', err?.message || 'Unsupported provider', 400));
    }

    const dbKey = `global_${currency.toLowerCase()}`;
    try {
      await prisma.providerConfiguration.upsert({
        where: { provider: dbKey },
        update: { name: providerId, enabled: true, priority: 1 },
        create: { provider: dbKey, name: providerId, enabled: true, priority: 1 },
      });
      await this.recordAdminAudit(request, {
        action: 'GLOBAL_RAIL_SWITCH',
        targetType: 'GLOBAL_FIAT_RAIL',
        targetId: `${currency}:${providerId}`,
        details: { oldValue: { currency, providerId: oldProvider }, newValue: { currency, providerId } },
      });
    } catch (err: any) {
      console.warn('[AdminController] DB persist error for global provider:', err?.message || err);
    }

    return successResponse({
      currency,
      providerId,
      activeByCurrency: this.globalFiatRegistry.getActiveMap(),
      providers: this.globalFiatRegistry.listProviderSummaries(),
      message: `${currency} rail switched to ${providerId.toUpperCase()}`,
    });
  };

  private formatChainLabel(chain: unknown): string {
    const value = typeof chain === 'string' ? chain.trim() : '';
    if (!value) return 'Unknown';
    const isProd = apiConfig.NODE_ENV === 'production';
    if (value === 'solana') return isProd ? 'Solana Mainnet' : 'Solana Devnet';
    if (value === 'monad' || value === 'monad-testnet') return isProd ? 'Monad Mainnet' : 'Monad Testnet';
    if (value === 'stellar') return apiConfig.STELLAR_NETWORK === 'public' ? 'Stellar Mainnet' : 'Stellar Testnet';
    return value;
  }

  public getDeposits = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const rows: any[] = await prisma.$queryRaw`
      SELECT
        d.id, d."userId", COALESCE(u."fullName", u.email, u."phoneNumber", d."userId") AS "userName",
        d.chain, d."tokenSymbol", d."amountUSDC", d.signature, d."blockNumber", d."creditStatus",
        d."cashOutStatus" AS "sweepStatus",
        d."cashOutTxHash" AS "sweepTxHash",
        NULL::text AS "sweepError",
        0::int AS "sweepAttemptCount",
        NULL::timestamp AS "nextSweepAttemptAt",
        d."creditedAt",
        CASE WHEN d."cashOutStatus" = 'CONFIRMED' THEN d."updatedAt" ELSE NULL END AS "sweptAt",
        d."walletAddress", d."privyWalletId", d."createdAt",
        w."privyWalletId" AS "walletPrivyWalletId", w."custodyType" AS "walletCustodyType"
      FROM "Deposit" d
      LEFT JOIN "User" u ON u.id = d."userId"
      LEFT JOIN "Wallet" w ON w.address = d."walletAddress"
      ORDER BY d."createdAt" DESC
      LIMIT 100
    `;

    return successResponse(rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      userName: row.userName,
      chain: this.formatChainLabel(row.chain),
      txHash: row.signature,
      token: row.tokenSymbol,
      amount: Number(row.amountUSDC || 0),
      confirmations: row.blockNumber ? 1 : 0,
      status: row.creditStatus === 'CREDITED' ? 'CONFIRMED' : 'PENDING',
      sweepStatus: row.sweepStatus,
      sweepTxHash: row.sweepTxHash,
      sweepError: row.sweepError,
      sweepAttemptCount: Number(row.sweepAttemptCount || 0),
      nextSweepAttemptAt: row.nextSweepAttemptAt?.toISOString?.() || row.nextSweepAttemptAt,
      sweptAt: row.sweptAt?.toISOString?.() || row.sweptAt,
      walletAddress: row.walletAddress,
      privyWalletId: row.privyWalletId,
      walletCustody: (row.privyWalletId || row.walletPrivyWalletId) ? 'SERVER_CUSTODY' : 'NO_SERVER_KEY',
      walletCustodyType: row.walletCustodyType || null,
      createdAt: row.createdAt?.toISOString?.() || row.createdAt
    })));
  };

  public getSweepHealth = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const [summaryRows, unbackedRows, exhaustedRows, accessibilityRows, staleProcessingRows] = await Promise.all([
      prisma.$queryRaw<any[]>`
        SELECT
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'PENDING' THEN "amountUSDC" ELSE 0 END), 0)::float AS "pendingUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'PROCESSING' THEN "amountUSDC" ELSE 0 END), 0)::float AS "processingUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "sweptUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'FAILED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "failedUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'BLOCKED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "blockedUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'FLOAT_MODEL' THEN "amountUSDC" ELSE 0 END), 0)::float AS "floatExposureUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'SWEEP_UNSUPPORTED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "unsupportedUSDC",
          COUNT(*)::int AS "totalDeposits",
          COUNT(*) FILTER (WHERE "cashOutStatus" IN ('FAILED', 'BLOCKED'))::int AS "exhaustedCount"
        FROM "Deposit"
      `,
      prisma.$queryRaw<Array<{ cashOutStatus: string; amountUSDC: number | string | null }>>`
        SELECT "cashOutStatus", "amountUSDC"
        FROM "Deposit"
        WHERE "cashOutStatus" = ANY(${UNBACKED_CASHOUT_STATUSES})
      `,
      prisma.$queryRaw<any[]>`
        SELECT
          id, "userId", chain, "tokenSymbol", "amountUSDC", signature,
          "cashOutStatus" AS "sweepStatus",
          "cashOutTxHash" AS "sweepTxHash",
          NULL::text AS "sweepError",
          0::int AS "sweepAttemptCount",
          NULL::timestamp AS "nextSweepAttemptAt",
          "cashOutType", "payoutTxId", "payoutProvider", "payoutBankCode", "payoutAccount", "payoutAmountNGN",
          "createdAt"
        FROM "Deposit"
        WHERE "cashOutStatus" IN ('FAILED', 'BLOCKED')
        ORDER BY "updatedAt" DESC
        LIMIT 50
      `,
      prisma.$queryRaw<any[]>`
        SELECT
          d."cashOutStatus" AS "sweepStatus",
          d.chain,
          CASE
            WHEN w."privyWalletId" IS NULL THEN 'NO_PRIVY_WALLET_ID'
            WHEN w."custodyType" <> 'SERVER_CUSTODY' THEN 'NOT_SERVER_CUSTODY'
            ELSE 'SERVER_CUSTODY'
          END AS "accessMode",
          COUNT(*)::int AS count,
          COALESCE(SUM(d."amountUSDC"), 0)::float AS "amountUSDC"
        FROM "Deposit" d
        LEFT JOIN "Wallet" w ON w.address = d."walletAddress"
        WHERE d."cashOutStatus" IS NOT NULL
        GROUP BY d."cashOutStatus", d.chain, "accessMode"
        ORDER BY d."cashOutStatus", d.chain, "accessMode"
      `,
      prisma.$queryRaw<any[]>`
        SELECT id, "userId", chain, "tokenSymbol", "amountUSDC", signature, "cashOutStatus", "updatedAt", "createdAt"
        FROM "Deposit"
        WHERE "cashOutStatus" IN ('PENDING', 'PROCESSING')
          AND "updatedAt" < NOW() - INTERVAL '10 minutes'
        ORDER BY "updatedAt" ASC
        LIMIT 50
      `,
    ]);

    const { totalUSDC: unbackedExposureUSDC, byStatus: unbackedByStatus } = computeUnbackedExposure(unbackedRows);
    const summary = summaryRows[0] || {};
    return successResponse({
      summary: {
        pendingUSDC: Number(summary.pendingUSDC || 0),
        processingUSDC: Number(summary.processingUSDC || 0),
        sweptUSDC: Number(summary.sweptUSDC || 0),
        failedUSDC: Number(summary.failedUSDC || 0),
        blockedUSDC: Number(summary.blockedUSDC || 0),
        floatExposureUSDC: Number(summary.floatExposureUSDC || 0),
        unsupportedUSDC: Number(summary.unsupportedUSDC || 0),
        totalDeposits: Number(summary.totalDeposits || 0),
        exhaustedCount: Number(summary.exhaustedCount || 0)
      },
      unbackedExposureUSDC,
      unbackedByStatus,
      alertThresholdUSDC: apiConfig.RECONCILIATION_ALERT_THRESHOLD_USDC ?? 10000,
      accessibility: accessibilityRows.map((row) => ({
        sweepStatus: row.sweepStatus,
        chain: row.chain,
        accessMode: row.accessMode,
        count: Number(row.count || 0),
        amountUSDC: Number(row.amountUSDC || 0)
      })),
      staleProcessing: staleProcessingRows.map((row) => ({
        id: row.id,
        userId: row.userId,
        chain: row.chain,
        tokenSymbol: row.tokenSymbol,
        amountUSDC: Number(row.amountUSDC || 0),
        signature: row.signature,
        sweepAttemptCount: 0,
        updatedAt: row.updatedAt?.toISOString?.() || row.updatedAt,
        createdAt: row.createdAt?.toISOString?.() || row.createdAt
      })),
      exhausted: exhaustedRows.map((row) => ({
        id: row.id,
        userId: row.userId,
        chain: row.chain,
        tokenSymbol: row.tokenSymbol,
        amountUSDC: Number(row.amountUSDC || 0),
        signature: row.signature,
        sweepStatus: row.sweepStatus,
        sweepError: row.sweepError,
        sweepAttemptCount: 0,
        nextSweepAttemptAt: row.nextSweepAttemptAt?.toISOString?.() || row.nextSweepAttemptAt,
        createdAt: row.createdAt?.toISOString?.() || row.createdAt
      }))
    });
  };

  public requeueSweep = async (request: FastifyRequest, reply: FastifyReply) => {
    const { signature } = request.params as { signature: string };
    if (!signature) {
      return reply.status(400).send(errorResponse('INVALID_SIGNATURE', 'Deposit signature is required', 400));
    }

    const rows: Array<{ signature: string }> = await prisma.$queryRaw`
      UPDATE "Deposit"
      SET "cashOutStatus" = 'PENDING',
          "updatedAt" = NOW()
      WHERE signature = ${signature}
        AND "cashOutStatus" IN ('FAILED', 'BLOCKED')
        AND "cashOutStatus" IS NOT NULL
      RETURNING signature
    `;

    if (rows.length === 0) {
      return reply.status(404).send(errorResponse(
        'SWEEP_NOT_REQUEUEABLE',
        'No failed or blocked unswept deposit found for that signature',
        404
      ));
    }

    await this.recordAdminAudit(request, {
      action: 'SWEEP_REQUEUE',
      targetType: 'Deposit',
      targetId: signature,
      details: { status: 'PENDING' }
    });

    return successResponse({ signature, status: 'PENDING' }, 'Sweep requeued');
  };

  public recheckSweep = async (request: FastifyRequest, reply: FastifyReply) => {
    const { signature } = request.params as { signature: string };
    if (!signature) {
      return reply.status(400).send(errorResponse('INVALID_SIGNATURE', 'Deposit signature is required', 400));
    }

    const rows: Array<{ signature: string; sweepStatus: string }> = await prisma.$queryRaw`
      UPDATE "Deposit"
      SET "cashOutStatus" = 'PENDING',
          "updatedAt" = NOW()
      WHERE signature = ${signature}
        AND "cashOutStatus" IS NOT NULL
        AND "cashOutStatus" <> 'CONFIRMED'
      RETURNING signature, "cashOutStatus" AS "sweepStatus"
    `;

    if (rows.length === 0) {
      return reply.status(404).send(errorResponse(
        'SWEEP_NOT_RECHECKABLE',
        'No unswept deposit found for that signature',
        404
      ));
    }

    await this.recordAdminAudit(request, {
      action: 'SWEEP_RECHECK',
      targetType: 'Deposit',
      targetId: signature,
      details: { status: 'PENDING' }
    });

    return successResponse({ signature, status: 'PENDING' }, 'Sweep recheck scheduled');
  };

  public getOperatorAlerts = async (_request: FastifyRequest, _reply: FastifyReply) => {
    await this.generateSweepAlerts();
    const rows: any[] = await prisma.$queryRaw`
      SELECT id, type, severity, status, title, body, reference, metadata, "createdAt", "updatedAt"
      FROM "OperatorAlert"
      WHERE status = 'OPEN'
      ORDER BY
        CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
        "createdAt" DESC
      LIMIT 100
    `;

    return successResponse(rows.map((row) => ({
      id: row.id,
      type: row.type,
      severity: row.severity,
      status: row.status,
      title: row.title,
      body: row.body,
      reference: row.reference,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      createdAt: row.createdAt?.toISOString?.() || row.createdAt,
      updatedAt: row.updatedAt?.toISOString?.() || row.updatedAt
    })));
  };

  private formatDate(value: unknown): string {
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : new Date().toISOString();
  }

  private inferLedgerCategory(type: unknown): 'FIAT_PAYOUT' | 'ONCHAIN_OUT' | 'DEPOSIT' | 'TRANSFER' {
    const normalized = String(type || '').toUpperCase();
    if (normalized.includes('DEPOSIT')) return 'DEPOSIT';
    if (normalized.includes('WITHDRAW') || normalized.includes('CRYPTO_SEND')) return 'ONCHAIN_OUT';
    if (normalized.includes('SPEND') || normalized.includes('PAYOUT') || normalized.includes('BILL')) return 'FIAT_PAYOUT';
    return 'TRANSFER';
  }

  private mapLedgerTransaction(row: any, rate: number) {
    const amountUSDC = Math.abs(Number(row.amountUSDC || 0));
    const category = this.inferLedgerCategory(row.type);
    const chain = row.depositChain ? this.formatChainLabel(row.depositChain) : null;
    const txHash = row.depositSignature || (category === 'DEPOSIT' ? row.referenceId : null);
    const toAddress = row.depositWalletAddress || null;
    return {
      id: row.id,
      reference: row.referenceId,
      category,
      userId: row.userId,
      userName: row.userName,
      userEmail: row.userEmail || '',
      amountUSDC,
      exchangeRateNGN: rate,
      amountNGN: Math.round(amountUSDC * rate),
      feeNGN: 0,
      recipientBankName: row.type,
      recipientBankCode: '',
      recipientAccountNumber: '',
      recipientAccountName: row.type,
      recipientName: row.type,
      payoutProvider: 'LEDGER',
      provider: 'LEDGER',
      chain,
      toAddress,
      txHash,
      status: 'SUCCESS',
      flaggedSuspicious: false,
      createdAt: this.formatDate(row.createdAt),
      sweepStatus: row.sweepStatus || undefined,
      sweepTxHash: row.sweepTxHash || undefined,
      sweepError: row.sweepError || undefined,
      sweepAttemptCount: row.sweepAttemptCount === undefined ? undefined : Number(row.sweepAttemptCount || 0)
    };
  }

  private mapDeposit(row: any) {
    return {
      id: row.id,
      userId: row.userId,
      userName: row.userName,
      chain: this.formatChainLabel(row.chain),
      txHash: row.signature,
      token: row.tokenSymbol,
      amount: Number(row.amountUSDC || 0),
      confirmations: row.blockNumber ? 1 : 0,
      status: row.creditStatus === 'CREDITED' ? 'CONFIRMED' : 'PENDING',
      sweepStatus: row.sweepStatus,
      sweepTxHash: row.sweepTxHash,
      sweepError: row.sweepError,
      sweepAttemptCount: Number(row.sweepAttemptCount || 0),
      nextSweepAttemptAt: row.nextSweepAttemptAt?.toISOString?.() || row.nextSweepAttemptAt,
      sweptAt: row.sweptAt?.toISOString?.() || row.sweptAt,
      createdAt: this.formatDate(row.createdAt)
    };
  }

  public getDashboard = async (_request: FastifyRequest, _reply: FastifyReply) => {
    await this.rateService.ensureFreshRate().catch(() => null);
    const rawRate = this.rateService.getRateState();
    const rate = rawRate.currentRateNGN;
    const rateState = {
      ...rawRate,
      spreadMarginPct: rawRate.spreadPercentage,
      blendedMarketRate: rawRate.rawP2PRateNGN || rawRate.currentRateNGN,
      binanceP2PRate: rawRate.binanceP2PRate ?? rawRate.rawP2PRateNGN,
      bybitP2PRate: rawRate.bybitP2PRate ?? rawRate.rawP2PRateNGN,
    };

    const [
      payoutRails,
      userStats,
      balanceStats,
      depositStats,
      recentDeposits,
      recentTransactions,
      dailyDeposits,
      dailySpends,
      dailyWithdrawals
    ] = await Promise.all([
      this.buildDbDerivedPayoutRails(),
      prisma.$queryRawUnsafe<any[]>(
        "SELECT COUNT(*)::int AS total, COALESCE(SUM(CASE WHEN \"kycTier\" = 'TIER_1' THEN 1 ELSE 0 END), 0)::int AS tier1, COALESCE(SUM(CASE WHEN \"kycTier\" = 'TIER_2' THEN 1 ELSE 0 END), 0)::int AS tier2, COALESCE(SUM(CASE WHEN \"kycStatus\" = 'VERIFIED' THEN 1 ELSE 0 END), 0)::int AS verified FROM \"User\" WHERE status <> 'DELETED'"
      ),
      // Strictly filter WHERE asset = 'USDC' so NGN/USD/GBP/EUR rows don't inflate USDC liabilities!
      prisma.$queryRawUnsafe<any[]>(
        "SELECT COALESCE(SUM(\"availableUSDC\"), 0)::float AS \"availableUSDC\", COUNT(*)::int AS wallets FROM \"BalanceAccount\" WHERE asset = 'USDC'"
      ),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          COALESCE(SUM(CASE WHEN "createdAt" >= NOW() - INTERVAL '24 hours' THEN "amountUSDC" ELSE 0 END), 0)::float AS "depositUSDC",
          COUNT(CASE WHEN "createdAt" >= NOW() - INTERVAL '24 hours' THEN 1 END)::int AS count,
          COALESCE(SUM("amountUSDC"), 0)::float AS "totalDepositUSDC",
          COUNT(*)::int AS "totalCount",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "sweptUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" IS NULL OR "cashOutStatus" <> 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "unsweptUSDC"
        FROM "Deposit"
      `),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          d.id, d."userId",
          COALESCE(u."fullName", u.email, u."phoneNumber", d."userId") AS "userName",
          d.chain, d."tokenSymbol", d."amountUSDC", d.signature, d."blockNumber", d."creditStatus",
          d."cashOutStatus" AS "sweepStatus",
          d."cashOutTxHash" AS "sweepTxHash",
          NULL::text AS "sweepError",
          0::int AS "sweepAttemptCount",
          NULL::timestamp AS "nextSweepAttemptAt",
          CASE WHEN d."cashOutStatus" = 'CONFIRMED' THEN d."updatedAt" ELSE NULL END AS "sweptAt",
          d."createdAt"
        FROM "Deposit" d
        LEFT JOIN "User" u ON u.id = d."userId"
        ORDER BY d."createdAt" DESC
        LIMIT 10
      `),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          le.id, le."referenceId", le."userId",
          COALESCE(u."fullName", u.email, u."phoneNumber", le."userId") AS "userName",
          u.email AS "userEmail",
          le.type, le."amountUSDC", le."createdAt",
          d.chain AS "depositChain",
          d."walletAddress" AS "depositWalletAddress",
          d.signature AS "depositSignature",
          d."cashOutStatus" AS "sweepStatus",
          d."cashOutTxHash" AS "sweepTxHash",
          NULL::text AS "sweepError",
          0::int AS "sweepAttemptCount"
        FROM "LedgerEntry" le
        LEFT JOIN "User" u ON u.id = le."userId"
        LEFT JOIN "Deposit" d ON d.signature = le."referenceId"
        ORDER BY le."createdAt" DESC
        LIMIT 10
      `),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS day,
               COALESCE(SUM("amountUSDC"), 0)::float AS "depositUSDC"
        FROM "Deposit"
        WHERE "createdAt" >= CURRENT_DATE - INTERVAL '6 days'
        GROUP BY DATE("createdAt")
      `).catch(() => []),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS day,
               COALESCE(SUM("amountUSDC"), 0)::float AS "spendUSDC",
               COALESCE(SUM("amountNGN"), 0)::float AS "spendNGN"
        FROM "SpendTransaction"
        WHERE "createdAt" >= CURRENT_DATE - INTERVAL '6 days'
          AND UPPER(status) NOT IN ('FAILED', 'REVERSED')
        GROUP BY DATE("createdAt")
      `).catch(() => []),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS day,
               COALESCE(SUM("amountUSDC"), 0)::float AS "withdrawalUSDC"
        FROM "Withdrawal"
        WHERE "createdAt" >= CURRENT_DATE - INTERVAL '6 days'
          AND UPPER(status) <> 'FAILED'
        GROUP BY DATE("createdAt")
      `).catch(() => [])
    ]);

    const depositByDay = new Map<string, number>();
    for (const row of dailyDeposits) {
      depositByDay.set(String(row.day), Number(row.depositUSDC || 0));
    }
    const spendByDay = new Map<string, { usdc: number; ngn: number }>();
    for (const row of dailySpends) {
      spendByDay.set(String(row.day), {
        usdc: Number(row.spendUSDC || 0),
        ngn: Number(row.spendNGN || 0)
      });
    }
    const withdrawalByDay = new Map<string, number>();
    for (const row of dailyWithdrawals) {
      withdrawalByDay.set(String(row.day), Number(row.withdrawalUSDC || 0));
    }

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const volumeChart: Array<{
      label: string;
      usdc: number;
      ngn: number;
      depositUSDC: number;
      spendUSDC: number;
      volumeNGN: number;
    }> = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
      const key = d.toISOString().slice(0, 10);
      const depositUSDCVal = depositByDay.get(key) ?? 0;
      const spendEntry = spendByDay.get(key) ?? { usdc: 0, ngn: 0 };
      const withdrawalUSDCVal = withdrawalByDay.get(key) ?? 0;
      const spendUSDCVal = spendEntry.usdc + withdrawalUSDCVal;
      const totalUSDCVal = depositUSDCVal + spendUSDCVal;
      const volumeNGNVal = Math.round(spendEntry.ngn + (depositUSDCVal + withdrawalUSDCVal) * rate);

      volumeChart.push({
        label: dayNames[d.getUTCDay()],
        usdc: Number(totalUSDCVal.toFixed(2)),
        ngn: volumeNGNVal,
        depositUSDC: Number(depositUSDCVal.toFixed(2)),
        spendUSDC: Number(spendUSDCVal.toFixed(2)),
        volumeNGN: volumeNGNVal
      });
    }

    const users = userStats[0] || {};
    const balances = balanceStats[0] || {};
    const deposits = depositStats[0] || {};
    const totalUsers = Number(users.total || 0);
    const depositUSDC = Number(deposits.depositUSDC || 0);
    const totalDepositUSDC = Number(deposits.totalDepositUSDC || 0);
    const count24h = Number(deposits.count || 0);
    const totalCount = Number(deposits.totalCount || 0);

    return successResponse({
      kpis: [
        {
          label: 'Deposit Volume',
          value: '$' + (depositUSDC > 0 ? depositUSDC : totalDepositUSDC).toFixed(2),
          delta: count24h > 0 ? `${count24h} (24h) · ${totalCount} total` : `${totalCount} all-time deposits`,
          tone: 'primary',
          description:
            depositUSDC > 0
              ? `24h · $${totalDepositUSDC.toFixed(2)} all-time (NGN ${Math.round(depositUSDC * rate).toLocaleString()})`
              : `All-time · NGN ${Math.round(totalDepositUSDC * rate).toLocaleString()} equivalent`
        },
        { label: 'User Liabilities', value: '$' + Number(balances.availableUSDC || 0).toFixed(2), delta: Number(balances.wallets || 0) + ' USDC accounts', tone: 'success', description: 'Current internal available USDC liability' },
        { label: 'Live Exchange Rate', value: 'NGN ' + rate.toFixed(2), delta: rateState.paused ? 'PAUSED' : 'LIVE', tone: 'warning', description: 'Current rate engine value' },
        { label: 'Unswept Exposure', value: '$' + Number(deposits.unsweptUSDC || 0).toFixed(2), delta: '$' + Number(deposits.sweptUSDC || 0).toFixed(2) + ' swept', tone: 'muted', description: 'Deposits not marked CONFIRMED' }
      ],
      totals: {
        depositUSDC24h: depositUSDC,
        depositCount24h: count24h,
        allTimeDepositUSDC: totalDepositUSDC,
        allTimeDepositCount: totalCount
      },
      volumeChart,
      recentTransactions: recentTransactions.map((row) => this.mapLedgerTransaction(row, rate)),
      recentDeposits: recentDeposits.map((row) => this.mapDeposit(row)),
      rateState,
      payoutRails,
      custodyTrack: this.custodyManager.getActiveTrack(),
      usersSummary: {
        total: totalUsers,
        tier1: Number(users.tier1 || 0),
        tier2: Number(users.tier2 || 0),
        verifiedKycPct: totalUsers ? Math.round((Number(users.verified || 0) / totalUsers) * 100) : 0
      }
    });
  };

  public getUsers = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const rate = this.rateService.getRateState().currentRateNGN;
    try {
      const [rows, wallets, vas] = await Promise.all([
        prisma.$queryRawUnsafe<any[]>(`
          SELECT
            u.id, u."fullName", u.username, u."avatarUrl", u.email, u."phoneNumber",
            COALESCE(u."role", 'USER') AS "role",
            COALESCE(u."status", 'ACTIVE') AS "status",
            u."kycTier", u."kycStatus", u."createdAt",
            COALESCE(ba."availableUSDC", 0)::float AS "balanceUSDC",
            COALESCE(SUM(CASE WHEN le.type IN ('SPEND_DEBIT', 'CRYPTO_SEND_DEBIT') THEN ABS(le."amountUSDC") ELSE 0 END), 0)::float AS "totalSpendUSDC",
            COUNT(CASE WHEN le.type IN ('SPEND_DEBIT', 'CRYPTO_SEND_DEBIT') THEN 1 END)::int AS "spendCount"
          FROM "User" u
          LEFT JOIN "BalanceAccount" ba ON ba."userId" = u.id AND ba.asset = 'USDC'
          LEFT JOIN "LedgerEntry" le ON le."userId" = u.id
          WHERE u.status <> 'DELETED'
          GROUP BY u.id, ba."availableUSDC"
          ORDER BY u."createdAt" DESC
          LIMIT 100
        `),
        prisma.wallet.findMany({
          select: { userId: true, chain: true, address: true, custodyType: true },
        }),
        prisma.virtualAccount.findMany({
          select: { userId: true, bankName: true, accountNumber: true, currency: true, provider: true },
        }),
      ]);

      const walletsByUser = new Map<string, Array<{ chain: string; address: string; custodyType: string }>>();
      for (const w of wallets) {
        const list = walletsByUser.get(w.userId) || [];
        list.push({ chain: w.chain, address: w.address, custodyType: w.custodyType });
        walletsByUser.set(w.userId, list);
      }

      const vasByUser = new Map<string, Array<{ bankName: string; accountNumber: string; currency: string; provider: string }>>();
      for (const va of vas) {
        const list = vasByUser.get(va.userId) || [];
        list.push({ bankName: va.bankName, accountNumber: va.accountNumber, currency: va.currency, provider: va.provider });
        vasByUser.set(va.userId, list);
      }

      if (rows && rows.length > 0) {
        return successResponse(rows.map((row) => {
          const userWallets = walletsByUser.get(row.id) || [];
          const userVas = vasByUser.get(row.id) || [];
          return {
            id: row.id,
            fullName: row.fullName || row.email || row.phoneNumber || row.id,
            username: row.username || null,
            avatarUrl: row.avatarUrl || null,
            email: row.email || '',
            phoneNumber: row.phoneNumber || '',
            role: row.role || 'USER',
            status: row.status || 'ACTIVE',
            kycTier: row.kycTier,
            kycStatus: row.kycStatus,
            balanceUSDC: Number(row.balanceUSDC || 0),
            totalSpendUSDC: Number(row.totalSpendUSDC || 0),
            totalSpendNGN: Math.round(Number(row.totalSpendUSDC || 0) * rate),
            spendCount: Number(row.spendCount || 0),
            walletCount: userWallets.length,
            wallets: userWallets,
            virtualAccounts: userVas,
            createdAt: this.formatDate(row.createdAt),
            lastActive: this.formatDate(row.createdAt)
          };
        }));
      }
    } catch (err: any) {
      console.warn('[AdminController] DB getUsers query warning, using ledgerService:', err?.message || err);
    }

    const inMem = this.ledgerService ? this.ledgerService.getAllUsers() : [];
    return successResponse(inMem.map((u) => ({
      id: u.id,
      fullName: u.fullName || u.email || u.phoneNumber || u.id,
      username: u.username || null,
      avatarUrl: u.avatarUrl || null,
      email: u.email || '',
      phoneNumber: u.phoneNumber || '',
      role: u.role || 'USER',
      status: u.status || 'ACTIVE',
      kycTier: u.kycTier,
      kycStatus: u.kycStatus,
      balanceUSDC: this.ledgerService?.getBalance(u.id) || 0,
      totalSpendUSDC: 0,
      totalSpendNGN: 0,
      spendCount: 0,
      walletCount: (u.wallets || []).length,
      wallets: u.wallets || [],
      virtualAccounts: [],
      createdAt: new Date().toISOString(),
      lastActive: new Date().toISOString()
    })));
  };

  public updateUserRole = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const { role } = (request.body || {}) as { role?: string };
    if (!role || !['ADMIN', 'OPERATOR', 'USER'].includes(role.toUpperCase())) {
      return reply.status(400).send(errorResponse('INVALID_ROLE', 'Valid role (ADMIN, OPERATOR, USER) is required', 400));
    }

    const normalizedRole = role.toUpperCase();
    const previous = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!previous) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    await prisma.user.update({
      where: { id: userId },
      data: { role: normalizedRole }
    });

    const refreshed = await this.ledgerService?.refreshUserCache(userId);
    await this.recordAdminAudit(request, {
      action: 'USER_ROLE_UPDATE',
      targetType: 'USER',
      targetId: userId,
      details: { oldValue: { role: previous.role }, newValue: { role: normalizedRole } }
    });

    const safeUser = refreshed ? {
      id: refreshed.id,
      email: refreshed.email,
      fullName: refreshed.fullName,
      role: refreshed.role,
      status: refreshed.status,
      kycStatus: refreshed.kycStatus,
      kycTier: refreshed.kycTier,
      wallets: refreshed.wallets
    } : null;

    return successResponse({
      userId,
      role: normalizedRole,
      user: safeUser
    }, `User role updated to ${normalizedRole}`);
  };

  public getTransactions = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const rate = this.rateService.getRateState().currentRateNGN;

    const [spendRows, withdrawalRows, ledgerRows] = await Promise.all([
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          st.id, st.reference, st."userId",
          COALESCE(u."fullName", u.email, u."phoneNumber", st."userId") AS "userName",
          COALESCE(u.email, '') AS "userEmail",
          st."amountUSDC", st."exchangeRateNGN", st."amountNGN", st."feeNGN",
          COALESCE(st.currency, 'NGN') AS currency,
          st."recipientBankCode", st."recipientAccountNumber", st."recipientAccountName",
          st."payoutProvider", st."providerReference", st.status, st."failureReason",
          st."flaggedSuspicious", st."flagReason", st."flaggedAt", st."flaggedBy",
          st."createdAt"
        FROM "SpendTransaction" st
        LEFT JOIN "User" u ON u.id = st."userId"
        ORDER BY st."createdAt" DESC
        LIMIT 150
      `).catch(() => []),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          w.id, w.reference, w."userId",
          COALESCE(u."fullName", u.email, u."phoneNumber", w."userId") AS "userName",
          COALESCE(u.email, '') AS "userEmail",
          w."amountUSDC", w."feeUSDC", w."toAddress", w.chain,
          w.status, w."txHash", w."failureReason", w."createdAt"
        FROM "Withdrawal" w
        LEFT JOIN "User" u ON u.id = w."userId"
        ORDER BY w."createdAt" DESC
        LIMIT 150
      `).catch(() => []),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          le.id, le."referenceId", le."userId",
          COALESCE(u."fullName", u.email, u."phoneNumber", le."userId") AS "userName",
          COALESCE(u.email, '') AS "userEmail",
          le.type, le."amountUSDC", le."createdAt",
          d.chain AS "depositChain",
          d."walletAddress" AS "depositWalletAddress",
          d.signature AS "depositSignature",
          d."cashOutStatus" AS "sweepStatus",
          d."cashOutTxHash" AS "sweepTxHash",
          NULL::text AS "sweepError",
          0::int AS "sweepAttemptCount"
        FROM "LedgerEntry" le
        LEFT JOIN "User" u ON u.id = le."userId"
        LEFT JOIN "Deposit" d ON d.signature = le."referenceId"
        ORDER BY le."createdAt" DESC
        LIMIT 150
      `).catch(() => [])
    ]);

    const seenReferences = new Set<string>();
    const combined: Array<Record<string, unknown>> = [];

    for (const row of spendRows) {
      const ref = String(row.reference || row.id);
      seenReferences.add(ref);
      const currency = String(row.currency || 'NGN').toUpperCase();
      combined.push({
        id: row.id,
        reference: ref,
        category: 'FIAT_PAYOUT',
        currency,
        userId: row.userId,
        userName: row.userName,
        userEmail: row.userEmail || '',
        amountUSDC: Number(row.amountUSDC || 0),
        exchangeRateNGN: Number(row.exchangeRateNGN || rate),
        amountNGN: Number(row.amountNGN || 0),
        feeNGN: Number(row.feeNGN || 0),
        recipientBankName: currency === 'NGN' ? resolveNigerianBankName(row.recipientBankCode) : row.recipientBankCode || '',
        recipientBankCode: row.recipientBankCode || '',
        recipientAccountNumber: row.recipientAccountNumber || '',
        recipientAccountName: row.recipientAccountName || '',
        recipientName: row.recipientAccountName || '',
        payoutProvider: row.payoutProvider || '',
        provider: row.payoutProvider || '',
        chain: null,
        toAddress: null,
        txHash: row.providerReference || null,
        status: String(row.status || 'PENDING').toUpperCase(),
        failureReason: row.failureReason || undefined,
        flaggedSuspicious: Boolean(row.flaggedSuspicious),
        flagReason: row.flagReason || null,
        flaggedAt: row.flaggedAt ? this.formatDate(row.flaggedAt) : null,
        flaggedBy: row.flaggedBy || null,
        createdAt: this.formatDate(row.createdAt)
      });
    }

    for (const row of withdrawalRows) {
      const ref = String(row.reference || row.id);
      seenReferences.add(ref);
      const amountUSDC = Number(row.amountUSDC || 0);
      const chainLabel = this.formatChainLabel(row.chain);
      combined.push({
        id: row.id,
        reference: ref,
        category: 'ONCHAIN_OUT',
        userId: row.userId,
        userName: row.userName,
        userEmail: row.userEmail || '',
        amountUSDC,
        feeUSDC: Number(row.feeUSDC || 0),
        exchangeRateNGN: rate,
        amountNGN: Math.round(amountUSDC * rate),
        feeNGN: 0,
        recipientBankName: chainLabel,
        recipientBankCode: '',
        recipientAccountNumber: row.toAddress || '',
        recipientAccountName: row.toAddress || '',
        recipientName: row.toAddress || '',
        payoutProvider: 'ONCHAIN',
        provider: 'ONCHAIN',
        chain: chainLabel,
        toAddress: row.toAddress || null,
        txHash: row.txHash || null,
        status: row.status || 'PENDING',
        failureReason: row.failureReason || undefined,
        flaggedSuspicious: false,
        createdAt: this.formatDate(row.createdAt)
      });
    }

    for (const row of ledgerRows) {
      const ref = String(row.referenceId || row.id);
      if (seenReferences.has(ref)) continue;
      seenReferences.add(ref);
      combined.push(this.mapLedgerTransaction(row, rate));
    }

    combined.sort((a, b) => {
      const ta = new Date(String(a.createdAt || 0)).getTime();
      const tb = new Date(String(b.createdAt || 0)).getTime();
      return tb - ta;
    });

    return successResponse(combined.slice(0, 150));
  };

  /**
   * POST /api/v1/admin/transactions/:id/flag — Flag or unflag a SpendTransaction as suspicious (SRS FR-8.2).
   */
  public flagTransaction = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as { flagged?: boolean; reason?: string; flagReason?: string };
    const flagged = typeof body.flagged === 'boolean' ? body.flagged : true;
    const rawReason = typeof body.reason === 'string' ? body.reason : typeof body.flagReason === 'string' ? body.flagReason : null;
    const reason = rawReason ? rawReason.trim().slice(0, 500) : null;

    if (!id) {
      return reply.status(400).send(errorResponse('INVALID_ID', 'Transaction id or reference is required', 400));
    }

    const existing = await prisma.spendTransaction.findFirst({
      where: { OR: [{ id }, { reference: id }] },
    });
    if (!existing) {
      return reply.status(404).send(errorResponse('NOT_FOUND', 'Spend transaction not found', 404));
    }

    const actor = getAuthenticatedUser(request);
    const actorLabel = actor?.email || actor?.userId || (request.headers['x-admin-key'] ? 'admin-key' : 'admin');

    const updated = await prisma.spendTransaction.update({
      where: { id: existing.id },
      data: {
        flaggedSuspicious: flagged,
        flagReason: flagged ? (reason || 'Flagged for compliance review') : null,
        flaggedAt: flagged ? new Date() : null,
        flaggedBy: flagged ? actorLabel : null,
      },
    });

    await this.recordAdminAudit(request, {
      action: flagged ? 'TRANSACTION_FLAGGED' : 'TRANSACTION_UNFLAGGED',
      targetType: 'SPEND_TRANSACTION',
      targetId: updated.reference,
      details: {
        oldValue: { flaggedSuspicious: existing.flaggedSuspicious, flagReason: existing.flagReason },
        newValue: { flaggedSuspicious: updated.flaggedSuspicious, flagReason: updated.flagReason },
      },
    });

    return successResponse({
      id: updated.id,
      reference: updated.reference,
      flagged: updated.flaggedSuspicious,
      flaggedSuspicious: updated.flaggedSuspicious,
      flagReason: updated.flagReason,
      flaggedAt: updated.flaggedAt?.toISOString() ?? null,
      flaggedBy: updated.flaggedBy,
    }, flagged ? 'Transaction flagged for review' : 'Transaction flag cleared');
  };

  /**
   * GET /api/v1/admin/reconciliation — Aggregates confirmed deposits by chain vs
   * total payouts disbursed + delta + unbacked exposure (SRS FR-8.5).
   * Supports optional ?from=ISO&to=ISO date window filters.
   */
  public getReconciliation = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const q = (request.query || {}) as { from?: string; to?: string };
      const fromDate = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : null;
      const toDate = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(q.to) : null;

      const [depositsByChain, payoutsByCurrency, withdrawalsTotalRows, liabilities, unbackedRows, latestSnapshot] = await Promise.all([
        prisma.$queryRaw<Array<{ chain: string; count: number; totalUSDC: number; sweptUSDC: number; unsweptUSDC: number }>>`
          SELECT
            chain,
            COUNT(*)::int AS count,
            COALESCE(SUM("amountUSDC"), 0)::float AS "totalUSDC",
            COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "sweptUSDC",
            COALESCE(SUM(CASE WHEN "cashOutStatus" IS NULL OR "cashOutStatus" <> 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "unsweptUSDC"
          FROM "Deposit"
          WHERE "creditStatus" = 'CREDITED'
            AND (${fromDate}::timestamptz IS NULL OR "createdAt" >= ${fromDate})
            AND (${toDate}::timestamptz IS NULL OR "createdAt" <= ${toDate})
          GROUP BY chain
          ORDER BY "totalUSDC" DESC
        `,
        prisma.$queryRaw<Array<{ currency: string; provider: string; count: number; totalUSDC: number; totalFiat: number; totalFee: number }>>`
          SELECT
            COALESCE(currency, 'NGN') AS currency,
            UPPER("payoutProvider") AS provider,
            COUNT(*)::int AS count,
            COALESCE(SUM("amountUSDC"), 0)::float AS "totalUSDC",
            COALESCE(SUM("amountNGN"), 0)::float AS "totalFiat",
            COALESCE(SUM("feeNGN"), 0)::float AS "totalFee"
          FROM "SpendTransaction"
          WHERE UPPER(status) NOT IN ('FAILED', 'REVERSED')
            AND (${fromDate}::timestamptz IS NULL OR "createdAt" >= ${fromDate})
            AND (${toDate}::timestamptz IS NULL OR "createdAt" <= ${toDate})
          GROUP BY COALESCE(currency, 'NGN'), UPPER("payoutProvider")
          ORDER BY "totalUSDC" DESC
        `,
        prisma.$queryRaw<Array<{ totalUSDC: number }>>`
          SELECT COALESCE(SUM("amountUSDC"), 0)::float AS "totalUSDC"
          FROM "Withdrawal"
          WHERE UPPER(status) NOT IN ('FAILED', 'REVERSED', 'CANCELLED')
            AND (${fromDate}::timestamptz IS NULL OR "createdAt" >= ${fromDate})
            AND (${toDate}::timestamptz IS NULL OR "createdAt" <= ${toDate})
        `,
        prisma.$queryRaw<Array<{ asset: string; available: number; reserved: number }>>`
          SELECT
            asset,
            COALESCE(SUM("availableUSDC"), 0)::float AS available,
            COALESCE(SUM("reservedUSDC"), 0)::float AS reserved
          FROM "BalanceAccount"
          GROUP BY asset
        `,
        prisma.$queryRaw<Array<{ cashOutStatus: string; amountUSDC: number | string | null }>>`
          SELECT "cashOutStatus", "amountUSDC"
          FROM "Deposit"
          WHERE "cashOutStatus" = ANY(${UNBACKED_CASHOUT_STATUSES})
        `,
        prisma.reconciliationSnapshot.findFirst({ orderBy: { createdAt: 'desc' } }),
      ]);

      const totalConfirmedDepositsUSDC = depositsByChain.reduce((acc, r) => acc + Number(r.totalUSDC || 0), 0);
      const totalSweptUSDC = depositsByChain.reduce((acc, r) => acc + Number(r.sweptUSDC || 0), 0);
      const totalPayoutsUSDC = payoutsByCurrency.reduce((acc, r) => acc + Number(r.totalUSDC || 0), 0);
      const totalCryptoWithdrawalsUSDC = Number(withdrawalsTotalRows[0]?.totalUSDC || 0);
      const totalPayoutsNGN = payoutsByCurrency
        .filter((r) => r.currency === 'NGN')
        .reduce((acc, r) => acc + Number(r.totalFiat || 0), 0);

      const usdcLiabilityRow = liabilities.find((l) => String(l.asset).toUpperCase() === 'USDC');
      const totalUserLiabilityUSDC = Number(usdcLiabilityRow?.available || 0) + Number(usdcLiabilityRow?.reserved || 0);
      const netFlowDeltaUSDC = Math.round((totalConfirmedDepositsUSDC - totalPayoutsUSDC - totalCryptoWithdrawalsUSDC - totalUserLiabilityUSDC) * 1e6) / 1e6;
      const { totalUSDC: unbackedExposureUSDC, byStatus: unbackedByStatus } = computeUnbackedExposure(unbackedRows);

      return successResponse({
        window: {
          from: fromDate ? fromDate.toISOString() : null,
          to: toDate ? toDate.toISOString() : null,
        },
        summary: {
          totalConfirmedDepositsUSDC: Number(totalConfirmedDepositsUSDC.toFixed(6)),
          totalSweptUSDC: Number(totalSweptUSDC.toFixed(6)),
          totalPayoutsUSDC: Number(totalPayoutsUSDC.toFixed(6)),
          withdrawalsUSDC: Number(totalCryptoWithdrawalsUSDC.toFixed(6)),
          totalPayoutsNGN: Math.round(totalPayoutsNGN),
          totalUserLiabilityUSDC: Number(totalUserLiabilityUSDC.toFixed(6)),
          netFlowDeltaUSDC,
          unbackedExposureUSDC,
          unbackedByStatus,
          alertThresholdUSDC: apiConfig.RECONCILIATION_ALERT_THRESHOLD_USDC ?? 10000,
        },
        depositsByChain: depositsByChain.map((d) => ({
          chain: d.chain,
          chainLabel: this.formatChainLabel(d.chain),
          count: Number(d.count || 0),
          totalUSDC: Number(d.totalUSDC || 0),
          sweptUSDC: Number(d.sweptUSDC || 0),
          unsweptUSDC: Number(d.unsweptUSDC || 0),
        })),
        payoutsByRail: payoutsByCurrency.map((p) => ({
          currency: p.currency,
          provider: p.provider,
          count: Number(p.count || 0),
          totalUSDC: Number(p.totalUSDC || 0),
          totalFiat: Number(p.totalFiat || 0),
          totalFee: Number(p.totalFee || 0),
        })),
        liabilitiesByAsset: liabilities.map((l) => ({
          asset: l.asset,
          available: Number(l.available || 0),
          reserved: Number(l.reserved || 0),
        })),
        latestSnapshot: latestSnapshot
          ? {
              id: latestSnapshot.id,
              totalLiabilityUSDC: latestSnapshot.totalLiabilityUSDC,
              unbackedExposureUSDC: latestSnapshot.unbackedExposureUSDC,
              createdAt: latestSnapshot.createdAt.toISOString(),
            }
          : null,
        generatedAt: new Date().toISOString(),
      }, 'Reconciliation report generated');
    } catch (err: any) {
      return reply.status(500).send(errorResponse('RECONCILIATION_FAILED', err?.message || 'Failed to compute reconciliation', 500));
    }
  };

  /**
   * GET /api/v1/admin/payout/receipt/:reference — Authenticated admin HTML receipt endpoint.
   */
  public getAdminReceipt = async (request: FastifyRequest, reply: FastifyReply) => {
    const { reference } = request.params as { reference: string };
    const spend = this.ledgerService
      ? await this.ledgerService.getSpendAsync(reference)
      : await prisma.spendTransaction.findUnique({ where: { reference } }).then((s) =>
          s
            ? {
                reference: s.reference,
                timestamp: s.createdAt.toISOString(),
                amountUSDC: Number(s.amountUSDC).toFixed(2),
                exchangeRateNGN: Number(s.exchangeRateNGN),
                amountNGN: Number(s.amountNGN),
                feeNGN: Number(s.feeNGN),
                currency: s.currency || 'NGN',
                recipientBankCode: s.recipientBankCode,
                recipientAccountNumber: s.recipientAccountNumber,
                recipientAccountName: s.recipientAccountName,
                payoutProvider: s.payoutProvider,
                status: s.status,
              }
            : null
        );

    if (!spend) {
      return reply.status(404).send(errorResponse('NOT_FOUND', 'Receipt not found', 404));
    }

    const currency = spend.currency || 'NGN';
    const html = ReceiptGenerator.generateHTML({
      reference: spend.reference,
      timestamp: spend.timestamp,
      amountUSDC: String(spend.amountUSDC),
      exchangeRateNGN: Number(spend.exchangeRateNGN),
      amountNGN: Number(spend.amountNGN),
      feeNGN: Number(spend.feeNGN ?? 0),
      currency,
      recipientBank:
        currency === 'NGN'
          ? resolveNigerianBankName(spend.recipientBankCode)
          : spend.recipientBankCode || 'Global Bank Transfer',
      recipientAccountNumber: spend.recipientAccountNumber,
      recipientAccountName: spend.recipientAccountName,
      payoutProvider: spend.payoutProvider,
      status: spend.status,
    });

    return reply.type('text/html; charset=utf-8').send(html);
  };

  /**
   * GET /api/v1/admin/listeners/health — Worker heartbeats & enabled chain status (SRS FR-8.7).
   */
  public getListenersHealth = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const [heartbeats, chains] = await Promise.all([
        prisma.workerHeartbeat.findMany({ orderBy: { lastSeen: 'desc' }, take: 50 }),
        this.chainRegistryService ? this.chainRegistryService.getAllChains() : Promise.resolve([]),
      ]);

      const now = Date.now();
      const STALE_THRESHOLD_MS = 2 * 60 * 1000;

      const workers = heartbeats.map((hb) => {
        const ageMs = now - hb.lastSeen.getTime();
        return {
          id: hb.id,
          role: hb.role,
          hostname: hb.hostname,
          pid: hb.pid,
          lastSeen: hb.lastSeen.toISOString(),
          ageSeconds: Math.max(0, Math.round(ageMs / 1000)),
          healthy: ageMs <= STALE_THRESHOLD_MS,
        };
      });

      const chainStatuses = await Promise.all(
        chains.map(async (c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          enabled: c.enabled,
          depositsEnabled: c.depositsEnabled,
          withdrawalsEnabled: c.withdrawalsEnabled,
          rpcStatus: c.enabled ? await this.probeRpcHealth(c.rpcUrl, c.type) : 'DISABLED',
        }))
      );

      return successResponse({
        healthyWorkersCount: workers.filter((w) => w.healthy).length,
        totalWorkersCount: workers.length,
        workers,
        chains: chainStatuses,
        checkedAt: new Date().toISOString(),
      }, 'Listeners and worker health retrieved');
    } catch (err: any) {
      return reply.status(500).send(errorResponse('LISTENERS_HEALTH_FAILED', err?.message || 'Failed to fetch listeners health', 500));
    }
  };

  /**
   * GET /api/v1/admin/custody/summary — Active custodyTrack + per-chain wallet counts,
   * deposited/unswept totals, and treasury balances (SRS FR-2.10, FR-8.8).
   */
  public getCustodySummary = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const [walletStats, depositStats, treasuryChains] = await Promise.all([
        prisma.$queryRaw<Array<{ chain: string; totalWallets: number; serverCustody: number; selfCustody: number }>>`
          SELECT
            chain,
            COUNT(*)::int AS "totalWallets",
            COUNT(*) FILTER (WHERE "privyWalletId" IS NOT NULL AND "custodyType" = 'SERVER_CUSTODY')::int AS "serverCustody",
            COUNT(*) FILTER (WHERE "privyWalletId" IS NULL OR "custodyType" <> 'SERVER_CUSTODY')::int AS "selfCustody"
          FROM "Wallet"
          GROUP BY chain
        `,
        prisma.$queryRaw<Array<{ chain: string; depositedUSDC: number; sweptUSDC: number; unsweptUSDC: number }>>`
          SELECT
            chain,
            COALESCE(SUM("amountUSDC"), 0)::float AS "depositedUSDC",
            COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "sweptUSDC",
            COALESCE(SUM(CASE WHEN "cashOutStatus" IS NULL OR "cashOutStatus" <> 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "unsweptUSDC"
          FROM "Deposit"
          GROUP BY chain
        `,
        this.fetchTreasuryBalances().catch(() => []),
      ]);

      const normalizeSlug = (raw: string) => {
        const s = raw.toLowerCase();
        if (s.includes('monad')) return 'monad';
        if (s.includes('stellar')) return 'stellar';
        if (s.includes('solana')) return 'solana';
        return s;
      };

      const perChainMap = new Map<string, any>();
      const ensureEntry = (slug: string) => {
        const key = normalizeSlug(slug);
        if (!perChainMap.has(key)) {
          perChainMap.set(key, {
            chain: key,
            chainLabel: this.formatChainLabel(key),
            totalWallets: 0,
            serverCustodyWallets: 0,
            selfCustodyWallets: 0,
            depositedUSDC: 0,
            sweptUSDC: 0,
            unsweptUSDC: 0,
            treasuryAddress: null,
            treasuryNativeBalance: null,
            treasuryFloatBalance: null,
            nativeSymbol: null,
            floatToken: null,
          });
        }
        return perChainMap.get(key);
      };

      for (const w of walletStats) {
        const entry = ensureEntry(w.chain);
        entry.totalWallets += Number(w.totalWallets || 0);
        entry.serverCustodyWallets += Number(w.serverCustody || 0);
        entry.selfCustodyWallets += Number(w.selfCustody || 0);
      }

      for (const d of depositStats) {
        const entry = ensureEntry(d.chain);
        entry.depositedUSDC += Number(d.depositedUSDC || 0);
        entry.sweptUSDC += Number(d.sweptUSDC || 0);
        entry.unsweptUSDC += Number(d.unsweptUSDC || 0);
      }

      for (const t of treasuryChains) {
        const entry = ensureEntry(t.chain);
        entry.treasuryAddress = t.treasuryAddress || null;
        entry.treasuryNativeBalance = t.nativeBalance;
        entry.treasuryFloatBalance = t.floatBalance;
        entry.nativeSymbol = t.nativeSymbol;
        entry.floatToken = t.floatToken;
      }

      return successResponse({
        custodyTrack: this.custodyManager.getActiveTrack(),
        chains: Array.from(perChainMap.values()),
        generatedAt: new Date().toISOString(),
      }, 'Custody summary retrieved');
    } catch (err: any) {
      return reply.status(500).send(errorResponse('CUSTODY_SUMMARY_FAILED', err?.message || 'Failed to fetch custody summary', 500));
    }
  };

  public getUserDetail = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const rate = this.rateService.getRateState().currentRateNGN;
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: {
          wallets: true,
          virtualAccounts: true,
          balanceAccounts: true,
          spends: { orderBy: { createdAt: 'desc' }, take: 25 },
          deposits: { orderBy: { createdAt: 'desc' }, take: 25 },
          withdrawals: { orderBy: { createdAt: 'desc' }, take: 25 },
          ledger: { orderBy: { createdAt: 'desc' }, take: 25 }
        }
      });
      if (!user) {
        return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
      }
      const usdcAcct = user.balanceAccounts.find((b) => b.asset === 'USDC');
      const totalSpendNGN = user.spends.reduce((acc, s) => acc + Number(s.amountNGN || 0), 0);
      return successResponse({
        id: user.id,
        fullName: user.fullName || user.email || user.phoneNumber || user.id,
        username: user.username || null,
        avatarUrl: user.avatarUrl || null,
        email: user.email || '',
        phoneNumber: user.phoneNumber || '',
        role: user.role || 'USER',
        status: user.status || 'ACTIVE',
        kycTier: user.kycTier,
        kycStatus: user.kycStatus,
        kycMethod: user.kycMethod || null,
        kycRejectionReason: user.kycRejectionReason || null,
        balanceUSDC: Number(usdcAcct?.availableUSDC || 0),
        reservedUSDC: Number(usdcAcct?.reservedUSDC || 0),
        balancesByAsset: Object.fromEntries(user.balanceAccounts.map((b) => [b.asset, Number(b.availableUSDC || 0)])),
        liveRateNGN: rate,
        totalSpendNGN,
        spendCount: user.spends.length,
        wallets: user.wallets.map((w) => ({ chain: w.chain, address: w.address, custodyType: w.custodyType })),
        virtualAccounts: user.virtualAccounts.map((va) => ({
          bankName: va.bankName,
          accountNumber: va.accountNumber,
          accountName: va.accountName,
          currency: va.currency,
          provider: va.provider,
          routingNumber: va.routingNumber,
          iban: va.iban,
          sortCode: va.sortCode,
          bicSwift: va.bicSwift,
        })),
        recentSpends: user.spends.map((s) => ({
          id: s.id,
          reference: s.reference,
          amountUSDC: Number(s.amountUSDC),
          amountNGN: Number(s.amountNGN),
          currency: s.currency || 'NGN',
          exchangeRateNGN: Number(s.exchangeRateNGN),
          recipientBankCode: s.recipientBankCode,
          recipientAccountNumber: s.recipientAccountNumber,
          recipientAccountName: s.recipientAccountName,
          payoutProvider: s.payoutProvider,
          status: s.status,
          flaggedSuspicious: s.flaggedSuspicious,
          flagReason: s.flagReason,
          createdAt: s.createdAt.toISOString()
        })),
        recentDeposits: user.deposits.map((d) => ({
          id: d.id,
          chain: d.chain,
          token: d.tokenSymbol,
          amount: Number(d.amountUSDC),
          txHash: d.signature,
          status: d.creditStatus,
          createdAt: d.createdAt.toISOString()
        })),
        recentWithdrawals: user.withdrawals.map((w) => ({
          id: w.id,
          reference: w.reference,
          amountUSDC: Number(w.amountUSDC),
          feeUSDC: Number(w.feeUSDC),
          toAddress: w.toAddress,
          chain: w.chain,
          status: w.status,
          txHash: w.txHash || null,
          failureReason: w.failureReason || null,
          createdAt: w.createdAt.toISOString()
        })),
        recentLedger: user.ledger.map((l) => ({
          id: l.id,
          type: l.type,
          amountUSDC: Number(l.amountUSDC),
          resultingBalanceUSDC: Number(l.resultingBalanceUSDC),
          referenceId: l.referenceId,
          createdAt: l.createdAt.toISOString()
        })),
        createdAt: user.createdAt.toISOString(),
        lastActive: user.updatedAt.toISOString()
      });
    } catch (err: any) {
      return reply.status(500).send(errorResponse('USER_DETAIL_ERROR', err?.message || 'Failed to load user detail', 500));
    }
  };

  public updateUserStatus = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const { status, reason } = (request.body || {}) as { status?: string; reason?: string };
    const normalized = String(status || '').toUpperCase();
    if (!['ACTIVE', 'FROZEN', 'SUSPENDED'].includes(normalized)) {
      return reply.status(400).send(errorResponse('INVALID_STATUS', 'Status must be ACTIVE, FROZEN, or SUSPENDED', 400));
    }

    const previous = await prisma.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (!previous) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { status: normalized }
    });

    await this.ledgerService?.refreshUserCache(userId);
    await this.recordAdminAudit(request, {
      action: `USER_STATUS_${normalized}`,
      targetType: 'USER',
      targetId: userId,
      details: {
        oldValue: { status: previous.status },
        newValue: { status: normalized, reason: reason || null },
      }
    });
    return successResponse({ userId: updated.id, status: updated.status }, `User status updated to ${normalized}`);
  };

  public getKycQueue = async (_request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const users = await prisma.user.findMany({
        where: {
          status: { not: 'DELETED' },
          OR: [
            { kycStatus: { in: ['PENDING', 'VERIFIED', 'REJECTED'] } },
            { kycTier: { in: ['TIER_1', 'TIER_2'] } }
          ]
        },
        orderBy: [{ kycStatus: 'asc' }, { updatedAt: 'desc' }],
        take: 100
      });
      return successResponse(
        users.map((u) => ({
          id: u.id,
          userId: u.id,
          userName: u.fullName || u.email || u.phoneNumber || u.id,
          userEmail: u.email || '',
          phoneNumber: u.phoneNumber || '',
          hasBvn: Boolean(u.kycBvnHash),
          hasNin: Boolean(u.kycNinHash),
          kycMethod: u.kycMethod || null,
          requestedTier: u.kycTier === 'TIER_2' ? 'TIER_2' : 'TIER_1',
          currentTier: u.kycTier,
          status: u.kycStatus,
          kycRejectionReason: u.kycRejectionReason || null,
          submittedAt: u.updatedAt.toISOString()
        }))
      );
    } catch (err: any) {
      console.warn('[AdminController] getKycQueue error:', err?.message || err);
      return successResponse([]);
    }
  };

  public submitKycDecision = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const { decision, tier, reason } = (request.body || {}) as {
      decision?: 'VERIFIED' | 'REJECTED';
      tier?: 'UNVERIFIED' | 'TIER_1' | 'TIER_2';
      reason?: string;
    };
    if (!decision || !['VERIFIED', 'REJECTED'].includes(decision)) {
      return reply.status(400).send(errorResponse('INVALID_DECISION', 'Decision must be VERIFIED or REJECTED', 400));
    }

    const previous = await prisma.user.findUnique({
      where: { id: userId },
      select: { kycStatus: true, kycTier: true, email: true, phoneNumber: true, fullName: true, expoPushToken: true },
    });
    if (!previous) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    const nextTier = decision === 'REJECTED' ? 'UNVERIFIED' : (tier || 'TIER_2');
    const rejectionReason = decision === 'REJECTED' ? (reason?.trim() || 'Rejected by compliance review') : null;

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        kycStatus: decision,
        kycTier: nextTier,
        kycRejectionReason: rejectionReason,
      }
    });

    // Refresh LedgerService in-memory cache immediately so new limits apply on the next request
    await this.ledgerService?.refreshUserCache(userId);

    // On approval, trigger VA provisioning if user doesn't have an NGN VA yet
    let provisionedVa = null;
    if (decision === 'VERIFIED' && this.ledgerService) {
      const existingVas = await this.ledgerService.getUserVirtualAccountsAsync(userId);
      if (!existingVas.some((va) => va.currency.toUpperCase() === 'NGN')) {
        try {
          const va = await provisionVirtualAccountForExistingKyc({
            userId,
            email: previous.email || undefined,
            phone: previous.phoneNumber || undefined,
            fullName: previous.fullName || undefined,
            activePaymentProvider: this.paymentRegistry.getActiveProviderId().toUpperCase(),
          });
          await this.ledgerService.addVirtualAccount(userId, {
            accountNumber: va.accountNumber,
            accountName: va.accountName,
            bankName: va.bankName,
            bankCode: va.bankCode,
            currency: 'NGN',
            provider: va.provider,
          });
          provisionedVa = va;
        } catch (err) {
          console.warn(`[AdminController] Auto VA provisioning after KYC approval skipped for ${userId}:`, err instanceof Error ? err.message : err);
        }
      }
    }

    try {
      await prisma.notification.create({
        data: {
          userId: updated.id,
          title: decision === 'VERIFIED' ? 'Identity Verification Approved' : 'Identity Verification Update',
          body:
            decision === 'VERIFIED'
              ? `Your account has been verified to ${nextTier.replace('_', ' ')}. Higher daily limits are now active.`
              : `Your verification could not be approved: ${rejectionReason}`,
          type: 'KYC'
        }
      });
    } catch {}

    if (previous.expoPushToken) {
      void sendPushNotification(
        previous.expoPushToken,
        decision === 'VERIFIED' ? 'KYC_APPROVED' : 'KYC_REJECTED',
        decision === 'VERIFIED' ? { tier: nextTier } : { reason: rejectionReason }
      ).catch(() => {});
    }

    if (previous.email) {
      const subject =
        decision === 'VERIFIED'
          ? 'Your Kudi Identity Verification is Approved'
          : 'Action Required: Kudi Identity Verification Update';
      const bodyHtml =
        decision === 'VERIFIED'
          ? `<p>Hello ${escapeHtml(previous.fullName || 'there')},</p><p>Your Kudi identity verification has been approved (${escapeHtml(nextTier.replace('_', ' '))}). Higher transaction limits are now active on your account.</p>`
          : `<p>Hello ${escapeHtml(previous.fullName || 'there')},</p><p>We could not approve your identity verification: ${escapeHtml(rejectionReason || '')}. Please reopen the Kudi app to resubmit.</p>`;
      void sendTransactionalEmail(previous.email, subject, bodyHtml).catch(() => {});
    }

    await this.recordAdminAudit(request, {
      action: `KYC_${decision}`,
      targetType: 'USER_KYC',
      targetId: userId,
      details: {
        oldValue: { kycStatus: previous.kycStatus, kycTier: previous.kycTier },
        newValue: { kycStatus: updated.kycStatus, kycTier: updated.kycTier, reason: rejectionReason },
      }
    });

    return successResponse(
      {
        userId: updated.id,
        kycStatus: updated.kycStatus,
        kycTier: updated.kycTier,
        kycRejectionReason: updated.kycRejectionReason,
        virtualAccount: provisionedVa,
      },
      `KYC updated to ${decision} (${nextTier})`
    );
  };

  public exportReconciliationCSV = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as {
      from?: string;
      to?: string;
      status?: string;
      provider?: string;
      category?: string;
    };
    const where: Record<string, unknown> = {};
    if (query.from || query.to) {
      const createdAt: Record<string, Date> = {};
      if (query.from) {
        const d = new Date(query.from);
        if (!Number.isNaN(d.getTime())) createdAt.gte = d;
      }
      if (query.to) {
        const d = new Date(query.to);
        if (!Number.isNaN(d.getTime())) createdAt.lte = d;
      }
      if (Object.keys(createdAt).length > 0) where.createdAt = createdAt;
    }
    if (query.status && query.status.trim()) {
      where.status = { equals: query.status.trim(), mode: 'insensitive' };
    }
    if (query.provider && query.provider.trim()) {
      where.payoutProvider = { equals: query.provider.trim(), mode: 'insensitive' };
    }

    const header = [
      'Reference',
      'UserId',
      'Currency',
      'AmountUSDC',
      'ExchangeRateNGN',
      'AmountFiat',
      'Fee',
      'RecipientBankCode',
      'RecipientAccountNumber',
      'RecipientAccountName',
      'Provider',
      'Status',
      'FlaggedSuspicious',
      'Timestamp'
    ];

    let dataRows: string[][] = [];
    try {
      if (!query.category || query.category.toUpperCase() === 'FIAT_PAYOUT') {
        const spends = await prisma.spendTransaction.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 2000
        });
        dataRows = spends.map((tx) => [
          tx.reference,
          tx.userId,
          tx.currency || 'NGN',
          Number(tx.amountUSDC).toFixed(2),
          Number(tx.exchangeRateNGN).toFixed(2),
          Number(tx.amountNGN).toFixed(2),
          Number(tx.feeNGN).toFixed(2),
          tx.recipientBankCode,
          tx.recipientAccountNumber,
          tx.recipientAccountName,
          tx.payoutProvider,
          tx.status,
          String(Boolean(tx.flaggedSuspicious)),
          tx.createdAt.toISOString()
        ]);
      }
    } catch (err: any) {
      console.warn('[AdminController] exportReconciliationCSV DB query failed:', err?.message || err);
    }

    const csvContent = [header, ...dataRows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    await this.recordAdminAudit(request, {
      action: 'RECONCILIATION_CSV_EXPORT',
      targetType: 'COMPLIANCE',
      targetId: 'reconciliation_csv',
      details: {
        rowCount: dataRows.length,
        from: query.from || null,
        to: query.to || null,
        status: query.status || null,
        provider: query.provider || null,
        category: query.category || null,
      }
    });

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="kudi_compliance_audit.csv"')
      .send(csvContent);
  };

  public getBroadcasts = async (_request: FastifyRequest, _reply: FastifyReply) => {
    let broadcasts: Array<Record<string, unknown>> = [];
    try {
      const config = await prisma.appConfig.findUnique({ where: { key: ADMIN_BROADCASTS_CONFIG_KEY } });
      if (config?.value) {
        const parsed = JSON.parse(config.value);
        if (Array.isArray(parsed)) broadcasts = parsed;
      }
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch broadcast history:', err?.message || err);
    }

    return successResponse(broadcasts, 'Broadcast history retrieved');
  };

  public sendBroadcast = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (request.body || {}) as {
      title?: unknown;
      body?: unknown;
      audience?: unknown;
      channel?: unknown;
      route?: unknown;
    };

    const title = typeof rawBody.title === 'string' ? rawBody.title.trim() : '';
    const messageBody = typeof rawBody.body === 'string' ? rawBody.body.trim() : '';
    if (!title || !messageBody) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_BODY', 'Fields "title" and "body" are required non-empty strings', 400));
    }

    let route: string | undefined;
    if (rawBody.route !== undefined && rawBody.route !== null && rawBody.route !== '') {
      if (typeof rawBody.route !== 'string') {
        return reply
          .status(400)
          .send(errorResponse('INVALID_BODY', 'Field "route" must be a string starting with "/" and at most 120 characters', 400));
      }
      const trimmedRoute = rawBody.route.trim();
      if (trimmedRoute.length > 0) {
        if (!trimmedRoute.startsWith('/') || trimmedRoute.length > 120) {
          return reply
            .status(400)
            .send(errorResponse('INVALID_BODY', 'Field "route" must start with "/" and be at most 120 characters', 400));
        }
        route = trimmedRoute;
      }
    }

    const rawAudience =
      typeof rawBody.audience === 'string' && rawBody.audience.trim()
        ? rawBody.audience.trim().toUpperCase()
        : 'ALL';
    if (!VALID_BROADCAST_AUDIENCES.includes(rawAudience as BroadcastAudience)) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_BODY', `Field "audience" must be one of: ${VALID_BROADCAST_AUDIENCES.join(', ')}`, 400));
    }
    const audience = rawAudience as BroadcastAudience;

    const rawChannel =
      typeof rawBody.channel === 'string' && rawBody.channel.trim()
        ? rawBody.channel.trim().toUpperCase()
        : 'PUSH';
    if (!VALID_BROADCAST_CHANNELS.includes(rawChannel as BroadcastChannel)) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_BODY', `Field "channel" must be one of: ${VALID_BROADCAST_CHANNELS.join(', ')}`, 400));
    }
    const channel = rawChannel as BroadcastChannel;

    const activeFilter = { status: { notIn: ['SUSPENDED', 'DELETED'] } };
    const userWhere =
      audience === 'TIER_2'
        ? { ...activeFilter, kycTier: 'TIER_2' as const }
        : audience === 'ACTIVE_DEPOSITORS'
          ? { ...activeFilter, deposits: { some: {} } }
          : activeFilter;

    const targetUsers = await prisma.user.findMany({
      where: userWhere,
      select: { id: true, email: true, fullName: true, expoPushToken: true },
    });

    const broadcastId = `bc_${randomUUID()}`;
    const sentAt = new Date().toISOString();

    if (targetUsers.length > 0) {
      await prisma.notification.createMany({
        data: targetUsers.map((user) => ({
          userId: user.id,
          type: 'ADMIN_BROADCAST',
          title,
          body: messageBody,
          read: false,
          data: JSON.stringify({ audience, channel, broadcastId, ...(route ? { route } : {}) }),
        })),
      });
    }

    let pushSent = 0;
    let pushFailed = 0;
    let emailSent = 0;
    let emailFailed = 0;

    if (channel === 'PUSH') {
      const tokens = targetUsers
        .map((u) => u.expoPushToken)
        .filter((t): t is string => typeof t === 'string' && t.length > 0);
      const pushResult = await sendBulkPushNotifications(tokens, title, messageBody, {
        type: 'ADMIN_BROADCAST',
        broadcastId,
        ...(route ? { route } : {}),
      });
      pushSent = pushResult.sent;
      pushFailed = pushResult.failed;
    } else if (channel === 'EMAIL') {
      const recipients = targetUsers.filter(
        (u): u is typeof u & { email: string } =>
          typeof u.email === 'string' && u.email.includes('@') && !u.email.endsWith('@kudi.app')
      );
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; background: #0d0e12; color: #ffffff; border-radius: 14px;">
          <h2 style="margin-top: 0;">${escapeHtml(title)}</h2>
          <div style="color: #d1d5db; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(messageBody)}</div>
          <p style="color: #6b7280; font-size: 12px; margin-top: 24px;">Kudi Financial Announcement</p>
        </div>
      `;
      // Bounded batches of 10 so we don't overwhelm SMTP/Resend
      for (let i = 0; i < recipients.length; i += 10) {
        const batch = recipients.slice(i, i + 10);
        const results = await Promise.all(
          batch.map((u) => sendTransactionalEmail(u.email, title, htmlBody, messageBody).catch(() => false))
        );
        for (const ok of results) {
          if (ok) emailSent += 1;
          else emailFailed += 1;
        }
      }
    }

    const targetedUsers = targetUsers.length;
    const deliveredCount =
      channel === 'PUSH' ? pushSent : channel === 'EMAIL' ? emailSent : targetedUsers;

    const record = {
      id: broadcastId,
      title,
      body: messageBody,
      audience,
      channel,
      ...(route ? { route } : {}),
      sentAt,
      targetedUsers,
      pushSent,
      pushFailed,
      emailSent,
      emailFailed,
      deliveredCount,
    };

    try {
      const existing = await prisma.appConfig.findUnique({ where: { key: ADMIN_BROADCASTS_CONFIG_KEY } });
      let history: Array<Record<string, unknown>> = [];
      if (existing?.value) {
        try {
          const parsed = JSON.parse(existing.value);
          if (Array.isArray(parsed)) history = parsed;
        } catch {}
      }
      const nextHistory = [record, ...history].slice(0, 50);
      await prisma.appConfig.upsert({
        where: { key: ADMIN_BROADCASTS_CONFIG_KEY },
        update: { value: JSON.stringify(nextHistory) },
        create: { key: ADMIN_BROADCASTS_CONFIG_KEY, value: JSON.stringify(nextHistory) },
      });
    } catch (err: any) {
      console.warn('[AdminController] Failed to persist broadcast history:', err?.message || err);
    }

    await this.recordAdminAudit(request, {
      action: 'ADMIN_BROADCAST',
      targetType: 'BROADCAST',
      targetId: broadcastId,
      details: {
        title,
        audience,
        channel,
        ...(route ? { route } : {}),
        targetedUsers,
        pushSent,
        pushFailed,
        emailSent,
        emailFailed,
        deliveredCount,
      },
    });

    return successResponse(record, 'Broadcast sent successfully');
  };

  private handleChainError(reply: FastifyReply, err: unknown, fallbackMessage: string) {
    if (err instanceof ChainRegistryError) {
      return reply.status(err.statusCode).send(errorResponse(err.code, err.message, err.statusCode));
    }
    const message = err instanceof Error ? err.message : fallbackMessage;
    return reply.status(500).send(errorResponse('CHAIN_REGISTRY_ERROR', message, 500));
  }

  public getChains = async (_request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    try {
      const chains = await this.chainRegistryService.getAllChains();
      const enabledChainIds = chains.filter((c) => c.enabled).map((c) => c.id);
      const mode: ChainMode = enabledChainIds.length === 1 ? 'SINGLE' : 'MULTI';
      return successResponse({ chains, mode, enabledChainIds }, 'Chains retrieved');
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to fetch chains');
    }
  };

  public addChain = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const body = (request.body || {}) as AddEvmChainInput;
    try {
      const chain = await this.chainRegistryService.addEvmChain(body);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_ADD',
        targetType: 'CHAIN_REGISTRY',
        targetId: chain.id,
        details: {
          oldValue: null,
          newValue: {
            id: chain.id,
            name: chain.name,
            evmChainId: chain.evmChainId,
            tokenSymbol: chain.tokenSymbol,
            tokenContractAddress: chain.tokenContractAddress,
            tokenDecimals: chain.tokenDecimals,
            enabled: chain.enabled,
            depositsEnabled: chain.depositsEnabled,
            withdrawalsEnabled: chain.withdrawalsEnabled,
          },
        }
      });
      return reply.status(201).send(successResponse({ chain, chains }, `Chain "${chain.name}" added`));
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to add chain');
    }
  };

  public toggleChain = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId } = request.params as { chainId: string };
    const patch = (request.body || {}) as ToggleChainPatch;
    try {
      const oldChain = await this.chainRegistryService.getChainById(chainId);
      const chain = await this.chainRegistryService.toggleChain(chainId, patch);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_TOGGLE',
        targetType: 'CHAIN_REGISTRY',
        targetId: chain.id,
        details: {
          oldValue: oldChain
            ? { enabled: oldChain.enabled, depositsEnabled: oldChain.depositsEnabled, withdrawalsEnabled: oldChain.withdrawalsEnabled }
            : null,
          newValue: { enabled: chain.enabled, depositsEnabled: chain.depositsEnabled, withdrawalsEnabled: chain.withdrawalsEnabled },
        }
      });
      return successResponse({ chain, chains }, `Chain "${chain.id}" updated`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to update chain');
    }
  };

  /**
   * PATCH /api/v1/admin/chains/:chainId — Full chain config editor & toggle (SRS FR-2.8).
   */
  public updateChain = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId } = request.params as { chainId: string };
    const patch = (request.body || {}) as UpdateChainInput;
    try {
      const { previous, updated } = await this.chainRegistryService.updateChain(chainId, patch);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_UPDATE',
        targetType: 'CHAIN_REGISTRY',
        targetId: updated.id,
        details: {
          oldValue: {
            name: previous.name,
            rpcUrl: previous.rpcUrl,
            rpcUrlFallback: previous.rpcUrlFallback ?? null,
            tokenContractAddress: previous.tokenContractAddress,
            treasuryAddress: previous.treasuryAddress,
            confirmationThreshold: previous.confirmationThreshold,
            explorerTxUrlTemplate: previous.explorerTxUrlTemplate,
            minDeposit: previous.minDeposit ?? null,
            enabled: previous.enabled,
            depositsEnabled: previous.depositsEnabled,
            withdrawalsEnabled: previous.withdrawalsEnabled,
          },
          newValue: {
            name: updated.name,
            rpcUrl: updated.rpcUrl,
            rpcUrlFallback: updated.rpcUrlFallback ?? null,
            tokenContractAddress: updated.tokenContractAddress,
            treasuryAddress: updated.treasuryAddress,
            confirmationThreshold: updated.confirmationThreshold,
            explorerTxUrlTemplate: updated.explorerTxUrlTemplate,
            minDeposit: updated.minDeposit ?? null,
            enabled: updated.enabled,
            depositsEnabled: updated.depositsEnabled,
            withdrawalsEnabled: updated.withdrawalsEnabled,
          },
        }
      });
      return successResponse({ chain: updated, chains }, `Chain "${updated.id}" updated`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to update chain');
    }
  };

  public setChainMode = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const body = (request.body || {}) as {
      mode?: ChainMode;
      chainId?: string;
      enabledChainIds?: string[];
    };
    const mode = typeof body.mode === 'string' ? (body.mode.trim().toUpperCase() as ChainMode) : ('' as ChainMode);
    try {
      const oldChains = await this.chainRegistryService.getAllChains();
      const oldEnabled = oldChains.filter((c) => c.enabled).map((c) => c.id);
      const chains = await this.chainRegistryService.setChainMode(mode, body.chainId, body.enabledChainIds);
      const enabledChainIds = chains.filter((c) => c.enabled).map((c) => c.id);
      await this.recordAdminAudit(request, {
        action: 'CHAIN_MODE_UPDATE',
        targetType: 'CHAIN_REGISTRY',
        targetId: 'chain_registry',
        details: {
          oldValue: { enabledChainIds: oldEnabled },
          newValue: { mode, chainId: body.chainId ?? null, enabledChainIds },
        }
      });
      return successResponse({ mode, chains, enabledChainIds }, `Chain mode set to ${mode}`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to set chain mode');
    }
  };

  public deleteChain = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId } = request.params as { chainId: string };
    try {
      const deleted = await this.chainRegistryService.deleteCustomChain(chainId);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_DELETE',
        targetType: 'CHAIN_REGISTRY',
        targetId: deleted.id,
        details: {
          oldValue: { id: deleted.id, name: deleted.name, evmChainId: deleted.evmChainId ?? null },
          newValue: null,
        }
      });
      return successResponse({ deleted, chains }, `Custom chain "${deleted.id}" deleted`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to delete chain');
    }
  };

  public toggleChainToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId, symbol } = request.params as { chainId: string; symbol: string };
    const patch = (request.body || {}) as {
      enabled?: boolean;
      depositsEnabled?: boolean;
      withdrawalsEnabled?: boolean;
    };
    try {
      const chain = await this.chainRegistryService.toggleChainToken(chainId, symbol, patch);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_TOKEN_TOGGLE',
        targetType: 'CHAIN_REGISTRY',
        targetId: `${chain.id}:${symbol.toUpperCase()}`,
        details: { chainId: chain.id, symbol: symbol.toUpperCase(), patch }
      });
      return successResponse({ chain, chains }, `Token "${symbol.toUpperCase()}" on ${chain.name} updated`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to update chain token');
    }
  };

  public addChainToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId } = request.params as { chainId: string };
    const body = (request.body || {}) as {
      symbol: string;
      name?: string;
      contractAddress: string;
      decimals?: number;
      logoUrl?: string;
      enabled?: boolean;
      depositsEnabled?: boolean;
      withdrawalsEnabled?: boolean;
      skipRpcCheck?: boolean;
    };
    try {
      const chain = await this.chainRegistryService.addChainToken(chainId, body);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_TOKEN_ADD',
        targetType: 'CHAIN_REGISTRY',
        targetId: `${chain.id}:${(body.symbol || '').toUpperCase()}`,
        details: { chainId: chain.id, symbol: body.symbol, contractAddress: body.contractAddress }
      });
      return reply.status(201).send(successResponse({ chain, chains }, `Added ${body.symbol.toUpperCase()} to ${chain.name}`));
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to add token to chain');
    }
  };

  public removeChainToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!this.chainRegistryService) {
      return reply.status(503).send(errorResponse('SERVICE_UNAVAILABLE', 'Chain registry service not initialized', 503));
    }
    const { chainId, symbol } = request.params as { chainId: string; symbol: string };
    try {
      const chain = await this.chainRegistryService.removeChainToken(chainId, symbol);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_TOKEN_DELETE',
        targetType: 'CHAIN_REGISTRY',
        targetId: `${chain.id}:${symbol.toUpperCase()}`,
        details: { chainId: chain.id, symbol: symbol.toUpperCase() }
      });
      return successResponse({ chain, chains }, `Removed ${symbol.toUpperCase()} from ${chain.name}`);
    } catch (err) {
      return this.handleChainError(reply, err, 'Failed to remove token from chain');
    }
  };
}
