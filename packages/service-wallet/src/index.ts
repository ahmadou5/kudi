/**
 * service-wallet - Wallet service orchestration
 *
 * Wallet generation and management, chain configuration,
 * and custody provider selection following pila's pattern.
 */

import { PrivyClient, type PrivyChainType } from '@kudi/provider-privy';
import { AlchemyProvider } from '@kudi/provider-alchemy';
import { SolanaProvider } from '@kudi/provider-solana';
import { StellarProvider } from '@kudi/provider-stellar';
import {
  validateChainAddress,
  normalizeDecimalAmount
} from '@kudi/provider-crypto';
import { CustodyTrack } from '@kudi/types';

export class NotSupportedError extends Error {
  public readonly code = 'NOT_SUPPORTED';

  constructor(message: string) {
    super(message);
    this.name = 'NotSupportedError';
  }
}

export interface WalletConfig {
  userId: string;
  chain: 'solana' | 'monad' | 'stellar' | string;
  custodyTrack: CustodyTrack;
}

export interface WalletGenerationResult {
  walletId: string;
  address: string;
  chain: string;
  track: CustodyTrack;
  createdAt: string;
}

export interface ChainConfig {
  id: string;
  name: string;
  type: 'solana' | 'evm' | 'stellar';
  rpcUrl?: string;
  rpcUrlFallback?: string;
  usdcMintAddress?: string;
  tokenAddress?: string;
  network?: 'testnet' | 'public';
  tokenSymbol?: string;
  tokenDecimals?: number;
  confirmationThreshold?: number;
  enabled: boolean;
}

const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';
const SOLANA_DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const MONAD_TESTNET_RPC = 'https://testnet-rpc.monad.xyz';
const MONAD_TESTNET_AUSD = '0x534b2f3A21130d7a60830c2Df862319e593943A3';

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function resolveStellarNetwork(): 'testnet' | 'public' {
  if (process.env.STELLAR_NETWORK === 'public') return 'public';
  if (process.env.STELLAR_NETWORK === 'testnet') return 'testnet';
  return isProduction() ? 'public' : 'testnet';
}

function resolvePrivyChainType(chain: string): PrivyChainType {
  const normalized = (chain || '').trim().toLowerCase();
  if (normalized === 'solana' || normalized.startsWith('solana-')) {
    return 'solana';
  }
  if (normalized === 'stellar' || normalized.startsWith('stellar-')) {
    return 'stellar';
  }
  return 'ethereum';
}

export class WalletService {
  private privyClient: PrivyClient;
  private alchemyProvider: AlchemyProvider;
  private solanaProvider: SolanaProvider;
  private stellarProvider: StellarProvider;

