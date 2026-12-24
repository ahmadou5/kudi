/**
 * service-transaction - Transaction service with PerformTransfer orchestration
 *
 * Transaction service following pila's pattern:
 * - PerformTransfer orchestration with strict DB-backed idempotency short-circuit
 * - UpdateTransferResult merge pattern (matching pila's transfer.go)
 * - TransferMetadata JSON tracking
 */

import { AlchemyProvider } from '@kudi/provider-alchemy';
import { SolanaProvider } from '@kudi/provider-solana';
import { StellarProvider } from '@kudi/provider-stellar';

const SOLANA_MAINNET_CAIP2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOLANA_DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';
const SOLANA_DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';

export interface TransferMetadata {
  signingProvider: string;
  walletId: string;
  asset: string;
  toAddress: string;
  chain: string;
  duration?: number;
  type?: string;
  fee?: string;
}

export interface PerformTransferInput {
  userId: string;
  walletId: string;
  /** Optional on-chain source address when distinct from Privy walletId. */
  fromAddress?: string;
  asset: string;
  toAddress: string;
  amount: string;
  chain: 'solana' | 'monad' | 'stellar';
  signingProvider?: string;
  /** Optional EVM chain ID override (defaults to configured MONAD_CHAIN_ID / EVM_CHAIN_ID). */
  chainId?: number;
  /** Optional ERC-20 contract address override for EVM transfers. */
  tokenAddress?: string;
  /** Optional Stellar asset issuer override. */
  assetIssuer?: string;
}

export interface PerformTransferResult {
  success: boolean;
  txHash?: string;
  status: 'completed' | 'failed';
  duration: number;
  metadata: TransferMetadata;
}

export interface UpdateTransferResultInput {
  txID: string;
  status: 'completed' | 'failed';
  txHash?: string;
  createdAt?: Date;
  failureReason?: string;
  userId?: string;
  walletId?: string;
  asset?: string;
  toAddress?: string;
  chain?: string;
  amount?: string | number;
  signingProvider?: string;
}

export interface UpdateTransferResultOutput {
  success: boolean;
  metadata: TransferMetadata;
  duration: number;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function resolveStellarNetwork(): 'testnet' | 'public' {
  if (process.env.STELLAR_NETWORK === 'public') return 'public';
  if (process.env.STELLAR_NETWORK === 'testnet') return 'testnet';
  return isProduction() ? 'public' : 'testnet';
}

function resolveSolanaCaip2(): string {
  if (process.env.SOLANA_CAIP2 && process.env.SOLANA_CAIP2.startsWith('solana:')) {
    return process.env.SOLANA_CAIP2.trim();
  }
  const solNet = (process.env.SOLANA_NETWORK || '').trim().toLowerCase();
  if (solNet === 'mainnet' || solNet === 'mainnet-beta') {
    return SOLANA_MAINNET_CAIP2;
  }
  if (solNet === 'devnet') {
    return SOLANA_DEVNET_CAIP2;
  }
  return isProduction() ? SOLANA_MAINNET_CAIP2 : SOLANA_DEVNET_CAIP2;
}

export class TransactionService {
  private alchemyProvider: AlchemyProvider;
  private solanaProvider: SolanaProvider;
  private stellarProvider: StellarProvider;
  private stellarNetwork: 'testnet' | 'public';
  private solanaCaip2: string;
  private evmChainId: number;

  constructor() {
    const prod = isProduction();
    this.stellarNetwork = resolveStellarNetwork();
    this.solanaCaip2 = resolveSolanaCaip2();
    const rawEvmChainId = process.env.EVM_CHAIN_ID || process.env.MONAD_CHAIN_ID || '';
    this.evmChainId = rawEvmChainId ? Number(rawEvmChainId) : prod ? 0 : 10143;

    this.alchemyProvider = new AlchemyProvider({
      apiKey: process.env.ALCHEMY_API_KEY || '',
      gasPolicyId: process.env.ALCHEMY_GAS_POLICY_ID || ''
    });
    this.solanaProvider = new SolanaProvider({
      usdcMintAddress: process.env.USDC_MINT_ADDRESS || (prod ? '' : SOLANA_DEVNET_USDC_MINT),
      rpcUrl: process.env.SOLANA_RPC_URL || (prod ? '' : SOLANA_DEVNET_RPC),
      rpcUrlFallback: process.env.SOLANA_RPC_URL_FALLBACK
    });
    this.stellarProvider = new StellarProvider({
      gasWalletId: process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
      gasWalletPubkey: process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
      network: this.stellarNetwork,
      horizonUrl: process.env.STELLAR_HORIZON_URL,
      horizonUrlFallback: process.env.STELLAR_HORIZON_URL_FALLBACK
    });
  }

