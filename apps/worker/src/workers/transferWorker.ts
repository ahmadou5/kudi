import 'dotenv/config';
import { prisma, checkDripEligibility, recordDrip } from '@kudi/database';
import { SelfCustodyProvider, resolveGasPaymentMode } from '@kudi/chains';
import { workerConfig, isValidSolanaAddress, isValidStellarAddress, isValidEvmAddress } from '@kudi/config';
import { SolanaProvider } from '@kudi/provider-solana';
import { AlchemyProvider } from '@kudi/provider-alchemy';
import { StellarProvider } from '@kudi/provider-stellar';
import { PerformTransferJob, PerformTransferResult } from '../jobs/performTransfer';
import { extractPrivyWalletId } from '../lib/helpers';

const selfCustody = new SelfCustodyProvider();

function createSolanaProvider(): SolanaProvider {
  return new SolanaProvider({
    usdcMintAddress: workerConfig.USDC_MINT_ADDRESS,
    rpcUrl: workerConfig.SOLANA_RPC_URL,
    rpcUrlFallback: workerConfig.SOLANA_RPC_URL_FALLBACK
  });
}

function createAlchemyProvider(): AlchemyProvider {
  return new AlchemyProvider({
    apiKey: workerConfig.ALCHEMY_API_KEY || '',
    gasPolicyId: workerConfig.ALCHEMY_GAS_POLICY_ID || '',
    walletId: workerConfig.PRIVY_EVM_GAS_WALLET_ID || undefined
  });
}

function createStellarProvider(): StellarProvider {
  return new StellarProvider({
    gasWalletId: workerConfig.PRIVY_STELLAR_GAS_WALLET_ID || '',
    gasWalletPubkey: workerConfig.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
    network: workerConfig.STELLAR_NETWORK,
    horizonUrl: workerConfig.STELLAR_HORIZON_URL,
    horizonUrlFallback: workerConfig.STELLAR_HORIZON_URL_FALLBACK,
    privyAppId: workerConfig.PRIVY_APP_ID,
    privyAppSecret: workerConfig.PRIVY_APP_SECRET,
    usdcIssuer: workerConfig.STELLAR_USDC_ISSUER
  });
}

interface ExistingTransferMetadataRow {
  signingProvider: string;
  walletId: string;
  asset: string;
  toAddress: string;
  amount: number;
  duration: number;
  type: string | null;
  fee: number;
  txHash: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ResolvedUserWallet {
  privyWalletId: string;
  address: string;
}

/**
 * Resolve the signing Privy wallet ID and on-chain public key/address for a transfer job.
 * `job.walletID` may be a Wallet.id, a Privy wallet ID, or an on-chain address.
 */
async function resolveTransferWallet(job: PerformTransferJob): Promise<ResolvedUserWallet> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; address: string; chain: string; privyWalletId: string | null; metadata: string | null }>
  >`
    SELECT id, address, chain, "privyWalletId", metadata
    FROM "Wallet"
    WHERE "userId" = ${job.userID}
      AND (
        id = ${job.walletID}
        OR "privyWalletId" = ${job.walletID}
        OR LOWER(address) = LOWER(${job.walletID})
      )
    LIMIT 1
  `;

  let matched = rows[0];
  if (!matched) {
    const chainFallback = await prisma.$queryRaw<
      Array<{ id: string; address: string; chain: string; privyWalletId: string | null; metadata: string | null }>
    >`
      SELECT id, address, chain, "privyWalletId", metadata
      FROM "Wallet"
      WHERE "userId" = ${job.userID}
        AND (
          ${job.chain === 'monad'} AND address LIKE '0x%'
          OR ${job.chain === 'solana'} AND LOWER(chain) LIKE 'solana%'
          OR ${job.chain === 'stellar'} AND (LOWER(chain) LIKE 'stellar%' OR address LIKE 'G%')
        )
      LIMIT 1
    `;
    matched = chainFallback[0];
  }

  const address = (job.fromAddress || matched?.address || (isValidSolanaAddress(job.walletID) || isValidStellarAddress(job.walletID) || isValidEvmAddress(job.walletID) ? job.walletID : '')).trim();
  const privyWalletId = (extractPrivyWalletId(matched) || job.walletID || '').trim();

  return { privyWalletId, address };
}

/**
 * Cryptographically sign an Alchemy prepared EVM call using Privy's Wallet RPC
 * before broadcasting via `wallet_sendPreparedCalls` (never sends unsigned calls).
 */
