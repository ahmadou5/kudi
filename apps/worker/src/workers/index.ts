import 'dotenv/config';
import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';
import {
  ChainType,
  type EVMChainConfig,
  type SolanaChainConfig,
  type StellarChainConfig
} from '@kudi/types';
import { workerConfig } from '@kudi/config';
import { pollRateEngine } from '../processors/ratePollerProcessor';
import {
  processCryptoWithdrawals,
  recoverStaleProcessingWithdrawals
} from '../processors/cryptoWithdrawalProcessor';
import { recordReconciliationSnapshot } from '../processors/reconciliationProcessor';
import { ChainDepositProcessor } from '../processors/chainDepositProcessor';
import { WebhookProcessor, type WebhookJobPayload } from '../processors/webhookProcessor';
import { PerformTransferJob } from '../jobs/performTransfer';
import { processPerformTransferJob } from './transferWorker';

// ---------------------------------------------------------------------------
// Shared Redis connection factory — parsed from REDIS_URL so it works on
// Railway / Upstash / Redis Cloud without individual REDIS_HOST/PORT/PASS vars.
// ---------------------------------------------------------------------------
export function buildRedisConnection(): ConnectionOptions | undefined {
  const redisUrl = workerConfig.REDIS_URL || process.env.REDIS_URL;

  if (!redisUrl) {
    console.error(
      '[Worker] ❌ REDIS_URL is not set. BullMQ workers cannot start without a Redis connection.\n' +
      '         Set REDIS_URL in Railway → worker service → Variables tab.'
    );
    return undefined;
  }

  try {
    const parsed = new URL(redisUrl);
    console.log(`[Worker] ✅ Redis URL validated → ${parsed.hostname}:${parsed.port || (parsed.protocol === 'rediss:' ? 6380 : 6379)}`);

    const isTLS = parsed.protocol === 'rediss:';
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : (isTLS ? 6380 : 6379),
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      tls: isTLS ? {} : undefined
    };
  } catch {
    console.error('[Worker] ❌ REDIS_URL is not a valid URL');
    return undefined;
  }
}

export interface WorkerChainConfigs {
  monadConfig: EVMChainConfig;
  solanaConfig: Partial<SolanaChainConfig>;
  stellarConfig: Partial<StellarChainConfig>;
}

export function buildDefaultWorkerChainConfigs(): WorkerChainConfigs {
  return {
    monadConfig: {
      id: 'monad-testnet',
      name: 'Monad Metropolis Testnet',
      chainId: workerConfig.MONAD_CHAIN_ID,
      type: ChainType.EVM,
      rpcUrl: workerConfig.MONAD_RPC_URL,
      rpcUrlFallback: workerConfig.MONAD_RPC_URL_FALLBACK,
      tokenContractAddress: workerConfig.AUSD_TOKEN_ADDRESS,
      tokenSymbol: 'AUSD',
      tokenDecimals: 6,
      confirmationThreshold: 1,
      enabled: true
    },
    solanaConfig: {
      id: 'solana-devnet',
      name: 'Solana SPL-Token RPC',
      type: ChainType.SOLANA,
      rpcUrl: workerConfig.SOLANA_RPC_URL,
      rpcUrlFallback: workerConfig.SOLANA_RPC_URL_FALLBACK,
      usdcMintAddress: workerConfig.USDC_MINT_ADDRESS,
      confirmationThreshold: 1,
      enabled: true
    },
    stellarConfig: {
      id: 'stellar',
      name: workerConfig.STELLAR_NETWORK === 'public' ? 'Stellar Public' : 'Stellar Testnet',
      type: ChainType.STELLAR,
      horizonUrl: workerConfig.STELLAR_HORIZON_URL,
      horizonUrlFallback: workerConfig.STELLAR_HORIZON_URL_FALLBACK,
      network: workerConfig.STELLAR_NETWORK,
      usdcIssuer: workerConfig.STELLAR_USDC_ISSUER,
      confirmationThreshold: 1,
      enabled: true
    }
  };
}

