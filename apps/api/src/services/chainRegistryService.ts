import { apiConfig } from '@kudi/config';
import type { ChainTokenConfig } from '@kudi/types';
import { prisma } from '../lib/prisma';
import type { Server as SocketIOServer } from 'socket.io';

export const CHAIN_REGISTRY_CONFIG_KEY = 'chain_registry';

export type ChainKind = 'SOLANA' | 'EVM' | 'STELLAR';
export type ChainMode = 'SINGLE' | 'MULTI';

export type { ChainTokenConfig };

export interface RuntimeChainConfig {
  id: string;
  name: string;
  shortName: string;
  type: ChainKind;
  evmChainId?: number;
  stellarNetwork?: 'testnet' | 'public';
  gasSponsored?: boolean;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  tokens: ChainTokenConfig[];
  treasuryAddress: string;
  confirmationThreshold: number;
  explorerTxUrlTemplate: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  minDeposit?: number;
  speed?: string;
  isDefault?: boolean;
}

export type PublicChainConfig = Omit<
  RuntimeChainConfig,
  'rpcUrl' | 'rpcUrlFallback' | 'treasuryAddress'
>;

export interface ToggleChainPatch {
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
  gasSponsored?: boolean;
}

export interface UpdateChainInput extends ToggleChainPatch {
  name?: string;
  shortName?: string;
  rpcUrl?: string;
  rpcUrlFallback?: string | null;
  tokenContractAddress?: string;
  treasuryAddress?: string;
  confirmationThreshold?: number;
  explorerTxUrlTemplate?: string;
  explorerName?: string;
  minDeposit?: number;
  speed?: string;
  color?: string;
  logoUrl?: string;
}

export interface ToggleChainTokenPatch {
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
}

export interface AddChainTokenInput {
  symbol: string;
  name?: string;
  contractAddress: string;
  decimals?: number;
  logoUrl?: string;
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
  skipRpcCheck?: boolean;
}

export interface AddEvmChainInput {
  id: string;
  name: string;
  shortName?: string;
  evmChainId: number;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals?: number;
  treasuryAddress?: string;
  confirmationThreshold?: number;
  explorerTxUrlTemplate?: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  minDeposit?: number;
  speed?: string;
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
  skipRpcCheck?: boolean;
}

export class ChainRegistryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'ChainRegistryError';
  }
}

const SLUG_REGEX = /^[a-z0-9-]+$/;
const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
const ZERO_EVM_ADDRESS_REGEX = /^0x0{40}$/i;
const SOLANA_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const STELLAR_ADDRESS_REGEX = /^G[A-Z2-7]{55}$/;
const RPC_PREFLIGHT_TIMEOUT_MS = 6000;
const ERC20_DECIMALS_SELECTOR = '0x313ce567';

// Standard stablecoin presets per built-in chain
const DEFAULT_SOLANA_USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const DEFAULT_MONAD_USDC_TESTNET = '0xf817257fed379853cDe0fa4F97AB987181B1E5Ea';
const DEFAULT_STELLAR_TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const DEFAULT_STELLAR_MAINNET_USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const TOKEN_DISPLAY_NAMES: Record<string, string> = {
  USDC: 'USD Coin',
  USDT: 'Tether USD',
  AUSD: 'Agora USD',
  EURC: 'Euro Coin',
  PYUSD: 'PayPal USD',
  USDS: 'Sky Dollar'
};

function defaultLogoForToken(symbol: string): string | undefined {
  const s = symbol.trim().toLowerCase();
  if (s === 'usdc' || s === 'ausd' || s === 'usdt') return `/logos/${s}.png`;
  return undefined;
}

function defaultLogoForChain(id: string): string | undefined {
  const lower = id.trim().toLowerCase();
  if (lower.includes('solana')) return '/logos/solana.png';
  if (lower.includes('monad')) return '/logos/monad.png';
  if (lower.includes('stellar')) return '/logos/stellar.svg';
  return undefined;
}

function normalizeChainId(id: string): string {
  const cleaned = id.trim().toLowerCase();
  if (cleaned === 'monad-testnet') return 'monad';
  if (cleaned === 'stellar-testnet' || cleaned === 'stellar-public') return 'stellar';
  return cleaned;
}

function syncPrimaryTokenFields(chain: RuntimeChainConfig): RuntimeChainConfig {
  const tokens = Array.isArray(chain.tokens) ? chain.tokens : [];
  const primary =
    tokens.find((t) => t.enabled && t.isDefault) ||
    tokens.find((t) => t.enabled) ||
    tokens[0];
  if (!primary) return chain;
  return {
    ...chain,
    tokenSymbol: primary.symbol,
    tokenContractAddress: primary.contractAddress,
    tokenDecimals: primary.decimals,
    tokens
  };
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === '::1' ||
    host === '::' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }

  // IPv6 ULA (fc00::/7) and link-local (fe80::/10)
  if (/^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host)) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:a.b.c.d)
  const ipv4Candidate = host.startsWith('::ffff:') ? host.slice('::ffff:'.length) : host;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipv4Candidate);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    const c = Number(ipv4Match[3]);
    const d = Number(ipv4Match[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;

    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
  }

  return false;
}

export function validateRpcUrl(rawUrl: string, fieldName = 'rpcUrl'): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new ChainRegistryError('INVALID_RPC_URL', `${fieldName} is required`, 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ChainRegistryError('INVALID_RPC_URL', `${fieldName} must be a valid URL`, 400);
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ChainRegistryError('INVALID_RPC_URL', `${fieldName} must use http or https scheme`, 400);
  }
  if (isProd && parsed.protocol !== 'https:') {
    throw new ChainRegistryError('INVALID_RPC_URL', `${fieldName} must use https in production`, 400);
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new ChainRegistryError(
      'INVALID_RPC_URL',
      `${fieldName} cannot target localhost or private/link-local network addresses`,
      400
    );
  }

  return trimmed;
}

