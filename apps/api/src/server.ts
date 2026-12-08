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
import swaggerPlugin from './plugins/swagger';
import prismaPlugin from './plugins/prisma';
import { prisma } from './lib/prisma';
import { ensureRuntimeSchema } from './lib/ensureRuntimeSchema';
import { initSentry } from './lib/sentry';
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

import { Server as SocketIOServer, Socket } from 'socket.io';

// Initialize Sentry error monitoring & performance profiling
initSentry(apiConfig);

const server = Fastify({ logger: true, pluginTimeout: 30000 });

// Attach Socket.io server instance to Fastify's HTTP server
const io = new SocketIOServer(server.server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});
setFeeConfigSocketServer(io);

io.on('connection', (socket: Socket) => {
  server.log.info(`⚡ [Socket.io] Client connected: ${socket.id}`);

  // Send initial maintenance state to connecting clients
  maintenanceService.getMaintenanceConfig().then((m) => {
    if (m.enabled) {
      socket.emit('system:maintenance', m);
    }
  }).catch(() => {});

  // Send initial public chain registry to connecting clients
  chainRegistryService.getPublicChains().then((chains) => {
    socket.emit('system:chains', chains);
  }).catch(() => {});

  // Send initial fee schedule to connecting clients
  getFeeConfig().then((fees) => {
    socket.emit('system:fees', fees);
  }).catch(() => {});

  socket.on('join:room', (userId: string) => {
    if (userId) {
      socket.join(userId);
      server.log.info(`⚡ [Socket.io] Socket ${socket.id} joined user room: ${userId}`);
    }
  });

  socket.on('disconnect', () => {
    server.log.info(`⚡ [Socket.io] Client disconnected: ${socket.id}`);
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
  network: 'testnet'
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
  squadSecretKey: apiConfig.SQUAD_SECRET_KEY!,
  squadBaseUrl: apiConfig.SQUAD_BASE_URL,
  bachsSecretKey: apiConfig.BACHS_SECRET_KEY,
  bachsBaseUrl: apiConfig.BACHS_BASE_URL
});
const globalFiatRegistry = new GlobalFiatProviderRegistry({
  bridgeApiKey: apiConfig.BRIDGE_API_KEY,
  bridgeBaseUrl: apiConfig.BRIDGE_BASE_URL,
  bvnkApiKey: apiConfig.BVNK_API_KEY,
  bvnkApiSecret: apiConfig.BVNK_API_SECRET,
  bvnkBaseUrl: apiConfig.BVNK_BASE_URL,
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
const payoutReconciler = new PayoutReconcilerService(ledgerService, paymentRegistry);
const depositService = new DepositService(ledgerService, io);
const sweepService = new SweepService(ledgerService);
const maintenanceService = new MaintenanceService(io);
const chainRegistryService = new ChainRegistryService(io);

// Domain Controllers
const healthController = new HealthController(custodyManager, paymentRegistry, maintenanceService, chainRegistryService, rateService);
const authController = new AuthController(custodyManager, ledgerService, rateService);
const balanceController = new BalanceController(ledgerService, rateService, globalFiatRegistry, io);
const kycController = new KYCController(ledgerService);
const payoutController = new PayoutController(paymentRegistry, ledgerService, rateService, chainRegistryService, globalFiatRegistry);
const adminController = new AdminController(custodyManager, paymentRegistry, rateService, maintenanceService, ledgerService, chainRegistryService, globalFiatRegistry);
const billsController = new BillsController(ledgerService, rateService);
const webhooksController = new WebhooksController(ledgerService, rateService, io);
const depositsController = new DepositsController(depositService, sweepService);
const referralController = new ReferralController();
const careersController = new CareersController();
const supportController = new SupportController(io);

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

  // Register Infrastructure Plugins
  await server.register(corsPlugin);
  await server.register(helmetPlugin);
  await server.register(compressPlugin);

  await server.register(jwtPlugin);
  await server.register(rateLimitPlugin);
  try {
    await server.register(redisPlugin);
  } catch (err) {
    server.log.warn('Redis plugin registration skipped');
  }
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

  // Register Domain Modules (Percel Standard Architecture)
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

  server.get('/', async (_request, reply) => {
    return reply.send({
      name: 'Kudi API Engine',
      status: 'running',
      port,
      health: '/api/v1/health',
      docs: '/documentation',
      version: '0.1.0',
      timestamp: new Date().toISOString()
    });
  });

  const port = apiConfig.PORT;

  // Register before listen() — Fastify rejects addHook() once the instance
  // is already listening (FST_ERR_INSTANCE_ALREADY_LISTENING).
  payoutReconciler.start();
  server.addHook('onClose', async () => {
    payoutReconciler.stop();
  });

  await server.listen({ port, host: '0.0.0.0' });

  // Run non-blocking post-listen database bootstrap so Railway healthcheck binds immediately.
  void (async () => {
    try {
      await ensureRuntimeSchema(prisma, server.log);
      await ledgerService.syncFromDatabase();
    } catch (err: any) {
      server.log.warn(`[Startup] Runtime schema bootstrap warning: ${err?.message || err}`);
    }

    try {
      const primaryConfig = await prisma.providerConfiguration.findFirst({
        where: { enabled: true, provider: { in: ['squad', 'bachs', 'paystack'] } },
        orderBy: { priority: 'asc' }
      });
      if (primaryConfig?.provider) {
        paymentRegistry.setActiveProvider(primaryConfig.provider as any);
        server.log.info(`[Startup] Loaded primary payment rail from DB: ${primaryConfig.provider.toUpperCase()}`);
      }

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
      server.log.warn(`[Startup] Could not load provider configuration from DB: ${err?.message || err}`);
    }
  })();

  rateService.onRateUpdate((rateState) => {
    io.emit('rate:updated', rateState);
  });

  // Warm the in-memory rate from the worker's latest RateFeedLog row once at
  // boot. Refresh stays on-demand via ensureFreshRate() in request paths —
  // the worker's rate-poller queue owns the polling cadence (ADR-0001).
  void rateService.ensureFreshRate().catch(() => {});

  server.log.info('Sole sweep owner: apps/worker ChainDepositProcessor.processSweepRetries (ADR-0001).');

  console.log(`🚀 Kudi API server running on http://localhost:${port}`);
}

main().catch((err) => {
  server.log.error(err);
  process.exit(1);
});
