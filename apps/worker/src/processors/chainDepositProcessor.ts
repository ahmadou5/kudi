import {
  SolanaListener,
  GeneralizedEVMListener,
  StellarListener,
  parseDepositAmount,
  type EVMDepositEvent,
  type SolanaDepositEvent,
  type StellarDepositEvent
} from '@kudi/chains';
import { prisma } from '@kudi/database';
import { ChainType, EVMChainConfig, RuntimeChainConfig, SolanaChainConfig, StellarChainConfig } from '@kudi/types';
import { REDACTED, redactAddress, redactRpcUrl } from '@kudi/config';

interface DepositWalletRow {
  id: string;
  userId: string;
  address: string;
  chain: string;
  privyWalletId?: string | null;
  custodyType?: string | null;
}

export class ChainDepositProcessor {
  private evmListener: GeneralizedEVMListener;
  private solanaListener: SolanaListener;
  private stellarListener: StellarListener;

  constructor(
    monadConfig: EVMChainConfig,
    solanaConfig?: Partial<SolanaChainConfig>,
    stellarConfig?: Partial<StellarChainConfig>
  ) {
    this.evmListener = new GeneralizedEVMListener([monadConfig]);
    this.solanaListener = new SolanaListener(solanaConfig);
    this.stellarListener = new StellarListener(stellarConfig);
  }

  public getSolanaConfig() {
    return this.solanaListener.getConfig();
  }

  public registerWatchAddress(address: string) {
    if (!address) return;
    if (address.startsWith('0x')) {
      if (!this.watchedEvmAddresses.includes(address)) {
        this.watchedEvmAddresses.push(address);
      }
    } else if (/^G[A-Z2-7]{55}$/.test(address)) {
      if (!this.watchedStellarAddresses.includes(address)) {
        this.watchedStellarAddresses.push(address);
      }
    } else {
      if (!this.watchedSolanaAddresses.includes(address)) {
        this.watchedSolanaAddresses.push(address);
      }
    }
  }

  private watchedEvmAddresses: string[] = [];
  private watchedSolanaAddresses: string[] = [];
  private watchedStellarAddresses: string[] = [];
  private cachedRegistry: RuntimeChainConfig[] | null = null;
  private registryFetchedAt = 0;
  private static readonly REGISTRY_CACHE_TTL_MS = 20_000;

