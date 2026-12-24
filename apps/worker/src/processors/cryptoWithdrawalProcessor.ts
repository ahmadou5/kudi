/**
 * Durable crypto withdrawal processor.
 *
 * The API creates Withdrawal rows after debiting the user's ledger. This worker
 * claims pending rows from the database, broadcasts from user/treasury wallets,
 * confirms on-chain finality, notifies the user via in-app Notification + Expo Push,
 * and rolls back the ledger on permanent failure. No financial job state lives in memory.
 */

import { SelfCustodyProvider, StellarProvider, resolveGasPaymentMode } from '@kudi/chains';
import { RuntimeChainConfig, WithdrawalStatus } from '@kudi/types';
import { prisma, checkDripEligibility, recordDrip } from '@kudi/database';
import { extractPrivyWalletId, safeParseMetadata } from '../lib/helpers';
import { upsertOperatorAlert } from '../lib/alerts';
import { createInAppAndPushNotification } from '../lib/notifications';

const selfCustody = new SelfCustodyProvider();

type EvmChainOverride = Parameters<SelfCustodyProvider['sendCrypto']>[0]['evmOverride'];

const REGISTRY_CACHE_TTL_MS = 20_000;
let cachedChainRegistry: RuntimeChainConfig[] | null = null;
let chainRegistryFetchedAt = 0;

async function getChainRegistry(): Promise<RuntimeChainConfig[] | null> {
  const now = Date.now();
  if (chainRegistryFetchedAt > 0 && now - chainRegistryFetchedAt < REGISTRY_CACHE_TTL_MS) {
    return cachedChainRegistry;
  }

  try {
    const row = await prisma.appConfig.findUnique({ where: { key: 'chain_registry' } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        cachedChainRegistry = parsed as RuntimeChainConfig[];
        chainRegistryFetchedAt = now;
        return cachedChainRegistry;
      }
    }
    cachedChainRegistry = null;
    chainRegistryFetchedAt = now;
    return null;
  } catch (err) {
    console.warn('[Worker CryptoWithdrawalProcessor] Failed to read chain_registry:', err instanceof Error ? err.message : err);
    return cachedChainRegistry;
  }
}

// DB sweep_config wins for gas mode (same shared resolver as the sweep paths);
// env vars are only the fallback. Never trust an unvalidated stored value.
async function getWithdrawalGasPaymentMode() {
  try {
    const config = await prisma.appConfig.findUnique({ where: { key: 'sweep_config' } });
    if (config?.value) {
      return resolveGasPaymentMode(safeParseMetadata(config.value)?.gasPaymentMode);
    }
  } catch (err) {
    console.warn('[Worker CryptoWithdrawalProcessor] Failed to read sweep_config gas mode:', err instanceof Error ? err.message : err);
  }
  return resolveGasPaymentMode(undefined);
}

interface PendingWithdrawalRow {
  id: string;
  reference: string;
  userId: string;
  amountUSDC: number;
  feeUSDC: number;
  toAddress: string;
  chain: string;
  attemptCount: number;
}

function treasuryWalletIdFor(chain: string): string {
  const normalized = (chain || '').trim().toLowerCase();
  if (normalized === 'solana' || normalized.startsWith('solana-')) {
    return process.env.KUDI_SOLANA_TREASURY_WALLET_ID
      || process.env.KUDI_TREASURY_SOLANA_WALLET_ID
      || process.env.PRIVY_SOLANA_TREASURY_WALLET_ID
      || process.env.SOLANA_TREASURY_WALLET_ID
      || process.env.PRIVY_TREASURY_WALLET_ID
      || process.env.KUDI_TREASURY_SOLANA_ADDRESS
      || '';
  }

  if (normalized === 'stellar' || normalized.startsWith('stellar-')) {
    return process.env.KUDI_STELLAR_TREASURY_WALLET_ID
      || process.env.KUDI_TREASURY_STELLAR_WALLET_ID
      || process.env.PRIVY_STELLAR_TREASURY_WALLET_ID
      || '';
  }

  return process.env.KUDI_EVM_TREASURY_WALLET_ID
    || process.env.KUDI_TREASURY_EVM_WALLET_ID
    || process.env.PRIVY_EVM_TREASURY_WALLET_ID
    || process.env.EVM_TREASURY_WALLET_ID
    || process.env.MONAD_TREASURY_WALLET_ID
    || process.env.PRIVY_TREASURY_WALLET_ID
    || process.env.KUDI_TREASURY_EVM_ADDRESS
    || '';
}

