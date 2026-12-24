import os from 'node:os';
import {
  SolanaListener,
  GeneralizedEVMListener,
  StellarListener,
  SelfCustodyProvider,
  parseDepositAmount,
  resolveGasPaymentMode,
  type GasPaymentMode,
  type EVMDepositEvent,
  type SolanaDepositEvent,
  type StellarDepositEvent
} from '@kudi/chains';
import { prisma, checkDripEligibility, recordDrip } from '@kudi/database';
import {
  ChainType,
  EVMChainConfig,
  RuntimeChainConfig,
  SolanaChainConfig,
  StellarChainConfig
} from '@kudi/types';
import { redactAddress, redactRpcUrl, workerConfig } from '@kudi/config';
import {
  computeClampedSweepAmount,
  extractPrivyWalletId,
  extractProcessedSolanaSignaturesForWallet,
  formatDepositUniqueSignature,
  resolveMinDepositThreshold,
  safeParseMetadata
} from '../lib/helpers';
import { upsertOperatorAlert } from '../lib/alerts';
import { sendExpoPushNotification } from '../lib/notifications';

interface DepositWalletRow {
  id: string;
  userId: string;
  address: string;
  chain: string;
  privyWalletId?: string | null;
  custodyType?: string | null;
  metadata?: string | null;
}

interface ClaimedSweepDepositRow {
  id: string;
  userId: string;
  walletAddress: string;
  chain: string;
  tokenSymbol: string;
  amountUSDC: number;
  signature: string;
  privyWalletId: string;
  cashOutStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ChainListenerHealthEntry {
  chainId: string;
  chainType: 'EVM' | 'SOLANA' | 'STELLAR';
  name: string;
  enabled: boolean;
  status: 'HEALTHY' | 'DEGRADED' | 'DISABLED';
  watchedWallets: number;
  eventsDetected: number;
  lastPollAt: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  latencyMs: number;
}

interface ResolvedSweepChainRuntime {
  chainFamily: 'SOLANA' | 'STELLAR' | 'EVM';
  chainSlug: string;
  tokenContractAddress: string;
  tokenDecimals: number;
  rpcUrl: string;
  treasuryAddress: string;
  evmChainId?: number;
  stellarNetwork?: 'testnet' | 'public';
}

type EvmChainOverride = Parameters<SelfCustodyProvider['sendCrypto']>[0]['evmOverride'];

export class ChainDepositProcessor {
  private evmListener: GeneralizedEVMListener;
  private solanaListener: SolanaListener;
  private stellarListener: StellarListener;
  private selfCustody: SelfCustodyProvider;

  private watchedEvmAddresses: string[] = [];
  private watchedSolanaAddresses: string[] = [];
  private watchedStellarAddresses: string[] = [];
  private cachedRegistry: RuntimeChainConfig[] | null = null;
  private registryFetchedAt = 0;
  private solanaSyncKey = '';
  private lastSuccessByChain = new Map<string, string>();
  private static readonly REGISTRY_CACHE_TTL_MS = 20_000;