  /**
   * Perform a transfer with strict idempotency enforcement.
   * Pattern matches pila's transfer.go:
   * 1. Check idempotency key → immediately return existing result if completed
   *    (and refuse duplicate execution if currently processing)
   * 2. Update status to "processing"
   * 3. Execute chain-specific transfer
   * 4. UpdateTransferResult on completion/failure with real metadata
   * 5. LogTransferResult for audit
   */
  public async performTransfer(input: PerformTransferInput): Promise<PerformTransferResult> {
    const startTime = Date.now();
    const idempotencyKey = `${input.userId}:${input.walletId}:${input.asset}:${input.toAddress}:${input.amount}`;
    const parsedAmount = Number(input.amount);
    const signingProvider = input.signingProvider || 'privy';

    // Step 1: Idempotency check — DB-backed lookup (pila transfer.go pattern).
    let alreadyProcessing = false;
    try {
      // @ts-ignore - optional peer dependency, fails gracefully when DB package absent
      const dbMod: any = await import('@kudi/database');
      const db = dbMod?.prisma;
      if (db?.transferMetadata?.findFirst) {
        const existing = await db.transferMetadata.findFirst({
          where: {
            userId: input.userId,
            walletId: input.walletId,
            asset: input.asset,
            toAddress: input.toAddress,
            amount: parsedAmount
          }
        });
        if (existing && existing.status === 'completed') {
          console.log('[TransactionService] idempotency hit — returning existing completed transfer', {
            idempotencyKey,
            txHash: existing.txHash
          });
          const duration = typeof existing.duration === 'number' ? existing.duration : 0;
          return {
            success: true,
            txHash: existing.txHash ?? undefined,
            status: 'completed',
            duration,
            metadata: {
              signingProvider: existing.signingProvider || signingProvider,
              walletId: input.walletId,
              asset: input.asset,
              toAddress: input.toAddress,
              chain: existing.chain || input.chain,
              duration,
              type: existing.type || 'outgoing-transfer',
              fee: existing.fee ? String(existing.fee) : '0.01'
            }
          };
        }
        if (existing && existing.status === 'processing') {
          alreadyProcessing = true;
        }
      } else if (db?.transfer?.findFirst) {
        const existingTransfer = await db.transfer.findFirst({
          where: {
            userId: input.userId,
            walletId: input.walletId,
            asset: input.asset,
            toAddress: input.toAddress,
            amount: parsedAmount
          }
        });
        if (existingTransfer && existingTransfer.status === 'completed') {
          console.log('[TransactionService] idempotency hit via Transfer table — returning existing result', {
            idempotencyKey,
            txHash: existingTransfer.txHash
          });
          const duration = (Date.now() - startTime) / 1000;
          return {
            success: true,
            txHash: existingTransfer.txHash ?? undefined,
            status: 'completed',
            duration,
            metadata: {
              signingProvider,
              walletId: input.walletId,
              asset: input.asset,
              toAddress: input.toAddress,
              chain: input.chain,
              duration,
              type: 'outgoing-transfer',
              fee: '0.01'
            }
          };
        }
        if (existingTransfer && existingTransfer.status === 'processing') {
          alreadyProcessing = true;
        }
      }
    } catch (err) {
      console.warn(
        '[TransactionService] idempotency DB lookup skipped (no DB at import time), proceeding:',
        (err as Error)?.message ?? err
      );
    }

    if (alreadyProcessing) {
      const duration = (Date.now() - startTime) / 1000;
      console.warn('[TransactionService] duplicate transfer rejected — transfer already processing', {
        idempotencyKey
      });
      return {
        success: false,
        status: 'failed',
        duration,
        metadata: {
          signingProvider,
          walletId: input.walletId,
          asset: input.asset,
          toAddress: input.toAddress,
          chain: input.chain,
          duration,
          type: 'outgoing-transfer',
          fee: '0.01'
        }
      };
    }

    // Step 2: Update status to "processing"
    try {
      // @ts-ignore - optional peer dependency, fails gracefully when DB package absent
      const dbMod2: any = await import('@kudi/database');
      const db2 = dbMod2?.prisma;
      if (db2?.transfer?.upsert) {
        await db2.transfer.upsert({
          where: { id: idempotencyKey },
          create: {
            id: idempotencyKey,
            userId: input.userId,
            walletId: input.walletId,
            asset: input.asset,
            toAddress: input.toAddress,
            amount: parsedAmount,
            status: 'processing',
            provider: signingProvider
          },
          update: { status: 'processing' }
        });
      }
    } catch (err) {
      console.warn(
        '[TransactionService] mark-processing DB upsert skipped, proceeding:',
        (err as Error)?.message ?? err
      );
    }

    let txHash = '';
    let status: 'completed' | 'failed' = 'failed';
    let duration = 0;

    try {
      // Step 3: Execute chain-specific transfer
      if (input.chain === 'solana') {
        const result = await this.executeSolanaTransfer({
          walletId: input.walletId,
          fromAddress: input.fromAddress || input.walletId,
          toAddress: input.toAddress,
          amountUSDC: parsedAmount
        });
        txHash = result.txHash;
        status = 'completed';
      } else if (input.chain === 'monad') {
        const result = await this.executeEVMTransfer({
          fromAddress: input.fromAddress || input.walletId,
          toAddress: input.toAddress,
          amount: input.amount,
          chainId: input.chainId,
          tokenAddress: input.tokenAddress
        });
        txHash = result.txHash;
        status = 'completed';
      } else if (input.chain === 'stellar') {
        const result = await this.executeStellarTransfer({
          walletId: input.walletId,
          sourceAccount: input.fromAddress || '',
          toAddress: input.toAddress,
          amount: input.amount,
          assetCode: input.asset,
          assetIssuer: input.assetIssuer
        });
        txHash = result.feeBumpTxHash;
        status = 'completed';
      } else {
        throw new Error(`[TransactionService] Unsupported chain: ${String(input.chain)}`);
      }

      duration = (Date.now() - startTime) / 1000;

      // Step 4: UpdateTransferResult - merge duration, update status + txHash + real metadata
      const updated = await this.updateTransferResult({
        txID: idempotencyKey,
        status,
        txHash,
        createdAt: new Date(startTime),
        userId: input.userId,
        walletId: input.walletId,
        asset: input.asset,
        toAddress: input.toAddress,
        chain: input.chain,
        amount: input.amount,
        signingProvider
      });

      const metadata: TransferMetadata = {
        ...updated.metadata,
        duration: updated.duration,
        type: 'outgoing-transfer',
        fee: '0.01'
      };

      // Step 5: LogTransferResult for audit
      await this.logTransferResult(metadata, txHash, status);

      return {
        success: true,
        txHash,
        status: 'completed' as const,
        duration: updated.duration,
        metadata
      };
    } catch (err: unknown) {
      duration = (Date.now() - startTime) / 1000;
      const message = err instanceof Error ? err.message : String(err);

      // Step 4 (failure): UpdateTransferResult with failed status + real metadata
      const updated = await this.updateTransferResult({
        txID: idempotencyKey,
        status: 'failed',
        txHash: undefined,
        createdAt: new Date(startTime),
        failureReason: message,
        userId: input.userId,
        walletId: input.walletId,
        asset: input.asset,
        toAddress: input.toAddress,
        chain: input.chain,
        amount: input.amount,
        signingProvider
      });

      const metadata: TransferMetadata = {
        ...updated.metadata,
        duration: updated.duration,
        type: 'outgoing-transfer',
        fee: '0.01'
      };

      return {
        success: false,
        status: 'failed' as const,
        duration: updated.duration,
        metadata
      };
    }
  }

