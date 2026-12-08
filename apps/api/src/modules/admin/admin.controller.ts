import { randomUUID } from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { CustodyManager, getDripTuning, resolveGasPaymentMode, SelfCustodyProvider, StellarProvider } from '@kudi/chains';
import { PaymentProviderRegistry, GlobalFiatProviderRegistry } from '@kudi/payment-providers';
import { GlobalFiatCurrency, GlobalFiatProviderId, PaymentProviderId } from '@kudi/types';
import { RateService } from '../../services/rateService';
import { errorResponse, successResponse } from '../../utils/response';
import { prisma } from '@kudi/database';
import { getAuthenticatedUser } from '../../utils/authGuards';
import { MaintenanceService } from '../../services/maintenanceService';
import { LedgerService } from '../../services/ledgerService';
import {
  AddEvmChainInput,
  ChainMode,
  ChainRegistryError,
  ChainRegistryService,
  ToggleChainPatch
} from '../../services/chainRegistryService';
import { getIdentityProviderStatus, IDENTITY_PROVIDER_CONFIG_KEY } from '../../lib/identityVerification';
import { sendBulkPushNotifications } from '../../lib/notifications';
import {
  getFeeConfig as loadFeeConfigFromDb,
  updateFeeConfig as saveFeeConfigToDb,
  type FeeConfig
} from '../../services/feeConfigService';

