import { create } from 'zustand';
import { API_BASE_URL } from '../lib/sdk';

export interface ChainTokenConfig {
  symbol: string;
  name: string;
  contractAddress: string;
  decimals: number;
  logoUrl?: string;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  isDefault?: boolean;
}

export interface PublicChainConfig {
  id: string;
  name: string;
  shortName: string;
  type: 'SOLANA' | 'EVM' | 'STELLAR';
  evmChainId?: number;
  stellarNetwork?: 'testnet' | 'public';
  gasSponsored?: boolean;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  tokens?: ChainTokenConfig[];
  confirmationThreshold: number;
  explorerTxUrlTemplate: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  minDeposit?: string | number;
  speed?: string;
  isDefault?: boolean;
}

export const DEFAULT_CHAINS: PublicChainConfig[] = [
  {
    id: 'solana',
    name: 'Solana Devnet',
    shortName: 'Solana',
    type: 'SOLANA',
    enabled: true,
    depositsEnabled: true,
    withdrawalsEnabled: true,
    tokenContractAddress: '',
    tokenSymbol: 'USDC',
    tokenDecimals: 6,
    confirmationThreshold: 1,
    explorerTxUrlTemplate: 'https://explorer.solana.com/tx/{txHash}?cluster=devnet',
    explorerName: 'Solana Explorer',
    color: '#9945FF',
    minDeposit: '0.10',
    speed: '~1 sec',
    isDefault: true,
  },
  {
    id: 'monad',
    name: 'Monad Testnet',
    shortName: 'Monad',
    type: 'EVM',
    evmChainId: 10143,
    enabled: true,
    depositsEnabled: true,
    withdrawalsEnabled: true,
    tokenContractAddress: '',
    tokenSymbol: 'AUSD',
    tokenDecimals: 6,
    confirmationThreshold: 1,
    explorerTxUrlTemplate: 'https://testnet.monadexplorer.com/tx/{txHash}',
    explorerName: 'Monad Explorer',
    color: '#836EF9',
    minDeposit: '0.10',
    speed: '~400 ms',
    isDefault: false,
  },
  {
    id: 'stellar',
    name: 'Stellar Testnet',
    shortName: 'Stellar',
    type: 'STELLAR',
    stellarNetwork: 'testnet',
    gasSponsored: true,
    enabled: true,
    depositsEnabled: true,
    withdrawalsEnabled: true,
    tokenContractAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    tokenSymbol: 'USDC',
    tokenDecimals: 7,
    confirmationThreshold: 1,
    explorerTxUrlTemplate: 'https://stellar.expert/explorer/testnet/tx/{txHash}',
    explorerName: 'Stellar.expert',
    color: '#14B6E7',
    minDeposit: '0.10',
    speed: '~5 sec',
    isDefault: true,
  },
];

export interface FeeConfig {
  fiatWithdrawal: {
    flatNGN: number;
    percent: number;
    minNGN: number;
    maxNGN: number | null;
  };
  cryptoWithdrawal: {
    flatUSDC: number;
    percent: number;
    minUSDC: number;
    maxUSDC: number | null;
    chainOverrides?: Record<string, { flatUSDC?: number; percent?: number }>;
  };
  updatedAt?: string;
}

export const DEFAULT_FEE_CONFIG: FeeConfig = {
  fiatWithdrawal: { flatNGN: 20, percent: 0, minNGN: 0, maxNGN: null },
  cryptoWithdrawal: { flatUSDC: 0.01, percent: 0, minUSDC: 0, maxUSDC: null, chainOverrides: {} },
};

export interface ChainsState {
  chains: PublicChainConfig[];
  fees: FeeConfig;
  isHydrated: boolean;
  isLoading: boolean;
  hydrate: () => Promise<void>;
  setChains: (chains: PublicChainConfig[]) => void;
  setFees: (fees: FeeConfig) => void;
}

