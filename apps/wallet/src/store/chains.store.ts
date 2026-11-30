import { create } from 'zustand';
import { API_BASE_URL } from '../lib/sdk';

export interface PublicChainConfig {
  id: string;
  name: string;
  shortName: string;
  type: 'SOLANA' | 'EVM';
  evmChainId?: number;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  confirmationThreshold: number;
  explorerTxUrlTemplate: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  minDeposit?: string;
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
];

export interface ChainsState {
  chains: PublicChainConfig[];
  isHydrated: boolean;
  isLoading: boolean;
  hydrate: () => Promise<void>;
  setChains: (chains: PublicChainConfig[]) => void;
}

export const useChainsStore = create<ChainsState>()((set) => ({
  chains: DEFAULT_CHAINS,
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
      if (Array.isArray(incoming) && incoming.length > 0) {
        set({ chains: incoming, isHydrated: true, isLoading: false });
      } else {
        set({ isHydrated: true, isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },

  setChains: (chains: PublicChainConfig[]) => {
    if (Array.isArray(chains) && chains.length > 0) {
      set({ chains, isHydrated: true });
    }
  },
}));

// ─── Selectors & Helpers ──────────────────────────────────────────────────────

const CHAIN_ALIASES: Record<string, string> = {
  'monad-testnet': 'monad',
  'monad-mainnet': 'monad',
  'solana-devnet': 'solana',
  'solana-mainnet': 'solana',
  sol: 'solana',
};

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
