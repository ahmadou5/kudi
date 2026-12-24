import { SelfCustodyProvider, StellarProvider, resolveGasPaymentMode, resolveSweepAmount, type GasPaymentMode } from '@kudi/chains';
import { LedgerService } from './ledgerService';
import { ChainRegistryService } from './chainRegistryService';
import { prisma, checkDripEligibility, recordDrip } from '@kudi/database';
import { fetchJsonWithRpcFallback, looksLikePlaceholderAddress, redactAddress, apiConfig } from '@kudi/config';

interface SweepResult {
  success: boolean;
  txHash?: string;
  amountUSDC: number;
  actualSweptUSDC?: number;
  fromAddress: string;
  toAddress: string;
  error?: string;
}

export class SweepService {
  private privyAppId: string;
  private privyAppSecret: string;
  private solanaRpcUrl: string;
  private usdcMintAddress: string;
  private selfCustodyProvider: SelfCustodyProvider;
  private evmTokenContract: string;

  public readonly solanaTreasuryAddress: string;
  public readonly evmTreasuryAddress: string;
  public readonly stellarTreasuryAddress: string;
  public readonly treasuryAddress: string;

  private async getGasPaymentMode(): Promise<GasPaymentMode> {
    try {
      const config = await prisma.appConfig.findUnique({
        where: { key: 'sweep_config' }
      });
      if (config?.value) {
        try {
          return resolveGasPaymentMode(JSON.parse(config.value).gasPaymentMode);
        } catch {
          // ignore parse error
        }
      }
    } catch (err: any) {
      console.warn('[SweepService] Failed to fetch sweep config for gas payment mode:', err instanceof Error ? err.message : String(err));
    }
    return resolveGasPaymentMode(undefined);
  }

  constructor(
    private ledgerService: LedgerService,
    private chainRegistryService?: ChainRegistryService
  ) {
    this.privyAppId = (apiConfig.PRIVY_APP_ID || '').trim();
    this.privyAppSecret = (apiConfig.PRIVY_APP_SECRET || '').trim();
    this.solanaRpcUrl = apiConfig.SOLANA_RPC_URL;
    this.usdcMintAddress = apiConfig.USDC_MINT_ADDRESS;
    this.evmTokenContract = apiConfig.AUSD_TOKEN_ADDRESS;

    const rawSolTreasury = (apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '').trim();
    const rawEvmTreasury = (apiConfig.KUDI_TREASURY_EVM_ADDRESS || '').trim();
    const rawStellarTreasury = (apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '').trim();

    this.solanaTreasuryAddress = looksLikePlaceholderAddress(rawSolTreasury) ? '' : rawSolTreasury;
    this.evmTreasuryAddress = looksLikePlaceholderAddress(rawEvmTreasury) ? '' : rawEvmTreasury;
    this.stellarTreasuryAddress = looksLikePlaceholderAddress(rawStellarTreasury) ? '' : rawStellarTreasury;
    this.treasuryAddress = this.solanaTreasuryAddress;

    this.selfCustodyProvider = new SelfCustodyProvider();
    console.log(
      `[SweepService] Solana Treasury: ${redactAddress(this.solanaTreasuryAddress)} | ` +
      `EVM Treasury: ${redactAddress(this.evmTreasuryAddress)} | ` +
      `Stellar Treasury: ${redactAddress(this.stellarTreasuryAddress)}`
    );
  }

  private async resolveTreasuryAddress(chain: string): Promise<string> {
    if (this.chainRegistryService) {
      try {
        const cfg = await this.chainRegistryService.getChainById(chain);
        if (cfg?.treasuryAddress && !looksLikePlaceholderAddress(cfg.treasuryAddress)) {
          return cfg.treasuryAddress.trim();
        }
      } catch {
        // Fall through to env-derived addresses
      }
    }
    const lower = chain.toLowerCase();
    if (lower === 'solana') return this.solanaTreasuryAddress;
    if (lower === 'stellar') return this.stellarTreasuryAddress;
    return this.evmTreasuryAddress;
  }

