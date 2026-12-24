import { prisma } from '@kudi/database';
import { SelfCustodyProvider } from '@kudi/chains';
import { workerConfig } from '@kudi/config';
import { RuntimeChainConfig } from '@kudi/types';
import { RECONCILIATION_UNBACKED_STATUSES } from '../lib/helpers';
import { upsertOperatorAlert } from '../lib/alerts';

type NumericRow = Record<string, unknown>;

const selfCustody = new SelfCustodyProvider();

function numberFrom(row: NumericRow | undefined, key: string): number {
  if (!row || row[key] === null || row[key] === undefined) return 0;
  return Number(row[key]) || 0;
}

export interface TreasuryChainBalanceSnapshot {
  chainId: string;
  chainType: 'SOLANA' | 'EVM' | 'STELLAR';
  tokenSymbol: string;
  treasuryAddress: string;
  balanceUSDC: number | null;
  error?: string;
}

export interface ReconciliationMetrics {
  totalLiabilityUSDC: number;
  totalAvailableUSDC: number;
  totalReservedUSDC: number;
  pendingCashOutUSDC: number;
  confirmedCashOutUSDC: number;
  failedCashOutUSDC: number;
  unbackedExposureUSDC: number;
  floatExposureUSDC: number;
  unsupportedSweepUSDC: number;
  pendingWithdrawalUSDC: number;
  processingWithdrawalUSDC: number;
  broadcastWithdrawalUSDC: number;
  totalOnChainTreasuryUSDC: number;
  treasuryBalances: Record<string, TreasuryChainBalanceSnapshot>;
}

const UNBACKED_EXPOSURE_ALERT_REFERENCE = 'unbacked-exposure-active';

async function loadTreasuryTargets(): Promise<
  Array<{
    chainId: string;
    chainType: 'SOLANA' | 'EVM' | 'STELLAR';
    tokenSymbol: string;
    tokenAddress: string;
    tokenDecimals: number;
    rpcUrl?: string;
    treasuryAddress: string;
  }>
> {
  try {
    const row = await prisma.appConfig.findUnique({ where: { key: 'chain_registry' } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const targets: Array<{
          chainId: string;
          chainType: 'SOLANA' | 'EVM' | 'STELLAR';
          tokenSymbol: string;
          tokenAddress: string;
          tokenDecimals: number;
          rpcUrl?: string;
          treasuryAddress: string;
        }> = [];
        for (const chain of parsed as RuntimeChainConfig[]) {
          if (!chain?.enabled) continue;
          const treasuryAddress =
            chain.treasuryAddress ||
            (chain.type === 'SOLANA'
              ? workerConfig.KUDI_TREASURY_SOLANA_ADDRESS
              : chain.type === 'STELLAR'
                ? workerConfig.KUDI_TREASURY_STELLAR_ADDRESS
                : workerConfig.KUDI_TREASURY_EVM_ADDRESS) ||
            '';
          if (!treasuryAddress) continue;

          targets.push({
            chainId: chain.type === 'SOLANA' ? 'solana' : chain.type === 'STELLAR' ? 'stellar' : chain.id,
            chainType: chain.type,
            tokenSymbol: chain.tokenSymbol || 'USDC',
            tokenAddress: chain.tokenContractAddress,
            tokenDecimals: chain.tokenDecimals ?? (chain.type === 'STELLAR' ? 7 : 6),
            rpcUrl: chain.rpcUrl,
            treasuryAddress
          });
        }
        if (targets.length > 0) return targets;
      }
    }
  } catch (err: unknown) {
    console.warn(
      '[Reconciliation] Could not read chain_registry for treasury balance queries (using env targets):',
      err instanceof Error ? err.message : String(err)
    );
  }

  const defaults: Array<{
    chainId: string;
    chainType: 'SOLANA' | 'EVM' | 'STELLAR';
    tokenSymbol: string;
    tokenAddress: string;
    tokenDecimals: number;
    rpcUrl?: string;
    treasuryAddress: string;
  }> = [];

  if (workerConfig.KUDI_TREASURY_SOLANA_ADDRESS) {
    defaults.push({
      chainId: 'solana',
      chainType: 'SOLANA',
      tokenSymbol: 'USDC',
      tokenAddress: workerConfig.USDC_MINT_ADDRESS,
      tokenDecimals: 6,
      rpcUrl: workerConfig.SOLANA_RPC_URL,
      treasuryAddress: workerConfig.KUDI_TREASURY_SOLANA_ADDRESS
    });
  }

  if (workerConfig.KUDI_TREASURY_EVM_ADDRESS) {
    defaults.push({
      chainId: 'monad-testnet',
      chainType: 'EVM',
      tokenSymbol: 'AUSD',
      tokenAddress: workerConfig.AUSD_TOKEN_ADDRESS,
      tokenDecimals: 6,
      rpcUrl: workerConfig.MONAD_RPC_URL,
      treasuryAddress: workerConfig.KUDI_TREASURY_EVM_ADDRESS
    });
  }

  if (workerConfig.KUDI_TREASURY_STELLAR_ADDRESS) {
    defaults.push({
      chainId: 'stellar',
      chainType: 'STELLAR',
      tokenSymbol: 'USDC',
      tokenAddress: workerConfig.STELLAR_USDC_ISSUER,
      tokenDecimals: 7,
      rpcUrl: workerConfig.STELLAR_HORIZON_URL,
      treasuryAddress: workerConfig.KUDI_TREASURY_STELLAR_ADDRESS
    });
  }

  return defaults;
}

