import 'dotenv/config';
import Fastify from 'fastify';
import { CustodyManager } from '@kudi/chains';
import { PaymentProviderRegistry, GlobalFiatProviderRegistry } from '@kudi/payment-providers';
import { GlobalFiatCurrency, GlobalFiatProviderId } from '@kudi/types';
import { PrivyClient } from '@kudi/provider-privy';
import { AlchemyProvider } from '@kudi/provider-alchemy';
import { SolanaProvider } from '@kudi/provider-solana';
import { StellarProvider } from '@kudi/provider-stellar';
import {
  validateEVMAddress,
  validateSolanaAddress,
  validateCryptoAddress,
  normalizeDecimalAmount,
  formatUSDC
} from '@kudi/provider-crypto';
import { WalletService } from '@kudi/service-wallet';
import { TransactionService } from '@kudi/service-transaction';
import { apiConfig, validateChainRuntimeConfig } from '@kudi/config';
import corsPlugin from './plugins/cors';
import helmetPlugin from './plugins/helmet';
import compressPlugin from './plugins/compress';
import jwtPlugin from './plugins/jwt';
import rateLimitPlugin from './plugins/rateLimit';
import redisPlugin from './plugins/redis';
import swaggerPlugin, { isSwaggerEnabled } from './plugins/swagger';
import prismaPlugin from './plugins/prisma';
import { prisma } from './lib/prisma';
import { ensureRuntimeSchema } from './lib/ensureRuntimeSchema';
import { initSentry, captureException } from './lib/sentry';
import { isTokenRevoked, type JwtTokenType } from './utils/jwt';
import { errorResponse } from './utils/response';
import { loadComplianceLimitOverrides } from './utils/dailyLimits';
import { RateService } from './services/rateService';
import { LedgerService } from './services/ledgerService';
import { PayoutReconcilerService } from './services/payoutReconcilerService';
import { DepositService } from './services/depositService';
import { SweepService } from './services/sweepService';
import { MaintenanceService } from './services/maintenanceService';
import { ChainRegistryService } from './services/chainRegistryService';
import { getFeeConfig, setFeeConfigSocketServer } from './services/feeConfigService';

import { HealthController } from './modules/health/health.controller';
import { healthRoutes } from './modules/health/health.routes';

import { AuthController } from './modules/auth/auth.controller';
import { authRoutes } from './modules/auth/auth.routes';

import { BalanceController } from './modules/balance/balance.controller';
import { balanceRoutes } from './modules/balance/balance.routes';

import { KYCController } from './modules/kyc/kyc.controller';
import { kycRoutes } from './modules/kyc/kyc.routes';

import { PayoutController } from './modules/payout/payout.controller';
import { payoutRoutes } from './modules/payout/payout.routes';

import { AdminController } from './modules/admin/admin.controller';
import { adminRoutes } from './modules/admin/admin.routes';

import { BillsController } from './modules/bills/bills.controller';
import { billsRoutes } from './modules/bills/bills.routes';

import { WebhooksController } from './modules/webhooks/webhooks.controller';
import { webhooksRoutes } from './modules/webhooks/webhooks.routes';

import { DepositsController } from './modules/deposits/deposits.controller';
import { depositsRoutes } from './modules/deposits/deposits.routes';

import { ReferralController } from './modules/referral/referral.controller';
import { referralRoutes } from './modules/referral/referral.routes';

import { CareersController } from './modules/careers/careers.controller';
import { careersRoutes } from './modules/careers/careers.routes';

import { SupportController } from './modules/support/support.controller';
import { supportRoutes } from './modules/support/support.routes';

import { EarlyAccessController } from './modules/early-access/earlyAccess.controller';
import { earlyAccessRoutes } from './modules/early-access/earlyAccess.routes';

import { Server as SocketIOServer, Socket } from 'socket.io';

// Initialize Sentry error monitoring & performance profiling
initSentry(apiConfig);

const server = Fastify({ logger: true, pluginTimeout: 30000 });

const configuredOrigins = apiConfig.CORS_ORIGIN
  ? apiConfig.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : [];

// Attach Socket.io server instance to Fastify's HTTP server with restricted CORS
const io = new SocketIOServer(server.server, {
  cors: {
    origin: configuredOrigins.length > 0 ? configuredOrigins : '*',
    methods: ['GET', 'POST'],
    credentials: true
  }
});
setFeeConfigSocketServer(io);