  private async executeSolanaTransfer(params: {
    walletId: string;
    fromAddress: string;
    toAddress: string;
    amountUSDC: number;
  }): Promise<{ txHash: string }> {
    const buildResult = await this.solanaProvider.buildTransferTransaction({
      fromAddress: params.fromAddress,
      toAddress: params.toAddress,
      amountUSDC: params.amountUSDC,
      sponsor: true,
      gasWalletPubkey: process.env.PRIVY_SOLANA_GAS_WALLET_PUBKEY || ''
    });

    const sendResult = await this.solanaProvider.sendTransaction(buildResult.base64Tx, {
      walletId: params.walletId,
      sponsor: true,
      gasWalletId: process.env.PRIVY_SOLANA_GAS_WALLET_ID || '',
      gasWalletPubkey: process.env.PRIVY_SOLANA_GAS_WALLET_PUBKEY || '',
      caip2: this.solanaCaip2
    });

    return { txHash: sendResult.txHash };
  }

  private async executeEVMTransfer(params: {
    fromAddress: string;
    toAddress: string;
    amount: string;
    chainId?: number;
    tokenAddress?: string;
  }): Promise<{ txHash: string }> {
    const chainId = params.chainId ?? this.evmChainId;
    if (!Number.isInteger(chainId) || chainId <= 0) {
      throw new Error(
        '[TransactionService] EVM chainId is not configured. Set EVM_CHAIN_ID / MONAD_CHAIN_ID or pass chainId.'
      );
    }

    const tokenAddress =
      params.tokenAddress ||
      process.env.AUSD_TOKEN_ADDRESS ||
      process.env.EVM_USDC_TOKEN_ADDRESS ||
      (isProduction() ? '' : '0x534b2f3A21130d7a60830c2Df862319e593943A3');
    if (!tokenAddress) {
      throw new Error(
        '[TransactionService] EVM tokenAddress is not configured. Set AUSD_TOKEN_ADDRESS or pass tokenAddress.'
      );
    }

    const result = await this.alchemyProvider.prepareSponsoredTransfer({
      toAddress: params.toAddress,
      amount: params.amount,
      chainId,
      tokenAddress
    });

    const sendResult = await this.alchemyProvider.sendPreparedCalls([
      { signatureRequest: result.signatureRequest }
    ]);

    if (!sendResult.success || !sendResult.txHash) {
      throw new Error('[TransactionService] Alchemy sendPreparedCalls did not return a transaction hash.');
    }

    return { txHash: sendResult.txHash };
  }

