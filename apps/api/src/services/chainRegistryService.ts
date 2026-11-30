import { apiConfig } from '@kudi/config';
import { prisma } from '../lib/prisma';
import type { Server as SocketIOServer } from 'socket.io';

export const CHAIN_REGISTRY_CONFIG_KEY = 'chain_registry';

export type ChainKind = 'SOLANA' | 'EVM';
export type ChainMode = 'SINGLE' | 'MULTI';

export interface RuntimeChainConfig {
  id: string;
  name: string;
  shortName: string;
  type: ChainKind;
  evmChainId?: number;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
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
const RPC_PREFLIGHT_TIMEOUT_MS = 6000;
const ERC20_DECIMALS_SELECTOR = '0x313ce567';

function normalizeChainId(id: string): string {
  const cleaned = id.trim().toLowerCase();
  if (cleaned === 'monad-testnet') return 'monad';
  return cleaned;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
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

function validateRpcUrl(rawUrl: string, fieldName = 'rpcUrl'): string {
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

  const isProd = apiConfig.NODE_ENV === 'production';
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

  private buildDefaultChains(): RuntimeChainConfig[] {
    const solana: RuntimeChainConfig = {
      id: 'solana',
      name: 'Solana Devnet',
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
      treasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS || '',
      confirmationThreshold: 1,
      explorerTxUrlTemplate: 'https://explorer.solana.com/tx/{txHash}?cluster=devnet',
      explorerName: 'Solana Explorer',
      color: '#9945FF',
      minDeposit: 1,
      speed: '~400ms',
      isDefault: true
    };

    const monad: RuntimeChainConfig = {
      id: 'monad',
      name: 'Monad Testnet',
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
      treasuryAddress: apiConfig.KUDI_TREASURY_EVM_ADDRESS || '',
      confirmationThreshold: 1,
      explorerTxUrlTemplate: 'https://testnet.monadexplorer.com/tx/{txHash}',
      explorerName: 'Monad Explorer',
      color: '#836EF9',
      minDeposit: 1,
      speed: '~1s',
      isDefault: true
    };

    return [solana, monad];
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
            this.cache = list as RuntimeChainConfig[];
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
      typeof patch.withdrawalsEnabled === 'boolean';
    if (!hasValidPatch) {
      throw new ChainRegistryError(
        'INVALID_PATCH',
        'At least one boolean field ("enabled", "depositsEnabled", or "withdrawalsEnabled") is required',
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
      ...(typeof patch.withdrawalsEnabled === 'boolean' ? { withdrawalsEnabled: patch.withdrawalsEnabled } : {})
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

    if (target.isDefault || target.id === 'solana' || target.id === 'monad') {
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