async function queryLiveTreasuryBalances(): Promise<{
  treasuryBalances: Record<string, TreasuryChainBalanceSnapshot>;
  totalOnChainTreasuryUSDC: number;
}> {
  const targets = await loadTreasuryTargets();
  const treasuryBalances: Record<string, TreasuryChainBalanceSnapshot> = {};
  let totalOnChainTreasuryUSDC = 0;

  await Promise.all(
    targets.map(async (target) => {
      try {
        const balStr = await selfCustody.getWalletBalance(
          target.treasuryAddress,
          target.chainId,
          target.tokenAddress,
          target.tokenDecimals,
          target.rpcUrl
        );
        const parsed = Number(balStr);
        const balanceUSDC = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 1e6) / 1e6 : null;
        treasuryBalances[target.chainId] = {
          chainId: target.chainId,
          chainType: target.chainType,
          tokenSymbol: target.tokenSymbol,
          treasuryAddress: target.treasuryAddress,
          balanceUSDC
        };
        if (balanceUSDC !== null) {
          totalOnChainTreasuryUSDC += balanceUSDC;
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        console.warn(
          `[Reconciliation] ⚠️ Live treasury balance query failed for ${target.chainId}: ${errorMsg}`
        );
        treasuryBalances[target.chainId] = {
          chainId: target.chainId,
          chainType: target.chainType,
          tokenSymbol: target.tokenSymbol,
          treasuryAddress: target.treasuryAddress,
          balanceUSDC: null,
          error: errorMsg
        };
      }
    })
  );

  return {
    treasuryBalances,
    totalOnChainTreasuryUSDC: Math.round(totalOnChainTreasuryUSDC * 1e6) / 1e6
  };
}