export const RECURRING_JOB_SCHEDULES: ReadonlyArray<{ queue: string; every: number; label: string }> = [
  { queue: 'chain-deposit-poller', every: 15_000, label: 'Chain deposit poll (15s)' },
  { queue: 'deposit-sweep', every: 30_000, label: 'Automated deposit sweep retries (30s)' },
  { queue: 'rate-poller', every: 30_000, label: 'Rate engine poll (30s)' },
  { queue: 'crypto-withdrawal', every: 20_000, label: 'Crypto withdrawal processor (20s)' },
  { queue: 'stale-withdrawal-recovery', every: 60_000, label: 'Stale withdrawal recovery (60s)' },
  { queue: 'reconciliation', every: 300_000, label: 'Reconciliation snapshot (5m)' },
  { queue: 'worker-heartbeat', every: 30_000, label: 'Worker heartbeat (30s)' }
];

// ---------------------------------------------------------------------------
// Seed all repeatable (polling & sweep) jobs into their BullMQ queues.
// Uses upsertJobScheduler so restarts are idempotent — no duplicate jobs.
// ---------------------------------------------------------------------------
export async function scheduleRecurringJobs(): Promise<void> {
  const connection = buildRedisConnection();
  if (!connection) {
    console.warn('[Scheduler] ⚠️ No Redis connection — skipping recurring job scheduling.');
    return;
  }

  for (const { queue: queueName, every, label } of RECURRING_JOB_SCHEDULES) {
    const q = new Queue(queueName, { connection });
    try {
      await q.upsertJobScheduler(
        `${queueName}-recurring`,
        { every },
        { name: queueName, data: {}, opts: { removeOnComplete: 10, removeOnFail: 50 } }
      );
      console.log(`[Scheduler] ✅ Scheduled: ${label}`);
    } catch (err: unknown) {
      console.error(
        `[Scheduler] ❌ Failed to schedule ${queueName}:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      await q.close();
    }
  }
}

// ---------------------------------------------------------------------------
// Worker factory — called ONCE after dotenv has loaded, not at import time.
// Returns all BullMQ Worker instances. Returns empty array if Redis is absent.
// ---------------------------------------------------------------------------
export function createAllWorkers(
  heartbeatFn: () => Promise<void>,
  chainConfigs?: WorkerChainConfigs
): Worker[] {
  const connection = buildRedisConnection();

  if (!connection) {
    console.error('[Worker] ❌ Cannot create BullMQ workers without a Redis connection. Skipping worker creation.');
    return [];
  }

  console.log('[Worker] ✅ Redis connection configured');

  const resolvedConfigs = chainConfigs ?? buildDefaultWorkerChainConfigs();
  const depositProcessor = new ChainDepositProcessor(
    resolvedConfigs.monadConfig,
    resolvedConfigs.solanaConfig,
    resolvedConfigs.stellarConfig
  );
  const webhookProcessor = new WebhookProcessor();

  // --- PerformTransfer Worker ---
  const performTransferWorker = new Worker<PerformTransferJob>(
    'perform-transfer',
    async (job: Job<PerformTransferJob>) => processPerformTransferJob(job.data),
    { connection, concurrency: 10 }
  );
  performTransferWorker.on('completed', (job) =>
    console.log(`[Worker] perform-transfer job ${job.id} completed`)
  );
  performTransferWorker.on('failed', (job, err) =>
    console.error(`[Worker] perform-transfer job ${job?.id} failed:`, err.message)
  );

  // --- Rate Poller Worker ---
  const ratePollerWorker = new Worker(
    'rate-poller',
    async () => {
      await pollRateEngine();
    },
    { connection, concurrency: 1 }
  );
  ratePollerWorker.on('completed', () => console.log('[Worker] rate-poller completed'));
  ratePollerWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] rate-poller failed:', err.message)
  );

  // --- Chain Deposit Poller Worker ---
  const chainDepositPollerWorker = new Worker(
    'chain-deposit-poller',
    async () => {
      await depositProcessor.pollAllChains();
    },
    { connection, concurrency: 1 }
  );
  chainDepositPollerWorker.on('completed', () =>
    console.log('[Worker] chain-deposit-poller completed')
  );
  chainDepositPollerWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] chain-deposit-poller failed:', err.message)
  );

  // --- Automated Deposit Sweep Worker (Sole sweep owner per ADR-0001) ---
  const depositSweepWorker = new Worker(
    'deposit-sweep',
    async () => {
      const summary = await depositProcessor.processSweepRetries();
      if (summary.claimed > 0) {
        console.log(
          `[Worker] deposit-sweep summary: claimed=${summary.claimed}, confirmed=${summary.confirmed}, failed=${summary.failed}, skipped=${summary.skipped}`
        );
      }
    },
    { connection, concurrency: 1 }
  );
  depositSweepWorker.on('completed', () => console.log('[Worker] deposit-sweep completed'));
  depositSweepWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] deposit-sweep failed:', err.message)
  );

  // --- Crypto Withdrawal Processor Worker ---
  const cryptoWithdrawalWorker = new Worker(
    'crypto-withdrawal',
    async () => {
      await processCryptoWithdrawals();
    },
    { connection, concurrency: 5 }
  );
  cryptoWithdrawalWorker.on('completed', () =>
    console.log('[Worker] crypto-withdrawal completed')
  );
  cryptoWithdrawalWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] crypto-withdrawal failed:', err.message)
  );

  // --- Stale Withdrawal Recovery Worker ---
  const staleWithdrawalRecoveryWorker = new Worker(
    'stale-withdrawal-recovery',
    async () => {
      const recovered = await recoverStaleProcessingWithdrawals(5);
      if (recovered > 0) console.log(`[Worker] Recovered ${recovered} stale withdrawal(s).`);
    },
    { connection, concurrency: 1 }
  );
  staleWithdrawalRecoveryWorker.on('completed', () =>
    console.log('[Worker] stale-withdrawal-recovery completed')
  );
  staleWithdrawalRecoveryWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] stale-withdrawal-recovery failed:', err.message)
  );

  // --- Reconciliation Snapshot Worker ---
  const reconciliationWorker = new Worker(
    'reconciliation',
    async () => {
      const metrics = await recordReconciliationSnapshot();
      if (metrics) {
        console.log(
          `[Reconciliation] 📊 Liability: $${metrics.totalLiabilityUSDC.toFixed(2)} | ` +
          `Available: $${metrics.totalAvailableUSDC.toFixed(2)} | ` +
          `Treasury: $${metrics.totalOnChainTreasuryUSDC.toFixed(2)} | ` +
          `Unbacked: $${metrics.unbackedExposureUSDC.toFixed(2)}`
        );
      }
    },
    { connection, concurrency: 1 }
  );
  reconciliationWorker.on('completed', () => console.log('[Worker] reconciliation completed'));
  reconciliationWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] reconciliation failed:', err.message)
  );

  // --- Webhook Processor Worker ---
  const webhookWorker = new Worker<WebhookJobPayload>(
    'webhook',
    async (job: Job<WebhookJobPayload>) => {
      await webhookProcessor.processJob(job.data);
    },
    { connection, concurrency: 10 }
  );
  webhookWorker.on('completed', (job) =>
    console.log(`[Worker] webhook job ${job.id} completed`)
  );
  webhookWorker.on('failed', (job, err) =>
    console.error(`[Worker] webhook job ${job?.id} failed:`, err.message)
  );

  // --- Heartbeat Worker ---
  const heartbeatWorker = new Worker(
    'worker-heartbeat',
    async () => {
      await heartbeatFn();
    },
    { connection, concurrency: 1 }
  );
  heartbeatWorker.on('completed', () => console.log('[Worker] heartbeat completed'));
  heartbeatWorker.on('failed', (_job, err: Error) =>
    console.error('[Worker] heartbeat failed:', err.message)
  );

  return [
    performTransferWorker,
    ratePollerWorker,
    chainDepositPollerWorker,
    depositSweepWorker,
    cryptoWithdrawalWorker,
    staleWithdrawalRecoveryWorker,
    reconciliationWorker,
    webhookWorker,
    heartbeatWorker
  ];
}