  constructor() {
    const prod = isProduction();
    this.privyClient = new PrivyClient({
      appID: process.env.PRIVY_APP_ID || '',
      appSecret: process.env.PRIVY_APP_SECRET || ''
    });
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
      network: resolveStellarNetwork(),
      horizonUrl: process.env.STELLAR_HORIZON_URL,
      horizonUrlFallback: process.env.STELLAR_HORIZON_URL_FALLBACK
    });
  }

  /**
   * Generate a new wallet for a user on the specified chain.
   * Selects the appropriate custody provider based on track.
   */
  public async generateWallet(config: WalletConfig): Promise<WalletGenerationResult> {
    const { userId, chain, custodyTrack } = config;

    let walletId: string;
    let address: string;

    switch (custodyTrack) {
      case CustodyTrack.TRACK_A_SELF_CUSTODY: {
        const privyChainType = resolvePrivyChainType(chain);
        const wallet = await this.privyClient.createEmbeddedWallet(privyChainType, userId);
        if (!wallet.walletId || !wallet.address) {
          throw new Error(
            `[WalletService] Privy did not return a valid walletId/address for chain ${chain}.`
          );
        }
        walletId = wallet.walletId;
        address = wallet.address;
        break;
      }
      case CustodyTrack.TRACK_B_PARTNER:
        throw new NotSupportedError(
          'Partner custody (TRACK_B_PARTNER) wallet generation is not supported until VASP partner custody keys are configured.'
        );
      default:
        throw new Error(`Unsupported custody track: ${custodyTrack}`);
    }

    return {
      walletId,
      address,
      chain,
      track: custodyTrack,
      createdAt: new Date().toISOString()
    };
  }

  /**
   * Get chain configuration for the specified chain.
   * Refuses silent devnet/testnet fallbacks when NODE_ENV === 'production'.
   */
  public getChainConfig(chain: 'solana' | 'monad' | 'stellar'): ChainConfig {
    const prod = isProduction();

    switch (chain) {
      case 'solana': {
        const rpcUrl = process.env.SOLANA_RPC_URL || (prod ? '' : SOLANA_DEVNET_RPC);
        const usdcMintAddress =
          process.env.USDC_MINT_ADDRESS || (prod ? '' : SOLANA_DEVNET_USDC_MINT);
        if (prod && (!rpcUrl || !usdcMintAddress)) {
          throw new Error(
            '[WalletService] SOLANA_RPC_URL and USDC_MINT_ADDRESS must be explicitly configured in production.'
          );
        }
        return {
          id: prod ? 'solana' : 'solana-devnet',
          name: prod ? 'Solana Mainnet' : 'Solana Devnet',
          type: 'solana',
          rpcUrl,
          rpcUrlFallback: process.env.SOLANA_RPC_URL_FALLBACK,
          usdcMintAddress,
          tokenSymbol: 'USDC',
          tokenDecimals: 6,
          confirmationThreshold: 1,
          enabled: true
        };
      }
      case 'monad': {
        const rpcUrl = process.env.MONAD_RPC_URL || (prod ? '' : MONAD_TESTNET_RPC);
        const tokenAddress = process.env.AUSD_TOKEN_ADDRESS || (prod ? '' : MONAD_TESTNET_AUSD);
        if (prod && (!rpcUrl || !tokenAddress)) {
          throw new Error(
            '[WalletService] MONAD_RPC_URL and AUSD_TOKEN_ADDRESS must be explicitly configured in production.'
          );
        }
        return {
          id: prod ? 'monad' : 'monad-testnet',
          name: prod ? 'Monad Mainnet' : 'Monad Testnet',
          type: 'evm',
          rpcUrl,
          rpcUrlFallback: process.env.MONAD_RPC_URL_FALLBACK,
          tokenAddress,
          tokenSymbol: 'AUSD',
          tokenDecimals: 6,
          confirmationThreshold: 1,
          enabled: true
        };
      }
      case 'stellar': {
        const network = resolveStellarNetwork();
        return {
          id: network === 'public' ? 'stellar' : 'stellar-testnet',
          name: network === 'public' ? 'Stellar Public' : 'Stellar Testnet',
          type: 'stellar',
          rpcUrl:
            process.env.STELLAR_HORIZON_URL ||
            (network === 'public'
              ? 'https://horizon.stellar.org'
              : 'https://horizon-testnet.stellar.org'),
          rpcUrlFallback: process.env.STELLAR_HORIZON_URL_FALLBACK,
          network,
          tokenSymbol: 'USDC',
          tokenDecimals: 7,
          confirmationThreshold: 1,
          enabled: true
        };
      }
      default:
        throw new Error(`Unsupported chain: ${chain}`);
    }
  }

  /**
   * Select the appropriate custody provider based on track and chain.
   */
  public selectProvider(
    track: CustodyTrack,
    chain: 'solana' | 'monad' | 'stellar'
  ): PrivyClient | AlchemyProvider | SolanaProvider | StellarProvider {
    switch (track) {
      case CustodyTrack.TRACK_A_SELF_CUSTODY:
        if (chain === 'solana') return this.solanaProvider;
        if (chain === 'stellar') return this.stellarProvider;
        if (chain === 'monad') return this.alchemyProvider;
        return this.privyClient;
      case CustodyTrack.TRACK_B_PARTNER:
        throw new NotSupportedError(
          'Partner custody (TRACK_B_PARTNER) provider selection is not supported until VASP partner custody keys are configured.'
        );
      default:
        throw new Error(`Unsupported custody track: ${track}`);
    }
  }

  /**
   * Normalize an amount string for the specified chain's decimals.
   */
  public normalizeAmount(amount: string | number, decimals: number): string {
    return normalizeDecimalAmount(amount, decimals);
  }

  /**
   * Validate a crypto address for any chain slug using @kudi/chains-core's
   * authoritative validator (Solana, Stellar, and all EVM slugs).
   */
  public validateAddress(address: string, chain: string): boolean {
    return validateChainAddress(address, chain);
  }
}