async function notifyWithdrawalOutcome(
  job: PendingWithdrawalRow,
  outcome: 'CONFIRMED' | 'FAILED',
  details: { txHash?: string; reason?: string }
): Promise<void> {
  if (outcome === 'CONFIRMED') {
    await createInAppAndPushNotification({
      userId: job.userId,
      title: 'Withdrawal Sent ✅',
      body: `Your withdrawal of ${job.amountUSDC.toFixed(2)} USDC on ${job.chain} has been confirmed.`,
      type: 'WITHDRAWAL_CONFIRMED',
      data: {
        type: 'WITHDRAWAL_CONFIRMED',
        amountUSDC: job.amountUSDC,
        chain: job.chain,
        toAddress: job.toAddress,
        txHash: details.txHash,
        reference: job.reference,
        route: '/(tabs)/history'
      }
    });
    return;
  }

  await createInAppAndPushNotification({
    userId: job.userId,
    title: 'Withdrawal Reversed ↩️',
    body: `Your withdrawal of ${job.amountUSDC.toFixed(2)} USDC on ${job.chain} failed and your balance has been refunded.`,
    type: 'WITHDRAWAL_FAILED',
    data: {
      type: 'WITHDRAWAL_FAILED',
      amountUSDC: job.amountUSDC,
      chain: job.chain,
      toAddress: job.toAddress,
      reference: job.reference,
      reason: details.reason,
      route: '/(tabs)/history'
    }
  });
}

async function claimPendingWithdrawals(): Promise<PendingWithdrawalRow[]> {
  const rows: any[] = await prisma.$transaction(async (tx) => {
    const claimed: any[] = await tx.$queryRaw`
      SELECT id, reference, "userId", "amountUSDC", "feeUSDC", "toAddress", chain, "attemptCount"
      FROM "Withdrawal"
      WHERE status = 'PENDING'
        AND "nextAttemptAt" <= NOW()
      ORDER BY "createdAt" ASC
      LIMIT 10
      FOR UPDATE SKIP LOCKED
    `;

    if (claimed.length === 0) return claimed;

    const references = claimed.map((row) => row.reference);
    await tx.$executeRaw`
      UPDATE "Withdrawal"
      SET status = 'PROCESSING',
          "attemptCount" = "attemptCount" + 1,
          "updatedAt" = NOW()
      WHERE reference = ANY(${references})
    `;

    return claimed;
  });

  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    userId: row.userId,
    amountUSDC: Number(row.amountUSDC),
    feeUSDC: Number(row.feeUSDC ?? Number(process.env.USDC_FEE || 0.01)),
    toAddress: row.toAddress,
    chain: row.chain,
    attemptCount: Number(row.attemptCount || 0)
  }));
}

export async function recoverStaleProcessingWithdrawals(staleAfterMinutes = 5): Promise<number> {
  const recovered = await prisma.$executeRaw`
    UPDATE "Withdrawal"
    SET status = 'PENDING',
        "nextAttemptAt" = NOW(),
        "failureReason" = 'Recovered stale PROCESSING withdrawal with no tx hash',
        "updatedAt" = NOW()
    WHERE status = 'PROCESSING'
      AND "txHash" IS NULL
      AND "updatedAt" < NOW() - (${staleAfterMinutes} * INTERVAL '1 minute')
  `;

  if (recovered > 0) {
    console.warn(`[Worker CryptoWithdrawalProcessor] Recovered ${recovered} stale PROCESSING withdrawal(s).`);
  }

  return recovered;
}

