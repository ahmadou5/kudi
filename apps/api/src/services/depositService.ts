import { SolanaListener, EVMListener, StellarListener, parseDepositAmount } from '@kudi/chains';
import { EVMChainConfig, ChainType } from '@kudi/types';
import { LedgerService } from './ledgerService';
import { ChainRegistryService, type RuntimeChainConfig } from './chainRegistryService';
import { sendPushNotification } from '../lib/notifications';
import { Server as SocketIOServer } from 'socket.io';
import { prisma } from '@kudi/database';
import { apiConfig } from '@kudi/config';

const USDC_LEDGER_TYPES = [
  'DEPOSIT_CREDIT',
  'SPEND_DEBIT',
  'SPEND_REVERSAL',
  'FEE_DEBIT',
  'CRYPTO_SEND_DEBIT',
  'CRYPTO_SEND_REVERSAL',
  'CASHOUT_CRYPTO',
  'USDC_DEBIT',
  'USDC_CREDIT',
  'FX_CONVERT',
];

export class DepositService {
  private solanaListener: SolanaListener;
  private stellarListener: StellarListener;
  private evmListener: EVMListener;
  private ledgerService: LedgerService;
  private chainRegistryService?: ChainRegistryService;
  private io?: SocketIOServer;
  private intervalId?: NodeJS.Timeout;

  constructor(
    ledgerService: LedgerService,
    io?: SocketIOServer,
    chainRegistryService?: ChainRegistryService
  ) {
    this.solanaListener = new SolanaListener({
      rpcUrl: apiConfig.SOLANA_RPC_URL,
      rpcUrlFallback: apiConfig.SOLANA_RPC_URL_FALLBACK,
      usdcMintAddress: apiConfig.USDC_MINT_ADDRESS
    });

    this.stellarListener = new StellarListener({
      horizonUrl: apiConfig.STELLAR_HORIZON_URL,
      horizonUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
      network: apiConfig.STELLAR_NETWORK,
      usdcIssuer: apiConfig.STELLAR_USDC_ISSUER
    });

    const isProd = apiConfig.NODE_ENV === 'production';
    const monadConfig: EVMChainConfig = {
      id: 'monad',
      name: isProd ? 'Monad Mainnet' : 'Monad Testnet',
      chainId: apiConfig.MONAD_CHAIN_ID || 10143,
      type: ChainType.EVM,
      rpcUrl: apiConfig.MONAD_RPC_URL,
      rpcUrlFallback: apiConfig.MONAD_RPC_URL_FALLBACK,
      tokenContractAddress: apiConfig.AUSD_TOKEN_ADDRESS,
      tokenSymbol: 'AUSD',
      tokenDecimals: 6,
      confirmationThreshold: 1,
      enabled: true
    };
    this.evmListener = new EVMListener([monadConfig]);

    this.ledgerService = ledgerService;
    this.io = io;
    this.chainRegistryService = chainRegistryService;
  }

  public setSocketServer(io: SocketIOServer) {
    this.io = io;
  }

  public startPolling(intervalMs: number = 10_000): void {
    if (this.intervalId) return;
    console.log(`[DepositService] Starting chain deposit monitoring (interval: ${intervalMs}ms)...`);

    this.checkDeposits().catch(err => console.warn('[DepositService] Initial check error:', err));

    this.intervalId = setInterval(() => {
      this.checkDeposits().catch(err => console.warn('[DepositService] Polling error:', err));
    }, intervalMs);
  }