// Authenticate every Socket.io connection using Bearer JWT
io.use(async (socket, next) => {
  try {
    const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    const headerAuth =
      typeof socket.handshake.headers?.authorization === 'string'
        ? socket.handshake.headers.authorization
        : '';
    const raw = (authToken || headerAuth).trim();
    const token = raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : raw;

    if (!token) {
      return next(new Error('UNAUTHORIZED'));
    }

    const decoded = server.jwt.verify<{
      userId?: string;
      role?: string;
      type?: JwtTokenType;
      jti?: string;
    }>(token);

    if (!decoded?.userId || decoded.type === 'refresh') {
      return next(new Error('UNAUTHORIZED'));
    }

    if (decoded.jti && (await isTokenRevoked(server, decoded.jti))) {
      return next(new Error('TOKEN_REVOKED'));
    }

    socket.data.userId = decoded.userId;
    socket.data.role = decoded.role || 'USER';
    return next();
  } catch {
    return next(new Error('UNAUTHORIZED'));
  }
});

io.on('connection', (socket: Socket) => {
  const authedUserId = String(socket.data.userId || '');
  const authedRole = String(socket.data.role || 'USER').toUpperCase();

  if (authedUserId) {
    socket.join(authedUserId);
  }
  server.log.info(`[Socket.io] Authenticated client connected: ${socket.id} (user=${authedUserId})`);

  maintenanceService.getMaintenanceConfig().then((m) => {
    if (m.enabled) {
      socket.emit('system:maintenance', m);
    }
  }).catch(() => {});

  chainRegistryService.getPublicChains().then((chains) => {
    socket.emit('system:chains', chains);
  }).catch(() => {});

  getFeeConfig().then((fees) => {
    socket.emit('system:fees', fees);
  }).catch(() => {});

  // Enforce room authorization: a socket may ONLY join its own authenticated userId room (or any room if ADMIN)
  socket.on('join:room', (requestedRoom: string) => {
    const cleanRoom = typeof requestedRoom === 'string' ? requestedRoom.trim() : '';
    if (!cleanRoom) return;
    if (cleanRoom === authedUserId || authedRole === 'ADMIN') {
      socket.join(cleanRoom);
      server.log.info(`[Socket.io] Socket ${socket.id} joined room: ${cleanRoom}`);
    } else {
      server.log.warn(`[Socket.io] Blocked unauthorized join:room attempt by ${authedUserId} -> ${cleanRoom}`);
      socket.emit('error', { code: 'FORBIDDEN', message: 'Cannot join another user room' });
    }
  });

  socket.on('disconnect', () => {
    server.log.info(`[Socket.io] Client disconnected: ${socket.id}`);
  });
});

// Core shared infrastructure services
const custodyManager = new CustodyManager({
  privyAppId: apiConfig.PRIVY_APP_ID,
  privyAppSecret: apiConfig.PRIVY_APP_SECRET,
  defaultRpcUrl: apiConfig.MONAD_RPC_URL,
  solanaRpcUrl: apiConfig.SOLANA_RPC_URL,
  partnerApiKey: apiConfig.VASP_PARTNER_API_KEY,
  partnerApiUrl: apiConfig.VASP_PARTNER_API_URL,
  solanaUsdcMintAddress: apiConfig.USDC_MINT_ADDRESS,
  solanaTreasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS,
  solanaCaip2: apiConfig.SOLANA_CAIP2,
  ausdTokenAddress: apiConfig.AUSD_TOKEN_ADDRESS,
  monadChainId: apiConfig.MONAD_CHAIN_ID
});

const providerPrivy = new PrivyClient({
  appID: apiConfig.PRIVY_APP_ID,
  appSecret: apiConfig.PRIVY_APP_SECRET
});

const providerAlchemy = new AlchemyProvider({
  apiKey: apiConfig.ALCHEMY_API_KEY || '',
  gasPolicyId: apiConfig.ALCHEMY_GAS_POLICY_ID || ''
});

const providerSolana = new SolanaProvider({
  usdcMintAddress: apiConfig.USDC_MINT_ADDRESS,
  rpcUrl: apiConfig.SOLANA_RPC_URL,
  rpcUrlFallback: apiConfig.SOLANA_RPC_URL_FALLBACK
});