  constructor(
    monadConfig: EVMChainConfig,
    solanaConfig?: Partial<SolanaChainConfig>,
    stellarConfig?: Partial<StellarChainConfig>
  ) {
    this.evmListener = new GeneralizedEVMListener([monadConfig]);
    this.solanaListener = new SolanaListener(solanaConfig);
    this.stellarListener = new StellarListener(stellarConfig);
    this.selfCustody = new SelfCustodyProvider();
    this.solanaSyncKey = JSON.stringify({
      rpcUrl: solanaConfig?.rpcUrl || '',
      rpcUrlFallback: solanaConfig?.rpcUrlFallback || '',
      usdcMintAddress: solanaConfig?.usdcMintAddress || '',
      confirmationThreshold: solanaConfig?.confirmationThreshold ?? 1,
      enabled: solanaConfig?.enabled ?? true
    });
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

  private async getEffectiveSweepGasMode(): Promise<GasPaymentMode> {
    try {
      const config = await prisma.appConfig.findUnique({ where: { key: 'sweep_config' } });
      if (config?.value) {
        const parsed = safeParseMetadata(config.value);
        return resolveGasPaymentMode(parsed?.gasPaymentMode);
      }
    } catch (err: unknown) {
      console.warn(
        `[ChainDepositProcessor] Could not load sweep_config gas mode (using env fallback):`,
        err instanceof Error ? err.message : String(err)
      );
    }
    return resolveGasPaymentMode(undefined);
  }

  private findRegistryEntry(
    chain: string,
    registry: RuntimeChainConfig[] | null
  ): RuntimeChainConfig | undefined {
    if (!registry || registry.length === 0) return undefined;
    const normalized = (chain || '').trim().toLowerCase();

    const exact = registry.find((c) => c.id.toLowerCase() === normalized);
    if (exact) return exact;

    if (normalized === 'solana' || normalized.startsWith('solana-')) {
      return registry.find((c) => c.type === 'SOLANA');
    }
    if (normalized === 'stellar' || normalized.startsWith('stellar-')) {
      return registry.find((c) => c.type === 'STELLAR');
    }
    if (normalized === 'monad' || normalized.startsWith('monad-')) {
      return registry.find((c) => c.type === 'EVM' && c.id.toLowerCase().startsWith('monad'));
    }
    return undefined;
  }

  private resolveSweepChainRuntime(
    deposit: Pick<ClaimedSweepDepositRow, 'chain' | 'tokenSymbol' | 'walletAddress'>,
    registry: RuntimeChainConfig[] | null
  ): ResolvedSweepChainRuntime {
    const normalized = (deposit.chain || '').trim().toLowerCase();
    const chainConfig = this.findRegistryEntry(deposit.chain, registry);

    const isSolana =
      chainConfig?.type === 'SOLANA' ||
      normalized === 'solana' ||
      normalized.startsWith('solana-');
    const isStellar =
      !isSolana &&
      (chainConfig?.type === 'STELLAR' ||
        normalized === 'stellar' ||
        normalized.startsWith('stellar-') ||
        /^G[A-Z2-7]{55}$/.test(deposit.walletAddress));

    const matchedToken = chainConfig?.tokens?.find(
      (t) => t.symbol?.toUpperCase() === deposit.tokenSymbol?.toUpperCase() && Boolean(t.contractAddress)
    );

    if (isSolana) {
      return {
        chainFamily: 'SOLANA',
        chainSlug: 'solana',
        tokenContractAddress:
          matchedToken?.contractAddress ||
          chainConfig?.tokenContractAddress ||
          workerConfig.USDC_MINT_ADDRESS,
        tokenDecimals: matchedToken?.decimals ?? chainConfig?.tokenDecimals ?? 6,
        rpcUrl: chainConfig?.rpcUrl || workerConfig.SOLANA_RPC_URL,
        treasuryAddress: chainConfig?.treasuryAddress || workerConfig.KUDI_TREASURY_SOLANA_ADDRESS || ''
      };
    }

    if (isStellar) {
      const stellarNetwork =
        chainConfig?.stellarNetwork ||
        (workerConfig.STELLAR_NETWORK === 'public' ? 'public' : 'testnet');
      return {
        chainFamily: 'STELLAR',
        chainSlug: 'stellar',
        tokenContractAddress:
          matchedToken?.contractAddress ||
          chainConfig?.tokenContractAddress ||
          workerConfig.STELLAR_USDC_ISSUER,
        tokenDecimals: matchedToken?.decimals ?? chainConfig?.tokenDecimals ?? 7,
        rpcUrl: chainConfig?.rpcUrl || workerConfig.STELLAR_HORIZON_URL,
        treasuryAddress: chainConfig?.treasuryAddress || workerConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
        stellarNetwork
      };
    }

    return {
      chainFamily: 'EVM',
      chainSlug: chainConfig?.id || deposit.chain || 'monad-testnet',
      tokenContractAddress:
        matchedToken?.contractAddress ||
        chainConfig?.tokenContractAddress ||
        workerConfig.AUSD_TOKEN_ADDRESS,
      tokenDecimals: matchedToken?.decimals ?? chainConfig?.tokenDecimals ?? 6,
      rpcUrl: chainConfig?.rpcUrl || workerConfig.MONAD_RPC_URL,
      treasuryAddress: chainConfig?.treasuryAddress || workerConfig.KUDI_TREASURY_EVM_ADDRESS || '',
      evmChainId: chainConfig?.evmChainId ?? workerConfig.MONAD_CHAIN_ID
    };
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
      console.warn(`[ChainDepositProcessor] Could not load processed signatures before poll: ${msg}`);
      return new Set();
    }
  }