function toPublicChain(chain: RuntimeChainConfig): PublicChainConfig {
  const { rpcUrl: _rpcUrl, rpcUrlFallback: _rpcUrlFallback, treasuryAddress: _treasuryAddress, ...pub } = chain;
  return pub;
}

async function jsonRpcCall(rpcUrl: string, method: string, params: unknown[]): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RPC_PREFLIGHT_TIMEOUT_MS);
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const body = (await res.json()) as { result?: unknown; error?: { message?: string; code?: number } };
    if (body?.error) {
      throw new Error(body.error.message || `RPC error ${body.error.code ?? ''}`.trim());
    }
    return body?.result;
  } finally {
    clearTimeout(timer);
  }
}

export class ChainRegistryService {
  private cache: RuntimeChainConfig[] | null = null;
  private lastFetchedAt = 0;
  private readonly cacheTtlMs = 15_000;
  private io?: SocketIOServer;

  constructor(io?: SocketIOServer) {
    this.io = io;
  }

  public setSocketServer(io: SocketIOServer): void {
    this.io = io;
  }

  private buildDefaultStellarChain(): RuntimeChainConfig {
    const stellarNetwork = apiConfig.STELLAR_NETWORK === 'public' ? 'public' : 'testnet';
    const usdcIssuer =
      apiConfig.STELLAR_USDC_ISSUER ||
      (stellarNetwork === 'public' ? DEFAULT_STELLAR_MAINNET_USDC_ISSUER : DEFAULT_STELLAR_TESTNET_USDC_ISSUER);

    return {
      id: 'stellar',
      name: stellarNetwork === 'public' ? 'Stellar Mainnet' : 'Stellar Testnet',
      shortName: 'XLM',
      type: 'STELLAR',
      stellarNetwork,
      gasSponsored: true,
      enabled: true,
      depositsEnabled: true,
      withdrawalsEnabled: true,
      rpcUrl: apiConfig.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org',
      rpcUrlFallback: apiConfig.STELLAR_HORIZON_URL_FALLBACK,
      tokenContractAddress: usdcIssuer,
      tokenSymbol: 'USDC',
      tokenDecimals: 7,
      tokens: [
        {
          symbol: 'USDC',
          name: 'USD Coin',
          contractAddress: usdcIssuer,
          decimals: 7,
          logoUrl: '/logos/usdc.png',
          enabled: true,
          depositsEnabled: true,
          withdrawalsEnabled: true,
          isDefault: true
        }
      ],
      treasuryAddress: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS || '',
      confirmationThreshold: 1,
      explorerTxUrlTemplate:
        stellarNetwork === 'public'
          ? 'https://stellar.expert/explorer/public/tx/{txHash}'
          : 'https://stellar.expert/explorer/testnet/tx/{txHash}',
      explorerName: 'Stellar.expert',
      color: '#14B6E7',
      logoUrl: '/logos/stellar.svg',
      minDeposit: 1,
      speed: '~5s',
      isDefault: true
    };
  }

  private buildDefaultChains(): RuntimeChainConfig[] {
    const isProd = process.env.NODE_ENV === 'production';

    const solana: RuntimeChainConfig = {
      id: 'solana',
      name: isProd ? 'Solana Mainnet' : 'Solana Devnet',
      shortName: 'SOL',
      type: 'SOLANA',
      gasSponsored: true,
      enabled: true,
      depositsEnabled: true,
      withdrawalsEnabled: true,
      rpcUrl: apiConfig.SOLANA_RPC_URL,
      rpcUrlFallback: apiConfig.SOLANA_RPC_URL_FALLBACK,
      tokenContractAddress: apiConfig.USDC_MINT_ADDRESS,
      tokenSymbol: 'USDC',
      tokenDecimals: 6,
      tokens: [
        {
          symbol: 'USDC',
          name: 'USD Coin',
          contractAddress: apiConfig.USDC_MINT_ADDRESS,
          decimals: 6,
          logoUrl: '/logos/usdc.png',
          enabled: true,
          depositsEnabled: true,
          withdrawalsEnabled: true,
          isDefault: true
        },
        {
          symbol: 'USDT',
          name: 'Tether USD',
          contractAddress: apiConfig.USDT_MINT_ADDRESS || DEFAULT_SOLANA_USDT_MINT,
          decimals: 6,
          logoUrl: '/logos/usdt.svg',
          enabled: false,
          depositsEnabled: true,
          withdrawalsEnabled: false,
          isDefault: false
        }
      ],
      treasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
      confirmationThreshold: 1,
      explorerTxUrlTemplate: isProd
        ? 'https://explorer.solana.com/tx/{txHash}'
        : 'https://explorer.solana.com/tx/{txHash}?cluster=devnet',
      explorerName: 'Solana Explorer',
      color: '#9945FF',
      logoUrl: '/logos/solana.png',
      minDeposit: 1,
      speed: '~400ms',
      isDefault: true
    };

    const monad: RuntimeChainConfig = {
      id: 'monad',
      name: isProd ? 'Monad Mainnet' : 'Monad Testnet',
      shortName: 'MON',
      type: 'EVM',
      evmChainId: apiConfig.MONAD_CHAIN_ID || 10143,
      gasSponsored: true,
      enabled: true,
      depositsEnabled: true,
      withdrawalsEnabled: true,
      rpcUrl: apiConfig.MONAD_RPC_URL,
      rpcUrlFallback: apiConfig.MONAD_RPC_URL_FALLBACK,
      tokenContractAddress: apiConfig.AUSD_TOKEN_ADDRESS,
      tokenSymbol: 'AUSD',
      tokenDecimals: 6,
      tokens: [
        {
          symbol: 'AUSD',
          name: 'Agora USD',
          contractAddress: apiConfig.AUSD_TOKEN_ADDRESS,
          decimals: 6,
          logoUrl: '/logos/ausd.png',
          enabled: true,
          depositsEnabled: true,
          withdrawalsEnabled: true,
          isDefault: true
        },
        {
          symbol: 'USDC',
          name: 'USD Coin',
          contractAddress: DEFAULT_MONAD_USDC_TESTNET,
          decimals: 6,
          logoUrl: '/logos/usdc.png',
          enabled: false,
          depositsEnabled: true,
          withdrawalsEnabled: false,
          isDefault: false
        }
      ],
      treasuryAddress: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
      confirmationThreshold: 1,
      explorerTxUrlTemplate: isProd
        ? 'https://monadexplorer.com/tx/{txHash}'
        : 'https://testnet.monadexplorer.com/tx/{txHash}',
      explorerName: 'Monad Explorer',
      color: '#836EF9',
      logoUrl: '/logos/monad.png',
      minDeposit: 1,
      speed: '~1s',
      isDefault: true
    };

    const stellar = this.buildDefaultStellarChain();

    return [solana, monad, stellar];
  }