const ADMIN_BROADCASTS_CONFIG_KEY = 'admin_broadcasts';
const VALID_BROADCAST_AUDIENCES = ['ALL', 'TIER_2', 'ACTIVE_DEPOSITORS'] as const;
const VALID_BROADCAST_CHANNELS = ['PUSH', 'EMAIL', 'IN_APP'] as const;
type BroadcastAudience = (typeof VALID_BROADCAST_AUDIENCES)[number];
type BroadcastChannel = (typeof VALID_BROADCAST_CHANNELS)[number];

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

  private async recordAdminAudit(request: FastifyRequest, params: { action: string; targetType: string; targetId: string; details?: Record<string, unknown> }): Promise<string | null> {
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
      // Table may not exist in lean dev DBs — audit is best-effort here.
      return null;
    }
  }

  private async upsertOperatorAlert(params: { type: string; severity: string; title: string; body: string; reference?: string; metadata?: Record<string, unknown> }): Promise<void> {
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

  public getCurrentRates = async (request: FastifyRequest, reply: FastifyReply) => {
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
    const { newRateNGN } = request.body as { newRateNGN: number };
    if (!newRateNGN || newRateNGN <= 0) {
      return reply.status(400).send(errorResponse('INVALID_RATE', 'Rate must be a positive number', 400));
    }
    const state = this.rateService.setRateOverride(newRateNGN);
    await this.recordAdminAudit(request, {
      action: 'RATE_OVERRIDE',
      targetType: 'RATE_ENGINE',
      targetId: 'USD_NGN',
      details: { newRateNGN }
    });
    return successResponse({ rateState: state });
  };

  public clearRateOverride = async (request: FastifyRequest, _reply: FastifyReply) => {
    const state = await this.rateService.clearRateOverride();
    await this.recordAdminAudit(request, {
      action: 'RATE_OVERRIDE_CLEAR',
      targetType: 'RATE_ENGINE',
      targetId: 'USD_NGN',
      details: { restoredRateNGN: state.currentRateNGN }
    });
    return successResponse({ rateState: state }, 'Manual rate override cleared; live oracle resumed');
  };

  public updateRateSpread = async (request: FastifyRequest, reply: FastifyReply) => {
    const { spreadPercentage } = request.body as { spreadPercentage?: number };
    if (typeof spreadPercentage !== 'number' || !Number.isFinite(spreadPercentage) || spreadPercentage < 0 || spreadPercentage > 15) {
      return reply.status(400).send(errorResponse('INVALID_SPREAD', 'spreadPercentage must be a number between 0 and 15', 400));
    }
    const state = this.rateService.setSpreadPercentage(spreadPercentage);
    try {
      await prisma.appConfig.upsert({
        where: { key: 'rate_spread_pct' },
        update: { value: JSON.stringify({ spreadPercentage, updatedAt: new Date().toISOString() }) },
        create: { key: 'rate_spread_pct', value: JSON.stringify({ spreadPercentage, updatedAt: new Date().toISOString() }) }
      });
    } catch (err: any) {
      console.warn('[AdminController] Failed to persist rate spread:', err?.message || err);
    }
    await this.recordAdminAudit(request, {
      action: 'RATE_SPREAD_UPDATE',
      targetType: 'RATE_ENGINE',
      targetId: 'spread_margin',
      details: { spreadPercentage, resultingRateNGN: state.currentRateNGN }
    });
    return successResponse({ rateState: state, spreadMarginPct: state.spreadPercentage }, 'Rate spread updated');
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
      blendedMarketRate: state.rawP2PRateNGN || state.currentRateNGN,
      binanceP2PRate: latest ? latest.bidRate : state.rawP2PRateNGN || state.currentRateNGN,
      bybitP2PRate: latest ? latest.askRate : state.rawP2PRateNGN || state.currentRateNGN,
      spreadMarginPct: state.spreadPercentage,
      isOverridden: state.isManualOverride,
      isStale: state.isStale,
      source: latest?.source || 'live-oracle',
      lastPolledAt: state.lastUpdated,
      history: history.reverse()
    });
  };

  public getConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    return successResponse({
      activePaymentProvider: this.paymentRegistry.getActiveProviderId(),
      custodyTrack: this.custodyManager.getActiveTrack(),
      failoverOrder: this.paymentRegistry.getFailoverOrder(),
      rateState: this.rateService.getRateState(),
      treasuryAddresses: {
        solana: process.env.KUDI_TREASURY_SOLANA_ADDRESS || 'KudiTreasurySolanaDevnet11111111111111111111',
        monad: process.env.KUDI_TREASURY_EVM_ADDRESS || '0xKudiTreasuryMonadMetropolisTestnet000'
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
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch maintenance config:', err?.message || err);
    }

    return successResponse(maintenance, 'Maintenance mode config retrieved');
  };

  public setMaintenanceConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { enabled?: boolean; message?: string; estimatedMinutes?: number | null };
    if (typeof body?.enabled !== 'boolean') {
      return reply.status(400).send(errorResponse('INVALID_BODY', 'Field "enabled" is required as boolean', 400));
    }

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
      details: { ...updated }
    });

    return successResponse(updated, 'Maintenance mode updated');
  };

  /**
   * GET /api/v1/admin/config/identity-provider — active identity verification
   * provider (Dojah / Sumsub) plus per-provider credential status.
   */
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

  /**
   * POST /api/v1/admin/config/identity-provider — switch the identity
   * verification provider used for all new KYC checks (Dojah | Sumsub).
   * Persisted in AppConfig and written to the admin audit log.
   */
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
      details: { provider, previous: previous.selected ?? null }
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
      const config = await prisma.appConfig.findUnique({
        where: { key: 'sweep_config' }
      });
      if (config?.value) {
        try {
          const parsed = JSON.parse(config.value);
          const storedGasMode = parsed.gasPaymentMode === 'TREASURY_FEE_PAYER'
            ? parsed.gasPaymentMode
            : 'TREASURY_FEE_PAYER';
          sweepConfig = {
            mode: parsed.mode || 'AUTO',
            gasPaymentMode: storedGasMode,
            effectiveMode: resolveGasPaymentMode(parsed.gasPaymentMode),
            updatedAt: parsed.updatedAt || config.updatedAt?.toISOString?.() || null
          };
        } catch {}
      }
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch sweep config:', err?.message || err);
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

    // Read the previous config first so the response can carry a
    // previous → new confirmation receipt.
    let previous = { mode: 'AUTO', gasPaymentMode: 'TREASURY_FEE_PAYER', updatedAt: null as string | null };
    try {
      const stored = await prisma.appConfig.findUnique({ where: { key: 'sweep_config' } });
      if (stored?.value) {
        try {
          const parsed = JSON.parse(stored.value);
          previous = {
            mode: parsed.mode || 'AUTO',
            gasPaymentMode: validGasPaymentModes.includes(parsed.gasPaymentMode) ? parsed.gasPaymentMode : 'TREASURY_FEE_PAYER',
            updatedAt: parsed.updatedAt || stored.updatedAt?.toISOString?.() || null
          };
        } catch {}
      }
    } catch {}

    // gasPaymentMode is required-or-preserved: must be TREASURY_FEE_PAYER
    let gasPaymentMode: string = 'TREASURY_FEE_PAYER';
    if (body.gasPaymentMode !== undefined) {
      if (!validGasPaymentModes.includes(body.gasPaymentMode)) {
        return reply.status(400).send(errorResponse('INVALID_BODY', `Field "gasPaymentMode" must be one of: ${validGasPaymentModes.join(', ')}`, 400));
      }
      gasPaymentMode = body.gasPaymentMode;
    }

    const payload = {
      mode: body.mode,
      gasPaymentMode,
      updatedAt: new Date().toISOString()
    };
    const configValue = JSON.stringify(payload);

    await prisma.appConfig.upsert({
      where: { key: 'sweep_config' },
      update: { value: configValue },
      create: { key: 'sweep_config', value: configValue }
    });

    const effectiveMode = resolveGasPaymentMode(gasPaymentMode);
    const actor = getAuthenticatedUser(request);
    const changedBy = actor?.email ?? (request.headers['x-admin-key'] ? 'admin-key' : 'unknown');
    const auditId = await this.recordAdminAudit(request, {
      action: 'SWEEP_CONFIG_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'sweep_config',
      details: { ...payload, effectiveMode, previous, changedBy }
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

  /**
   * GET /api/admin/settings — Returns system-wide settings including
   * real treasury addresses sourced from environment variables and the
   * latest AdminAuditLog rows (newest first, max 50).
   */
  public getSystemSettings = async (_request: FastifyRequest, _reply: FastifyReply) => {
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
    let maintenanceMode = false;
    let autoFailoverEnabled = true;
    let maxDailySpendLimitNGN = 5000000;
    let tier1DailyLimitNGN = 50000;
    try {
      const configs = await prisma.appConfig.findMany({
        where: { key: { in: ['maintenance', 'compliance_limits', 'payout_failover_config'] } }
      });
      for (const cfg of configs) {
        try {
          const parsed = JSON.parse(cfg.value);
          if (cfg.key === 'maintenance') maintenanceMode = Boolean(parsed?.enabled);
          if (cfg.key === 'compliance_limits') {
            if (typeof parsed?.tier2DailyLimitNGN === 'number') maxDailySpendLimitNGN = parsed.tier2DailyLimitNGN;
            if (typeof parsed?.tier1DailyLimitNGN === 'number') tier1DailyLimitNGN = parsed.tier1DailyLimitNGN;
          }
          if (cfg.key === 'payout_failover_config' && typeof parsed?.autoFailoverEnabled === 'boolean') {
            autoFailoverEnabled = parsed.autoFailoverEnabled;
          }
        } catch {
          // ignore parse error
        }
      }
    } catch (err: any) {
      console.warn('[AdminController] Failed to fetch AppConfig settings:', err?.message || err);
    }

    return successResponse({
      maintenanceMode,
      autoFailoverEnabled,
      maxDailySpendLimitNGN,
      tier1DailyLimitNGN,
      rateSpreadToleranceBps: Math.round(this.rateService.getRateState().spreadPercentage * 100),
      treasuryAddresses: {
        solana: process.env.KUDI_TREASURY_SOLANA_ADDRESS || '',
        monad: process.env.KUDI_TREASURY_EVM_ADDRESS || process.env.KUDI_MONAD_TREASURY_ADDRESS || ''
      },
      health: {
        fastifyApi: 'HEALTHY',
        postgresPrisma: 'HEALTHY',
        redisBullmq: 'HEALTHY',
        monadMetropolisRpc: 'HEALTHY',
        solanaRpc: 'HEALTHY'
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
      const updated = await saveFeeConfigToDb(body);
      await this.recordAdminAudit(request, {
        action: 'FEE_CONFIG_UPDATE',
        targetType: 'SYSTEM_CONFIG',
        targetId: 'fee_config',
        details: updated as unknown as Record<string, unknown>
      });
      return successResponse(updated, 'Withdrawal fee configuration updated');
    } catch (err: any) {
      return reply.status(400).send(errorResponse('FEE_CONFIG_UPDATE_FAILED', err?.message || 'Failed to update fee config', 400));
    }
  };

  public updateComplianceLimits = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { tier1DailyLimitNGN?: number; tier2DailyLimitNGN?: number };
    const tier2 = Number(body?.tier2DailyLimitNGN);
    const tier1 = body?.tier1DailyLimitNGN !== undefined ? Number(body.tier1DailyLimitNGN) : 50000;
    if (!Number.isFinite(tier2) || tier2 <= 0 || !Number.isFinite(tier1) || tier1 <= 0) {
      return reply.status(400).send(errorResponse('INVALID_LIMITS', 'Daily limits must be positive numbers', 400));
    }
    const payload = { tier1DailyLimitNGN: tier1, tier2DailyLimitNGN: tier2, updatedAt: new Date().toISOString() };
    await prisma.appConfig.upsert({
      where: { key: 'compliance_limits' },
      update: { value: JSON.stringify(payload) },
      create: { key: 'compliance_limits', value: JSON.stringify(payload) }
    });
    await this.recordAdminAudit(request, {
      action: 'COMPLIANCE_LIMITS_UPDATE',
      targetType: 'SYSTEM_CONFIG',
      targetId: 'compliance_limits',
      details: payload
    });
    return successResponse(payload, 'Compliance daily limits updated');
  };

  public updateFailoverConfig = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { autoFailoverEnabled?: boolean; failoverOrder?: string[] };
    if (typeof body?.autoFailoverEnabled !== 'boolean') {
      return reply.status(400).send(errorResponse('INVALID_BODY', 'autoFailoverEnabled boolean is required', 400));
    }
    const payload = {
      autoFailoverEnabled: body.autoFailoverEnabled,
      failoverOrder: Array.isArray(body.failoverOrder) ? body.failoverOrder : this.paymentRegistry.getFailoverOrder(),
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
      details: payload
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
        SET status = 'RESOLVED', "updatedAt" = NOW()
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

  public testChainRpc = async (request: FastifyRequest, reply: FastifyReply) => {
    const { rpcUrl, expectedChainId } = request.body as { rpcUrl?: string; expectedChainId?: number };
    if (!rpcUrl || !/^https?:\/\//i.test(rpcUrl)) {
      return reply.status(400).send(errorResponse('INVALID_RPC_URL', 'A valid http(s) rpcUrl is required', 400));
    }
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(rpcUrl, {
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

  /**
   * Drip failure causes surfaced as UI chips. GasDrip rows carry no error
   * column — classification matches on the stored trigger/status text where
   * available and falls back to the broadcast status:
   * - TIMEOUT (broadcast but unconfirmed before timeout) → RPC_TIMEOUT
   * - BROADCAST with no cause keywords → UNKNOWN
   */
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

  /**
   * GET /api/admin/drips?chain=solana|monad&limit=50
   * Treasury native-gas drip ledger (GasDrip rows, newest first) plus 24h
   * header totals: count / confirmed / failed / pending and native spent
   * per chain. `limit` defaults to 50, capped at 200.
   */
  public getDrips = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as { chain?: string; limit?: string };
    let limit = parseInt(Array.isArray(query.limit) ? query.limit[0] : query.limit || '50', 10);
    if (!Number.isFinite(limit)) limit = 50;
    limit = Math.min(Math.max(limit, 1), 200);

    const chainParam = String(Array.isArray(query.chain) ? query.chain[0] : query.chain || '').toLowerCase();
    let chain: string | null = null;
    if (chainParam) {
      if (chainParam !== 'solana' && chainParam !== 'monad') {
        return reply.status(400).send(errorResponse('INVALID_CHAIN', 'Query "chain" must be one of: solana, monad', 400));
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
        COALESCE(SUM(CASE WHEN chain = 'monad' THEN "amountNative" ELSE 0 END), 0)::float AS "monadSpent"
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
          monad: Number(t.monadSpent || 0)
        }
      }
    }, 'Drip ledger retrieved');
  };

  /**
   * GET /api/admin/treasury
   * Per-chain treasury runway: native balance (SOL/MON) + stablecoin float
   * (USDC/AUSD) read through the same SelfCustodyProvider.getWalletBalance
   * code path sweeps use, plus the configured drip amount/threshold (same
   * env + defaults as the backend drip tuning), computed dripsRemaining and
   * a low-runway flag (native < 2× drip amount). RPC failures degrade to
   * null balances with an error string — never secrets, never thrown.
   */
  public getTreasury = async (_request: FastifyRequest, _reply: FastifyReply) => {
    let tuning: { solDripAmount: number; solMinBalance: number; monDripAmount: number; monMinBalance: number };
    try {
      tuning = getDripTuning();
    } catch (err: any) {
      return successResponse({
        chains: [],
        error: `Invalid drip tuning env: ${err?.message || err}`
      }, 'Treasury snapshot retrieved with errors');
    }

    const provider = new SelfCustodyProvider();
    const specs = [
      {
        chain: 'solana',
        nativeSymbol: 'SOL',
        treasuryAddress: process.env.KUDI_TREASURY_SOLANA_ADDRESS || '',
        floatToken: 'USDC',
        floatTokenAddress: process.env.USDC_MINT_ADDRESS || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
        dripAmount: tuning.solDripAmount,
        dripThreshold: tuning.solMinBalance
      },
      {
        chain: 'monad',
        nativeSymbol: 'MON',
        treasuryAddress: process.env.KUDI_TREASURY_EVM_ADDRESS || process.env.KUDI_MONAD_TREASURY_ADDRESS || '',
        floatToken: 'AUSD',
        floatTokenAddress: process.env.AUSD_TOKEN_ADDRESS || '',
        dripAmount: tuning.monDripAmount,
        dripThreshold: tuning.monMinBalance
      },
      {
        chain: 'stellar',
        nativeSymbol: 'XLM',
        treasuryAddress: process.env.KUDI_TREASURY_STELLAR_ADDRESS || '',
        floatToken: 'USDC',
        floatTokenAddress:
          process.env.STELLAR_USDC_ISSUER ||
          (process.env.STELLAR_NETWORK === 'public'
            ? 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
            : 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
        dripAmount: 1.5, // CAP-33 reserve per sponsored user wallet
        dripThreshold: 15
      }
    ];

    const stellarProvider = new StellarProvider({
      gasWalletId: process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
      gasWalletPubkey: process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
      network: process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet',
      horizonUrl: process.env.STELLAR_HORIZON_URL
    });

    const chains = await Promise.all(specs.map(async (spec) => {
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
            // Both swept stablecoins are 6-decimal (USDC SPL, AUSD ERC-20).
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

    return successResponse({ chains }, 'Treasury snapshot retrieved');
  };

  public getPayoutRails = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const activeId = this.paymentRegistry.getActiveProviderId(); // 'squad', 'bachs'
    const rails = [
      {
        id: 'SQUAD',
        name: 'Squad GTCO Payout',
        active: activeId === 'squad',
        balanceNGN: 25100000,
        latencyMs: 510,
        successRate: 98.9,
        supportedRails: ['GTCO Priority Rail', 'NIP Interbank', 'Dedicated Virtual Accounts']
      },
      {
        id: 'BACHS',
        name: 'Bachs Virtual Accounts',
        active: activeId === 'bachs',
        balanceNGN: 15000000,
        latencyMs: 250,
        successRate: 99.5,
        supportedRails: ['Virtual Accounts', 'Bank Transfer', 'Local Payment Methods']
      }
    ];
    return successResponse(rails);
  };

  public setActiveProvider = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { providerId } = request.body as { providerId: PaymentProviderId | string };
    const normalized = (typeof providerId === 'string' ? providerId.toLowerCase() : providerId) as PaymentProviderId;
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
      await prisma.providerConfiguration.updateMany({
        where: { provider: { not: normalized } },
        data: { priority: 2 }
      });
      await prisma.adminAuditLog.create({
        data: {
          actorEmail: (request as any).user?.email || 'admin@kudi.app',
          action: 'FAILOVER_SWITCH',
          targetType: 'PAYMENT_RAIL',
          targetId: normalized,
          details: `Switched primary payout rail to ${normalized.toUpperCase()}`
        }
      });
    } catch (err: any) {
      console.warn('[AdminController] DB persist error for active provider:', err?.message || err);
    }

    return successResponse({
      activeProviderId: normalized.toUpperCase(),
      activeProvider: normalized,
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
        details: { currency, providerId },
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
    if (value === 'solana') return 'Solana';
    if (value === 'monad' || value === 'monad-testnet') return 'Monad Testnet';
    return value;
  }

  public getDeposits = async (request: FastifyRequest, reply: FastifyReply) => {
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
      // Genuine server-key presence across BOTH the Deposit row and the
      // joined Wallet row. Float Model is active ONLY when neither carries a
      // privyWalletId — a missing key on one side alone is not proof.
      walletCustody: (row.privyWalletId || row.walletPrivyWalletId) ? 'SERVER_CUSTODY' : 'NO_SERVER_KEY',
      walletCustodyType: row.walletCustodyType || null,
      createdAt: row.createdAt?.toISOString?.() || row.createdAt
    })));
  };

  public getSweepHealth = async (request: FastifyRequest, reply: FastifyReply) => {
    const summaryRows: any[] = await prisma.$queryRaw`
      SELECT
        COALESCE(SUM(CASE WHEN "cashOutStatus" = 'PENDING' THEN "amountUSDC" ELSE 0 END), 0) AS "pendingUSDC",
        COALESCE(SUM(CASE WHEN "cashOutStatus" = 'PENDING' THEN "amountUSDC" ELSE 0 END), 0) AS "processingUSDC",
        COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0) AS "sweptUSDC",
        COALESCE(SUM(CASE WHEN "cashOutStatus" = 'FAILED' THEN "amountUSDC" ELSE 0 END), 0) AS "failedUSDC",
        COALESCE(SUM(CASE WHEN "cashOutStatus" = 'FAILED' THEN "amountUSDC" ELSE 0 END), 0) AS "blockedUSDC",
        0::NUMERIC AS "floatExposureUSDC",
        0::NUMERIC AS "unsupportedUSDC",
        COUNT(*)::int AS "totalDeposits",
        0::int AS "exhaustedCount"
      FROM "Deposit"
    `;

    const exhaustedRows: any[] = await prisma.$queryRaw`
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
    `;

    const accessibilityRows: any[] = await prisma.$queryRaw`
      SELECT
        d."cashOutStatus" AS "sweepStatus",
        d.chain,
        CASE
          WHEN w."privyWalletId" IS NULL THEN 'NO_PRIVY_WALLET_ID'
          WHEN w."custodyType" <> 'SERVER_CUSTODY' THEN 'NOT_SERVER_CUSTODY'
          ELSE 'SERVER_CUSTODY'
        END AS "accessMode",
        COUNT(*)::int AS count,
        COALESCE(SUM(d."amountUSDC"), 0) AS "amountUSDC"
      FROM "Deposit" d
      LEFT JOIN "Wallet" w ON w.address = d."walletAddress"
      WHERE d."cashOutStatus" IS NOT NULL
      GROUP BY d."cashOutStatus", d.chain, "accessMode"
      ORDER BY d."cashOutStatus", d.chain, "accessMode"
    `;

    const staleProcessingRows: any[] = await prisma.$queryRaw`
      SELECT id, "userId", chain, "tokenSymbol", "amountUSDC", signature, "cashOutStatus", "updatedAt", "createdAt"
      FROM "Deposit"
      WHERE "cashOutStatus" = 'PENDING'
        AND "updatedAt" < NOW() - INTERVAL '10 minutes'
      ORDER BY "updatedAt" ASC
      LIMIT 50
    `;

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
        sweepAttemptCount: Number(row.sweepAttemptCount || 0),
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
        sweepAttemptCount: Number(row.sweepAttemptCount || 0),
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
      details: { status: 'SWEEP_PENDING' }
    });

    return successResponse({ signature, status: 'SWEEP_PENDING' }, 'Sweep requeued');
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
      details: { status: 'SWEEP_PENDING' }
    });

    return successResponse({ signature, status: 'SWEEP_PENDING' }, 'Sweep recheck scheduled');
  };

  public getOperatorAlerts = async (request: FastifyRequest, reply: FastifyReply) => {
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
    if (normalized.includes('WITHDRAW')) return 'ONCHAIN_OUT';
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
    const rateState = this.rateService.getRateState();
    const rate = rateState.currentRateNGN;
    const activeId = this.paymentRegistry.getActiveProviderId();
    const payoutRails = [
      { id: 'SQUAD', name: 'Squad GTCO Payout', active: activeId === 'squad', balanceNGN: 0, latencyMs: 0, successRate: 0, supportedRails: ['NIP Interbank'] },
      { id: 'BACHS', name: 'Bachs Virtual Accounts', active: activeId === 'bachs', balanceNGN: 0, latencyMs: 0, successRate: 0, supportedRails: ['Virtual Accounts'] }
    ];

    const [
      userStats,
      balanceStats,
      depositStats,
      recentDeposits,
      recentTransactions,
      dailyDeposits,
      dailySpends,
      dailyWithdrawals
    ] = await Promise.all([
      prisma.$queryRawUnsafe<any[]>("SELECT COUNT(*)::int AS total, COALESCE(SUM(CASE WHEN \"kycTier\" = 'TIER_1' THEN 1 ELSE 0 END), 0)::int AS tier1, COALESCE(SUM(CASE WHEN \"kycTier\" = 'TIER_2' THEN 1 ELSE 0 END), 0)::int AS tier2, COALESCE(SUM(CASE WHEN \"kycStatus\" = 'VERIFIED' THEN 1 ELSE 0 END), 0)::int AS verified FROM \"User\""),
      prisma.$queryRawUnsafe<any[]>("SELECT COALESCE(SUM(\"availableUSDC\"), 0) AS \"availableUSDC\", COUNT(*)::int AS wallets FROM \"BalanceAccount\""),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT
          COALESCE(SUM(CASE WHEN "createdAt" >= NOW() - INTERVAL '24 hours' THEN "amountUSDC" ELSE 0 END), 0)::float AS "depositUSDC",
          COUNT(CASE WHEN "createdAt" >= NOW() - INTERVAL '24 hours' THEN 1 END)::int AS count,
          COALESCE(SUM("amountUSDC"), 0)::float AS "totalDepositUSDC",
          COUNT(*)::int AS "totalCount",
          COALESCE(SUM(CASE WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC" ELSE 0 END), 0)::float AS "sweptUSDC",
          COALESCE(SUM(CASE WHEN "cashOutStatus" IS NULL OR "cashOutStatus" = 'PENDING' THEN "amountUSDC" ELSE 0 END), 0)::float AS "unsweptUSDC"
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
          AND status <> 'FAILED'
        GROUP BY DATE("createdAt")
      `).catch(() => []),
      prisma.$queryRawUnsafe<any[]>(`
        SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS day,
               COALESCE(SUM("amountUSDC"), 0)::float AS "withdrawalUSDC"
        FROM "Withdrawal"
        WHERE "createdAt" >= CURRENT_DATE - INTERVAL '6 days'
          AND status <> 'FAILED'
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
        { label: 'User Liabilities', value: '$' + Number(balances.availableUSDC || 0).toFixed(2), delta: Number(balances.wallets || 0) + ' accounts', tone: 'success', description: 'Current internal available USDC liability' },
        { label: 'Live Exchange Rate', value: 'NGN ' + rate.toFixed(2), delta: 'LIVE', tone: 'warning', description: 'Current rate engine value' },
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
      usersSummary: { total: totalUsers, tier1: Number(users.tier1 || 0), tier2: Number(users.tier2 || 0), verifiedKycPct: totalUsers ? Math.round((Number(users.verified || 0) / totalUsers) * 100) : 0 }
    });
  };

  public getUsers = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const rate = this.rateService.getRateState().currentRateNGN;
    try {
      const rows: any[] = await prisma.$queryRawUnsafe("SELECT u.id, u.\"fullName\", u.username, u.\"avatarUrl\", u.email, u.\"phoneNumber\", COALESCE(u.\"role\", 'USER') AS \"role\", COALESCE(u.\"status\", 'ACTIVE') AS \"status\", u.\"kycTier\", u.\"kycStatus\", u.\"createdAt\", COALESCE(ba.\"availableUSDC\", 0) AS \"balanceUSDC\", COALESCE(SUM(CASE WHEN le.\"amountUSDC\" < 0 THEN ABS(le.\"amountUSDC\") ELSE 0 END), 0) AS \"totalSpendUSDC\", COUNT(CASE WHEN le.\"amountUSDC\" < 0 THEN 1 END)::int AS \"spendCount\" FROM \"User\" u LEFT JOIN \"BalanceAccount\" ba ON ba.\"userId\" = u.id AND ba.asset = 'USDC' LEFT JOIN \"LedgerEntry\" le ON le.\"userId\" = u.id GROUP BY u.id, ba.\"availableUSDC\" ORDER BY u.\"createdAt\" DESC LIMIT 100");
      if (rows && rows.length > 0) {
        return successResponse(rows.map((row) => ({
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
          totalSpendNGN: Number(row.totalSpendUSDC || 0) * rate,
          spendCount: Number(row.spendCount || 0),
          wallets: [],
          virtualAccounts: [],
          createdAt: this.formatDate(row.createdAt),
          lastActive: this.formatDate(row.createdAt)
        })));
      }
    } catch (err: any) {
      console.warn('[AdminController] DB getUsers query warning, using ledgerService:', err?.message || err);
    }

    const inMem = this.ledgerService ? this.ledgerService.getAllUsers() : [];
    return successResponse(inMem.map((u) => ({
      id: u.id,
      fullName: u.fullName || u.email || u.phoneNumber || u.id,
      username: (u as any).username || null,
      avatarUrl: (u as any).avatarUrl || null,
      email: u.email || '',
      phoneNumber: u.phoneNumber || '',
      role: u.role || 'USER',
      status: u.status || 'ACTIVE',
      kycTier: u.kycTier,
      kycStatus: u.kycStatus,
      balanceUSDC: this.ledgerService?.getBalance(u.id) || 0,
      totalSpendNGN: 0,
      spendCount: 0,
      wallets: u.wallets || [],
      virtualAccounts: [],
      createdAt: new Date().toISOString(),
      lastActive: new Date().toISOString()
    })));
  };

  public updateUserRole = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const { role } = request.body as { role: string };
    if (!role || !['ADMIN', 'OPERATOR', 'USER'].includes(role.toUpperCase())) {
      return reply.status(400).send(errorResponse('INVALID_ROLE', 'Valid role (ADMIN, OPERATOR, USER) is required', 400));
    }

    const normalizedRole = role.toUpperCase();
    const updated = this.ledgerService?.updateUserRole(userId, normalizedRole);
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { role: normalizedRole }
      });
    } catch (err: any) {
      console.warn('[AdminController] DB update user role warning:', err?.message || err);
    }

    const safeUser = updated ? {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      role: updated.role,
      status: updated.status,
      kycStatus: updated.kycStatus,
      kycTier: updated.kycTier,
      wallets: updated.wallets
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
          st."recipientBankCode", st."recipientAccountNumber", st."recipientAccountName",
          st."payoutProvider", st."providerReference", st.status, st."failureReason", st."createdAt"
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
      combined.push({
        id: row.id,
        reference: ref,
        category: 'FIAT_PAYOUT',
        userId: row.userId,
        userName: row.userName,
        userEmail: row.userEmail || '',
        amountUSDC: Number(row.amountUSDC || 0),
        exchangeRateNGN: Number(row.exchangeRateNGN || rate),
        amountNGN: Number(row.amountNGN || 0),
        feeNGN: Number(row.feeNGN || 0),
        recipientBankName: row.recipientBankCode || '',
        recipientBankCode: row.recipientBankCode || '',
        recipientAccountNumber: row.recipientAccountNumber || '',
        recipientAccountName: row.recipientAccountName || '',
        recipientName: row.recipientAccountName || '',
        payoutProvider: row.payoutProvider || '',
        provider: row.payoutProvider || '',
        chain: null,
        toAddress: null,
        txHash: row.providerReference || null,
        status: row.status || 'PENDING',
        failureReason: row.failureReason || undefined,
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
        balanceUSDC: Number(usdcAcct?.availableUSDC || 0),
        reservedUSDC: Number(usdcAcct?.reservedUSDC || 0),
        liveRateNGN: rate,
        totalSpendNGN,
        spendCount: user.spends.length,
        wallets: user.wallets.map((w) => ({ chain: w.chain, address: w.address, custodyType: w.custodyType })),
        virtualAccounts: user.virtualAccounts.map((va) => ({
          bankName: va.bankName,
          accountNumber: va.accountNumber,
          accountName: va.accountName
        })),
        recentSpends: user.spends.map((s) => ({
          id: s.id,
          reference: s.reference,
          amountUSDC: Number(s.amountUSDC),
          amountNGN: Number(s.amountNGN),
          exchangeRateNGN: Number(s.exchangeRateNGN),
          recipientBankCode: s.recipientBankCode,
          recipientAccountNumber: s.recipientAccountNumber,
          recipientAccountName: s.recipientAccountName,
          payoutProvider: s.payoutProvider,
          status: s.status,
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
    const { status, reason } = request.body as { status?: string; reason?: string };
    const normalized = String(status || '').toUpperCase();
    if (!['ACTIVE', 'FROZEN', 'SUSPENDED'].includes(normalized)) {
      return reply.status(400).send(errorResponse('INVALID_STATUS', 'Status must be ACTIVE, FROZEN, or SUSPENDED', 400));
    }
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { status: normalized }
    });
    await this.recordAdminAudit(request, {
      action: `USER_STATUS_${normalized}`,
      targetType: 'USER',
      targetId: userId,
      details: { status: normalized, reason: reason || null }
    });
    return successResponse({ userId: updated.id, status: updated.status }, `User status updated to ${normalized}`);
  };

  public getKycQueue = async (_request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const users = await prisma.user.findMany({
        where: {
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
          bvn: u.kycMethod?.toUpperCase().includes('BVN') ? 'Submitted (Masked)' : '—',
          nin: u.kycMethod?.toUpperCase().includes('NIN') ? 'Submitted (Masked)' : '—',
          requestedTier: u.kycTier === 'TIER_2' ? 'TIER_2' : 'TIER_1',
          currentTier: u.kycTier,
          status: u.kycStatus === 'NOT_STARTED' ? 'PENDING' : u.kycStatus,
          livenessConfidenceScore: u.kycStatus === 'VERIFIED' ? 99 : u.kycStatus === 'PENDING' ? 92 : 0,
          documentType: u.kycMethod || 'BVN / NIN Verification',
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
    const { decision, tier, reason } = request.body as {
      decision?: 'VERIFIED' | 'REJECTED';
      tier?: 'UNVERIFIED' | 'TIER_1' | 'TIER_2';
      reason?: string;
    };
    if (!decision || !['VERIFIED', 'REJECTED'].includes(decision)) {
      return reply.status(400).send(errorResponse('INVALID_DECISION', 'Decision must be VERIFIED or REJECTED', 400));
    }
    const nextTier = decision === 'REJECTED' ? 'UNVERIFIED' : (tier || 'TIER_2');
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        kycStatus: decision,
        kycTier: nextTier
      }
    });

    try {
      await prisma.notification.create({
        data: {
          userId: updated.id,
          title: decision === 'VERIFIED' ? 'Identity Verification Approved' : 'Identity Verification Update',
          body:
            decision === 'VERIFIED'
              ? `Your account has been verified to ${nextTier.replace('_', ' ')}. Higher daily limits are now active.`
              : `Your verification could not be approved${reason ? `: ${reason}` : '. Please resubmit your details.'}`,
          type: 'KYC'
        }
      });
    } catch {
      // Best-effort notification
    }

    await this.recordAdminAudit(request, {
      action: `KYC_${decision}`,
      targetType: 'USER_KYC',
      targetId: userId,
      details: { decision, tier: nextTier, reason: reason || null }
    });

    return successResponse(
      { userId: updated.id, kycStatus: updated.kycStatus, kycTier: updated.kycTier },
      `KYC updated to ${decision} (${nextTier})`
    );
  };

  public exportReconciliationCSV = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as { from?: string; to?: string };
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

    const csvEscape = (val: unknown) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const header = [
      'Reference',
      'UserId',
      'AmountUSDC',
      'ExchangeRateNGN',
      'AmountNGN',
      'FeeNGN',
      'RecipientBankCode',
      'RecipientAccountNumber',
      'RecipientAccountName',
      'Provider',
      'Status',
      'Timestamp'
    ];

    let dataRows: string[][] = [];
    try {
      const spends = await prisma.spendTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 2000
      });
      dataRows = spends.map((tx) => [
        tx.reference,
        tx.userId,
        Number(tx.amountUSDC).toFixed(2),
        Number(tx.exchangeRateNGN).toFixed(2),
        Number(tx.amountNGN).toFixed(2),
        Number(tx.feeNGN).toFixed(2),
        tx.recipientBankCode,
        tx.recipientAccountNumber,
        tx.recipientAccountName,
        tx.payoutProvider,
        tx.status,
        tx.createdAt.toISOString()
      ]);
    } catch (err: any) {
      console.warn('[AdminController] exportReconciliationCSV DB query failed:', err?.message || err);
    }

    const csvContent = [header, ...dataRows].map((row) => row.map(csvEscape).join(',')).join('\n');
    await this.recordAdminAudit(request, {
      action: 'RECONCILIATION_CSV_EXPORT',
      targetType: 'COMPLIANCE',
      targetId: 'reconciliation_csv',
      details: { rowCount: dataRows.length, from: query.from || null, to: query.to || null }
    });

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="kudi_compliance_audit.csv"')
      .send(csvContent);
  };

  public getBroadcasts = async (_request: FastifyRequest, _reply: FastifyReply) => {
    let broadcasts: Array<Record<string, unknown>> = [];
    try {
      const config = await prisma.appConfig.findUnique({
        where: { key: ADMIN_BROADCASTS_CONFIG_KEY },
      });
      if (config?.value) {
        const parsed = JSON.parse(config.value);
        if (Array.isArray(parsed)) {
          broadcasts = parsed;
        }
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
        .send(
          errorResponse(
            'INVALID_BODY',
            `Field "audience" must be one of: ${VALID_BROADCAST_AUDIENCES.join(', ')}`,
            400
          )
        );
    }
    const audience = rawAudience as BroadcastAudience;

    const rawChannel =
      typeof rawBody.channel === 'string' && rawBody.channel.trim()
        ? rawBody.channel.trim().toUpperCase()
        : 'PUSH';
    if (!VALID_BROADCAST_CHANNELS.includes(rawChannel as BroadcastChannel)) {
      return reply
        .status(400)
        .send(
          errorResponse(
            'INVALID_BODY',
            `Field "channel" must be one of: ${VALID_BROADCAST_CHANNELS.join(', ')}`,
            400
          )
        );
    }
    const channel = rawChannel as BroadcastChannel;

    const userWhere =
      audience === 'TIER_2'
        ? { status: { not: 'SUSPENDED' }, kycTier: 'TIER_2' as const }
        : audience === 'ACTIVE_DEPOSITORS'
          ? { status: { not: 'SUSPENDED' }, deposits: { some: {} } }
          : { status: { not: 'SUSPENDED' } };

    const targetUsers = await prisma.user.findMany({
      where: userWhere,
      select: { id: true, expoPushToken: true },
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
    }

    const targetedUsers = targetUsers.length;
    const deliveredCount = channel === 'PUSH' ? pushSent : targetedUsers;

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
      deliveredCount,
    };

    try {
      const existing = await prisma.appConfig.findUnique({
        where: { key: ADMIN_BROADCASTS_CONFIG_KEY },
      });
      let history: Array<Record<string, unknown>> = [];
      if (existing?.value) {
        try {
          const parsed = JSON.parse(existing.value);
          if (Array.isArray(parsed)) history = parsed;
        } catch {
          // reset malformed JSON
        }
      }
      const nextHistory = [record, ...history].slice(0, 50);
      const serialized = JSON.stringify(nextHistory);
      await prisma.appConfig.upsert({
        where: { key: ADMIN_BROADCASTS_CONFIG_KEY },
        update: { value: serialized },
        create: { key: ADMIN_BROADCASTS_CONFIG_KEY, value: serialized },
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
          id: chain.id,
          name: chain.name,
          evmChainId: chain.evmChainId,
          tokenSymbol: chain.tokenSymbol,
          tokenContractAddress: chain.tokenContractAddress,
          tokenDecimals: chain.tokenDecimals,
          enabled: chain.enabled,
          depositsEnabled: chain.depositsEnabled,
          withdrawalsEnabled: chain.withdrawalsEnabled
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
      const chain = await this.chainRegistryService.toggleChain(chainId, patch);
      const chains = await this.chainRegistryService.getAllChains();
      await this.recordAdminAudit(request, {
        action: 'CHAIN_TOGGLE',
        targetType: 'CHAIN_REGISTRY',
        targetId: chain.id,
        details: {
          patch,
          enabled: chain.enabled,
          depositsEnabled: chain.depositsEnabled,
          withdrawalsEnabled: chain.withdrawalsEnabled
        }
      });
      return successResponse({ chain, chains }, `Chain "${chain.id}" updated`);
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
      const chains = await this.chainRegistryService.setChainMode(mode, body.chainId, body.enabledChainIds);
      const enabledChainIds = chains.filter((c) => c.enabled).map((c) => c.id);
      await this.recordAdminAudit(request, {
        action: 'CHAIN_MODE_UPDATE',
        targetType: 'CHAIN_REGISTRY',
        targetId: 'chain_registry',
        details: {
          mode,
          chainId: body.chainId ?? null,
          enabledChainIds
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
          id: deleted.id,
          name: deleted.name,
          evmChainId: deleted.evmChainId ?? null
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
