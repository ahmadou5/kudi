import 'dotenv/config';
import os from 'node:os';
import { Queue, QueueEvents, type Worker } from 'bullmq';
import { prisma } from '@kudi/database';
import { workerConfig, validateChainRuntimeConfig, redactRpcUrl } from '@kudi/config';
import {
  processCryptoWithdrawals,
  recoverStaleProcessingWithdrawals
} from './processors/cryptoWithdrawalProcessor';
import {
  buildDefaultWorkerChainConfigs,
  buildRedisConnection,
  createAllWorkers,
  scheduleRecurringJobs
} from './workers';
import { PerformTransferResult, PerformTransferJob } from './jobs/performTransfer';
import { processPerformTransferJob } from './workers/transferWorker';

const chainConfigs = buildDefaultWorkerChainConfigs();
const { monadConfig: monadTestnetConfig, solanaConfig, stellarConfig } = chainConfigs;

// R6: fail closed on missing/invalid chain config before any polling starts.
validateChainRuntimeConfig(
  {
    nodeEnv: workerConfig.NODE_ENV,
    solanaTreasuryAddress: workerConfig.KUDI_TREASURY_SOLANA_ADDRESS,
    evmTreasuryAddress: workerConfig.KUDI_TREASURY_EVM_ADDRESS,
    usdcMintAddress: workerConfig.USDC_MINT_ADDRESS,
    ausdTokenAddress: workerConfig.AUSD_TOKEN_ADDRESS,
    monadChainId: workerConfig.MONAD_CHAIN_ID,
    privyAppId: workerConfig.PRIVY_APP_ID,
    privyAppSecret: workerConfig.PRIVY_APP_SECRET
  },
  'worker'
);