  private async persistPollerHeartbeatAndHealth(healthEntries: ChainListenerHealthEntry[]): Promise<void> {
    const now = new Date();
    const hostname = workerConfig.HOSTNAME || os.hostname();

    try {
      await prisma.workerHeartbeat.upsert({
        where: { id: 'worker-deposit-poller' },
        update: {
          role: 'DEPOSIT_POLLER',
          hostname,
          pid: process.pid,
          lastSeen: now
        },
        create: {
          id: 'worker-deposit-poller',
          role: 'DEPOSIT_POLLER',
          hostname,
          pid: process.pid,
          lastSeen: now
        }
      });
    } catch (err: unknown) {
      console.warn(
        `[ChainDepositProcessor] Failed to upsert WorkerHeartbeat(worker-deposit-poller):`,
        err instanceof Error ? err.message : String(err)
      );
    }

    try {
      const payload = JSON.stringify({
        updatedAt: now.toISOString(),
        hostname,
        pid: process.pid,
        chains: healthEntries
      });
      await prisma.appConfig.upsert({
        where: { key: 'listener_health' },
        update: { value: payload },
        create: { key: 'listener_health', value: payload }
      });
    } catch (err: unknown) {
      console.warn(
        `[ChainDepositProcessor] Failed to persist AppConfig(listener_health):`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  public async pollAllChains(): Promise<void> {
    const registry = await this.getChainRegistry();
    let solanaEnabled = true;
    let stellarEnabled = false;
    const healthEntries: ChainListenerHealthEntry[] = [];

    if (registry !== null) {
      // Sync FULL Solana runtime config (rpcUrl, rpcUrlFallback, usdcMintAddress, tokens, enabled)
      const solanaEntry = registry.find((c) => c.type === 'SOLANA' || c.id === 'solana');
      solanaEnabled = Boolean(solanaEntry && solanaEntry.enabled && solanaEntry.depositsEnabled);
      if (solanaEntry) {
        const nextSolanaKey = JSON.stringify({
          rpcUrl: solanaEntry.rpcUrl || '',
          rpcUrlFallback: solanaEntry.rpcUrlFallback || '',
          usdcMintAddress: solanaEntry.tokenContractAddress || '',
          confirmationThreshold: solanaEntry.confirmationThreshold ?? 1,
          enabled: solanaEnabled
        });
        if (nextSolanaKey !== this.solanaSyncKey) {
          this.solanaListener = new SolanaListener({
            id: solanaEntry.id,
            name: solanaEntry.name,
            type: ChainType.SOLANA,
            rpcUrl: solanaEntry.rpcUrl,
            rpcUrlFallback: solanaEntry.rpcUrlFallback,
            usdcMintAddress: solanaEntry.tokenContractAddress,
            tokens: solanaEntry.tokens,
            confirmationThreshold: solanaEntry.confirmationThreshold,
            enabled: solanaEnabled
          });
          this.solanaSyncKey = nextSolanaKey;
        }
        if (Array.isArray(solanaEntry.tokens)) {
          this.solanaListener.setTokens(solanaEntry.tokens);
        }
      }

      // Sync FULL Stellar runtime config (horizonUrl, horizonUrlFallback, usdcIssuer, tokens, enabled)
      const stellarEntry = registry.find((c) => c.type === 'STELLAR' || c.id === 'stellar');
      stellarEnabled = Boolean(stellarEntry && stellarEntry.enabled && stellarEntry.depositsEnabled);
      if (stellarEntry) {
        this.stellarListener.updateConfig({
          id: stellarEntry.id,
          name: stellarEntry.name,
          horizonUrl: stellarEntry.rpcUrl,
          horizonUrlFallback: stellarEntry.rpcUrlFallback,
          network: stellarEntry.stellarNetwork || (workerConfig.STELLAR_NETWORK === 'public' ? 'public' : 'testnet'),
          usdcIssuer: stellarEntry.tokenContractAddress,
          tokens: stellarEntry.tokens,
          confirmationThreshold: stellarEntry.confirmationThreshold,
          enabled: stellarEnabled
        });
      }

      // Dynamically sync EVM listener with ALL enabled deposit chains (including rpcUrlFallback)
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
          rpcUrlFallback: cfg.rpcUrlFallback,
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
      const startedAt = Date.now();
      const pollIso = new Date(startedAt).toISOString();
      if (evmAddresses.length === 0) {
        console.log(`🔗 [Chain Processor] No EVM user deposit addresses registered in DB.`);
        this.lastSuccessByChain.set(chain.id, pollIso);
        healthEntries.push({
          chainId: chain.id,
          chainType: 'EVM',
          name: chain.name,
          enabled: true,
          status: 'HEALTHY',
          watchedWallets: 0,
          eventsDetected: 0,
          lastPollAt: pollIso,
          lastSuccessAt: pollIso,
          lastError: null,
          latencyMs: Date.now() - startedAt
        });
        continue;
      }
      console.log(
        `🔗 [Chain Processor] Polling EVM RPC (${chain.name} - ${redactRpcUrl(chain.rpcUrl)}) for ${evmAddresses.length} wallet(s)...`
      );
      try {
        const events: EVMDepositEvent[] = await this.evmListener.pollChainForDeposits(chain.id, evmAddresses);
        let confirmedCount = 0;
        for (const ev of events) {
          if (!ev.confirmed) {
            console.log(`⏳ [Chain Processor] Skipping unconfirmed EVM deposit ${ev.txHash.slice(0, 12)}... (block ${ev.blockNumber})`);
            continue;
          }
          confirmedCount += 1;
          const symbol = ev.tokenSymbol || chain.tokenSymbol;
          const uniqueSignature = formatDepositUniqueSignature({
            chainType: 'EVM',
            signature: ev.txHash,
            userWalletAddress: ev.userWalletAddress
          });
          console.log(
            `✅ [Chain Processor] Confirmed EVM Deposit: ${ev.amountToken} ${symbol} on ${chain.name} (Tx: ${ev.txHash.slice(0, 12)}...)`
          );
          await this.processDepositEvent({
            address: ev.userWalletAddress,
            amountUSDC: Number(ev.amountToken),
            signature: uniqueSignature,
            rawTxHash: ev.txHash,
            chain: chain.id,
            tokenSymbol: symbol,
            blockNumber: ev.blockNumber,
            confirmed: ev.confirmed,
            registry
          });
        }
        const okIso = new Date().toISOString();
        this.lastSuccessByChain.set(chain.id, okIso);
        healthEntries.push({
          chainId: chain.id,
          chainType: 'EVM',
          name: chain.name,
          enabled: true,
          status: 'HEALTHY',
          watchedWallets: evmAddresses.length,
          eventsDetected: confirmedCount,
          lastPollAt: okIso,
          lastSuccessAt: okIso,
          lastError: null,
          latencyMs: Date.now() - startedAt
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`⚠️ [Chain Processor] Error polling EVM chain ${chain.id}: ${msg}`);
        healthEntries.push({
          chainId: chain.id,
          chainType: 'EVM',
          name: chain.name,
          enabled: true,
          status: 'DEGRADED',
          watchedWallets: evmAddresses.length,
          eventsDetected: 0,
          lastPollAt: new Date().toISOString(),
          lastSuccessAt: this.lastSuccessByChain.get(chain.id) ?? null,
          lastError: msg,
          latencyMs: Date.now() - startedAt
        });
      }
    }

    // Solana Polling
    {
      const solCfg = this.solanaListener.getConfig();
      const startedAt = Date.now();
      const pollIso = new Date(startedAt).toISOString();
      if (!solanaEnabled) {
        healthEntries.push({
          chainId: solCfg.id || 'solana',
          chainType: 'SOLANA',
          name: solCfg.name || 'Solana',
          enabled: false,
          status: 'DISABLED',
          watchedWallets: solanaAddresses.length,
          eventsDetected: 0,
          lastPollAt: pollIso,
          lastSuccessAt: this.lastSuccessByChain.get('solana') ?? null,
          lastError: null,
          latencyMs: 0
        });
      } else if (solanaAddresses.length === 0) {
        console.log(`🔗 [Chain Processor] No Solana user deposit addresses registered in DB.`);
        this.lastSuccessByChain.set('solana', pollIso);
        healthEntries.push({
          chainId: solCfg.id || 'solana',
          chainType: 'SOLANA',
          name: solCfg.name || 'Solana',
          enabled: true,
          status: 'HEALTHY',
          watchedWallets: 0,
          eventsDetected: 0,
          lastPollAt: pollIso,
          lastSuccessAt: pollIso,
          lastError: null,
          latencyMs: Date.now() - startedAt
        });
      } else {
        console.log(
          `🔗 [Chain Processor] Polling Solana SPL-Token RPC (${solCfg.usdcMintAddress}) for ${solanaAddresses.length} wallet(s)...`
        );
        try {
          const allProcessedSignatures = await this.getRecentProcessedSignatures();
          let confirmedCount = 0;

          // Poll per-wallet with wallet-scoped processed signatures so multi-recipient batch
          // transactions never drop the second Kudi user while still skipping already-credited txs.
          for (const walletAddr of solanaAddresses) {
            const walletProcessed = extractProcessedSolanaSignaturesForWallet(
              allProcessedSignatures,
              walletAddr
            );
            const solEvents: SolanaDepositEvent[] = await this.solanaListener.pollSolanaForDeposits(
              [walletAddr],
              walletProcessed
            );
            for (const ev of solEvents) {
              if (!ev.confirmed) {
                console.log(`⏳ [Chain Processor] Skipping unconfirmed Solana deposit ${ev.signature.slice(0, 12)}...`);
                continue;
              }
              confirmedCount += 1;
              const symbol = ev.tokenSymbol || 'USDC';
              const uniqueSignature = formatDepositUniqueSignature({
                chainType: 'SOLANA',
                signature: ev.signature,
                userWalletAddress: ev.userWalletAddress
              });
              console.log(
                `✅ [Chain Processor] Confirmed Solana Deposit: ${ev.amountUSDC} ${symbol} (Signature: ${ev.signature.slice(0, 12)}...)`
              );
              await this.processDepositEvent({
                address: ev.userWalletAddress,
                amountUSDC: Number(ev.amountUSDC),
                signature: uniqueSignature,
                rawTxHash: ev.signature,
                chain: 'solana',
                tokenSymbol: symbol,
                confirmed: ev.confirmed,
                registry
              });
            }
          }

          const okIso = new Date().toISOString();
          this.lastSuccessByChain.set('solana', okIso);
          healthEntries.push({
            chainId: solCfg.id || 'solana',
            chainType: 'SOLANA',
            name: solCfg.name || 'Solana',
            enabled: true,
            status: 'HEALTHY',
            watchedWallets: solanaAddresses.length,
            eventsDetected: confirmedCount,
            lastPollAt: okIso,
            lastSuccessAt: okIso,
            lastError: null,
            latencyMs: Date.now() - startedAt
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`⚠️ [Chain Processor] Error polling Solana RPC: ${msg}`);
          healthEntries.push({
            chainId: solCfg.id || 'solana',
            chainType: 'SOLANA',
            name: solCfg.name || 'Solana',
            enabled: true,
            status: 'DEGRADED',
            watchedWallets: solanaAddresses.length,
            eventsDetected: 0,
            lastPollAt: new Date().toISOString(),
            lastSuccessAt: this.lastSuccessByChain.get('solana') ?? null,
            lastError: msg,
            latencyMs: Date.now() - startedAt
          });
        }
      }
    }

    // Stellar Polling
    {
      const stellarCfg = this.stellarListener.getConfig();
      const startedAt = Date.now();
      const pollIso = new Date(startedAt).toISOString();
      if (!stellarEnabled) {
        healthEntries.push({
          chainId: stellarCfg.id || 'stellar',
          chainType: 'STELLAR',
          name: stellarCfg.name || 'Stellar',
          enabled: false,
          status: 'DISABLED',
          watchedWallets: stellarAddresses.length,
          eventsDetected: 0,
          lastPollAt: pollIso,
          lastSuccessAt: this.lastSuccessByChain.get('stellar') ?? null,
          lastError: null,
          latencyMs: 0
        });
      } else if (stellarAddresses.length === 0) {
        this.lastSuccessByChain.set('stellar', pollIso);
        healthEntries.push({
          chainId: stellarCfg.id || 'stellar',
          chainType: 'STELLAR',
          name: stellarCfg.name || 'Stellar',
          enabled: true,
          status: 'HEALTHY',
          watchedWallets: 0,
          eventsDetected: 0,
          lastPollAt: pollIso,
          lastSuccessAt: pollIso,
          lastError: null,
          latencyMs: Date.now() - startedAt
        });
      } else {
        console.log(
          `🔗 [Chain Processor] Polling Stellar Horizon (${redactRpcUrl(stellarCfg.horizonUrl)}) for ${stellarAddresses.length} wallet(s)...`
        );
        try {
          const processedSignatures = await this.getRecentProcessedSignatures();
          const stellarEvents: StellarDepositEvent[] = await this.stellarListener.pollStellarForDeposits(
            stellarAddresses,
            processedSignatures
          );
          let confirmedCount = 0;
          for (const ev of stellarEvents) {
            if (!ev.confirmed) continue;
            confirmedCount += 1;
            // StellarListener already emits composite signature `${txHash}:${operationId}`
            const uniqueSignature = formatDepositUniqueSignature({
              chainType: 'STELLAR',
              signature: ev.signature,
              userWalletAddress: ev.userWalletAddress
            });
            console.log(
              `✅ [Chain Processor] Confirmed Stellar Deposit: ${ev.amountToken} ${ev.tokenSymbol} (Tx: ${ev.txHash.slice(0, 12)}..., Op: ${ev.operationId})`
            );
            await this.processDepositEvent({
              address: ev.userWalletAddress,
              amountUSDC: Number(ev.amountToken),
              signature: uniqueSignature,
              rawTxHash: ev.txHash,
              chain: 'stellar',
              tokenSymbol: ev.tokenSymbol,
              blockNumber: ev.ledger,
              confirmed: ev.confirmed,
              registry
            });
          }
          const okIso = new Date().toISOString();
          this.lastSuccessByChain.set('stellar', okIso);
          healthEntries.push({
            chainId: stellarCfg.id || 'stellar',
            chainType: 'STELLAR',
            name: stellarCfg.name || 'Stellar',
            enabled: true,
            status: 'HEALTHY',
            watchedWallets: stellarAddresses.length,
            eventsDetected: confirmedCount,
            lastPollAt: okIso,
            lastSuccessAt: okIso,
            lastError: null,
            latencyMs: Date.now() - startedAt
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`⚠️ [Chain Processor] Error polling Stellar Horizon: ${msg}`);
          healthEntries.push({
            chainId: stellarCfg.id || 'stellar',
            chainType: 'STELLAR',
            name: stellarCfg.name || 'Stellar',
            enabled: true,
            status: 'DEGRADED',
            watchedWallets: stellarAddresses.length,
            eventsDetected: 0,
            lastPollAt: new Date().toISOString(),
            lastSuccessAt: this.lastSuccessByChain.get('stellar') ?? null,
            lastError: msg,
            latencyMs: Date.now() - startedAt
          });
        }
      }
    }

    await this.persistPollerHeartbeatAndHealth(healthEntries);
  }

  /**
   * Automated Deposit Sweep Engine — SOLE sweep owner per ADR-0001.
   *
   * Atomically claims eligible unswept/requeued deposits in Postgres using
   * `FOR UPDATE SKIP LOCKED`, resolves chain runtime config & gas payment mode,
   * verifies and clamps against live on-chain balance, sweeps via
   * `selfCustody.sendCryptoWithGasRetry` with `@kudi/database` gas-drip guards,
   * and updates `Deposit` + deduplicated `OperatorAlert` on failure.
   */
  public async processSweepRetries(): Promise<{
    claimed: number;
    confirmed: number;
    failed: number;
    skipped: number;
  }> {
    const claimedDeposits = await prisma.$queryRaw<ClaimedSweepDepositRow[]>`
      UPDATE "Deposit"
      SET "cashOutStatus" = 'PENDING',
          "updatedAt" = NOW()
      WHERE id IN (
        SELECT id
        FROM "Deposit"
        WHERE "creditStatus" = 'CREDITED'
          AND "privyWalletId" IS NOT NULL
          AND ("cashOutStatus" IS NULL OR "cashOutStatus" IN ('PENDING', 'FAILED'))
          AND "updatedAt" <= NOW() - INTERVAL '30 seconds'
        ORDER BY "createdAt" ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "privyWalletId", "cashOutStatus", "createdAt", "updatedAt"
    `;

    if (claimedDeposits.length === 0) {
      return { claimed: 0, confirmed: 0, failed: 0, skipped: 0 };
    }

    console.log(`[Sweep Engine] 🔄 Claimed ${claimedDeposits.length} deposit(s) for automated treasury sweep.`);

    const registry = await this.getChainRegistry();
    const gasPaymentMode = await this.getEffectiveSweepGasMode();

    let confirmed = 0;
    let failed = 0;
    let skipped = 0;

    for (const deposit of claimedDeposits) {
      const runtime = this.resolveSweepChainRuntime(deposit, registry);
      const depositAmount = Number(deposit.amountUSDC);

      try {
        if (!runtime.treasuryAddress) {
          throw new Error(
            `Treasury address is not configured for chain ${runtime.chainSlug} (${runtime.chainFamily}).`
          );
        }

        // Check live on-chain balance before broadcasting sweep
        const balanceStr = await this.selfCustody.getWalletBalance(
          deposit.walletAddress,
          runtime.chainSlug,
          runtime.tokenContractAddress,
          runtime.tokenDecimals,
          runtime.rpcUrl
        );
        const onChainBalance = Number(balanceStr);

        const clamp = computeClampedSweepAmount({
          depositAmountUSDC: depositAmount,
          onChainBalance,
          walletAddress: deposit.walletAddress,
          treasuryAddress: runtime.treasuryAddress
        });

        if (clamp.action === 'ALREADY_AT_TREASURY') {
          await prisma.$executeRaw`
            UPDATE "Deposit"
            SET "cashOutType" = 'CRYPTO',
                "cashOutStatus" = 'CONFIRMED',
                "cashOutTxHash" = COALESCE("cashOutTxHash", 'ALREADY_AT_TREASURY'),
                "updatedAt" = NOW()
            WHERE id = ${deposit.id}
          `;
          skipped += 1;
          confirmed += 1;
          console.log(
            `[Sweep Engine] ✅ Deposit ${deposit.signature.slice(0, 14)}... is already at treasury (${redactAddress(runtime.treasuryAddress)}) — marked CONFIRMED.`
          );
          continue;
        }

        if (clamp.action === 'DUST_OR_EMPTY') {
          await prisma.$executeRaw`
            UPDATE "Deposit"
            SET "cashOutType" = 'CRYPTO',
                "cashOutStatus" = 'CONFIRMED',
                "cashOutTxHash" = COALESCE("cashOutTxHash", 'DUST_OR_ALREADY_SWEPT'),
                "updatedAt" = NOW()
            WHERE id = ${deposit.id}
          `;
          skipped += 1;
          confirmed += 1;
          console.log(
            `[Sweep Engine] 🧹 Deposit ${deposit.signature.slice(0, 14)}... on-chain balance is ${onChainBalance} ${deposit.tokenSymbol} (dust/already swept) — marked CONFIRMED.`
          );
          continue;
        }

        if (clamp.shortfallUSDC > 0) {
          console.warn(
            `[Sweep Engine] ⚠️ Clamping sweep for ${deposit.signature.slice(0, 14)}... on ${runtime.chainSlug}: ` +
            `detected=${depositAmount}, onChain=${onChainBalance}, sweeping=${clamp.sweepAmount} ${deposit.tokenSymbol}`
          );
        }

        const evmOverride: EvmChainOverride =
          runtime.chainFamily === 'EVM'
            ? {
                chainId: runtime.evmChainId,
                rpcUrl: runtime.rpcUrl,
                tokenAddress: runtime.tokenContractAddress,
                tokenDecimals: runtime.tokenDecimals
              }
            : undefined;

        console.log(
          `[Sweep Engine] 📤 Sweeping ${clamp.sweepAmount} ${deposit.tokenSymbol} on ${runtime.chainSlug} ` +
          `from ${redactAddress(deposit.walletAddress)} → ${redactAddress(runtime.treasuryAddress)} ` +
          `(gasMode=${gasPaymentMode})`
        );

        const result = await this.selfCustody.sendCryptoWithGasRetry(
          {
            treasuryWalletId: deposit.privyWalletId,
            fromAddress: deposit.walletAddress,
            depositWalletId: deposit.walletAddress,
            toAddress: runtime.treasuryAddress,
            amountUSDC: clamp.sweepAmount,
            chain: runtime.chainSlug,
            usdcMintAddress: runtime.chainFamily === 'SOLANA' ? runtime.tokenContractAddress : undefined,
            usdcContractAddress: runtime.chainFamily !== 'SOLANA' ? runtime.tokenContractAddress : undefined,
            tokenDecimals: runtime.tokenDecimals,
            evmOverride,
            gasPaymentMode,
            idempotencyKey: `sweep_${deposit.signature}`,
            feeUSDC: 0,
            feePayerAddress: runtime.treasuryAddress
          },
          deposit.walletAddress,
          {
            depositAmountUSDC: depositAmount,
            checkDripEligibility: (ctx) => checkDripEligibility(prisma, ctx),
            recordDrip: (rec) => recordDrip(prisma, rec)
          }
        );

        if (result.drip) {
          console.log(
            `[Sweep Engine] 💧 Gas drip executed for ${redactAddress(deposit.walletAddress)}: ` +
            `${result.drip.amountNative} native on ${result.drip.chain} (tx ${result.drip.txHash.slice(0, 16)}...)`
          );
        }

        await prisma.$executeRaw`
          UPDATE "Deposit"
          SET "cashOutType" = 'CRYPTO',
              "cashOutStatus" = 'CONFIRMED',
              "cashOutTxHash" = ${result.txHash},
              "updatedAt" = NOW()
          WHERE id = ${deposit.id}
        `;

        confirmed += 1;
        console.log(
          `[Sweep Engine] ✅ Sweep CONFIRMED for deposit ${deposit.signature.slice(0, 14)}... ` +
          `(${clamp.sweepAmount} ${deposit.tokenSymbol} on ${runtime.chainSlug}, tx: ${result.txHash.slice(0, 16)}...)`
        );
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        failed += 1;
        console.error(
          `[Sweep Engine] ❌ Sweep FAILED for deposit ${deposit.signature.slice(0, 14)}... ` +
          `(chain=${runtime.chainSlug}, wallet=${redactAddress(deposit.walletAddress)}, amount=${depositAmount}): ${errMsg}`
        );

        try {
          await prisma.$executeRaw`
            UPDATE "Deposit"
            SET "cashOutStatus" = 'FAILED',
                "updatedAt" = NOW()
            WHERE id = ${deposit.id}
          `;
        } catch (dbErr: unknown) {
          console.error(
            `[Sweep Engine] Failed to mark deposit ${deposit.id} as FAILED:`,
            dbErr instanceof Error ? dbErr.message : String(dbErr)
          );
        }

        await upsertOperatorAlert({
          type: 'SWEEP_FAILED',
          severity: 'HIGH',
          title: `Deposit sweep failed on ${runtime.chainSlug}`,
          body: `Failed to sweep ${depositAmount.toFixed(2)} ${deposit.tokenSymbol} from ${redactAddress(deposit.walletAddress)} to treasury on ${runtime.chainSlug}: ${errMsg}`,
          reference: deposit.signature,
          metadata: {
            depositId: deposit.id,
            userId: deposit.userId,
            signature: deposit.signature,
            chain: runtime.chainSlug,
            tokenSymbol: deposit.tokenSymbol,
            amountUSDC: depositAmount,
            walletAddress: deposit.walletAddress,
            error: errMsg
          }
        });
      }
    }

    return { claimed: claimedDeposits.length, confirmed, failed, skipped };
  }

  private async processDepositEvent(params: {
    address: string;
    amountUSDC: number;
    signature: string;
    rawTxHash?: string;
    chain: string;
    tokenSymbol: string;
    blockNumber?: number;
    confirmed?: boolean;
    registry?: RuntimeChainConfig[] | null;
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

    const rawTxHash = params.rawTxHash || (params.signature.includes(':') ? params.signature.split(':')[0] : params.signature);

    // Enforce per-chain minimum deposit threshold (default 0.10 USDC per SRS FR-2.4)
    const registry = params.registry !== undefined ? params.registry : await this.getChainRegistry();
    const chainConfig = this.findRegistryEntry(params.chain, registry);
    const minDepositUSDC = resolveMinDepositThreshold(chainConfig);
    if (parsedAmount < minDepositUSDC) {
      console.warn(
        `[Chain Processor] 🧹 Skipping dust deposit below minDeposit threshold: ` +
        `amount=${parsedAmount} ${params.tokenSymbol} < minDeposit=${minDepositUSDC} ` +
        `(chain=${params.chain}, wallet=${redactAddress(params.address)}, tx=${rawTxHash.slice(0, 12)}...)`
      );
      return;
    }

    params = { ...params, amountUSDC: parsedAmount };

    try {
      // Case-insensitive lookup for EVM 0x addresses (EIP-55 safe), exact match for base58/StrKey
      const walletRows: DepositWalletRow[] = params.address.startsWith('0x')
        ? await prisma.$queryRaw`
            SELECT id, "userId", address, chain, "privyWalletId", "custodyType", metadata
            FROM "Wallet"
            WHERE LOWER(address) = LOWER(${params.address})
            LIMIT 1
          `
        : await prisma.$queryRaw`
            SELECT id, "userId", address, chain, "privyWalletId", "custodyType", metadata
            FROM "Wallet"
            WHERE address = ${params.address}
            LIMIT 1
          `;
      const wallet = walletRows[0];

      if (!wallet) {
        console.warn(`[Chain Processor] ⚠️ No registered user found for deposit address ${redactAddress(params.address)}`);
        return;
      }

      const privyWalletId = extractPrivyWalletId(wallet);
      let credited = false;
      let newBal = 0;

      await prisma.$transaction(async (tx) => {
        // Backwards-compatibility guard: if a legacy row already credited this same wallet
        // under the unscoped rawTxHash before composite keys were introduced, do not double-credit.
        if (rawTxHash !== params.signature) {
          const legacyRows = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM "Deposit"
            WHERE signature = ${rawTxHash}
              AND LOWER("walletAddress") = LOWER(${params.address})
            LIMIT 1
          `;
          if (legacyRows.length > 0) {
            await tx.$executeRaw`
              INSERT INTO "ProcessedSignature" (signature, "createdAt")
              VALUES (${params.signature}, NOW())
              ON CONFLICT (signature) DO NOTHING
            `;
            return;
          }
        }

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
              walletAddress: wallet.address,
              signature: params.signature,
              txHash: rawTxHash,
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

        await tx.$executeRaw`
          INSERT INTO "Deposit" (id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "blockNumber", "creditStatus", "privyWalletId", "creditedAt", "createdAt", "updatedAt")
          VALUES (
            gen_random_uuid(),
            ${wallet.userId},
            ${wallet.address},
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
              txHash: rawTxHash,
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

      console.log(
        `[Chain Processor] 🐘 Successfully credited +${params.amountUSDC.toFixed(2)} ${params.tokenSymbol} ` +
        `to user ${wallet.userId} in Neon DB (New Balance: $${newBal.toFixed(2)} USDC)`
      );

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
              txHash: rawTxHash,
              reference: params.signature,
              route: '/(tabs)/history',
              type: 'DEPOSIT_RECEIVED'
            },
            wallet.userId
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