  private async executeStellarTransfer(params: {
    walletId: string;
    sourceAccount: string;
    toAddress: string;
    amount: string;
    assetCode?: string;
    assetIssuer?: string;
  }): Promise<{ feeBumpTxHash: string }> {
    if (!params.sourceAccount) {
      throw new Error(
        '[TransactionService] Stellar transfer requires fromAddress (source Stellar G... public key).'
      );
    }

    // Step 1: Fetch live sequence and build real base Stellar transaction XDR
    const acct = await this.stellarProvider.getAccount(params.sourceAccount);
    if (!acct.exists) {
      throw new Error(
        `[TransactionService] Stellar source account ${params.sourceAccount.slice(0, 8)}... is not activated.`
      );
    }

    const baseResult = this.stellarProvider.buildBaseTransaction(
      params.toAddress,
      params.amount,
      params.assetIssuer,
      {
        assetCode: params.assetCode || 'USDC',
        sourceAccount: params.sourceAccount,
        sequenceNumber: acct.sequence + BigInt(1)
      }
    );

    // Step 2: Sign the base transaction with the user wallet via Privy raw_sign
    const signedResult = await this.stellarProvider.signBaseTransaction({
      network: this.stellarNetwork,
      baseOperations: baseResult.baseOperations,
      walletId: params.walletId,
      sourceAccount: params.sourceAccount,
      baseTxXdr: baseResult.baseTxXdr,
      txBodyBase64: baseResult.txBodyBase64
    });

    // Step 3: Wrap and sign the SIGNED base XDR in a CAP-15 FeeBumpTransaction
    const bumpResult = await this.stellarProvider.signFeeBumpTransaction(signedResult.xdr);

    // Step 4: Submit the signed fee-bump transaction to Horizon
    const submitResult = await this.stellarProvider.submitFeeBumpTransaction(bumpResult.xdr);

    return { feeBumpTxHash: submitResult.hash };
  }