async function recordWorkerHeartbeat(): Promise<void> {
  const hostname = workerConfig.HOSTNAME || os.hostname();
  const now = new Date();
  try {
    await prisma.workerHeartbeat.upsert({
      where: { id: 'worker-main' },
      update: {
        role: 'WORKER',
        hostname,
        pid: process.pid,
        lastSeen: now
      },
      create: {
        id: 'worker-main',
        role: 'WORKER',
        hostname,
        pid: process.pid,
        lastSeen: now
      }
    });
  } catch (err: unknown) {
    console.warn('[Worker] Heartbeat update failed:', err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Initialise all BullMQ workers once (no duplicate processor instances).
// ---------------------------------------------------------------------------
const allWorkers = createAllWorkers(recordWorkerHeartbeat, chainConfigs);

console.log('⚡ Kudi Background Worker started');
console.log(`🔗 Listening on Solana USDC Mint: ${solanaConfig.usdcMintAddress}`);
console.log(`🔗 Listening on EVM Chain: ${monadTestnetConfig.name} (${monadTestnetConfig.tokenSymbol})`);
console.log(`🔗 Stellar Horizon configured: ${redactRpcUrl(stellarConfig.horizonUrl)} (${stellarConfig.network})`);
if (workerConfig.SOLANA_RPC_URL_FALLBACK) {
  console.log(`🔗 Solana RPC failover configured: ${redactRpcUrl(workerConfig.SOLANA_RPC_URL_FALLBACK)}`);
}
if (workerConfig.MONAD_RPC_URL_FALLBACK) {
  console.log(`🔗 Monad RPC failover configured: ${redactRpcUrl(workerConfig.MONAD_RPC_URL_FALLBACK)}`);
}
if (workerConfig.STELLAR_HORIZON_URL_FALLBACK) {
  console.log(`🔗 Stellar Horizon failover configured: ${redactRpcUrl(workerConfig.STELLAR_HORIZON_URL_FALLBACK)}`);
}
console.log('📥 Webhook Processor active for Monnify, Squad, Bachs, Bridge, BVNK, Clear Junction, Privy');
console.log('🧹 Automated Deposit Sweep Engine active (sole owner per ADR-0001)');
console.log('📤 Crypto Withdrawal Processor active');
console.log('🧾 Reconciliation snapshots active');
console.log('📥 Chain deposit poller active');
console.log('⚡ PerformTransfer worker active');
console.log('⚡ Rate poller worker active');

console.log('🚀 Starting bullmq workers...');
allWorkers.forEach((worker: Worker) => {
  console.log(`  Started worker: ${worker.name}`);
});

scheduleRecurringJobs().catch((err: unknown) => {
  console.error('[Scheduler] Fatal error seeding recurring jobs:', err instanceof Error ? err.message : err);
});

// PerformTransfer manual dispatch helper (for API/trigger usage)
// Enqueues a durable BullMQ job; awaits completion when the worker is live,
// otherwise returns a queued receipt. Falls back to inline execution if Redis
// is unavailable. Returned shape extends PerformTransferResult with jobId.
async function dispatchPerformTransfer(transferData: {
  userID: string;
  walletID: string;
  asset: string;
  toAddress: string;
  amount: number;
  chain: 'solana' | 'monad' | 'stellar';
  fromAddress?: string;
  fee?: number;
}): Promise<PerformTransferResult & { jobId: string }> {
  const connection = buildRedisConnection();
  const startedAt = Date.now();
  const fee = typeof transferData.fee === 'number' && Number.isFinite(transferData.fee)
    ? transferData.fee
    : workerConfig.USDC_FEE;

  const buildQueuedReceipt = (jobId: string): PerformTransferResult & { jobId: string } => ({
    success: true,
    jobId,
    status: 'processing' as unknown as PerformTransferResult['status'],
    duration: (Date.now() - startedAt) / 1000,
    metadata: {
      signingProvider: 'privy',
      walletID: transferData.walletID,
      asset: transferData.asset,
      toAddress: transferData.toAddress,
      chain: transferData.chain,
      duration: (Date.now() - startedAt) / 1000,
      type: 'outgoing-transfer',
      fee,
      txHash: undefined,
      status: 'processing',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  });

  if (!connection) {
    console.warn(`[Transfer] ⚠️ Redis unavailable, executing PerformTransfer inline for user ${transferData.userID}`);
    const direct = await processPerformTransferJob({
      ...transferData,
      signingProvider: 'privy'
    } as PerformTransferJob);
    return { ...direct, jobId: `inline-${Date.now()}` };
  }

  let queue: Queue | null = null;
  try {
    queue = new Queue('perform-transfer', { connection });

    const job = await queue.add('perform-transfer', transferData, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 500
    });
    const jobId = job.id ?? `transfer-${Date.now()}`;
    console.log(`[Transfer] 📦 Dispatched PerformTransfer job ${jobId} for user ${transferData.userID}`);

    try {
      const queueEvents = new QueueEvents('perform-transfer', { connection });
      await queueEvents.waitUntilReady();
      try {
        const result = await job.waitUntilFinished(queueEvents, 15000);
        await queueEvents.close().catch(() => undefined);
        await queue.close().catch(() => undefined);
        return { ...(result as PerformTransferResult), jobId };
      } catch (waitErr: unknown) {
        await queueEvents.close().catch(() => undefined);
        await queue.close().catch(() => undefined);
        console.log(
          `[Transfer] ⏳ Job ${jobId} queued (worker processing async):`,
          waitErr instanceof Error ? waitErr.message : String(waitErr)
        );
        return buildQueuedReceipt(jobId);
      }
    } catch (eventsErr: unknown) {
      await queue.close().catch(() => undefined);
      console.log(
        `[Transfer] ⏳ Job ${jobId} queued (QueueEvents unavailable):`,
        eventsErr instanceof Error ? eventsErr.message : String(eventsErr)
      );
      return buildQueuedReceipt(jobId);
    }
  } catch (err: unknown) {
    await queue?.close().catch(() => undefined);
    console.warn(
      `[Transfer] ⚠️ Redis unavailable, executing PerformTransfer inline for user ${transferData.userID}:`,
      err instanceof Error ? err.message : String(err)
    );
    const direct = await processPerformTransferJob({
      ...transferData,
      signingProvider: 'privy'
    } as PerformTransferJob);
    return { ...direct, jobId: `inline-${Date.now()}` };
  }
}

// Run initial processing tasks on startup
async function runInitialTasks(): Promise<void> {
  await recordWorkerHeartbeat();

  const recovered = await recoverStaleProcessingWithdrawals(5);
  if (recovered > 0) {
    console.log(`[Worker] Recovered ${recovered} stale withdrawal(s) on startup.`);
  }

  await processCryptoWithdrawals();
}

runInitialTasks().catch((err: unknown) => {
  console.error('[Worker] Initial tasks failed:', err instanceof Error ? err.message : err);
});

export { recordWorkerHeartbeat, dispatchPerformTransfer };

console.log('✅ Kudi Background Worker fully initialized with BullMQ');