const providerStellar = new StellarProvider({
  gasWalletId: apiConfig.PRIVY_STELLAR_GAS_WALLET_ID,
  gasWalletPubkey: apiConfig.PRIVY_STELLAR_GAS_WALLET_PUBKEY,
  network: apiConfig.STELLAR_NETWORK,
  horizonUrl: apiConfig.STELLAR_HORIZON_URL,
  horizonUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
  usdcIssuer: apiConfig.STELLAR_USDC_ISSUER
});

const providerCrypto = {
  validateEVMAddress,
  validateSolanaAddress,
  validateCryptoAddress,
  normalizeDecimalAmount,
  formatUSDC
};

const serviceWallet = new WalletService();
const serviceTransaction = new TransactionService();

// Decorate server with providers for API route access
server.decorate('providers', {
  privy: providerPrivy,
  alchemy: providerAlchemy,
  solana: providerSolana,
  stellar: providerStellar,
  crypto: providerCrypto,
  wallet: serviceWallet,
  transaction: serviceTransaction
});

const paymentRegistry = new PaymentProviderRegistry({
  monnifyApiKey: apiConfig.MONNIFY_API_KEY,
  monnifySecretKey: apiConfig.MONNIFY_SECRET_KEY,
  monnifyBaseUrl: apiConfig.MONNIFY_BASE_URL,
  monnifySourceAccountNumber: apiConfig.MONNIFY_SOURCE_ACCOUNT,
  squadSecretKey: apiConfig.SQUAD_SECRET_KEY,
  squadBaseUrl: apiConfig.SQUAD_BASE_URL,
  bachsSecretKey: apiConfig.BACHS_SECRET_KEY,
  bachsBaseUrl: apiConfig.BACHS_BASE_URL,
  activeProvider: apiConfig.ACTIVE_PAYMENT_PROVIDER
});

const globalFiatRegistry = new GlobalFiatProviderRegistry({
  bridgeApiKey: apiConfig.BRIDGE_API_KEY,
  bridgeBaseUrl: apiConfig.BRIDGE_BASE_URL,
  bridgeDestinationWalletAddress: process.env.BRIDGE_DESTINATION_WALLET_ADDRESS?.trim() || undefined,
  bridgeDestinationPaymentRail: process.env.BRIDGE_DESTINATION_PAYMENT_RAIL?.trim() || undefined,
  bridgeCustomerId: process.env.BRIDGE_CUSTOMER_ID?.trim() || undefined,
  bvnkApiKey: apiConfig.BVNK_API_KEY,
  bvnkApiSecret: apiConfig.BVNK_API_SECRET,
  bvnkBaseUrl: apiConfig.BVNK_BASE_URL,
  bvnkMerchantId: process.env.BVNK_MERCHANT_ID?.trim() || undefined,
  clearJunctionApiKey: apiConfig.CLEAR_JUNCTION_API_KEY,
  clearJunctionApiPassword: apiConfig.CLEAR_JUNCTION_API_PASSWORD,
  clearJunctionBaseUrl: apiConfig.CLEAR_JUNCTION_BASE_URL,
  activeProviders: {
    USD: apiConfig.ACTIVE_GLOBAL_PROVIDER_USD as GlobalFiatProviderId,
    GBP: apiConfig.ACTIVE_GLOBAL_PROVIDER_GBP as GlobalFiatProviderId,
    EUR: apiConfig.ACTIVE_GLOBAL_PROVIDER_EUR as GlobalFiatProviderId,
  },
});

const rateService = new RateService();
const ledgerService = new LedgerService();
const maintenanceService = new MaintenanceService(io);
const chainRegistryService = new ChainRegistryService(io);
const payoutReconciler = new PayoutReconcilerService(ledgerService, paymentRegistry);
const depositService = new DepositService(ledgerService, io, chainRegistryService);
const sweepService = new SweepService(ledgerService, chainRegistryService);