async function signPreparedEvmCallWithPrivy(
  privyWalletId: string,
  signatureRequest: { to: string; value: string; data: string; chainId: number; gasPolicyId?: string },
  requestType: 'eth_signTypedData_v4' | 'personal_sign' | 'eip7702Auth'
): Promise<string> {
  const appId = workerConfig.PRIVY_APP_ID;
  const appSecret = workerConfig.PRIVY_APP_SECRET;
  if (!appId || !appSecret || !privyWalletId) {
    throw new Error(
      '[Transfer] Cannot sign Alchemy prepared EVM call: PRIVY_APP_ID, PRIVY_APP_SECRET, and Privy walletId are required.'
    );
  }

  const authHeader = `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`;
  const caip2 = `eip155:${signatureRequest.chainId}`;

  const body =
    requestType === 'personal_sign'
      ? {
          method: 'personal_sign',
          caip2,
          params: {
            message: JSON.stringify({
              to: signatureRequest.to,
              value: signatureRequest.value,
              data: signatureRequest.data,
              chainId: signatureRequest.chainId
            }),
            encoding: 'utf-8'
          }
        }
      : {
          method: 'eth_signTypedData_v4',
          caip2,
          params: {
            typed_data: {
              domain: {
                name: 'KudiSponsoredCall',
                version: '1',
                chainId: signatureRequest.chainId,
                verifyingContract: signatureRequest.to
              },
              types: {
                SponsoredCall: [
                  { name: 'to', type: 'address' },
                  { name: 'value', type: 'string' },
                  { name: 'data', type: 'bytes' }
                ]
              },
              primaryType: 'SponsoredCall',
              message: {
                to: signatureRequest.to,
                value: signatureRequest.value,
                data: signatureRequest.data
              }
            }
          }
        };

  const res = await fetch(`https://api.privy.io/v1/wallets/${encodeURIComponent(privyWalletId)}/rpc`, {
    method: 'POST',
    headers: {
      'privy-app-id': appId,
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`[Transfer] Privy signing for Alchemy prepared call failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as { data?: { signature?: string }; signature?: string; result?: string };
  const signature = json.data?.signature || json.signature || json.result || '';
  if (!signature || signature.length < 130) {
    throw new Error('[Transfer] Privy signing returned missing or truncated EVM signature.');
  }
  return signature;
}

async function executeTransfer(job: PerformTransferJob): Promise<PerformTransferResult> {
  const startTime = Date.now();
  const { userID, walletID, asset, toAddress, amount, chain, signingProvider = 'privy' } = job;
  const resolvedFee =
    typeof job.fee === 'number' && Number.isFinite(job.fee) && job.fee >= 0
      ? job.fee
      : workerConfig.USDC_FEE;

  // Step 1: Idempotency check using real TransferMetadata columns (matches schema.prisma)
  const existingRows = await prisma.$queryRaw<ExistingTransferMetadataRow[]>`
    SELECT
      "signingProvider",
      "walletId",
      asset,
      "toAddress",
      amount,
      duration,
      type,
      fee,
      "txHash",
      status,
      "createdAt",
      "updatedAt"
    FROM "TransferMetadata"
    WHERE "userId" = ${userID}
      AND "walletId" = ${walletID}
      AND asset = ${asset}
      AND "toAddress" = ${toAddress}
      AND amount = ${amount}
      AND status = 'completed'
    ORDER BY "createdAt" DESC
    LIMIT 1
  `;
  const existing = existingRows[0];

  if (existing && existing.txHash) {
    console.log(
      `[Transfer] ✅ Idempotent transfer already completed for user ${userID}, wallet ${walletID}, ` +
      `amount ${amount} ${asset} to ${toAddress.slice(0, 8)}...`
    );
    return {
      success: true,
      txHash: existing.txHash,
      status: 'completed',
      duration: Number(existing.duration) || 0,
      metadata: {
        signingProvider: existing.signingProvider || signingProvider,
        walletID: existing.walletId,
        asset: existing.asset,
        toAddress: existing.toAddress,
        chain,
        duration: Number(existing.duration) || 0,
        type: existing.type || 'outgoing-transfer',
        fee: Number(existing.fee),
        txHash: existing.txHash,
        status: existing.status,
        createdAt: new Date(existing.createdAt).toISOString(),
        updatedAt: new Date(existing.updatedAt).toISOString()
      }
    };
  }

  // Step 2: Create or claim a Transfer row in Postgres (valid PG SQL with id = gen_random_uuid(), no MySQL LIMIT 1)
  const existingTransfers = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM "Transfer"
    WHERE "userId" = ${userID}
      AND "walletId" = ${walletID}
      AND asset = ${asset}
      AND "toAddress" = ${toAddress}
      AND amount = ${amount}
      AND status IN ('pending', 'processing', 'failed')
    ORDER BY "createdAt" DESC
    LIMIT 1
  `;

  let transferId: string;
  if (existingTransfers[0]?.id) {
    transferId = existingTransfers[0].id;
    await prisma.$executeRaw`
      UPDATE "Transfer"
      SET status = 'processing',
          provider = ${signingProvider},
          "updatedAt" = NOW()
      WHERE id = ${transferId}
    `;
  } else {
    const insertedTransfer = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "Transfer" (id, "userId", "walletId", asset, "toAddress", amount, status, provider, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), ${userID}, ${walletID}, ${asset}, ${toAddress}, ${amount}, 'processing', ${signingProvider}, NOW(), NOW())
      RETURNING id
    `;
    transferId = insertedTransfer[0].id;
  }

  let txHash = '';
  let duration = 0;

  try {
    const { privyWalletId, address: fromAddress } = await resolveTransferWallet(job);

    // Step 3: Execute chain-specific transfer with strict fail-closed validation
    if (chain === 'solana') {
      if (!isValidSolanaAddress(fromAddress)) {
        throw new Error(
          `[Transfer] Solana transfer requires a valid base58 source public key (resolved "${fromAddress}").`
        );
      }
      if (!privyWalletId) {
        throw new Error('[Transfer] Solana transfer requires a valid Privy signing walletId.');
      }

      const solanaProvider = createSolanaProvider();
      // buildTransferTransaction fetches a live blockhash automatically when omitted
      const built = await solanaProvider.buildTransferTransaction({
        fromAddress,
        toAddress,
        amountUSDC: amount,
        treasuryAddress: workerConfig.KUDI_TREASURY_SOLANA_ADDRESS,
        feeUSDC: resolvedFee,
        sponsor: true,
        gasWalletPubkey: workerConfig.PRIVY_SOLANA_GAS_WALLET_PUBKEY || undefined
      });
      const sent = await solanaProvider.sendTransaction(built.base64Tx, {
        walletId: privyWalletId,
        sponsor: built.isSponsored,
        gasWalletId: workerConfig.PRIVY_SOLANA_GAS_WALLET_ID || undefined,
        gasWalletPubkey: workerConfig.PRIVY_SOLANA_GAS_WALLET_PUBKEY || undefined
      });
      txHash = sent.txHash;
    } else if (chain === 'monad') {
      if (!privyWalletId) {
        throw new Error('[Transfer] Monad transfer requires a valid Privy signing walletId.');
      }

      if (workerConfig.ALCHEMY_API_KEY && workerConfig.ALCHEMY_GAS_POLICY_ID) {
        const alchemyProvider = createAlchemyProvider();
        const prepareRes = await alchemyProvider.prepareSponsoredTransfer({
          toAddress,
          amount: amount.toString(),
          chainId: workerConfig.MONAD_CHAIN_ID,
          tokenAddress: workerConfig.AUSD_TOKEN_ADDRESS,
          tokenDecimals: 6
        });

        // Properly sign prepared call via Privy before broadcast (never send unsigned calls)
        const signature = await signPreparedEvmCallWithPrivy(
          privyWalletId,
          prepareRes.signatureRequest,
          prepareRes.requestType
        );

        const sendRes = await alchemyProvider.sendPreparedCalls([
          {
            signatureRequest: prepareRes.signatureRequest,
            signature: { type: 'secp256k1', data: signature }
          }
        ]);
        if (!sendRes.txHash) {
          throw new Error('[Transfer] Alchemy sendPreparedCalls succeeded without returning a transaction hash.');
        }
        txHash = sendRes.txHash;
      } else {
        const { txHash: evmTxHash } = await selfCustody.sendCryptoWithGasRetry(
          {
            treasuryWalletId: privyWalletId,
            fromAddress: fromAddress || undefined,
            depositWalletId: fromAddress || undefined,
            toAddress,
            amountUSDC: amount,
            chain: 'monad',
            usdcContractAddress: workerConfig.AUSD_TOKEN_ADDRESS,
            tokenDecimals: 6,
            evmOverride: {
              chainId: workerConfig.MONAD_CHAIN_ID,
              rpcUrl: workerConfig.MONAD_RPC_URL,
              tokenAddress: workerConfig.AUSD_TOKEN_ADDRESS,
              tokenDecimals: 6
            },
            gasPaymentMode: resolveGasPaymentMode(undefined),
            feeUSDC: resolvedFee,
            feePayerAddress: workerConfig.KUDI_TREASURY_EVM_ADDRESS,
            idempotencyKey: `${userID}-${walletID}-${amount}-${toAddress}`
          },
          fromAddress,
          {
            depositAmountUSDC: amount,
            checkDripEligibility: (ctx) => checkDripEligibility(prisma, ctx),
            recordDrip: (rec) => recordDrip(prisma, rec)
          }
        );
        txHash = evmTxHash;
      }
    } else if (chain === 'stellar') {
      if (!isValidStellarAddress(fromAddress)) {
        throw new Error(
          `[Transfer] Stellar transfer requires a valid G... user public key (resolved "${fromAddress}").`
        );
      }
      if (!privyWalletId) {
        throw new Error('[Transfer] Stellar transfer requires a valid Privy signing walletId.');
      }

      const stellarProvider = createStellarProvider();
      const res = await stellarProvider.executeSponsoredPayment({
        userWalletId: privyWalletId,
        userPubkey: fromAddress,
        toAddress,
        amount: amount.toFixed(7),
        assetCode: (asset || 'USDC').toUpperCase(),
        assetIssuer: workerConfig.STELLAR_USDC_ISSUER
      });
      txHash = res.feeBumpTxHash;
    } else {
      throw new Error(`[Transfer] Unsupported transfer chain: ${String(chain)}`);
    }

    if (!txHash) {
      throw new Error(`[Transfer] Broadcast returned empty txHash on ${chain}`);
    }

    duration = (Date.now() - startTime) / 1000;

    // Step 4: Persist completed Transfer & TransferMetadata (exact schema.prisma columns & unique constraint)
    await prisma.$executeRaw`
      UPDATE "Transfer"
      SET status = 'completed',
          "txHash" = ${txHash},
          "updatedAt" = NOW()
      WHERE id = ${transferId}
    `;

    await prisma.$executeRaw`
      INSERT INTO "TransferMetadata" (
        id,
        "userId",
        "signingProvider",
        "walletId",
        asset,
        "toAddress",
        amount,
        duration,
        type,
        fee,
        "txHash",
        status,
        "createdAt",
        "updatedAt"
      ) VALUES (
        gen_random_uuid(),
        ${userID},
        ${signingProvider},
        ${walletID},
        ${asset},
        ${toAddress},
        ${amount},
        ${duration},
        'outgoing-transfer',
        ${resolvedFee},
        ${txHash},
        'completed',
        NOW(),
        NOW()
      )
      ON CONFLICT ("userId", "walletId", asset, "toAddress", amount, status) DO UPDATE SET
        "signingProvider" = EXCLUDED."signingProvider",
        "txHash" = EXCLUDED."txHash",
        duration = EXCLUDED.duration,
        fee = EXCLUDED.fee,
        "updatedAt" = NOW()
    `;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[Transfer] ❌ Transfer failed for user ${userID}, wallet ${walletID}: ${message}`);

    duration = (Date.now() - startTime) / 1000;

    // Step 5: Record failed result in Transfer & TransferMetadata
    await prisma.$executeRaw`
      UPDATE "Transfer"
      SET status = 'failed',
          "updatedAt" = NOW()
      WHERE id = ${transferId}
    `.catch(() => undefined);

    await prisma.$executeRaw`
      INSERT INTO "TransferMetadata" (
        id,
        "userId",
        "signingProvider",
        "walletId",
        asset,
        "toAddress",
        amount,
        duration,
        type,
        fee,
        "txHash",
        status,
        "createdAt",
        "updatedAt"
      ) VALUES (
        gen_random_uuid(),
        ${userID},
        ${signingProvider},
        ${walletID},
        ${asset},
        ${toAddress},
        ${amount},
        ${duration},
        'outgoing-transfer',
        ${resolvedFee},
        null,
        'failed',
        NOW(),
        NOW()
      )
      ON CONFLICT ("userId", "walletId", asset, "toAddress", amount, status) DO UPDATE SET
        "signingProvider" = EXCLUDED."signingProvider",
        "txHash" = EXCLUDED."txHash",
        duration = EXCLUDED.duration,
        fee = EXCLUDED.fee,
        "updatedAt" = NOW()
    `.catch(() => undefined);

    return {
      success: false,
      status: 'failed',
      duration,
      metadata: {
        signingProvider,
        walletID,
        asset,
        toAddress,
        chain,
        duration,
        type: 'outgoing-transfer',
        fee: resolvedFee,
        txHash: undefined,
        status: 'failed',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    };
  }

  console.log(
    `[Transfer] ✅ Transfer completed for user ${userID}, wallet ${walletID}: ` +
    `${amount} ${asset} to ${toAddress.slice(0, 8)}... txHash: ${txHash.slice(0, 12)}... duration: ${duration}s`
  );

  return {
    success: true,
    txHash,
    status: 'completed',
    duration,
    metadata: {
      signingProvider,
      walletID,
      asset,
      toAddress,
      chain,
      duration,
      type: 'outgoing-transfer',
      fee: resolvedFee,
      txHash,
      status: 'completed',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  };
}

export const processPerformTransferJob = async (job: PerformTransferJob): Promise<PerformTransferResult> => {
  return await executeTransfer(job);
};