  /**
   * Hydrate legacy persisted chain_registry rows so every chain has a populated `tokens[]`
   * array, a default logoUrl, and built-in Stellar present.
   */
  private hydrateChains(rawList: RuntimeChainConfig[]): RuntimeChainConfig[] {
    const defaults = this.buildDefaultChains();
    const defaultById = new Map(defaults.map((d) => [d.id, d]));

    const hydrated = rawList.map((raw) => {
      const def = defaultById.get(raw.id);
      let tokens: ChainTokenConfig[] = Array.isArray(raw.tokens) && raw.tokens.length > 0
        ? raw.tokens.map((t) => ({
            ...t,
            symbol: t.symbol.toUpperCase(),
            name: t.name || TOKEN_DISPLAY_NAMES[t.symbol.toUpperCase()] || t.symbol.toUpperCase(),
            logoUrl: t.logoUrl || defaultLogoForToken(t.symbol),
            enabled: Boolean(t.enabled),
            depositsEnabled: t.depositsEnabled !== false,
            withdrawalsEnabled: t.withdrawalsEnabled !== false
          }))
        : [
            {
              symbol: (raw.tokenSymbol || 'USDC').toUpperCase(),
              name: TOKEN_DISPLAY_NAMES[(raw.tokenSymbol || 'USDC').toUpperCase()] || (raw.tokenSymbol || 'USDC'),
              contractAddress: raw.tokenContractAddress || '',
              decimals: raw.tokenDecimals ?? 6,
              logoUrl: defaultLogoForToken(raw.tokenSymbol || 'USDC'),
              enabled: true,
              depositsEnabled: raw.depositsEnabled ?? true,
              withdrawalsEnabled: raw.withdrawalsEnabled ?? true,
              isDefault: true
            }
          ];

      // For built-in chains migrated from pre-multi-token schema, merge any default secondary tokens (disabled)
      if (def && (!Array.isArray(raw.tokens) || raw.tokens.length === 0)) {
        const existingSymbols = new Set(tokens.map((t) => t.symbol.toUpperCase()));
        for (const dt of def.tokens) {
          if (!existingSymbols.has(dt.symbol.toUpperCase())) {
            tokens = [...tokens, { ...dt, enabled: false }];
          }
        }
      }

      return syncPrimaryTokenFields({
        ...raw,
        logoUrl: raw.logoUrl || defaultLogoForChain(raw.id),
        gasSponsored: raw.gasSponsored ?? (raw.id === 'stellar' || raw.id === 'solana' || raw.id === 'monad'),
        tokens
      });
    });

    // Ensure built-in Stellar chain is available even on DBs seeded before Stellar was added
    if (!hydrated.some((c) => c.id === 'stellar' || c.type === 'STELLAR')) {
      hydrated.push(this.buildDefaultStellarChain());
    }

    return hydrated;
  }

  private async persistChains(chains: RuntimeChainConfig[]): Promise<void> {
    const serialized = JSON.stringify(chains);
    await prisma.appConfig.upsert({
      where: { key: CHAIN_REGISTRY_CONFIG_KEY },
      update: { value: serialized },
      create: { key: CHAIN_REGISTRY_CONFIG_KEY, value: serialized }
    });

    this.cache = chains;
    this.lastFetchedAt = Date.now();

    if (this.io) {
      this.io.emit('system:chains', chains.map(toPublicChain));
    }
  }