// Domain Controllers
const healthController = new HealthController(custodyManager, paymentRegistry, maintenanceService, chainRegistryService, rateService);
const authController = new AuthController(custodyManager, ledgerService, rateService);
const balanceController = new BalanceController(ledgerService, rateService, globalFiatRegistry, io);
const kycController = new KYCController(ledgerService, paymentRegistry);
const payoutController = new PayoutController(paymentRegistry, ledgerService, rateService, chainRegistryService, globalFiatRegistry);
const adminController = new AdminController(custodyManager, paymentRegistry, rateService, maintenanceService, ledgerService, chainRegistryService, globalFiatRegistry);
const billsController = new BillsController(ledgerService, rateService);
const webhooksController = new WebhooksController(ledgerService, rateService, io, paymentRegistry);
const depositsController = new DepositsController(depositService, sweepService);
const referralController = new ReferralController();
const careersController = new CareersController();
const supportController = new SupportController(io);
const earlyAccessController = new EarlyAccessController();

async function main() {
  // R6: fail closed on missing/invalid chain config before anything else boots.
  validateChainRuntimeConfig(
    {
      nodeEnv: apiConfig.NODE_ENV,
      solanaTreasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS,
      evmTreasuryAddress: apiConfig.KUDI_TREASURY_EVM_ADDRESS,
      usdcMintAddress: apiConfig.USDC_MINT_ADDRESS,
      ausdTokenAddress: apiConfig.AUSD_TOKEN_ADDRESS,
      monadChainId: apiConfig.MONAD_CHAIN_ID,
      solanaCaip2: apiConfig.SOLANA_CAIP2,
      privyAppId: apiConfig.PRIVY_APP_ID,
      privyAppSecret: apiConfig.PRIVY_APP_SECRET
    },
    'api'
  );

  // Global Fastify error handler: captures 5xx in Sentry and prevents leaking internal error strings in production
  server.setErrorHandler((error: any, request, reply) => {
    const statusCode =
      typeof error?.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error(error);
      captureException(error, {
        url: request.url,
        method: request.method,
        requestId: request.id,
      });
    }

    if (statusCode === 429) {
      return reply
        .status(429)
        .send(errorResponse('RATE_LIMITED', 'Too many requests. Please slow down and try again shortly.', 429));
    }

    const code =
      typeof error?.code === 'string' && error.code
        ? error.code
        : statusCode >= 500
          ? 'INTERNAL_SERVER_ERROR'
          : 'REQUEST_ERROR';
    const message =
      statusCode >= 500 && apiConfig.NODE_ENV === 'production'
        ? 'An internal server error occurred. Please try again later.'
        : error?.message || 'Request failed';

    return reply.status(statusCode).send(errorResponse(code, message, statusCode));
  });

  // Register Infrastructure Plugins (Redis before rateLimit so rate limiter shares Redis store when available)
  await server.register(corsPlugin);
  await server.register(helmetPlugin);
  await server.register(compressPlugin);
  await server.register(jwtPlugin);
  try {
    await server.register(redisPlugin);
  } catch {
    server.log.warn('Redis plugin registration skipped');
  }
  await server.register(rateLimitPlugin);
  await server.register(swaggerPlugin);
  await server.register(prismaPlugin);

  // Maintenance mode gatekeeper
  server.addHook('preHandler', async (request, reply) => {
    if (maintenanceService.isBypassedUrl(request.url)) {
      return;
    }

    const maintenance = await maintenanceService.getMaintenanceConfig();
    if (maintenance.enabled) {
      return reply.status(503).send({
        success: false,
        code: 'MAINTENANCE_MODE',
        message: maintenance.message || 'Metropolis is currently undergoing scheduled maintenance. Please try again shortly.',
        data: {
          maintenance: {
            enabled: true,
            message: maintenance.message,
            estimatedMinutes: maintenance.estimatedMinutes,
            updatedAt: maintenance.updatedAt
          }
        }
      });
    }
  });

  // Register Domain Modules
  await healthRoutes(server, healthController);
  await authRoutes(server, authController);
  await balanceRoutes(server, balanceController);
  await kycRoutes(server, kycController);
  await payoutRoutes(server, payoutController);
  await adminRoutes(server, adminController);
  await billsRoutes(server, billsController);
  await webhooksRoutes(server, webhooksController);
  await depositsRoutes(server, depositsController);
  await referralRoutes(server, referralController);
  await careersRoutes(server, careersController);
  await supportRoutes(server, supportController);
  await earlyAccessRoutes(server, earlyAccessController);

  const port = apiConfig.PORT;

  server.get('/', async (_request, reply) => {
    return reply.send({
      name: 'Kudi API Engine',
      status: 'running',
      port,
      health: '/api/v1/health',
      ...(isSwaggerEnabled() ? { docs: '/docs' } : {}),
      version: '0.1.0',
      timestamp: new Date().toISOString()
    });
  });

  payoutReconciler.start();
  server.addHook('onClose', async () => {
    payoutReconciler.stop();
  });

  await server.listen({ port, host: '0.0.0.0' });

  // Run non-blocking post-listen database bootstrap so healthcheck binds immediately.
  void (async () => {
    try {
      await ensureRuntimeSchema(prisma, server.log);
      await ledgerService.syncFromDatabase();
    } catch (err: any) {
      server.log.warn(`[Startup] Runtime schema bootstrap warning: ${err?.message || err}`);
    }

    try {
      // Load persisted compliance limits & rate engine state (spread, pause flag, manual override)
      await loadComplianceLimitOverrides(true);
      await rateService.loadPersistedConfig();

      // Load primary NGN payment provider from DB (MONNIFY | SQUAD | BACHS — no Paystack)
      const primaryConfig = await prisma.providerConfiguration.findFirst({
        where: { enabled: true, provider: { in: ['monnify', 'squad', 'bachs'] } },
        orderBy: { priority: 'asc' }
      });
      if (primaryConfig?.provider) {
        paymentRegistry.setActiveProvider(primaryConfig.provider);
        server.log.info(`[Startup] Loaded primary payment rail from DB: ${primaryConfig.provider.toUpperCase()}`);
      }

      // Restore persisted payout_failover_config from AppConfig
      const failoverRow = await prisma.appConfig.findUnique({ where: { key: 'payout_failover_config' } });
      if (failoverRow?.value) {
        try {
          const parsed = JSON.parse(failoverRow.value) as {
            autoFailoverEnabled?: boolean;
            failoverOrder?: string[];
          };
          if (typeof parsed.autoFailoverEnabled === 'boolean') {
            paymentRegistry.setAutoFailover(parsed.autoFailoverEnabled);
          }
          if (Array.isArray(parsed.failoverOrder) && parsed.failoverOrder.length > 0) {
            const validOrder = parsed.failoverOrder
              .map((p) => String(p).toLowerCase())
              .filter((p) => ['monnify', 'squad', 'bachs'].includes(p));
            if (validOrder.length > 0) {
              paymentRegistry.setFailoverOrder(validOrder);
            }
          }
          server.log.info(
            `[Startup] Restored payout failover config: auto=${paymentRegistry.isAutoFailoverEnabled()}, order=${paymentRegistry.getFailoverOrder().join(' -> ')}`
          );
        } catch (parseErr: any) {
          server.log.warn(`[Startup] Failed to parse payout_failover_config: ${parseErr?.message || parseErr}`);
        }
      }

      // Load persisted global fiat rails (USD / GBP / EUR)
      const globalConfigs = await prisma.providerConfiguration.findMany({
        where: { provider: { in: ['global_usd', 'global_gbp', 'global_eur'] }, enabled: true },
      });
      for (const cfg of globalConfigs) {
        const curr = cfg.provider.replace('global_', '').toUpperCase() as GlobalFiatCurrency;
        if (cfg.name) {
          try {
            globalFiatRegistry.setActiveProvider(curr, cfg.name as GlobalFiatProviderId);
            server.log.info(`[Startup] Loaded ${curr} global rail from DB: ${cfg.name.toUpperCase()}`);
          } catch {
            // Ignore invalid stored provider name
          }
        }
      }
    } catch (err: any) {
      server.log.warn(`[Startup] Could not load persisted configuration from DB: ${err?.message || err}`);
    }

    // Warm the in-memory rate after persisted overrides/spread/pause have loaded
    void rateService.ensureFreshRate().catch(() => {});
  })();

  rateService.onRateUpdate((rateState) => {
    io.emit('rate:updated', rateState);
  });

  server.log.info('Sole sweep owner: apps/worker ChainDepositProcessor.processSweepRetries (ADR-0001).');
  console.log(`Kudi API server running on http://localhost:${port}`);
}

main().catch((err) => {
  server.log.error(err);
  process.exit(1);
});