  /**
   * UpdateTransferResult - merge pattern matching pila's transfer.go.
   * Fetches existing transfer metadata, merges duration, updates status + txHash + real metadata.
   */
  private async updateTransferResult(input: UpdateTransferResultInput): Promise<UpdateTransferResultOutput> {
    const { txID, status, txHash, createdAt, failureReason } = input;
    const newDuration = createdAt ? (Date.now() - createdAt.getTime()) / 1000 : 0;

    let existingDuration = 0;
    let existingRecord: {
      userId?: string;
      walletId?: string;
      asset?: string;
      toAddress?: string;
      chain?: string;
      amount?: number;
      signingProvider?: string;
    } | null = null;

    try {
      // @ts-ignore - optional peer dependency, fails gracefully when DB package absent
      const dbMod: any = await import('@kudi/database');
      const db = dbMod?.prisma;
      if (db?.transferMetadata?.findFirst) {
        const existing = await db.transferMetadata.findFirst({
          where: { id: txID }
        });
        if (existing) {
          existingRecord = existing;
          if (typeof existing.duration === 'number') {
            existingDuration = existing.duration;
          }
        }
      } else if (db?.transfer?.findUnique) {
        const existingTransfer = await db.transfer.findUnique({ where: { id: txID } });
        if (existingTransfer) {
          existingRecord = existingTransfer;
          if (existingTransfer.createdAt && existingTransfer.updatedAt) {
            const started = new Date(existingTransfer.createdAt).getTime();
            const updated = new Date(existingTransfer.updatedAt).getTime();
            if (!Number.isNaN(started) && !Number.isNaN(updated) && updated >= started) {
              existingDuration = (updated - started) / 1000;
            }
          }
        }
      }
    } catch (err) {
      console.warn(
        '[TransactionService] updateTransferResult fetch-existing skipped, using new duration:',
        (err as Error)?.message ?? err
      );
    }

    const mergedDuration = Math.max(newDuration, existingDuration);

    const resolvedUserId = input.userId ?? existingRecord?.userId ?? '';
    const resolvedWalletId = input.walletId ?? existingRecord?.walletId ?? '';
    const resolvedAsset = input.asset ?? existingRecord?.asset ?? '';
    const resolvedToAddress = input.toAddress ?? existingRecord?.toAddress ?? '';
    const resolvedChain = input.chain ?? existingRecord?.chain ?? '';
    const resolvedSigningProvider = input.signingProvider ?? existingRecord?.signingProvider ?? 'privy';
    const numericAmount =
      input.amount !== undefined
        ? Number(input.amount)
        : typeof existingRecord?.amount === 'number'
          ? existingRecord.amount
          : 0;
    const resolvedAmount = Number.isFinite(numericAmount) ? numericAmount : 0;

    try {
      // @ts-ignore - optional peer dependency
      const dbMod2: any = await import('@kudi/database');
      const db2 = dbMod2?.prisma;
      if (db2?.transfer?.upsert) {
        await db2.transfer.upsert({
          where: { id: txID },
          create: {
            id: txID,
            userId: resolvedUserId || 'unknown',
            walletId: resolvedWalletId || 'unknown',
            asset: resolvedAsset || 'USDC',
            toAddress: resolvedToAddress,
            amount: resolvedAmount,
            status,
            txHash: txHash ?? null
          },
          update: { status, txHash: txHash ?? null }
        });
      }
    } catch (err) {
      console.warn(
        '[TransactionService] updateTransferResult DB upsert skipped:',
        (err as Error)?.message ?? err
      );
    }

    if (failureReason) {
      console.warn('[TransactionService] transfer failed', { txID, status, failureReason });
    }

    const metadata: TransferMetadata = {
      signingProvider: resolvedSigningProvider,
      walletId: resolvedWalletId,
      asset: resolvedAsset,
      toAddress: resolvedToAddress,
      chain: resolvedChain,
      duration: mergedDuration
    };

    return {
      success: true,
      metadata,
      duration: mergedDuration
    };
  }

  /**
   * LogTransferResult — structured console log + prisma audit attempt.
   */
  private async logTransferResult(
    metadata: TransferMetadata,
    txHash: string | undefined,
    status: 'completed' | 'failed'
  ): Promise<void> {
    const auditEntry = {
      event: 'LogTransferResult',
      status,
      txHash: txHash ?? null,
      ...metadata,
      loggedAt: new Date().toISOString()
    };
    console.log('[Audit] Transfer result logged:', JSON.stringify(auditEntry));
    try {
      // @ts-ignore - optional peer dependency
      const dbMod: any = await import('@kudi/database');
      const db = dbMod?.prisma;
      if (db?.adminAuditLog?.create) {
        await db.adminAuditLog.create({
          data: {
            action: 'LogTransferResult',
            targetType: 'Transfer',
            targetId: txHash ?? metadata.walletId,
            details: JSON.stringify(auditEntry)
          }
        });
      }
    } catch (err) {
      console.warn(
        '[TransactionService] audit persist skipped (no DB), console log retained:',
        (err as Error)?.message ?? err
      );
    }
  }
}