export async function recordReconciliationSnapshot(): Promise<ReconciliationMetrics | null> {
  try {
    const balanceRows: NumericRow[] = await prisma.$queryRaw`
      SELECT
        COALESCE(SUM("availableUSDC"), 0) AS "totalAvailableUSDC",
        COALESCE(SUM("reservedUSDC"), 0) AS "totalReservedUSDC"
      FROM "BalanceAccount"
    `;

    // Mutually-exclusive exposure buckets covering every credited Deposit status
    // aligned with RECONCILIATION_UNBACKED_STATUSES (plus NULL unswept deposits).
    const depositRows: NumericRow[] = await prisma.$queryRaw`
      SELECT
        COALESCE(SUM(CASE
          WHEN "cashOutStatus" = 'CONFIRMED' THEN "amountUSDC"
          ELSE 0
        END), 0) AS "sweptUSDC",

        COALESCE(SUM(CASE
          WHEN "cashOutStatus" = 'SWEEP_UNSUPPORTED' THEN "amountUSDC"
          ELSE 0
        END), 0) AS "unsupportedSweepUSDC",

        COALESCE(SUM(CASE
          WHEN "cashOutStatus" = 'FLOAT_EXPOSURE'
            OR ("privyWalletId" IS NULL AND COALESCE("cashOutStatus", '') NOT IN ('CONFIRMED', 'SWEEP_UNSUPPORTED'))
          THEN "amountUSDC"
          ELSE 0
        END), 0) AS "floatExposureUSDC",

        COALESCE(SUM(CASE
          WHEN "privyWalletId" IS NOT NULL
            AND "cashOutStatus" IN ('FAILED', 'SWEEP_FAILED', 'BLOCKED')
          THEN "amountUSDC"
          ELSE 0
        END), 0) AS "sweepFailedUSDC",

        COALESCE(SUM(CASE
          WHEN "privyWalletId" IS NOT NULL
            AND "cashOutStatus" IN ('PENDING', 'SWEEP_PROCESSING')
          THEN "amountUSDC"
          ELSE 0
        END), 0) AS "processingSweepUSDC",

        COALESCE(SUM(CASE
          WHEN "privyWalletId" IS NOT NULL
            AND ("cashOutStatus" IS NULL OR "cashOutStatus" = 'SWEEP_PENDING')
          THEN "amountUSDC"
          ELSE 0
        END), 0) AS "pendingSweepUSDC"
      FROM "Deposit"
      WHERE "creditStatus" = 'CREDITED'
    `;

    const withdrawalRows: NumericRow[] = await prisma.$queryRaw`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'PENDING' THEN "amountUSDC" ELSE 0 END), 0) AS "pendingWithdrawalUSDC",
        COALESCE(SUM(CASE WHEN status = 'PROCESSING' THEN "amountUSDC" ELSE 0 END), 0) AS "processingWithdrawalUSDC",
        COALESCE(SUM(CASE WHEN status = 'BROADCAST' THEN "amountUSDC" ELSE 0 END), 0) AS "broadcastWithdrawalUSDC"
      FROM "Withdrawal"
    `;

    const { treasuryBalances, totalOnChainTreasuryUSDC } = await queryLiveTreasuryBalances();

    const balance = balanceRows[0];
    const deposits = depositRows[0];
    const withdrawals = withdrawalRows[0];

    const totalAvailableUSDC = numberFrom(balance, 'totalAvailableUSDC');
    const totalReservedUSDC = numberFrom(balance, 'totalReservedUSDC');
    const totalLiabilityUSDC = totalAvailableUSDC + totalReservedUSDC;

    const pendingSweepUSDC = numberFrom(deposits, 'pendingSweepUSDC');
    const processingSweepUSDC = numberFrom(deposits, 'processingSweepUSDC');
    const sweptUSDC = numberFrom(deposits, 'sweptUSDC');
    const sweepFailedUSDC = numberFrom(deposits, 'sweepFailedUSDC');
    const floatExposureUSDC = numberFrom(deposits, 'floatExposureUSDC');
    const unsupportedSweepUSDC = numberFrom(deposits, 'unsupportedSweepUSDC');
    const pendingWithdrawalUSDC = numberFrom(withdrawals, 'pendingWithdrawalUSDC');
    const processingWithdrawalUSDC = numberFrom(withdrawals, 'processingWithdrawalUSDC');
    const broadcastWithdrawalUSDC = numberFrom(withdrawals, 'broadcastWithdrawalUSDC');

    // Unbacked exposure = all credited deposits not yet confirmed swept to treasury
    const unbackedExposureUSDC =
      Math.round(
        (pendingSweepUSDC +
          processingSweepUSDC +
          sweepFailedUSDC +
          floatExposureUSDC +
          unsupportedSweepUSDC) *
          1e6
      ) / 1e6;

    const pendingCashOutUSDC = pendingSweepUSDC + processingSweepUSDC;
    const confirmedCashOutUSDC = sweptUSDC;
    const failedCashOutUSDC = sweepFailedUSDC;

    const netReserveUSDC = Math.round((totalOnChainTreasuryUSDC - totalLiabilityUSDC) * 1e6) / 1e6;
    const backingRatioPct =
      totalLiabilityUSDC > 0
        ? Math.round((totalOnChainTreasuryUSDC / totalLiabilityUSDC) * 10_000) / 100
        : 100;

    const snapshotMetadata = {
      source: 'worker',
      version: 2,
      unbackedExposureUSDC,
      breakdown: {
        pendingSweepUSDC,
        processingSweepUSDC,
        sweepFailedUSDC,
        floatExposureUSDC,
        unsupportedSweepUSDC
      },
      treasuryBalances,
      totalOnChainTreasuryUSDC,
      netReserveUSDC,
      backingRatioPct,
      measuredAt: new Date().toISOString()
    };

    await prisma.$executeRaw`
      INSERT INTO "ReconciliationSnapshot" (
        id,
        "totalLiabilityUSDC",
        "totalAvailableUSDC",
        "totalReservedUSDC",
        "pendingCashOutUSDC",
        "confirmedCashOutUSDC",
        "failedCashOutUSDC",
        "unbackedExposureUSDC",
        "pendingWithdrawalUSDC",
        "processingWithdrawalUSDC",
        "broadcastWithdrawalUSDC",
        metadata,
        "createdAt"
      ) VALUES (
        gen_random_uuid(),
        ${totalLiabilityUSDC},
        ${totalAvailableUSDC},
        ${totalReservedUSDC},
        ${pendingCashOutUSDC},
        ${confirmedCashOutUSDC},
        ${failedCashOutUSDC},
        ${unbackedExposureUSDC},
        ${pendingWithdrawalUSDC},
        ${processingWithdrawalUSDC},
        ${broadcastWithdrawalUSDC},
        ${JSON.stringify(snapshotMetadata)},
        NOW()
      )
    `;

    // Alert if unbacked exposure exceeds threshold using a STABLE deduplication reference
    const alertThreshold = workerConfig.RECONCILIATION_ALERT_THRESHOLD_USDC ?? 10000;
    if (unbackedExposureUSDC >= alertThreshold) {
      await upsertOperatorAlert({
        type: 'UNBACKED_EXPOSURE_THRESHOLD',
        severity: unbackedExposureUSDC >= alertThreshold * 5 ? 'CRITICAL' : 'WARNING',
        title: `Unbacked Exposure Alert: $${unbackedExposureUSDC.toFixed(2)} USDC`,
        body: `Unbacked on-chain exposure (${RECONCILIATION_UNBACKED_STATUSES.join(', ')}) has exceeded threshold of $${alertThreshold.toFixed(2)} USDC. Current: $${unbackedExposureUSDC.toFixed(2)} USDC (On-chain treasury: $${totalOnChainTreasuryUSDC.toFixed(2)} USDC vs Liability: $${totalLiabilityUSDC.toFixed(2)} USDC).`,
        reference: UNBACKED_EXPOSURE_ALERT_REFERENCE,
        metadata: {
          unbackedExposureUSDC,
          thresholdUSDC: alertThreshold,
          totalLiabilityUSDC,
          totalOnChainTreasuryUSDC,
          backingRatioPct,
          breakdown: {
            pendingSweepUSDC,
            processingSweepUSDC,
            sweepFailedUSDC,
            floatExposureUSDC,
            unsupportedSweepUSDC
          }
        }
      });
    }

    return {
      totalLiabilityUSDC,
      totalAvailableUSDC,
      totalReservedUSDC,
      pendingCashOutUSDC,
      confirmedCashOutUSDC,
      failedCashOutUSDC,
      unbackedExposureUSDC,
      floatExposureUSDC,
      unsupportedSweepUSDC,
      pendingWithdrawalUSDC,
      processingWithdrawalUSDC,
      broadcastWithdrawalUSDC,
      totalOnChainTreasuryUSDC,
      treasuryBalances
    };
  } catch (err: unknown) {
    console.error('[Reconciliation] Snapshot failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}