export const useChainsStore = create<ChainsState>()((set) => ({
  chains: DEFAULT_CHAINS,
  fees: DEFAULT_FEE_CONFIG,
  isHydrated: false,
  isLoading: false,

  hydrate: async () => {
    set({ isLoading: true });
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/health/config`);
      if (!res.ok) {
        set({ isLoading: false });
        return;
      }
      const json = await res.json();
      const incoming = json?.data?.chains;
      const incomingFees = json?.data?.fees;
      set((state) => ({
        chains: Array.isArray(incoming) && incoming.length > 0 ? incoming : state.chains,
        fees: incomingFees && typeof incomingFees === 'object' ? incomingFees : state.fees,
        isHydrated: true,
        isLoading: false,
      }));
    } catch {
      set({ isLoading: false });
    }
  },

  setChains: (chains: PublicChainConfig[]) => {
    if (Array.isArray(chains) && chains.length > 0) {
      set({ chains, isHydrated: true });
    }
  },

  setFees: (fees: FeeConfig) => {
    if (fees && typeof fees === 'object') {
      set({ fees });
    }
  },
}));

export function calculateFiatFeeNGN(netAmountNGN: number, fees: FeeConfig = DEFAULT_FEE_CONFIG): number {
  const { flatNGN, percent, minNGN, maxNGN } = fees.fiatWithdrawal || DEFAULT_FEE_CONFIG.fiatWithdrawal;
  const amt = Number.isFinite(netAmountNGN) && netAmountNGN > 0 ? netAmountNGN : 0;
  let fee = flatNGN + amt * (percent / 100);
  if (minNGN > 0) fee = Math.max(fee, minNGN);
  if (maxNGN !== null && maxNGN !== undefined && maxNGN >= 0) fee = Math.min(fee, maxNGN);
  return Math.round(fee * 100) / 100;
}

export function calculateCryptoFeeUSDC(
  amountUSDC: number,
  chain: string,
  fees: FeeConfig = DEFAULT_FEE_CONFIG
): number {
  const { flatUSDC, percent, minUSDC, maxUSDC, chainOverrides } =
    fees.cryptoWithdrawal || DEFAULT_FEE_CONFIG.cryptoWithdrawal;
  const slug = (chain || '').trim().toLowerCase();
  const normalizedSlug = slug === 'monad-testnet' ? 'monad' : slug.startsWith('stellar') ? 'stellar' : slug;
  const override = chainOverrides?.[normalizedSlug] || chainOverrides?.[slug];
  const effectiveFlat = override?.flatUSDC ?? flatUSDC;
  const effectivePct = override?.percent ?? percent;
  const amt = Number.isFinite(amountUSDC) && amountUSDC > 0 ? amountUSDC : 0;
  let fee = effectiveFlat + amt * (effectivePct / 100);
  if (minUSDC > 0) fee = Math.max(fee, minUSDC);
  if (maxUSDC !== null && maxUSDC !== undefined && maxUSDC >= 0) fee = Math.min(fee, maxUSDC);
  return Math.round(fee * 1e4) / 1e4;
}

// ─── Selectors & Helpers ──────────────────────────────────────────────────────

const CHAIN_ALIASES: Record<string, string> = {
  'monad-testnet': 'monad',
  'monad-mainnet': 'monad',
  'solana-devnet': 'solana',
  'solana-mainnet': 'solana',
  'stellar-testnet': 'stellar',
  'stellar-public': 'stellar',
  xlm: 'stellar',
  sol: 'solana',
};

export function getEnabledDepositTokens(chain: PublicChainConfig): ChainTokenConfig[] {
  if (Array.isArray(chain.tokens) && chain.tokens.length > 0) {
    return chain.tokens.filter((t) => t.enabled && t.depositsEnabled !== false);
  }
  return [
    {
      symbol: (chain.tokenSymbol || 'USDC').toUpperCase(),
      name: chain.tokenSymbol || 'USDC',
      contractAddress: chain.tokenContractAddress || '',
      decimals: chain.tokenDecimals ?? 6,
      enabled: chain.enabled,
      depositsEnabled: chain.depositsEnabled,
      withdrawalsEnabled: chain.withdrawalsEnabled,
      isDefault: true,
    },
  ];
}

export function getEnabledWithdrawalTokens(chain: PublicChainConfig): ChainTokenConfig[] {
  if (Array.isArray(chain.tokens) && chain.tokens.length > 0) {
    return chain.tokens.filter((t) => t.enabled && t.withdrawalsEnabled !== false);
  }
  return [
    {
      symbol: (chain.tokenSymbol || 'USDC').toUpperCase(),
      name: chain.tokenSymbol || 'USDC',
      contractAddress: chain.tokenContractAddress || '',
      decimals: chain.tokenDecimals ?? 6,
      enabled: chain.enabled,
      depositsEnabled: chain.depositsEnabled,
      withdrawalsEnabled: chain.withdrawalsEnabled,
      isDefault: true,
    },
  ];
}

export function getEnabledChains(chains: PublicChainConfig[]): PublicChainConfig[] {
  return chains.filter((c) => c.enabled);
}

export function getDepositChains(chains: PublicChainConfig[]): PublicChainConfig[] {
  return chains.filter((c) => c.enabled && c.depositsEnabled);
}

export function getWithdrawalChains(chains: PublicChainConfig[]): PublicChainConfig[] {
  return chains.filter((c) => c.enabled && c.withdrawalsEnabled);
}

export function findChain(
  chains: PublicChainConfig[],
  idOrAlias?: string | null
): PublicChainConfig | undefined {
  if (!idOrAlias) return undefined;
  const raw = idOrAlias.trim().toLowerCase();
  if (!raw) return undefined;
  const normalized = CHAIN_ALIASES[raw] ?? raw;

  return chains.find((c) => {
    const id = c.id.toLowerCase();
    const shortName = c.shortName.toLowerCase();
    const name = c.name.toLowerCase();
    return id === normalized || id === raw || shortName === normalized || name === raw;
  });
}

export function resolveWalletAddressForChain(
  wallets: Array<{ chain: string; address: string }>,
  chain?: PublicChainConfig | null
): string {
  if (!chain || !Array.isArray(wallets) || wallets.length === 0) return '';

  if (chain.type === 'SOLANA') {
    const exact = wallets.find((w) => w.chain?.toLowerCase() === 'solana');
    if (exact?.address) return exact.address;
    const partial = wallets.find((w) => w.chain?.toLowerCase().includes('solana'));
    return partial?.address || '';
  }

  if (chain.type === 'STELLAR') {
    const exact = wallets.find((w) => w.chain?.toLowerCase().includes('stellar'));
    if (exact?.address) return exact.address;
    const byFormat = wallets.find((w) => /^G[A-Z2-7]{55}$/.test(w.address || ''));
    return byFormat?.address || '';
  }

  // EVM chain: prefer exact chain id match first, then alias match for monad, then universal 0x wallet fallback
  const targetId = chain.id.toLowerCase();
  const exact = wallets.find((w) => w.chain?.toLowerCase() === targetId);
  if (exact?.address) return exact.address;

  if (targetId === 'monad') {
    const monadAlias = wallets.find((w) => w.chain?.toLowerCase().includes('monad'));
    if (monadAlias?.address) return monadAlias.address;
  }

  const anyEvm = wallets.find((w) => w.address?.startsWith('0x'));
  return anyEvm?.address || '';
}