  public stopPolling(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = undefined;
    }
  }

  /**
   * Transactional credit path (single DB transaction):
   * ProcessedSignature insert (idempotency) + BalanceAccount credit +
   * LedgerEntry insert + Deposit row insert all commit atomically.
   */
  private async creditDepositTransactionally(params: {
    userId: string;
    walletAddress: string;
    chain: string;
    chainLabel: string;
    tokenSymbol: string;
    rawAmount: unknown;
    minDeposit?: number;
    signature: string;
    blockNumber?: number | null;
    cashOutType?: string | null;
    cashOutStatus: string;
    cashOutTxHash?: string | null;
    payoutTxId?: string | null;
    payoutProvider?: string | null;
    payoutBankCode?: string | null;
    payoutAccount?: string | null;
    payoutAmountNGN?: number | null;
    privyWalletId?: string | null;
  }): Promise<{ credited: boolean; newBalance: number; amount: number }> {
    const amount = parseDepositAmount(params.rawAmount);
    if (amount === null) {
      console.warn(`[DepositService] Rejected invalid deposit amount for ${params.signature.slice(0, 12)}...: ${String(params.rawAmount)}`);
      return { credited: false, newBalance: 0, amount: 0 };
    }

    // SRS FR-2.4: Enforce per-chain minimum deposit threshold
    const minDeposit = typeof params.minDeposit === 'number' && Number.isFinite(params.minDeposit) && params.minDeposit > 0
      ? params.minDeposit
      : 0;
    if (minDeposit > 0 && amount + 1e-9 < minDeposit) {
      console.log(
        `[DepositService] Ignoring dust deposit ${params.signature.slice(0, 12)}... on ${params.chain}: ` +
        `${amount} ${params.tokenSymbol} < minDeposit ${minDeposit}`
      );
      return { credited: false, newBalance: 0, amount };
    }

    let credited = false;
    let newBal = 0;

    await prisma.$transaction(async (tx) => {
      const inserted: Array<{ signature: string }> = await tx.$queryRaw`
        INSERT INTO "ProcessedSignature" (signature, "createdAt")
        VALUES (${params.signature}, NOW())
        ON CONFLICT (signature) DO NOTHING
        RETURNING signature
      `;
      if (inserted.length === 0) return;

      const latestLedger: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${params.userId}
          AND type = ANY(${USDC_LEDGER_TYPES})
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestLedger.length ? Number(latestLedger[0].resultingBalanceUSDC) : 0;

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${params.userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const balanceRows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${params.userId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const currentBal = balanceRows.length ? Number(balanceRows[0].availableUSDC) : initialBalance;
      newBal = Math.round((currentBal + amount) * 1e6) / 1e6;

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${newBal}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${params.userId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${params.userId},
          'DEPOSIT_CREDIT',
          ${amount},
          ${newBal},
          ${params.signature},
          ${JSON.stringify({
            asset: 'USDC',
            chain: params.chain,
            chainLabel: params.chainLabel,
            walletAddress: params.walletAddress,
            signature: params.signature,
            blockNumber: params.blockNumber ?? null,
            tokenSymbol: params.tokenSymbol,
            title: `${params.tokenSymbol} Deposit`,
            subtitle: params.chainLabel,
            status: 'CONFIRMED'
          })},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      // Exactly 21 columns and 21 values (creditedAt, createdAt, updatedAt = 3 NOW()s)
      await tx.$executeRaw`
        INSERT INTO "Deposit" (
          id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC",
          signature, "blockNumber", "creditStatus", "cashOutType", "cashOutStatus",
          "cashOutTxHash", "payoutTxId", "payoutProvider", "payoutBankCode",
          "payoutAccount", "payoutAmountNGN", "privyWalletId",
          "creditedAt", "createdAt", "updatedAt"
        )
        VALUES (
          gen_random_uuid(),
          ${params.userId},
          ${params.walletAddress},
          ${params.chain},
          ${params.tokenSymbol},
          ${amount},
          ${params.signature},
          ${params.blockNumber ?? null},
          'CREDITED',
          ${params.cashOutType ?? null},
          ${params.cashOutStatus},
          ${params.cashOutTxHash ?? null},
          ${params.payoutTxId ?? null},
          ${params.payoutProvider ?? null},
          ${params.payoutBankCode ?? null},
          ${params.payoutAccount ?? null},
          ${params.payoutAmountNGN ?? null},
          ${params.privyWalletId ?? null},
          NOW(),
          NOW(),
          NOW()
        )
        ON CONFLICT (signature) DO NOTHING
      `;

      credited = true;
    });

    if (credited) {
      this.ledgerService.markSignatureProcessed(params.signature);
      // Cache-only update since BalanceAccount was already committed atomically above
      this.ledgerService.setBalance(params.userId, newBal, false);
      this.ledgerService.recordTransaction({
        fromUserId: 'CHAIN_DEPOSIT',
        toUserId: params.userId,
        amount,
        currency: params.tokenSymbol || 'USDC',
        reference: params.signature,
        timestamp: new Date().toISOString(),
        metadata: {
          type: 'DEPOSIT',
          chain: params.chain,
          chainLabel: params.chainLabel,
          walletAddress: params.walletAddress,
          signature: params.signature,
          blockNumber: params.blockNumber ?? null,
          tokenSymbol: params.tokenSymbol
        }
      });

      this.ledgerService.addNotification(
        params.userId,
        'Deposit Received',
        `You received ${amount.toFixed(2)} ${params.tokenSymbol} on ${params.chainLabel}.`,
        'PAYMENT_RECEIVED',
        {
          amountUSDC: amount,
          tokenSymbol: params.tokenSymbol,
          chain: params.chain,
          chainLabel: params.chainLabel,
          txHash: params.signature,
          newBalance: newBal,
        }
      );
    }

    return { credited, newBalance: newBal, amount };
  }

  public async rescanNow(): Promise<{ scannedUsers: number; newDeposits: number }> {
    console.log('[DepositService] Manual rescan triggered...');
    return this.checkDeposits();
  }

  private async loadRuntimeChains(): Promise<RuntimeChainConfig[]> {
    if (this.chainRegistryService) {
      try {
        return await this.chainRegistryService.getEnabledChains();
      } catch (err) {
        console.warn('[DepositService] ChainRegistryService read failed, using defaults:', err instanceof Error ? err.message : err);
      }
    }
    const isProd = apiConfig.NODE_ENV === 'production';
    return [
      {
        id: 'solana',
        name: isProd ? 'Solana Mainnet' : 'Solana Devnet',
        shortName: 'SOL',
        type: 'SOLANA',
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true,
        rpcUrl: apiConfig.SOLANA_RPC_URL,
        rpcUrlFallback: apiConfig.SOLANA_RPC_URL_FALLBACK,
        tokenContractAddress: apiConfig.USDC_MINT_ADDRESS,
        tokenSymbol: 'USDC',
        tokenDecimals: 6,
        tokens: [],
        treasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
        confirmationThreshold: 1,
        explorerTxUrlTemplate: '',
        minDeposit: 1,
      },
      {
        id: 'monad',
        name: isProd ? 'Monad Mainnet' : 'Monad Testnet',
        shortName: 'MON',
        type: 'EVM',
        evmChainId: apiConfig.MONAD_CHAIN_ID || 10143,
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true,
        rpcUrl: apiConfig.MONAD_RPC_URL,
        rpcUrlFallback: apiConfig.MONAD_RPC_URL_FALLBACK,
        tokenContractAddress: apiConfig.AUSD_TOKEN_ADDRESS,
        tokenSymbol: 'AUSD',
        tokenDecimals: 6,
        tokens: [],
        treasuryAddress: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
        confirmationThreshold: 1,
        explorerTxUrlTemplate: '',
        minDeposit: 1,
      },
      {
        id: 'stellar',
        name: apiConfig.STELLAR_NETWORK === 'public' ? 'Stellar Mainnet' : 'Stellar Testnet',
        shortName: 'XLM',
        type: 'STELLAR',
        stellarNetwork: apiConfig.STELLAR_NETWORK,
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true,
        rpcUrl: apiConfig.STELLAR_HORIZON_URL,
        rpcUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
        tokenContractAddress: apiConfig.STELLAR_USDC_ISSUER,
        tokenSymbol: 'USDC',
        tokenDecimals: 7,
        tokens: [],
        treasuryAddress: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
        confirmationThreshold: 1,
        explorerTxUrlTemplate: '',
        minDeposit: 1,
      }
    ];
  }

  public async checkDeposits(): Promise<{ scannedUsers: number; newDeposits: number }> {
    const users = this.ledgerService.getAllUsers();
    const activeChains = (await this.loadRuntimeChains()).filter((c) => c.enabled && c.depositsEnabled !== false);
    const solanaChain = activeChains.find((c) => c.type === 'SOLANA');
    const stellarChain = activeChains.find((c) => c.type === 'STELLAR');
    const evmChains = activeChains.filter((c) => c.type === 'EVM');

    if (evmChains.length > 0) {
      const evmConfigs: EVMChainConfig[] = evmChains.map((c) => ({
        id: c.id,
        name: c.name,
        chainId: c.evmChainId || 1,
        type: ChainType.EVM,
        rpcUrl: c.rpcUrl,
        rpcUrlFallback: c.rpcUrlFallback,
        tokenContractAddress: c.tokenContractAddress,
        tokenSymbol: c.tokenSymbol,
        tokenDecimals: c.tokenDecimals ?? 6,
        tokens: c.tokens,
        confirmationThreshold: c.confirmationThreshold ?? 1,
        enabled: true,
      }));
      this.evmListener = new EVMListener(evmConfigs);
    }

    if (stellarChain) {
      this.stellarListener.updateConfig({
        id: stellarChain.id,
        name: stellarChain.name,
        horizonUrl: stellarChain.rpcUrl,
        horizonUrlFallback: stellarChain.rpcUrlFallback,
        network: stellarChain.stellarNetwork || apiConfig.STELLAR_NETWORK,
        usdcIssuer: stellarChain.tokenContractAddress || apiConfig.STELLAR_USDC_ISSUER,
        tokens: stellarChain.tokens,
        confirmationThreshold: stellarChain.confirmationThreshold ?? 1,
        enabled: true,
      });
    }

    let scannedUsers = 0;
    let newDeposits = 0;

    for (const user of users) {
      const wallets = user.wallets || [];
      const solanaWallet = wallets.find(w => w.chain === 'solana');
      const stellarWallet = wallets.find(w => w.chain.includes('stellar') || /^G[A-Z2-7]{55}$/.test(w.address || ''));
      const evmWallet = wallets.find(w => w.address?.startsWith('0x'));

      if (!solanaWallet?.address && !evmWallet?.address && !stellarWallet?.address) continue;

      scannedUsers++;

      // 1. Solana Deposit Polling
      if (solanaChain && solanaWallet?.address) {
        try {
          const events = await this.solanaListener.pollSolanaForDeposits([solanaWallet.address]);

          for (const ev of events) {
            if (!ev.confirmed) {
              continue;
            }
            if (this.ledgerService.isSignatureProcessed(ev.signature)) {
              continue;
            }

            const privyWalletId = solanaWallet.privyWalletId || (solanaWallet.metadata?.privyWalletId as string | undefined);
            const { credited, newBalance, amount } = await this.creditDepositTransactionally({
              userId: user.id,
              walletAddress: solanaWallet.address,
              chain: solanaChain.id,
              chainLabel: solanaChain.name,
              tokenSymbol: solanaChain.tokenSymbol || 'USDC',
              rawAmount: ev.amountUSDC,
              minDeposit: solanaChain.minDeposit,
              signature: ev.signature,
              blockNumber: ev.slot ?? null,
              cashOutType: !privyWalletId ? null : 'CRYPTO',
              cashOutStatus: !privyWalletId ? 'SWEEP_UNSUPPORTED' : 'PENDING',
              privyWalletId: privyWalletId ?? null
            });
            if (!credited) continue;

            newDeposits++;

            if (this.io) {
              this.io.to(user.id).emit('deposit:received', {
                amountUSDC: amount,
                newBalanceUSDC: newBalance,
                chain: solanaChain.id,
                txHash: ev.signature
              });
            }

            const pushToken = await this.ledgerService.getUserPushTokenAsync(user.id);
            if (pushToken) {
              await sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
                amountUSDC: amount,
                tokenSymbol: solanaChain.tokenSymbol || 'USDC',
                chain: solanaChain.name,
                txHash: ev.signature,
                newBalance
              }).catch(err => console.warn('[DepositService] Push notification failed:', err));
            }
          }
        } catch (err) {
          console.warn(`[DepositService] Error scanning Solana wallet ${solanaWallet.address.slice(0, 8)}...:`, err);
        }
      }

      // 2. Stellar Deposit Polling
      if (stellarChain && stellarWallet?.address) {
        try {
          const stellarEvents = await this.stellarListener.pollStellarForDeposits([stellarWallet.address]);

          for (const ev of stellarEvents) {
            if (!ev.confirmed) continue;
            if (this.ledgerService.isSignatureProcessed(ev.signature)) continue;

            const privyWalletId = stellarWallet.privyWalletId || (stellarWallet.metadata?.privyWalletId as string | undefined);
            const { credited, newBalance, amount } = await this.creditDepositTransactionally({
              userId: user.id,
              walletAddress: stellarWallet.address,
              chain: stellarChain.id,
              chainLabel: stellarChain.name,
              tokenSymbol: ev.tokenSymbol || 'USDC',
              rawAmount: ev.amountToken,
              minDeposit: stellarChain.minDeposit,
              signature: ev.signature,
              blockNumber: ev.ledger ?? null,
              cashOutType: !privyWalletId ? null : 'CRYPTO',
              cashOutStatus: !privyWalletId ? 'SWEEP_UNSUPPORTED' : 'PENDING',
              privyWalletId: privyWalletId ?? null
            });
            if (!credited) continue;

            newDeposits++;

            if (this.io) {
              this.io.to(user.id).emit('deposit:received', {
                amountUSDC: amount,
                newBalanceUSDC: newBalance,
                chain: stellarChain.id,
                txHash: ev.txHash
              });
            }

            const pushToken = await this.ledgerService.getUserPushTokenAsync(user.id);
            if (pushToken) {
              await sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
                amountUSDC: amount,
                tokenSymbol: ev.tokenSymbol || 'USDC',
                chain: stellarChain.name,
                txHash: ev.txHash,
                newBalance
              }).catch(err => console.warn('[DepositService] Push notification failed:', err));
            }
          }
        } catch (err) {
          console.warn(`[DepositService] Error scanning Stellar wallet ${stellarWallet.address.slice(0, 8)}...:`, err);
        }
      }

      // 3. Enabled EVM Chains Deposit Polling (Monad + all custom EVM chains)
      if (evmWallet?.address && evmWallet.address.startsWith('0x')) {
        for (const evmChain of evmChains) {
          try {
            const evmEvents = await this.evmListener.pollChainForDeposits(evmChain.id, [evmWallet.address]);

            for (const ev of evmEvents) {
              if (!ev.confirmed) continue;
              if (this.ledgerService.isSignatureProcessed(ev.txHash)) continue;

              const evmPrivyWalletId = evmWallet.privyWalletId || (evmWallet.metadata?.privyWalletId as string | undefined);
              const tokenSym = (ev as any).tokenSymbol || evmChain.tokenSymbol || 'USDC';

              const { credited, newBalance, amount } = await this.creditDepositTransactionally({
                userId: user.id,
                walletAddress: evmWallet.address,
                chain: evmChain.id,
                chainLabel: evmChain.name,
                tokenSymbol: tokenSym,
                rawAmount: ev.amountToken,
                minDeposit: evmChain.minDeposit,
                signature: ev.txHash,
                blockNumber: ev.blockNumber ?? null,
                cashOutType: !evmPrivyWalletId ? null : 'CRYPTO',
                cashOutStatus: !evmPrivyWalletId ? 'SWEEP_UNSUPPORTED' : 'PENDING',
                privyWalletId: evmPrivyWalletId ?? null
              });
              if (!credited) continue;

              newDeposits++;

              if (this.io) {
                this.io.to(user.id).emit('deposit:received', {
                  amountUSDC: amount,
                  newBalanceUSDC: newBalance,
                  chain: evmChain.id,
                  txHash: ev.txHash
                });
              }

              const pushToken = await this.ledgerService.getUserPushTokenAsync(user.id);
              if (pushToken) {
                await sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
                  amountUSDC: amount,
                  tokenSymbol: tokenSym,
                  chain: evmChain.name,
                  txHash: ev.txHash,
                  newBalance
                }).catch(err => console.warn('[DepositService] Push notification failed:', err));
              }
            }
          } catch (err) {
            console.warn(`[DepositService] Error scanning EVM chain ${evmChain.id} wallet ${evmWallet.address.slice(0, 8)}...:`, err);
          }
        }
      }
    }

    console.log(`[DepositService] Scan complete — ${scannedUsers} user(s) scanned, ${newDeposits} new deposit(s) credited.`);
    return { scannedUsers, newDeposits };
  }
}