  private async getChainRegistry(): Promise<RuntimeChainConfig[] | null> {
    const now = Date.now();
    if (this.registryFetchedAt > 0 && now - this.registryFetchedAt < ChainDepositProcessor.REGISTRY_CACHE_TTL_MS) {
      return this.cachedRegistry;
    }

    try {
      const row = await prisma.appConfig.findUnique({ where: { key: 'chain_registry' } });
      if (row?.value) {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed)) {
          this.cachedRegistry = parsed as RuntimeChainConfig[];
          this.registryFetchedAt = now;
          return this.cachedRegistry;
        }
      }
      this.cachedRegistry = null;
      this.registryFetchedAt = now;
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ChainDepositProcessor] Could not load chain_registry from AppConfig (using fallback): ${msg}`);
      return this.cachedRegistry;
    }
  }

  private async getActiveAddresses(): Promise<{ evm: string[]; solana: string[]; stellar: string[] }> {
    const evmSet = new Set<string>(this.watchedEvmAddresses);
    const solanaSet = new Set<string>(this.watchedSolanaAddresses);
    const stellarSet = new Set<string>(this.watchedStellarAddresses);

    try {
      const wallets = await prisma.wallet.findMany({
        select: { address: true, chain: true }
      });
      for (const w of wallets) {
        if (!w.address) continue;
        // Universal EVM address reuse across all EVM chains: any 0x address is watched on every enabled EVM chain
        if (w.address.startsWith('0x')) {
          evmSet.add(w.address);
        } else if (w.chain?.toLowerCase().includes('stellar') || /^G[A-Z2-7]{55}$/.test(w.address)) {
          stellarSet.add(w.address);
        } else {
          solanaSet.add(w.address);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ChainDepositProcessor] Could not fetch wallets from Neon DB: ${msg}`);
    }

    return {
      evm: Array.from(evmSet),
      solana: Array.from(solanaSet),
      stellar: Array.from(stellarSet)
    };
  }

  private async getRecentProcessedSignatures(limit = 5000): Promise<Set<string>> {
    try {
      const rows: Array<{ signature: string }> = await prisma.$queryRaw`
        SELECT signature
        FROM "ProcessedSignature"
        ORDER BY "createdAt" DESC
        LIMIT ${limit}
      `;
      return new Set(rows.map((row) => row.signature));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ChainDepositProcessor] Could not load processed signatures before Solana poll: ${msg}`);
      return new Set();
    }
  }

  public async pollAllChains(): Promise<void> {
    const registry = await this.getChainRegistry();
    let solanaEnabled = true;
    let stellarEnabled = false;

    if (registry !== null) {
      const solanaEntry = registry.find((c) => c.type === 'SOLANA' || c.id === 'solana');
      solanaEnabled = Boolean(solanaEntry && solanaEntry.enabled && solanaEntry.depositsEnabled);
      if (solanaEntry?.tokens && Array.isArray(solanaEntry.tokens)) {
        this.solanaListener.setTokens(solanaEntry.tokens);
      }

      const stellarEntry = registry.find((c) => c.type === 'STELLAR' || c.id === 'stellar');
      stellarEnabled = Boolean(stellarEntry && stellarEntry.enabled && stellarEntry.depositsEnabled);
      if (stellarEntry) {
        this.stellarListener.updateConfig({
          horizonUrl: stellarEntry.rpcUrl,
          horizonUrlFallback: stellarEntry.rpcUrlFallback,
          network: stellarEntry.stellarNetwork || (process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet'),
          usdcIssuer: stellarEntry.tokenContractAddress,
          tokens: stellarEntry.tokens,
          enabled: stellarEnabled
        });
      }

      // Dynamically sync EVM listener with enabled deposit chains & per-chain tokens from registry
      const desiredEvmChains = registry.filter((c) => c.type === 'EVM' && c.enabled && c.depositsEnabled);
      const desiredIds = new Set(desiredEvmChains.map((c) => c.id));

      for (const existing of this.evmListener.getEnabledChains()) {
        if (!desiredIds.has(existing.id)) {
          this.evmListener.removeChain(existing.id);
        }
      }

      for (const cfg of desiredEvmChains) {
        this.evmListener.registerChain({
          id: cfg.id,
          name: cfg.name,
          chainId: cfg.evmChainId ?? 0,
          type: ChainType.EVM,
          rpcUrl: cfg.rpcUrl,
          tokenContractAddress: cfg.tokenContractAddress,
          tokenSymbol: cfg.tokenSymbol,
          tokenDecimals: cfg.tokenDecimals,
          tokens: cfg.tokens,
          confirmationThreshold: cfg.confirmationThreshold,
          enabled: true
        });
      }
    }

    const { evm: evmAddresses, solana: solanaAddresses, stellar: stellarAddresses } = await this.getActiveAddresses();
    const enabledEVMs = this.evmListener.getEnabledChains();

    for (const chain of enabledEVMs) {
      if (evmAddresses.length === 0) {
        console.log(`🔗 [Chain Processor] No EVM user deposit addresses registered in DB.`);
        continue;
      }
      console.log(`🔗 [Chain Processor] Polling EVM RPC (${chain.name} - ${redactRpcUrl(chain.rpcUrl)}) for ${evmAddresses.length} wallet(s)...`);
      try {
        const events: EVMDepositEvent[] = await this.evmListener.pollChainForDeposits(chain.id, evmAddresses);
        for (const ev of events) {
          if (!ev.confirmed) {
            console.log(`⏳ [Chain Processor] Skipping unconfirmed EVM deposit ${ev.txHash.slice(0, 12)}... (block ${ev.blockNumber})`);
            continue;
          }
          const symbol = ev.tokenSymbol || chain.tokenSymbol;
          console.log(`✅ [Chain Processor] Confirmed EVM Deposit: ${ev.amountToken} ${symbol} on ${chain.name} (Tx: ${ev.txHash.slice(0, 12)}...)`);
          await this.processDepositEvent({
            address: ev.userWalletAddress,
            amountUSDC: Number(ev.amountToken),
            signature: ev.txHash,
            chain: chain.id,
            tokenSymbol: symbol,
            blockNumber: ev.blockNumber,
            confirmed: ev.confirmed
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`⚠️ [Chain Processor] Error polling EVM chain ${chain.id}: ${msg}`);
      }
    }

    if (solanaEnabled) {
      if (solanaAddresses.length === 0) {
        console.log(`🔗 [Chain Processor] No Solana user deposit addresses registered in DB.`);
      } else {
        console.log(`🔗 [Chain Processor] Polling Solana SPL-Token RPC (${this.solanaListener.getConfig().usdcMintAddress}) for ${solanaAddresses.length} wallet(s)...`);
        try {
          const processedSignatures = await this.getRecentProcessedSignatures();
          const solEvents: SolanaDepositEvent[] = await this.solanaListener.pollSolanaForDeposits(solanaAddresses, processedSignatures);
          for (const ev of solEvents) {
            if (!ev.confirmed) {
              console.log(`⏳ [Chain Processor] Skipping unconfirmed Solana deposit ${ev.signature.slice(0, 12)}...`);
              continue;
            }
            const symbol = ev.tokenSymbol || 'USDC';
            console.log(`✅ [Chain Processor] Confirmed Solana Deposit: ${ev.amountUSDC} ${symbol} (Signature: ${ev.signature.slice(0, 12)}...)`);
            await this.processDepositEvent({
              address: ev.userWalletAddress,
              amountUSDC: Number(ev.amountUSDC),
              signature: ev.signature,
              chain: 'solana',
              tokenSymbol: symbol,
              confirmed: ev.confirmed
            });
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`⚠️ [Chain Processor] Error polling Solana RPC: ${msg}`);
        }
      }
    }

    if (stellarEnabled && stellarAddresses.length > 0) {
      console.log(`🔗 [Chain Processor] Polling Stellar Horizon (${redactRpcUrl(this.stellarListener.getConfig().horizonUrl)}) for ${stellarAddresses.length} wallet(s)...`);
      try {
        const processedSignatures = await this.getRecentProcessedSignatures();
        const stellarEvents: StellarDepositEvent[] = await this.stellarListener.pollStellarForDeposits(
          stellarAddresses,
          processedSignatures
        );
        for (const ev of stellarEvents) {
          if (!ev.confirmed) continue;
          console.log(`✅ [Chain Processor] Confirmed Stellar Deposit: ${ev.amountToken} ${ev.tokenSymbol} (Tx: ${ev.signature.slice(0, 12)}...)`);
          await this.processDepositEvent({
            address: ev.userWalletAddress,
            amountUSDC: Number(ev.amountToken),
            signature: ev.signature,
            chain: 'stellar',
            tokenSymbol: ev.tokenSymbol,
            confirmed: ev.confirmed
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`⚠️ [Chain Processor] Error polling Stellar Horizon: ${msg}`);
      }
    }
  }

  private async processDepositEvent(params: {
    address: string;
    amountUSDC: number;
    signature: string;
    chain: string;
    tokenSymbol: string;
    blockNumber?: number;
    confirmed?: boolean;
  }): Promise<void> {
    if (!params.signature) return;
    if (params.confirmed !== true) {
      console.log(`⏳ [Chain Processor] Skipping unconfirmed deposit event ${params.signature.slice(0, 12)}... — never credited.`);
      return;
    }
    const parsedAmount = parseDepositAmount(params.amountUSDC);
    if (parsedAmount === null) {
      console.warn(`[Chain Processor] ⚠️ Rejected invalid deposit amount for ${params.signature.slice(0, 12)}...: ${String(params.amountUSDC)}`);
      return;
    }
    params = { ...params, amountUSDC: parsedAmount };

    try {
      const searchAddresses = params.address.startsWith('0x')
        ? [params.address, params.address.toLowerCase()]
        : [params.address];

      const walletRows: DepositWalletRow[] = await prisma.$queryRaw`
        SELECT id, "userId", address, chain, "privyWalletId", "custodyType"
        FROM "Wallet"
        WHERE address IN (${searchAddresses[0]}, ${searchAddresses[1] ?? searchAddresses[0]})
        LIMIT 1
      `;
      const wallet = walletRows[0];

      if (!wallet) {
        console.warn(`[Chain Processor] ⚠️ No registered user found for deposit address ${redactAddress(params.address)}`);
        return;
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

        if (inserted.length === 0) {
          return;
        }

        const latestLedger: any[] = await tx.$queryRaw`
          SELECT "resultingBalanceUSDC"
          FROM "LedgerEntry"
          WHERE "userId" = ${wallet.userId}
          ORDER BY "createdAt" DESC
          LIMIT 1
        `;
        const initialBalance = latestLedger.length ? Number(latestLedger[0].resultingBalanceUSDC) : 0;

        await tx.$executeRaw`
          INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${wallet.userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
          ON CONFLICT ("userId", asset) DO NOTHING
        `;

        const balanceRows: any[] = await tx.$queryRaw`
          SELECT "availableUSDC"
          FROM "BalanceAccount"
          WHERE "userId" = ${wallet.userId} AND asset = 'USDC'
          FOR UPDATE
        `;
        const currentBal = balanceRows.length ? Number(balanceRows[0].availableUSDC) : initialBalance;
        newBal = currentBal + params.amountUSDC;

        await tx.$executeRaw`
          UPDATE "BalanceAccount"
          SET "availableUSDC" = ${newBal}, version = version + 1, "updatedAt" = NOW()
          WHERE "userId" = ${wallet.userId} AND asset = 'USDC'
        `;

        await tx.$executeRaw`
          INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
          VALUES (
            gen_random_uuid(),
            ${wallet.userId},
            'DEPOSIT_CREDIT',
            ${params.amountUSDC},
            ${newBal},
            ${params.signature},
            ${JSON.stringify({
              chain: params.chain,
              walletAddress: params.address,
              signature: params.signature,
              tokenSymbol: params.tokenSymbol,
              blockNumber: params.blockNumber,
              title: `${params.tokenSymbol} Deposit`,
              subtitle: `${params.chain.toUpperCase()} Network`,
              status: 'CONFIRMED'
            })},
            NOW()
          )
          ON CONFLICT (type, "referenceId") DO NOTHING
        `;

        const privyWalletId = wallet.privyWalletId || (wallet as any).metadata?.privyWalletId || null;

        await tx.$executeRaw`
          INSERT INTO "Deposit" (id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "blockNumber", "creditStatus", "privyWalletId", "creditedAt", "createdAt", "updatedAt")
          VALUES (
            gen_random_uuid(),
            ${wallet.userId},
            ${params.address},
            ${params.chain},
            ${params.tokenSymbol},
            ${params.amountUSDC},
            ${params.signature},
            ${params.blockNumber ?? null},
            'CREDITED',
            ${privyWalletId},
            NOW(),
            NOW(),
            NOW()
          )
          ON CONFLICT (signature) DO UPDATE SET
            "creditStatus" = 'CREDITED',
            "privyWalletId" = COALESCE("Deposit"."privyWalletId", ${privyWalletId}),
            "updatedAt" = NOW()
        `;

        await tx.notification.create({
          data: {
            userId: wallet.userId,
            title: 'Deposit Received 💰',
            body: `You received ${params.amountUSDC.toFixed(2)} ${params.tokenSymbol} into your Kudi wallet balance.`,
            type: 'PAYMENT_RECEIVED',
            data: JSON.stringify({
              amountUSDC: params.amountUSDC,
              chain: params.chain,
              tokenSymbol: params.tokenSymbol,
              txHash: params.signature,
              reference: params.signature,
              route: '/(tabs)/history'
            })
          }
        });

        credited = true;
      });

      if (!credited) {
        return;
      }

      console.log(`[Chain Processor] 🐘 Successfully credited +${params.amountUSDC.toFixed(2)} ${params.tokenSymbol} to user ${wallet.userId} in Neon DB (New Balance: $${newBal.toFixed(2)} USDC)`);

      try {
        const user = await prisma.user.findUnique({
          where: { id: wallet.userId },
          select: { expoPushToken: true }
        });

        if (user?.expoPushToken) {
          await sendExpoPushNotification(
            user.expoPushToken,
            'Deposit Received 💰',
            `You received ${params.amountUSDC.toFixed(2)} ${params.tokenSymbol} into your Kudi wallet balance.`,
            {
              amountUSDC: params.amountUSDC,
              chain: params.chain,
              tokenSymbol: params.tokenSymbol,
              txHash: params.signature,
              route: '/(tabs)/history',
              type: 'DEPOSIT_RECEIVED'
            }
          );
        }
      } catch (pushErr: unknown) {
        console.warn(`[Chain Processor] Push notification error:`, pushErr instanceof Error ? pushErr.message : String(pushErr));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Chain Processor] ⚠️ Error writing deposit ${params.signature.slice(0, 12)}... to Neon DB: ${msg}`);
    }
  }
}

async function sendExpoPushNotification(pushToken: string, title: string, body: string, data?: Record<string, any>): Promise<void> {
  if (!pushToken || typeof pushToken !== 'string') return;

  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        to: pushToken,
        sound: 'default',
        priority: 'high',
        channelId: 'default',
        title,
        body,
        data: data || {}
      })
    });

    const resData = await response.json();
    console.log(`[Push Engine] 📲 Push notification dispatched to ${REDACTED}:`, resData);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[Push Engine] ⚠️ Error dispatching push notification: ${msg}`);
  }
}