  public async sweepToTreasury(
    walletAddress: string,
    privyWalletId: string | undefined,
    amountUSDC: number,
    chain: 'solana' | 'monad' | 'stellar' = 'solana',
    idempotencyKey?: string
  ): Promise<SweepResult> {
    const targetTreasury = await this.resolveTreasuryAddress(chain);

    if (!targetTreasury || looksLikePlaceholderAddress(targetTreasury)) {
      return {
        success: false,
        amountUSDC,
        fromAddress: walletAddress,
        toAddress: '',
        error: `TREASURY_NOT_CONFIGURED: Treasury address for ${chain} is not configured`,
      };
    }

    if (!privyWalletId) {
      console.log(`[SweepService] Self-custody wallet (${chain.toUpperCase()}) ${redactAddress(walletAddress)} — Float Model active.`);
      return {
        success: false,
        amountUSDC,
        fromAddress: walletAddress,
        toAddress: targetTreasury,
        error: 'SELF_CUSTODY_FLOAT_MODEL: Keys user-held. Float model credits ledger; on-chain funds stay in user deposit address.'
      };
    }

    if (walletAddress === targetTreasury) {
      return { success: true, amountUSDC, fromAddress: walletAddress, toAddress: targetTreasury };
    }

    // Stellar Fee-Bump Sweep Path
    if (chain === 'stellar') {
      try {
        const stellarNetwork = apiConfig.STELLAR_NETWORK;
        const usdcIssuer = apiConfig.STELLAR_USDC_ISSUER;
        const stellar = new StellarProvider({
          gasWalletId: apiConfig.PRIVY_STELLAR_GAS_WALLET_ID || '',
          gasWalletPubkey: apiConfig.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
          network: stellarNetwork,
          horizonUrl: apiConfig.STELLAR_HORIZON_URL,
          horizonUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
          privyAppId: this.privyAppId,
          privyAppSecret: this.privyAppSecret,
          usdcIssuer
        });

        const acct = await stellar.getAccount(walletAddress);
        const usdcBalRow = acct.balances.find(
          (b) => b.asset_code?.toUpperCase() === 'USDC' && b.asset_issuer === usdcIssuer
        );
        const onChainBalance = usdcBalRow ? Number(usdcBalRow.balance) : 0;
        if (!Number.isFinite(onChainBalance) || onChainBalance <= 0) {
          const errMsg = `INSUFFICIENT_FUNDS: Stellar on-chain balance ${onChainBalance} USDC < detected ${amountUSDC} USDC`;
          return { success: false, amountUSDC, fromAddress: walletAddress, toAddress: targetTreasury, error: errMsg };
        }

        const { sweepAmount } = resolveSweepAmount({
          detectedUSDC: amountUSDC,
          availableUSDC: onChainBalance,
          chain: 'stellar'
        });
        if (sweepAmount <= 0) {
          return {
            success: false,
            amountUSDC,
            fromAddress: walletAddress,
            toAddress: targetTreasury,
            error: `INSUFFICIENT_FUNDS: Stellar balance ${onChainBalance} USDC covers only reserve`
          };
        }

        const res = await stellar.executeSponsoredPayment({
          userWalletId: privyWalletId,
          userPubkey: walletAddress,
          toAddress: targetTreasury,
          amount: sweepAmount.toFixed(7),
          assetCode: 'USDC',
          assetIssuer: usdcIssuer
        });

        console.log(`[SweepService] STELLAR sweep SUCCESSFUL: ${sweepAmount} USDC from ${redactAddress(walletAddress)} -> treasury | TxHash: ${res.feeBumpTxHash}`);
        return {
          success: true,
          txHash: res.feeBumpTxHash,
          amountUSDC,
          actualSweptUSDC: sweepAmount,
          fromAddress: walletAddress,
          toAddress: targetTreasury
        };
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        console.error(`[SweepService] STELLAR sweep FAILED for ${redactAddress(walletAddress)}: ${errMsg}`);
        return {
          success: false,
          amountUSDC,
          fromAddress: walletAddress,
          toAddress: targetTreasury,
          error: errMsg
        };
      }
    }

    try {
      const gasPaymentMode = await this.getGasPaymentMode();
      const tokenAddress = chain === 'monad' ? this.evmTokenContract : this.usdcMintAddress;
      const onChainBalance = Number(
        await this.selfCustodyProvider.getWalletBalance(walletAddress, chain, tokenAddress, 6)
      );
      if (!Number.isFinite(onChainBalance) || onChainBalance <= 0) {
        const errMsg = `INSUFFICIENT_FUNDS: on-chain balance ${onChainBalance} USDC < detected ${amountUSDC} USDC for ${redactAddress(walletAddress)}`;
        return { success: false, amountUSDC, fromAddress: walletAddress, toAddress: targetTreasury, error: errMsg };
      }
      const { sweepAmount } = resolveSweepAmount({
        detectedUSDC: amountUSDC,
        availableUSDC: onChainBalance,
        chain
      });
      if (sweepAmount <= 0) {
        return {
          success: false,
          amountUSDC,
          fromAddress: walletAddress,
          toAddress: targetTreasury,
          error: `INSUFFICIENT_FUNDS: available ${onChainBalance} USDC covers only reserve`,
        };
      }

      const result = await this.selfCustodyProvider.sendCryptoWithGasRetry(
        {
          treasuryWalletId: privyWalletId,
          depositWalletId: walletAddress,
          fromAddress: walletAddress,
          toAddress: targetTreasury,
          amountUSDC: sweepAmount,
          chain,
          gasPaymentMode,
          idempotencyKey,
          feePayerAddress: targetTreasury,
          feeUSDC: apiConfig.USDC_FEE
        },
        walletAddress,
        {
          depositAmountUSDC: amountUSDC,
          checkDripEligibility: (ctx) => checkDripEligibility(prisma, ctx),
          recordDrip: (rec) => recordDrip(prisma, rec)
        }
      );

      return {
        success: true,
        txHash: result.txHash,
        amountUSDC,
        actualSweptUSDC: sweepAmount,
        fromAddress: walletAddress,
        toAddress: targetTreasury
      };
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      console.error(`[SweepService] ${chain.toUpperCase()} sweep FAILED for ${redactAddress(walletAddress)}: ${errMsg}`);
      return {
        success: false,
        amountUSDC,
        fromAddress: walletAddress,
        toAddress: targetTreasury,
        error: errMsg
      };
    }
  }

  public async getTreasuryBalance(): Promise<number> {
    const treasury = await this.resolveTreasuryAddress('solana');
    if (!treasury || looksLikePlaceholderAddress(treasury)) return 0;
    try {
      const data = await fetchJsonWithRpcFallback(
        [this.solanaRpcUrl, apiConfig.SOLANA_RPC_URL_FALLBACK],
        {
          jsonrpc: '2.0',
          method: 'getTokenAccountsByOwner',
          params: [treasury, { mint: this.usdcMintAddress }, { encoding: 'jsonParsed' }],
          id: 1
        },
        'SweepService treasury balance'
      ) as any;
      const accounts: any[] = data.result?.value || [];
      if (accounts.length > 0) {
        const tokenAmt = accounts[0].account?.data?.parsed?.info?.tokenAmount;
        return Number(tokenAmt?.uiAmount || 0);
      }
    } catch (err) {
      console.warn('[SweepService] Treasury balance check failed:', err instanceof Error ? err.message : String(err));
    }
    return 0;
  }
}