async function markWithdrawal(
  reference: string,
  status: WithdrawalStatus,
  update: { txHash?: string; failureReason?: string; nextAttemptSeconds?: number } = {}
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Withdrawal"
    SET status = ${status},
        "txHash" = COALESCE(${update.txHash ?? null}, "txHash"),
        "failureReason" = ${update.failureReason ?? null},
        "nextAttemptAt" = CASE
          WHEN ${update.nextAttemptSeconds ?? null}::int IS NULL THEN "nextAttemptAt"
          ELSE NOW() + (${update.nextAttemptSeconds ?? 0} * INTERVAL '1 second')
        END,
        "updatedAt" = NOW()
    WHERE reference = ${reference}
  `;
}

async function recordWithdrawalReversal(job: PendingWithdrawalRow, reason: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const revReference = `rev_${job.reference}`;

    // 1. Idempotency check: if reversal is already recorded, return immediately
    const existingRev: any[] = await tx.$queryRaw`
      SELECT id FROM "LedgerEntry"
      WHERE type = 'DEPOSIT_CREDIT' AND "referenceId" = ${revReference}
      LIMIT 1
    `;
    if (existingRev.length > 0) {
      console.log(`[Worker CryptoWithdrawalProcessor] Reversal ${revReference} already applied — skipping duplicate credit.`);
      return;
    }

    // 2. Matching debit check: ensure a SPEND_DEBIT was actually recorded for this reference.
    //    Read the fee from its metadata so we restore exactly what was debited —
    //    historical rows (pre fee-recording) have no fee and restore amount only.
    const matchingDebit: any[] = await tx.$queryRaw`
      SELECT id, metadata FROM "LedgerEntry"
      WHERE type = 'SPEND_DEBIT' AND "referenceId" = ${job.reference}
      LIMIT 1
    `;
    if (matchingDebit.length === 0) {
      console.warn(`[Worker CryptoWithdrawalProcessor] ⚠️ Skipping reversal for ${job.reference}: original SPEND_DEBIT was never recorded in LedgerEntry.`);
      return;
    }

    let recordedFeeUSDC = 0;
    const debitMeta = safeParseMetadata(matchingDebit[0].metadata);
    const parsedFee = Number(debitMeta?.feeUSDC);
    if (Number.isFinite(parsedFee) && parsedFee > 0) {
      recordedFeeUSDC = parsedFee;
    }
    const restoredAmountUSDC = Math.round((job.amountUSDC + recordedFeeUSDC) * 1e6) / 1e6;

    const latest: any[] = await tx.$queryRaw`
      SELECT "resultingBalanceUSDC"
      FROM "LedgerEntry"
      WHERE "userId" = ${job.userId}
      ORDER BY "createdAt" DESC
      LIMIT 1
    `;
    const initialBalance = latest.length ? Number(latest[0].resultingBalanceUSDC) : 0;

    await tx.$executeRaw`
      INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), ${job.userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
      ON CONFLICT ("userId", asset) DO NOTHING
    `;

    const rows: any[] = await tx.$queryRaw`
      SELECT "availableUSDC"
      FROM "BalanceAccount"
      WHERE "userId" = ${job.userId} AND asset = 'USDC'
      FOR UPDATE
    `;
    const currentBalance = rows.length ? Number(rows[0].availableUSDC) : initialBalance;
    const restoredBalance = currentBalance + restoredAmountUSDC;

    await tx.$executeRaw`
      UPDATE "BalanceAccount"
      SET "availableUSDC" = ${restoredBalance}, version = version + 1, "updatedAt" = NOW()
      WHERE "userId" = ${job.userId} AND asset = 'USDC'
    `;

    await tx.$executeRaw`
      INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
      VALUES (
        gen_random_uuid(),
        ${job.userId},
        'DEPOSIT_CREDIT',
        ${restoredAmountUSDC},
        ${restoredBalance},
        ${revReference},
        ${JSON.stringify({
          reference: job.reference,
          reason,
          type: 'CRYPTO_SEND_REVERSAL',
          title: 'Crypto Send Reversal',
          subtitle: 'Restored to Balance',
          feeUSDC: recordedFeeUSDC
        })},
        NOW()
      )
      ON CONFLICT (type, "referenceId") DO NOTHING
    `;
  });
}

export async function processCryptoWithdrawals(): Promise<void> {
  const jobs = await claimPendingWithdrawals();
  if (jobs.length === 0) return;

  console.log(`[Worker CryptoWithdrawalProcessor] Found ${jobs.length} pending withdrawal(s).`);

  const registry = await getChainRegistry();

  for (const job of jobs) {
    const attemptsAfterThisRun = job.attemptCount + 1;

    let primaryTxHash = '';

    const chainConfig = registry?.find((c) => c.id === job.chain);
    const isSolana = job.chain === 'solana' || job.chain.startsWith('solana-') || chainConfig?.type === 'SOLANA';
    const isStellar = job.chain === 'stellar' || job.chain.startsWith('stellar-') || chainConfig?.type === 'STELLAR';
    const evmOverride: EvmChainOverride = !isSolana && !isStellar && chainConfig
      ? {
          chainId: chainConfig.evmChainId,
          rpcUrl: chainConfig.rpcUrl,
          tokenAddress: chainConfig.tokenContractAddress,
          tokenDecimals: chainConfig.tokenDecimals
        }
      : undefined;

    try {
      // ── Stellar Withdrawal Path (Fee-Bump Sponsored via Privy Tier-2 raw_sign) ──
      if (isStellar) {
        const stellarNetwork = chainConfig?.stellarNetwork || (process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet');
        const stellarUsdcIssuer =
          chainConfig?.tokenContractAddress ||
          process.env.STELLAR_USDC_ISSUER ||
          (stellarNetwork === 'public'
            ? 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
            : 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
        const stellarProvider = new StellarProvider({
          gasWalletId: process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
          gasWalletPubkey: process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
          network: stellarNetwork,
          horizonUrl: chainConfig?.rpcUrl || process.env.STELLAR_HORIZON_URL,
          horizonUrlFallback: chainConfig?.rpcUrlFallback || process.env.STELLAR_HORIZON_URL_FALLBACK,
          usdcIssuer: stellarUsdcIssuer
        });

        const stellarTreasuryAddr = chainConfig?.treasuryAddress || process.env.KUDI_TREASURY_STELLAR_ADDRESS || '';
        const stellarTreasuryWalletId = treasuryWalletIdFor('stellar');

        const userStellarWallet = await prisma.wallet.findFirst({
          where: {
            userId: job.userId,
            OR: [{ chain: 'stellar' }, { address: { startsWith: 'G' } }]
          }
        });
        const userStellarPrivyId = extractPrivyWalletId(userStellarWallet);
        const userStellarAddr = userStellarWallet?.address || '';

        let userStellarUsdc = 0;
        if (userStellarAddr && /^G[A-Z2-7]{55}$/.test(userStellarAddr)) {
          try {
            const acct = await stellarProvider.getAccount(userStellarAddr);
            const usdcBal = acct.balances.find(
              (b) => b.asset_code?.toUpperCase() === 'USDC' && b.asset_issuer === stellarUsdcIssuer
            );
            userStellarUsdc = usdcBal ? parseFloat(usdcBal.balance) || 0 : 0;
          } catch (balErr) {
            console.warn(
              `[Worker CryptoWithdrawalProcessor] Could not fetch Stellar balance for ${userStellarAddr.slice(0, 8)}...:`,
              balErr instanceof Error ? balErr.message : balErr
            );
          }
        }

        const useUserWallet = Boolean(
          userStellarPrivyId &&
          userStellarAddr &&
          /^G[A-Z2-7]{55}$/.test(userStellarAddr) &&
          userStellarUsdc >= job.amountUSDC
        );
        const sourceWalletId = useUserWallet ? userStellarPrivyId! : stellarTreasuryWalletId;
        const sourceAddress = useUserWallet ? userStellarAddr : stellarTreasuryAddr;

        if (!sourceWalletId || !sourceAddress) {
          throw new Error(
            'Stellar withdrawal unavailable: KUDI_STELLAR_TREASURY_WALLET_ID and KUDI_TREASURY_STELLAR_ADDRESS must be configured'
          );
        }

        console.log(
          `[Worker CryptoWithdrawalProcessor] 📤 Stellar Fee-Bump send: ${job.amountUSDC} USDC from ${
            useUserWallet ? 'user wallet' : 'Kudi Stellar Treasury'
          } (${sourceAddress.slice(0, 8)}...) → ${job.toAddress.slice(0, 8)}...`
        );

        const res = await stellarProvider.executeSponsoredPayment({
          userWalletId: sourceWalletId,
          userPubkey: sourceAddress,
          toAddress: job.toAddress,
          amount: job.amountUSDC.toFixed(7),
          assetCode: 'USDC',
          assetIssuer: stellarUsdcIssuer
        });

        primaryTxHash = res.feeBumpTxHash;

        // If paid from Stellar Treasury while user still had partial USDC on Stellar, sweep it in background
        if (!useUserWallet && userStellarPrivyId && userStellarAddr && userStellarUsdc > 0.05 && stellarTreasuryAddr) {
          const sweepAmt = Math.min(userStellarUsdc, job.amountUSDC);
          stellarProvider
            .executeSponsoredPayment({
              userWalletId: userStellarPrivyId,
              userPubkey: userStellarAddr,
              toAddress: stellarTreasuryAddr,
              amount: sweepAmt.toFixed(7),
              assetCode: 'USDC',
              assetIssuer: stellarUsdcIssuer
            })
            .then((s) =>
              console.log(
                `[Worker CryptoWithdrawalProcessor] 🧹 Swept partial ${sweepAmt} Stellar USDC to treasury (tx ${s.feeBumpTxHash.slice(0, 12)}...)`
              )
            )
            .catch(async (e) => {
              const errMsg = e instanceof Error ? e.message : String(e);
              console.warn(`[Worker CryptoWithdrawalProcessor] Partial Stellar sweep failed:`, errMsg);
              await upsertOperatorAlert({
                type: 'TREASURY_REBALANCE_FAILED',
                severity: 'HIGH',
                title: `Stellar treasury rebalance failed (${job.reference})`,
                body: `Failed to sweep partial ${sweepAmt.toFixed(2)} USDC from user Stellar wallet back to treasury after withdrawal ${job.reference}: ${errMsg}`,
                reference: job.reference,
                metadata: {
                  withdrawalRef: job.reference,
                  userId: job.userId,
                  chain: 'stellar',
                  rebalanceAmountUSDC: sweepAmt,
                  error: errMsg
                }
              });
            });
        }

        // Stellar SCP finality is immediate upon Horizon submission success
        await markWithdrawal(job.reference, WithdrawalStatus.CONFIRMED, { txHash: primaryTxHash });
        await notifyWithdrawalOutcome(job, 'CONFIRMED', { txHash: primaryTxHash });
        console.log(`[Worker CryptoWithdrawalProcessor] ✅ Stellar withdrawal ${job.reference} CONFIRMED (tx: ${primaryTxHash})`);
        continue;
      }

      const gasPaymentMode = await getWithdrawalGasPaymentMode();
      const treasuryAddr = chainConfig?.treasuryAddress
        || (isSolana
          ? process.env.KUDI_TREASURY_SOLANA_ADDRESS
          : process.env.KUDI_TREASURY_EVM_ADDRESS);
      const treasuryWalletId = treasuryWalletIdFor(isSolana ? 'solana' : job.chain);

      // Find user's target-chain wallet (universal 0x reuse across all EVM chains)
      const userTargetWallet = await prisma.wallet.findFirst({
        where: isSolana
          ? { userId: job.userId, chain: 'solana' }
          : { userId: job.userId, address: { startsWith: '0x' } }
      });

      const userTargetPrivyId = extractPrivyWalletId(userTargetWallet);
      const userTargetAddress = userTargetWallet?.address || '';

      // Check on-chain balance on target chain wallet
      let targetChainBalance = 0;
      let balanceFetchFailed = false;
      if (userTargetAddress) {
        try {
          const tokenAddr = chainConfig?.tokenContractAddress
            || (isSolana ? process.env.USDC_MINT_ADDRESS : process.env.AUSD_TOKEN_ADDRESS);
          const balStr = await selfCustody.getWalletBalance(
            userTargetAddress,
            job.chain,
            tokenAddr,
            chainConfig?.tokenDecimals,
            evmOverride?.rpcUrl
          );
          targetChainBalance = parseFloat(balStr) || 0;
        } catch (balErr) {
          console.warn(
            `[Worker CryptoWithdrawalProcessor] ⚠️ Could not fetch live balance for ${userTargetAddress.slice(0, 8)}...:`,
            balErr instanceof Error ? balErr.message : balErr
          );
          targetChainBalance = 0; // Conservative: assume 0 if fetch fails
          balanceFetchFailed = true;
        }
      }

      const dripHooks = {
        depositAmountUSDC: job.amountUSDC,
        checkDripEligibility: (ctx: Parameters<typeof checkDripEligibility>[1]) => checkDripEligibility(prisma, ctx),
        recordDrip: (rec: Parameters<typeof recordDrip>[1]) => recordDrip(prisma, rec)
      };

      // If balance fetch failed, force netting path (Case B) so we don't optimistically assume funds
      const hasEnoughBalance = targetChainBalance >= job.amountUSDC + job.feeUSDC && !balanceFetchFailed;

      if (hasEnoughBalance || !userTargetPrivyId) {
        // CASE A: Single wallet has enough balance on target chain (or falling back to Treasury)
        const signingWalletId = hasEnoughBalance && userTargetPrivyId ? userTargetPrivyId : treasuryWalletId;
        const depositWalletAddress = hasEnoughBalance && userTargetAddress ? userTargetAddress : (treasuryAddr || '');
        const sendingFromUserWallet = Boolean(hasEnoughBalance && userTargetPrivyId);

        console.log(
          `[Worker CryptoWithdrawalProcessor] 📤 Single-wallet send: ${job.amountUSDC} USDC on ${job.chain} ` +
          `from ${depositWalletAddress.slice(0, 8)}... (${signingWalletId}) → ${job.toAddress.slice(0, 8)}...`
        );

        try {
          const { txHash } = await selfCustody.sendCryptoWithGasRetry(
            {
              treasuryWalletId: signingWalletId,
              fromAddress: depositWalletAddress,
              depositWalletId: depositWalletAddress,
              toAddress: job.toAddress,
              amountUSDC: job.amountUSDC,
              chain: job.chain,
              evmOverride,
              gasPaymentMode,
              idempotencyKey: job.reference,
              feeUSDC: sendingFromUserWallet ? job.feeUSDC : 0,
              feePayerAddress: treasuryAddr
            },
            depositWalletAddress,
            dripHooks
          );
          primaryTxHash = txHash;
        } catch (err: any) {
          // If user wallet has no token account or invalid token account, fall back to treasury
          const errorMsg = err?.message || String(err);
          if (
            (errorMsg.includes('Source USDC token account not found') || errorMsg.includes('InvalidAccountData')) &&
            sendingFromUserWallet &&
            treasuryWalletId
          ) {
            console.warn(
              `[Worker CryptoWithdrawalProcessor] ⚠️ User wallet has no/invalid USDC token account, falling back to treasury...`
            );
            const { txHash } = await selfCustody.sendCryptoWithGasRetry(
              {
                treasuryWalletId,
                fromAddress: treasuryAddr || '',
                depositWalletId: treasuryAddr || '',
                toAddress: job.toAddress,
                amountUSDC: job.amountUSDC,
                chain: job.chain,
                evmOverride,
                gasPaymentMode,
                idempotencyKey: `${job.reference}_treasury_fallback`,
                feeUSDC: 0,
                feePayerAddress: treasuryAddr
              },
              treasuryAddr || '',
              dripHooks
            );
            primaryTxHash = txHash;
          } else {
            throw err;
          }
        }
      } else {
        // CASE B: Target wallet balance is less than requested withdrawal amount.
        // Execute safe Cross-Chain Netting via Privy:
        // 1. Send available balance from User's target-chain wallet to Recipient.
        // 2. Treasury sends remaining shortfall (or FULL job.amountUSDC if Step 1 failed — NEVER shortchange recipient!).
        //    Uses sendCryptoWithGasRetry with feeUSDC: 0 (no double-charge).
        // 3. Rebalance Treasury from User's secondary chain wallet (handling Solana, Stellar G..., and EVM cleanly).
        //    If Step 3 fails, upsert deduplicated OperatorAlert('TREASURY_REBALANCE_FAILED').

        const feeAmountUSDC = job.feeUSDC;
        const userDirectAmount = Math.max(0, Math.floor((targetChainBalance - feeAmountUSDC) * 100) / 100);
        let step1Succeeded = false;

        console.log(
          `[Worker CryptoWithdrawalProcessor] 🔀 Multi-chain netting send for ${job.reference}: ` +
          `User Target Wallet direct candidate=$${userDirectAmount}, requested=$${job.amountUSDC}`
        );

        // Step 1: User target wallet sends available balance directly to Recipient
        if (userDirectAmount > 0 && userTargetPrivyId && userTargetAddress) {
          try {
            const res1 = await selfCustody.sendCryptoWithGasRetry(
              {
                treasuryWalletId: userTargetPrivyId,
                fromAddress: userTargetAddress,
                depositWalletId: userTargetAddress,
                toAddress: job.toAddress,
                amountUSDC: userDirectAmount,
                chain: job.chain,
                evmOverride,
                gasPaymentMode,
                idempotencyKey: `${job.reference}_user_direct`,
                feeUSDC: job.feeUSDC,
                feePayerAddress: treasuryAddr
              },
              userTargetAddress,
              dripHooks
            );
            step1Succeeded = true;
            console.log(`[Worker CryptoWithdrawalProcessor] ✅ Step 1 User Direct Send Tx: ${res1.txHash}`);
          } catch (e1) {
            step1Succeeded = false;
            console.warn(
              `[Worker CryptoWithdrawalProcessor] ⚠️ Step 1 User Direct Send failed (${e1 instanceof Error ? e1.message : String(e1)}) ` +
              `— Treasury will cover the FULL $${job.amountUSDC} USDC so recipient is never shortchanged.`
            );
          }
        }

        // Step 2: Treasury covers exact remaining amount (FULL job.amountUSDC if Step 1 did not execute/failed)
        const treasuryCoverAmount = step1Succeeded
          ? Math.round((job.amountUSDC - userDirectAmount) * 100) / 100
          : job.amountUSDC;

        if (treasuryCoverAmount <= 0) {
          throw new Error(`Invalid treasury cover amount (${treasuryCoverAmount}) for withdrawal ${job.reference}`);
        }

        const res2 = await selfCustody.sendCryptoWithGasRetry(
          {
            treasuryWalletId,
            fromAddress: treasuryAddr || '',
            depositWalletId: treasuryAddr || '',
            toAddress: job.toAddress,
            amountUSDC: treasuryCoverAmount,
            chain: job.chain,
            evmOverride,
            gasPaymentMode,
            idempotencyKey: `${job.reference}_treasury_cover`,
            feeUSDC: 0, // Do NOT double-charge feeUSDC in Step 2
            feePayerAddress: treasuryAddr
          },
          treasuryAddr || '',
          dripHooks
        );
        primaryTxHash = res2.txHash;
        console.log(
          `[Worker CryptoWithdrawalProcessor] ✅ Step 2 Treasury Cover Send Tx: ${res2.txHash} ($${treasuryCoverAmount} USDC)`
        );

        // Step 3: Secondary chain wallet transfers treasuryCoverAmount back to Treasury
        const secondaryChainConfig = registry !== null
          ? registry.find((c) => c.id !== job.chain && c.enabled)
          : undefined;
        const secondaryChain = registry !== null
          ? secondaryChainConfig?.id
          : (isSolana ? 'monad' : 'solana');

        if (secondaryChain) {
          const normalizedSecondary = secondaryChain.trim().toLowerCase();
          const secondaryIsSolana =
            normalizedSecondary === 'solana' ||
            normalizedSecondary.startsWith('solana-') ||
            secondaryChainConfig?.type === 'SOLANA';
          const secondaryIsStellar =
            !secondaryIsSolana &&
            (normalizedSecondary === 'stellar' ||
              normalizedSecondary.startsWith('stellar-') ||
              secondaryChainConfig?.type === 'STELLAR');

          const secondaryEvmOverride: EvmChainOverride =
            !secondaryIsSolana && !secondaryIsStellar && secondaryChainConfig
              ? {
                  chainId: secondaryChainConfig.evmChainId,
                  rpcUrl: secondaryChainConfig.rpcUrl,
                  tokenAddress: secondaryChainConfig.tokenContractAddress,
                  tokenDecimals: secondaryChainConfig.tokenDecimals
                }
              : undefined;

          const userSecondaryWallet = await prisma.wallet.findFirst({
            where: secondaryIsSolana
              ? { userId: job.userId, chain: 'solana' }
              : secondaryIsStellar
                ? { userId: job.userId, OR: [{ chain: 'stellar' }, { address: { startsWith: 'G' } }] }
                : { userId: job.userId, address: { startsWith: '0x' } }
          });

          const userSecondaryPrivyId = extractPrivyWalletId(userSecondaryWallet);
          const userSecondaryAddress = userSecondaryWallet?.address || '';
          const secondaryTreasuryAddr = secondaryChainConfig?.treasuryAddress
            || (secondaryIsSolana
              ? process.env.KUDI_TREASURY_SOLANA_ADDRESS
              : secondaryIsStellar
                ? process.env.KUDI_TREASURY_STELLAR_ADDRESS
                : process.env.KUDI_TREASURY_EVM_ADDRESS);

          const validSecondaryAddress = secondaryIsStellar
            ? /^G[A-Z2-7]{55}$/.test(userSecondaryAddress)
            : Boolean(userSecondaryAddress);

          if (userSecondaryPrivyId && validSecondaryAddress && secondaryTreasuryAddr) {
            try {
              const targetSecondaryChain = secondaryIsSolana
                ? 'solana'
                : secondaryIsStellar
                  ? 'stellar'
                  : secondaryChain;

              const res3 = await selfCustody.sendCryptoWithGasRetry(
                {
                  treasuryWalletId: userSecondaryPrivyId,
                  fromAddress: userSecondaryAddress,
                  depositWalletId: userSecondaryAddress,
                  toAddress: secondaryTreasuryAddr,
                  amountUSDC: treasuryCoverAmount,
                  chain: targetSecondaryChain,
                  usdcMintAddress: secondaryIsSolana
                    ? (secondaryChainConfig?.tokenContractAddress || process.env.USDC_MINT_ADDRESS)
                    : undefined,
                  usdcContractAddress: !secondaryIsSolana
                    ? (secondaryChainConfig?.tokenContractAddress ||
                        (secondaryIsStellar ? process.env.STELLAR_USDC_ISSUER : process.env.AUSD_TOKEN_ADDRESS))
                    : undefined,
                  tokenDecimals: secondaryChainConfig?.tokenDecimals,
                  evmOverride: secondaryEvmOverride,
                  gasPaymentMode,
                  idempotencyKey: `${job.reference}_secondary_netting`,
                  feeUSDC: 0,
                  feePayerAddress: secondaryTreasuryAddr
                },
                userSecondaryAddress,
                dripHooks
              );
              console.log(
                `[Worker CryptoWithdrawalProcessor] ✅ Step 3 Secondary Wallet Netting Tx: ${res3.txHash} ` +
                `(${treasuryCoverAmount} USDC on ${targetSecondaryChain})`
              );
            } catch (e3) {
              const rebalanceErr = e3 instanceof Error ? e3.message : String(e3);
              console.error(
                `[Worker CryptoWithdrawalProcessor] ❌ Step 3 Secondary Wallet Netting failed for ${job.reference} ` +
                `on ${secondaryChain}: ${rebalanceErr}`
              );
              await upsertOperatorAlert({
                type: 'TREASURY_REBALANCE_FAILED',
                severity: 'HIGH',
                title: `Treasury rebalance failed (${job.reference})`,
                body: `Cross-chain netting Step 3 failed to rebalance $${treasuryCoverAmount.toFixed(2)} USDC on ${secondaryChain} back to treasury after withdrawal ${job.reference}: ${rebalanceErr}`,
                reference: job.reference,
                metadata: {
                  withdrawalRef: job.reference,
                  userId: job.userId,
                  primaryChain: job.chain,
                  secondaryChain,
                  treasuryCoverAmountUSDC: treasuryCoverAmount,
                  error: rebalanceErr
                }
              });
            }
          } else {
            const missingDetail = `walletId=${Boolean(userSecondaryPrivyId)}, addressValid=${validSecondaryAddress}, treasury=${Boolean(secondaryTreasuryAddr)}`;
            console.warn(
              `[Worker CryptoWithdrawalProcessor] ⚠️ Step 3 Treasury Rebalance skipped (${missingDetail}) for ${job.reference} on ${secondaryChain}`
            );
            await upsertOperatorAlert({
              type: 'TREASURY_REBALANCE_FAILED',
              severity: 'WARNING',
              title: `Treasury rebalance incomplete (${job.reference})`,
              body: `Cross-chain netting covered $${treasuryCoverAmount.toFixed(2)} USDC from treasury for withdrawal ${job.reference}, but secondary chain (${secondaryChain}) wallet/treasury was unavailable (${missingDetail}).`,
              reference: job.reference,
              metadata: {
                withdrawalRef: job.reference,
                userId: job.userId,
                primaryChain: job.chain,
                secondaryChain,
                treasuryCoverAmountUSDC: treasuryCoverAmount,
                missingDetail
              }
            });
          }
        } else {
          console.log(
            `[Worker CryptoWithdrawalProcessor] ℹ️ Skipping secondary-chain netting for ${job.reference} (single-chain mode).`
          );
        }
      }

      await markWithdrawal(job.reference, WithdrawalStatus.BROADCAST, { txHash: primaryTxHash });
      const confirmed = await selfCustody.waitForConfirmation(primaryTxHash, job.chain, undefined, evmOverride?.rpcUrl);

      if (!confirmed) {
        throw new Error(`Transaction ${primaryTxHash} was not confirmed before timeout`);
      }

      await markWithdrawal(job.reference, WithdrawalStatus.CONFIRMED, { txHash: primaryTxHash });
      await notifyWithdrawalOutcome(job, 'CONFIRMED', { txHash: primaryTxHash });
      console.log(`[Worker CryptoWithdrawalProcessor] Confirmed withdrawal ${job.reference}: ${primaryTxHash}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Worker CryptoWithdrawalProcessor] Withdrawal ${job.reference} failed: ${message}`);

      if (attemptsAfterThisRun < 3) {
        const delay = attemptsAfterThisRun === 1 ? 15 : 45;
        await markWithdrawal(job.reference, WithdrawalStatus.PENDING, { failureReason: message, nextAttemptSeconds: delay });
        continue;
      }

      // Final on-chain verification before marking failed & reversing
      // The tx may have succeeded on-chain even if waitForConfirmation timed out
      let onChainConfirmed = false;
      if (primaryTxHash) {
        try {
          const verification = await selfCustody.verifyDepositTransaction(
            primaryTxHash,
            job.chain,
            evmOverride ? { rpcUrl: evmOverride.rpcUrl, tokenDecimals: evmOverride.tokenDecimals } : undefined
          );
          onChainConfirmed = verification.confirmed;
          if (onChainConfirmed) {
            console.log(
              `[Worker CryptoWithdrawalProcessor] ⚠️ Tx ${primaryTxHash} confirmed on-chain despite timeout — marking CONFIRMED`
            );
            await markWithdrawal(job.reference, WithdrawalStatus.CONFIRMED, { txHash: primaryTxHash });
            await notifyWithdrawalOutcome(job, 'CONFIRMED', { txHash: primaryTxHash });
            continue;
          }
        } catch (verifyErr) {
          console.warn(
            `[Worker CryptoWithdrawalProcessor] Final verification failed:`,
            verifyErr instanceof Error ? verifyErr.message : verifyErr
          );
        }
      }

      await markWithdrawal(job.reference, WithdrawalStatus.FAILED, { failureReason: message });
      await recordWithdrawalReversal(job, message);
      await notifyWithdrawalOutcome(job, 'FAILED', { reason: message });
    }
  }
}