  public async getAllChains(forceRefresh = false): Promise<RuntimeChainConfig[]> {
    const now = Date.now();
    if (!forceRefresh && this.cache && now - this.lastFetchedAt < this.cacheTtlMs) {
      return this.cache;
    }

    try {
      const row = await prisma.appConfig.findUnique({
        where: { key: CHAIN_REGISTRY_CONFIG_KEY }
      });

      if (row?.value) {
        try {
          const parsed = JSON.parse(row.value);
          const list = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.chains)
              ? parsed.chains
              : null;
          if (list && list.length > 0) {
            this.cache = this.hydrateChains(list as RuntimeChainConfig[]);
            this.lastFetchedAt = now;
            return this.cache;
          }
        } catch {
          // Malformed JSON — fall through to defaults
        }
      }

      // Seed defaults if key does not exist yet
      const defaults = this.buildDefaultChains();
      try {
        await prisma.appConfig.upsert({
          where: { key: CHAIN_REGISTRY_CONFIG_KEY },
          update: { value: JSON.stringify(defaults) },
          create: { key: CHAIN_REGISTRY_CONFIG_KEY, value: JSON.stringify(defaults) }
        });
      } catch (seedErr: any) {
        console.warn('[ChainRegistryService] Could not persist seeded chain_registry:', seedErr?.message || seedErr);
      }

      this.cache = defaults;
      this.lastFetchedAt = now;
      return this.cache;
    } catch (err: any) {
      console.warn('[ChainRegistryService] DB fetch failed, using cached/default chains:', err?.message || err);
      if (this.cache) return this.cache;
      this.cache = this.buildDefaultChains();
      this.lastFetchedAt = now;
      return this.cache;
    }
  }

  public async getEnabledChains(forceRefresh = false): Promise<RuntimeChainConfig[]> {
    const chains = await this.getAllChains(forceRefresh);
    return chains.filter((c) => c.enabled);
  }

  public async getPublicChains(forceRefresh = false): Promise<PublicChainConfig[]> {
    const chains = await this.getAllChains(forceRefresh);
    return chains.map(toPublicChain);
  }

  public async getChainById(id: string): Promise<RuntimeChainConfig | undefined> {
    if (!id || typeof id !== 'string') return undefined;
    const normalized = normalizeChainId(id);
    const chains = await this.getAllChains();
    return chains.find((c) => c.id === normalized);
  }

  public async toggleChain(id: string, patch: ToggleChainPatch): Promise<RuntimeChainConfig> {
    const hasValidPatch =
      typeof patch.enabled === 'boolean' ||
      typeof patch.depositsEnabled === 'boolean' ||
      typeof patch.withdrawalsEnabled === 'boolean' ||
      typeof patch.gasSponsored === 'boolean';
    if (!hasValidPatch) {
      throw new ChainRegistryError(
        'INVALID_PATCH',
        'At least one boolean field ("enabled", "depositsEnabled", "withdrawalsEnabled", or "gasSponsored") is required',
        400
      );
    }

    const normalized = normalizeChainId(id);
    const chains = await this.getAllChains(true);
    const index = chains.findIndex((c) => c.id === normalized);
    if (index === -1) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${id}" not found`, 404);
    }

    const current = chains[index];
    const updated: RuntimeChainConfig = {
      ...current,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.depositsEnabled === 'boolean' ? { depositsEnabled: patch.depositsEnabled } : {}),
      ...(typeof patch.withdrawalsEnabled === 'boolean' ? { withdrawalsEnabled: patch.withdrawalsEnabled } : {}),
      ...(typeof patch.gasSponsored === 'boolean' ? { gasSponsored: patch.gasSponsored } : {})
    };

    const nextChains = chains.map((c, idx) => (idx === index ? updated : c));
    if (nextChains.filter((c) => c.enabled).length === 0) {
      throw new ChainRegistryError(
        'LAST_ENABLED_CHAIN',
        'Cannot disable the last enabled chain. At least one chain must remain enabled.',
        400
      );
    }

    await this.persistChains(nextChains);
    return updated;
  }

  public async updateChain(
    id: string,
    patch: UpdateChainInput
  ): Promise<{ previous: RuntimeChainConfig; updated: RuntimeChainConfig }> {
    const normalized = normalizeChainId(id);
    const chains = await this.getAllChains(true);
    const index = chains.findIndex((c) => c.id === normalized);
    if (index === -1) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${id}" not found`, 404);
    }

    const previous = chains[index];
    const updated: RuntimeChainConfig = { ...previous, tokens: [...previous.tokens] };
    let mutated = false;

    if (typeof patch.enabled === 'boolean') {
      updated.enabled = patch.enabled;
      mutated = true;
    }
    if (typeof patch.depositsEnabled === 'boolean') {
      updated.depositsEnabled = patch.depositsEnabled;
      mutated = true;
    }
    if (typeof patch.withdrawalsEnabled === 'boolean') {
      updated.withdrawalsEnabled = patch.withdrawalsEnabled;
      mutated = true;
    }
    if (typeof patch.gasSponsored === 'boolean') {
      updated.gasSponsored = patch.gasSponsored;
      mutated = true;
    }
    if (typeof patch.name === 'string' && patch.name.trim()) {
      updated.name = patch.name.trim();
      mutated = true;
    }
    if (typeof patch.shortName === 'string' && patch.shortName.trim()) {
      updated.shortName = patch.shortName.trim().toUpperCase();
      mutated = true;
    }
    if (patch.rpcUrl !== undefined) {
      updated.rpcUrl = validateRpcUrl(patch.rpcUrl, 'rpcUrl');
      mutated = true;
    }
    if (patch.rpcUrlFallback !== undefined) {
      updated.rpcUrlFallback =
        patch.rpcUrlFallback === null || patch.rpcUrlFallback.trim() === ''
          ? undefined
          : validateRpcUrl(patch.rpcUrlFallback, 'rpcUrlFallback');
      mutated = true;
    }
    if (patch.tokenContractAddress !== undefined) {
      const addr = String(patch.tokenContractAddress).trim();
      if (updated.type === 'EVM' && (!EVM_ADDRESS_REGEX.test(addr) || ZERO_EVM_ADDRESS_REGEX.test(addr))) {
        throw new ChainRegistryError('INVALID_TOKEN_ADDRESS', 'EVM tokenContractAddress must be a valid non-zero 0x address', 400);
      }
      if (updated.type === 'SOLANA' && !SOLANA_ADDRESS_REGEX.test(addr)) {
        throw new ChainRegistryError('INVALID_TOKEN_ADDRESS', 'Solana tokenContractAddress must be a valid base58 SPL mint address', 400);
      }
      if (updated.type === 'STELLAR' && !STELLAR_ADDRESS_REGEX.test(addr)) {
        throw new ChainRegistryError('INVALID_TOKEN_ADDRESS', 'Stellar tokenContractAddress must be a valid G... issuer address', 400);
      }
      updated.tokenContractAddress = addr;
      if (updated.tokens.length > 0) {
        const primaryIdx = Math.max(0, updated.tokens.findIndex((t) => t.isDefault));
        updated.tokens[primaryIdx] = { ...updated.tokens[primaryIdx], contractAddress: addr };
      }
      mutated = true;
    }
    if (patch.treasuryAddress !== undefined) {
      const addr = String(patch.treasuryAddress).trim();
      if (updated.type === 'EVM' && (!EVM_ADDRESS_REGEX.test(addr) || ZERO_EVM_ADDRESS_REGEX.test(addr))) {
        throw new ChainRegistryError('INVALID_TREASURY_ADDRESS', 'EVM treasuryAddress must be a valid non-zero 0x address', 400);
      }
      if (updated.type === 'SOLANA' && !SOLANA_ADDRESS_REGEX.test(addr)) {
        throw new ChainRegistryError('INVALID_TREASURY_ADDRESS', 'Solana treasuryAddress must be a valid base58 pubkey', 400);
      }
      if (updated.type === 'STELLAR' && !STELLAR_ADDRESS_REGEX.test(addr)) {
        throw new ChainRegistryError('INVALID_TREASURY_ADDRESS', 'Stellar treasuryAddress must be a valid G... public key', 400);
      }
      updated.treasuryAddress = addr;
      mutated = true;
    }
    if (patch.confirmationThreshold !== undefined) {
      const threshold = Number(patch.confirmationThreshold);
      if (!Number.isInteger(threshold) || threshold < 1 || threshold > 500) {
        throw new ChainRegistryError('INVALID_CONFIRMATION_THRESHOLD', 'confirmationThreshold must be an integer between 1 and 500', 400);
      }
      updated.confirmationThreshold = threshold;
      mutated = true;
    }
    if (patch.explorerTxUrlTemplate !== undefined) {
      const tpl = String(patch.explorerTxUrlTemplate).trim();
      if (tpl) {
        validateRpcUrl(tpl.replace('{txHash}', '0x0'), 'explorerTxUrlTemplate');
      }
      updated.explorerTxUrlTemplate = tpl;
      mutated = true;
    }
    if (typeof patch.explorerName === 'string') {
      updated.explorerName = patch.explorerName.trim() || undefined;
      mutated = true;
    }
    if (patch.minDeposit !== undefined) {
      const minDep = Number(patch.minDeposit);
      if (!Number.isFinite(minDep) || minDep < 0) {
        throw new ChainRegistryError('INVALID_MIN_DEPOSIT', 'minDeposit must be a non-negative number', 400);
      }
      updated.minDeposit = minDep;
      mutated = true;
    }
    if (typeof patch.speed === 'string') {
      updated.speed = patch.speed.trim() || undefined;
      mutated = true;
    }
    if (typeof patch.color === 'string') {
      updated.color = patch.color.trim() || undefined;
      mutated = true;
    }
    if (typeof patch.logoUrl === 'string') {
      updated.logoUrl = patch.logoUrl.trim() || undefined;
      mutated = true;
    }

    if (!mutated) {
      throw new ChainRegistryError('INVALID_PATCH', 'At least one valid chain field is required', 400);
    }

    const synced = syncPrimaryTokenFields(updated);
    const nextChains = chains.map((c, idx) => (idx === index ? synced : c));
    if (nextChains.filter((c) => c.enabled).length === 0) {
      throw new ChainRegistryError(
        'LAST_ENABLED_CHAIN',
        'Cannot disable the last enabled chain. At least one chain must remain enabled.',
        400
      );
    }

    await this.persistChains(nextChains);
    return { previous, updated: synced };
  }

  public async toggleChainToken(
    chainId: string,
    symbol: string,
    patch: ToggleChainTokenPatch
  ): Promise<RuntimeChainConfig> {
    const hasValidPatch =
      typeof patch.enabled === 'boolean' ||
      typeof patch.depositsEnabled === 'boolean' ||
      typeof patch.withdrawalsEnabled === 'boolean';
    if (!hasValidPatch) {
      throw new ChainRegistryError(
        'INVALID_TOKEN_PATCH',
        'At least one boolean field ("enabled", "depositsEnabled", or "withdrawalsEnabled") is required',
        400
      );
    }

    const normalizedChain = normalizeChainId(chainId);
    const normalizedSymbol = (symbol || '').trim().toUpperCase();
    if (!normalizedSymbol) {
      throw new ChainRegistryError('INVALID_TOKEN_SYMBOL', 'Token symbol is required', 400);
    }

    const chains = await this.getAllChains(true);
    const chainIdx = chains.findIndex((c) => c.id === normalizedChain);
    if (chainIdx === -1) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${chainId}" not found`, 404);
    }

    const chain = chains[chainIdx];
    const tokenIdx = chain.tokens.findIndex((t) => t.symbol.toUpperCase() === normalizedSymbol);
    if (tokenIdx === -1) {
      throw new ChainRegistryError(
        'TOKEN_NOT_FOUND',
        `Stablecoin "${normalizedSymbol}" is not configured on chain "${chain.name}"`,
        404
      );
    }

    const nextTokens = chain.tokens.map((t, idx) =>
      idx === tokenIdx
        ? {
            ...t,
            ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
            ...(typeof patch.depositsEnabled === 'boolean' ? { depositsEnabled: patch.depositsEnabled } : {}),
            ...(typeof patch.withdrawalsEnabled === 'boolean' ? { withdrawalsEnabled: patch.withdrawalsEnabled } : {})
          }
        : t
    );

    if (chain.enabled && nextTokens.filter((t) => t.enabled).length === 0) {
      throw new ChainRegistryError(
        'LAST_ENABLED_TOKEN',
        `Cannot disable the last active stablecoin on ${chain.name}. Enable another stablecoin first.`,
        400
      );
    }

    const updatedChain = syncPrimaryTokenFields({ ...chain, tokens: nextTokens });
    const nextChains = chains.map((c, idx) => (idx === chainIdx ? updatedChain : c));
    await this.persistChains(nextChains);
    return updatedChain;
  }

  public async addChainToken(chainId: string, input: AddChainTokenInput): Promise<RuntimeChainConfig> {
    const normalizedChain = normalizeChainId(chainId);
    const symbol = typeof input?.symbol === 'string' ? input.symbol.trim().toUpperCase() : '';
    if (!symbol || !/^[A-Z0-9]{2,12}$/.test(symbol)) {
      throw new ChainRegistryError(
        'INVALID_TOKEN_SYMBOL',
        'Token symbol must be 2-12 uppercase alphanumeric characters (e.g. USDC, USDT, AUSD)',
        400
      );
    }

    const contractAddress = typeof input?.contractAddress === 'string' ? input.contractAddress.trim() : '';
    const chains = await this.getAllChains(true);
    const chainIdx = chains.findIndex((c) => c.id === normalizedChain);
    if (chainIdx === -1) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${chainId}" not found`, 404);
    }

    const chain = chains[chainIdx];
    if (chain.tokens.some((t) => t.symbol.toUpperCase() === symbol)) {
      throw new ChainRegistryError('TOKEN_EXISTS', `Token "${symbol}" already exists on ${chain.name}`, 409);
    }

    if (chain.type === 'EVM') {
      if (!EVM_ADDRESS_REGEX.test(contractAddress) || ZERO_EVM_ADDRESS_REGEX.test(contractAddress)) {
        throw new ChainRegistryError(
          'INVALID_TOKEN_ADDRESS',
          'EVM token contractAddress must be a valid non-zero 0x address',
          400
        );
      }
    } else if (chain.type === 'SOLANA') {
      if (!SOLANA_ADDRESS_REGEX.test(contractAddress)) {
        throw new ChainRegistryError(
          'INVALID_TOKEN_ADDRESS',
          'Solana token contractAddress must be a valid base58 SPL mint address',
          400
        );
      }
    } else if (chain.type === 'STELLAR') {
      if (!STELLAR_ADDRESS_REGEX.test(contractAddress)) {
        throw new ChainRegistryError(
          'INVALID_TOKEN_ADDRESS',
          'Stellar token contractAddress must be a valid 56-character G... issuer address',
          400
        );
      }
    }

    let decimals =
      input.decimals !== undefined && input.decimals !== null
        ? Number(input.decimals)
        : chain.type === 'STELLAR'
          ? 7
          : 6;
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      throw new ChainRegistryError('INVALID_TOKEN_DECIMALS', 'Token decimals must be an integer between 0 and 18', 400);
    }

    // Optional ERC-20 decimals() check on EVM chains
    if (chain.type === 'EVM' && input.skipRpcCheck !== true && chain.rpcUrl) {
      try {
        const decimalsHex = await jsonRpcCall(chain.rpcUrl, 'eth_call', [
          { to: contractAddress, data: ERC20_DECIMALS_SELECTOR },
          'latest'
        ]);
        if (typeof decimalsHex === 'string' && /^0x[0-9a-fA-F]+$/.test(decimalsHex) && decimalsHex.length > 2) {
          const detected = Number(BigInt(decimalsHex));
          if (Number.isInteger(detected) && detected >= 0 && detected <= 18) {
            decimals = detected;
          }
        }
      } catch (err: any) {
        console.warn(`[ChainRegistryService] ERC-20 decimals() check skipped for ${symbol} on ${chain.id}:`, err?.message || err);
      }
    }

    const newToken: ChainTokenConfig = {
      symbol,
      name: (typeof input.name === 'string' && input.name.trim()) || TOKEN_DISPLAY_NAMES[symbol] || symbol,
      contractAddress,
      decimals,
      logoUrl: (typeof input.logoUrl === 'string' && input.logoUrl.trim()) || defaultLogoForToken(symbol),
      enabled: input.enabled ?? true,
      depositsEnabled: input.depositsEnabled ?? true,
      withdrawalsEnabled: input.withdrawalsEnabled ?? false,
      isDefault: false
    };

    const updatedChain = syncPrimaryTokenFields({
      ...chain,
      tokens: [...chain.tokens, newToken]
    });
    const nextChains = chains.map((c, idx) => (idx === chainIdx ? updatedChain : c));
    await this.persistChains(nextChains);
    return updatedChain;
  }

  public async removeChainToken(chainId: string, symbol: string): Promise<RuntimeChainConfig> {
    const normalizedChain = normalizeChainId(chainId);
    const normalizedSymbol = (symbol || '').trim().toUpperCase();
    const chains = await this.getAllChains(true);
    const chainIdx = chains.findIndex((c) => c.id === normalizedChain);
    if (chainIdx === -1) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${chainId}" not found`, 404);
    }

    const chain = chains[chainIdx];
    const target = chain.tokens.find((t) => t.symbol.toUpperCase() === normalizedSymbol);
    if (!target) {
      throw new ChainRegistryError('TOKEN_NOT_FOUND', `Token "${normalizedSymbol}" not found on ${chain.name}`, 404);
    }
    if (target.isDefault) {
      throw new ChainRegistryError(
        'CANNOT_DELETE_DEFAULT_TOKEN',
        `Default stablecoin "${normalizedSymbol}" cannot be removed from ${chain.name}`,
        400
      );
    }

    const nextTokens = chain.tokens.filter((t) => t.symbol.toUpperCase() !== normalizedSymbol);
    if (chain.enabled && nextTokens.filter((t) => t.enabled).length === 0) {
      throw new ChainRegistryError(
        'LAST_ENABLED_TOKEN',
        `Cannot remove the last enabled stablecoin on ${chain.name}`,
        400
      );
    }

    const updatedChain = syncPrimaryTokenFields({ ...chain, tokens: nextTokens });
    const nextChains = chains.map((c, idx) => (idx === chainIdx ? updatedChain : c));
    await this.persistChains(nextChains);
    return updatedChain;
  }

  public async setChainMode(
    mode: ChainMode,
    chainId?: string,
    enabledChainIds?: string[]
  ): Promise<RuntimeChainConfig[]> {
    if (mode !== 'SINGLE' && mode !== 'MULTI') {
      throw new ChainRegistryError('INVALID_MODE', 'Field "mode" must be "SINGLE" or "MULTI"', 400);
    }

    const chains = await this.getAllChains(true);

    if (mode === 'SINGLE') {
      if (!chainId || typeof chainId !== 'string' || !chainId.trim()) {
        throw new ChainRegistryError('INVALID_CHAIN_ID', 'Field "chainId" is required for SINGLE mode', 400);
      }
      const targetId = normalizeChainId(chainId);
      const exists = chains.some((c) => c.id === targetId);
      if (!exists) {
        throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${chainId}" not found`, 404);
      }

      const nextChains = chains.map((c) => ({
        ...c,
        enabled: c.id === targetId
      }));
      await this.persistChains(nextChains);
      return nextChains;
    }

    // MULTI mode
    let targetSet: Set<string>;
    if (enabledChainIds !== undefined) {
      if (!Array.isArray(enabledChainIds) || enabledChainIds.length === 0) {
        throw new ChainRegistryError(
          'AT_LEAST_ONE_CHAIN_REQUIRED',
          'At least one chain ID must be provided in enabledChainIds for MULTI mode',
          400
        );
      }
      const normalizedIds = enabledChainIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map(normalizeChainId);

      if (normalizedIds.length === 0) {
        throw new ChainRegistryError(
          'AT_LEAST_ONE_CHAIN_REQUIRED',
          'At least one valid chain ID must be provided in enabledChainIds for MULTI mode',
          400
        );
      }

      const existingIds = new Set(chains.map((c) => c.id));
      const unknown = normalizedIds.filter((id) => !existingIds.has(id));
      if (unknown.length > 0) {
        throw new ChainRegistryError('CHAIN_NOT_FOUND', `Unknown chain ID(s): ${unknown.join(', ')}`, 404);
      }
      targetSet = new Set(normalizedIds);
    } else {
      targetSet = new Set(chains.map((c) => c.id));
    }

    const nextChains = chains.map((c) => ({
      ...c,
      enabled: targetSet.has(c.id)
    }));

    if (nextChains.filter((c) => c.enabled).length === 0) {
      throw new ChainRegistryError(
        'AT_LEAST_ONE_CHAIN_REQUIRED',
        'At least one chain must remain enabled',
        400
      );
    }

    await this.persistChains(nextChains);
    return nextChains;
  }

  public async addEvmChain(input: AddEvmChainInput): Promise<RuntimeChainConfig> {
    const rawId = typeof input?.id === 'string' ? input.id.trim().toLowerCase() : '';
    if (!rawId || !SLUG_REGEX.test(rawId) || rawId.length > 48) {
      throw new ChainRegistryError(
        'INVALID_CHAIN_ID',
        'Field "id" must be a lowercase slug matching ^[a-z0-9-]+$',
        400
      );
    }
    if (rawId === 'monad-testnet') {
      throw new ChainRegistryError('CHAIN_EXISTS', 'Chain ID "monad-testnet" is reserved as an alias for "monad"', 409);
    }

    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!name) {
      throw new ChainRegistryError('INVALID_NAME', 'Field "name" is required', 400);
    }

    const tokenSymbol = typeof input?.tokenSymbol === 'string' ? input.tokenSymbol.trim().toUpperCase() : '';
    if (!tokenSymbol) {
      throw new ChainRegistryError('INVALID_TOKEN_SYMBOL', 'Field "tokenSymbol" is required', 400);
    }

    const shortName =
      typeof input?.shortName === 'string' && input.shortName.trim()
        ? input.shortName.trim().toUpperCase()
        : rawId.slice(0, 8).toUpperCase();

    const evmChainId = Number(input?.evmChainId);
    if (!Number.isInteger(evmChainId) || evmChainId <= 0) {
      throw new ChainRegistryError('INVALID_EVM_CHAIN_ID', 'Field "evmChainId" must be a positive integer', 400);
    }

    const tokenContractAddress =
      typeof input?.tokenContractAddress === 'string' ? input.tokenContractAddress.trim() : '';
    if (!EVM_ADDRESS_REGEX.test(tokenContractAddress) || ZERO_EVM_ADDRESS_REGEX.test(tokenContractAddress)) {
      throw new ChainRegistryError(
        'INVALID_TOKEN_ADDRESS',
        'Field "tokenContractAddress" must be a valid non-zero 0x EVM address',
        400
      );
    }

    const treasuryAddress =
      (typeof input?.treasuryAddress === 'string' && input.treasuryAddress.trim()) ||
      apiConfig.KUDI_TREASURY_EVM_ADDRESS ||
      '';
    if (!EVM_ADDRESS_REGEX.test(treasuryAddress) || ZERO_EVM_ADDRESS_REGEX.test(treasuryAddress)) {
      throw new ChainRegistryError(
        'INVALID_TREASURY_ADDRESS',
        'Field "treasuryAddress" must be a valid non-zero 0x EVM address',
        400
      );
    }

    const rpcUrl = validateRpcUrl(input?.rpcUrl, 'rpcUrl');
    const rpcUrlFallback =
      typeof input?.rpcUrlFallback === 'string' && input.rpcUrlFallback.trim()
        ? validateRpcUrl(input.rpcUrlFallback, 'rpcUrlFallback')
        : undefined;

    const chains = await this.getAllChains(true);
    if (chains.some((c) => c.id === rawId)) {
      throw new ChainRegistryError('CHAIN_EXISTS', `Chain with ID "${rawId}" already exists`, 409);
    }

    let tokenDecimals =
      input.tokenDecimals !== undefined && input.tokenDecimals !== null
        ? Number(input.tokenDecimals)
        : undefined;
    if (tokenDecimals !== undefined && (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 36)) {
      throw new ChainRegistryError('INVALID_TOKEN_DECIMALS', 'Field "tokenDecimals" must be an integer between 0 and 36', 400);
    }

    // Pre-flight JSON-RPC verification (unless explicitly skipped for offline dev tests)
    if (input.skipRpcCheck !== true) {
      let rpcChainIdHex: unknown;
      try {
        rpcChainIdHex = await jsonRpcCall(rpcUrl, 'eth_chainId', []);
      } catch (err: any) {
        throw new ChainRegistryError(
          'RPC_UNREACHABLE',
          `Pre-flight eth_chainId check failed for ${rpcUrl}: ${err?.message || String(err)}`,
          400
        );
      }

      if (typeof rpcChainIdHex !== 'string' || !/^0x[0-9a-fA-F]+$/.test(rpcChainIdHex)) {
        throw new ChainRegistryError(
          'RPC_INVALID_RESPONSE',
          `RPC returned an invalid eth_chainId response: ${String(rpcChainIdHex)}`,
          400
        );
      }

      const detectedChainId = parseInt(rpcChainIdHex, 16);
      if (detectedChainId !== evmChainId) {
        throw new ChainRegistryError(
          'RPC_CHAIN_ID_MISMATCH',
          `RPC eth_chainId (${detectedChainId}) does not match provided evmChainId (${evmChainId})`,
          400
        );
      }

      // Attempt ERC-20 decimals() check via eth_call (0x313ce567)
      try {
        const decimalsHex = await jsonRpcCall(rpcUrl, 'eth_call', [
          { to: tokenContractAddress, data: ERC20_DECIMALS_SELECTOR },
          'latest'
        ]);
        if (typeof decimalsHex === 'string' && /^0x[0-9a-fA-F]+$/.test(decimalsHex) && decimalsHex.length > 2) {
          const detectedDecimals = Number(BigInt(decimalsHex));
          if (Number.isInteger(detectedDecimals) && detectedDecimals >= 0 && detectedDecimals <= 36) {
            if (tokenDecimals !== undefined && tokenDecimals !== detectedDecimals) {
              throw new ChainRegistryError(
                'TOKEN_DECIMALS_MISMATCH',
                `Token contract decimals() returned ${detectedDecimals}, which does not match provided tokenDecimals (${tokenDecimals})`,
                400
              );
            }
            tokenDecimals = detectedDecimals;
          }
        }
      } catch (err: any) {
        if (err instanceof ChainRegistryError) throw err;
        console.warn(
          `[ChainRegistryService] ERC-20 decimals() pre-flight skipped for ${rawId}: ${err?.message || err}`
        );
      }
    }

    const confirmationThreshold =
      typeof input.confirmationThreshold === 'number' &&
      Number.isInteger(input.confirmationThreshold) &&
      input.confirmationThreshold > 0
        ? input.confirmationThreshold
        : 1;

    const newChain: RuntimeChainConfig = {
      id: rawId,
      name,
      shortName,
      type: 'EVM',
      evmChainId,
      enabled: input.enabled ?? true,
      depositsEnabled: input.depositsEnabled ?? true,
      withdrawalsEnabled: input.withdrawalsEnabled ?? false,
      rpcUrl,
      ...(rpcUrlFallback ? { rpcUrlFallback } : {}),
      tokenContractAddress,
      tokenSymbol,
      tokenDecimals: tokenDecimals ?? 6,
      tokens: [
        {
          symbol: tokenSymbol,
          name: TOKEN_DISPLAY_NAMES[tokenSymbol] || tokenSymbol,
          contractAddress: tokenContractAddress,
          decimals: tokenDecimals ?? 6,
          logoUrl: defaultLogoForToken(tokenSymbol),
          enabled: true,
          depositsEnabled: input.depositsEnabled ?? true,
          withdrawalsEnabled: input.withdrawalsEnabled ?? false,
          isDefault: true
        }
      ],
      treasuryAddress,
      confirmationThreshold,
      explorerTxUrlTemplate: typeof input.explorerTxUrlTemplate === 'string' ? input.explorerTxUrlTemplate.trim() : '',
      ...(input.explorerName ? { explorerName: input.explorerName.trim() } : {}),
      ...(input.color ? { color: input.color.trim() } : {}),
      ...(input.logoUrl ? { logoUrl: input.logoUrl.trim() } : {}),
      ...(typeof input.minDeposit === 'number' && Number.isFinite(input.minDeposit) ? { minDeposit: input.minDeposit } : {}),
      ...(input.speed ? { speed: input.speed.trim() } : {}),
      isDefault: false
    };

    const nextChains = [...chains, newChain];
    await this.persistChains(nextChains);
    return newChain;
  }

  public async deleteCustomChain(id: string): Promise<RuntimeChainConfig> {
    const normalized = normalizeChainId(id);
    const chains = await this.getAllChains(true);
    const target = chains.find((c) => c.id === normalized);
    if (!target) {
      throw new ChainRegistryError('CHAIN_NOT_FOUND', `Chain "${id}" not found`, 404);
    }

    if (target.isDefault || target.id === 'solana' || target.id === 'monad' || target.id === 'stellar') {
      throw new ChainRegistryError(
        'CANNOT_DELETE_DEFAULT_CHAIN',
        `Built-in chain "${target.id}" cannot be deleted`,
        400
      );
    }

    const nextChains = chains.filter((c) => c.id !== normalized);
    if (nextChains.filter((c) => c.enabled).length === 0) {
      throw new ChainRegistryError(
        'LAST_ENABLED_CHAIN',
        'Cannot delete the last enabled chain. Enable another chain first.',
        400
      );
    }

    await this.persistChains(nextChains);
    return target;
  }
}
