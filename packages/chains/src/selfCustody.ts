import dns from 'dns';
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

import { CustodyProvider, CustodyTrack, DepositWallet } from '@kudi/types';
import { createNoopSigner } from '@solana/signers';
import {
  address as solanaAddress,
  createSolanaRpc,
  pipe,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstruction,
  compileTransaction,
  getProgramDerivedAddress,
  getAddressEncoder,
  type Address,
  type Blockhash
} from '@solana/kit';
import { getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS, ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';

/**
 * Shared sweep/deposit security policy.
 *
 * Single home for gas-mode resolution, amount validation, and sweep retry
 * constants so the API sweep engine, the worker sweep engine, and the
 * withdrawal path all apply identical rules. Kept in this module (rather than
 * a new file) so it is exported through the existing `export *` barrel with
 * no new build wiring.
 */
export type GasPaymentMode = 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | 'USER_PAYS';

const GAS_PAYMENT_MODES: readonly GasPaymentMode[] = ['PRIVY_SPONSOR', 'TREASURY_FEE_PAYER', 'USER_PAYS'];

export function isGasPaymentMode(value: unknown): value is GasPaymentMode {
  return value === 'PRIVY_SPONSOR' || value === 'TREASURY_FEE_PAYER' || value === 'USER_PAYS';
}

/**
 * Resolve the effective gas payment mode.
 *
 * Precedence: stored DB `sweep_config` value wins; env (`GAS_PAYMENT_MODE` /
 * legacy `PRIVY_SPONSOR_*` flags) is fallback only. Always returns a validated
 * union member — never `undefined`, never an unknown string.
 *
 * Callers that have DB access must read `sweep_config` themselves and pass the
 * stored value in (this module has no DB dependency by design).
 */
/**
 * Resolves the effective gas payment mode for cashouts.
 * Supports PRIVY_SPONSOR (Privy pays gas), TREASURY_FEE_PAYER (treasury pays gas),
 * or USER_PAYS (user pays gas). Defaults to PRIVY_SPONSOR if not explicitly set.
 */
export function resolveGasPaymentMode(stored?: unknown): GasPaymentMode {
  if (isGasPaymentMode(stored)) return stored;

  const explicitEnv = process.env.GAS_PAYMENT_MODE;
  if (isGasPaymentMode(explicitEnv)) return explicitEnv;

  // Default to PRIVY_SPONSOR for cashouts
  return 'PRIVY_SPONSOR';
}

/** Fixed USDC fee deducted from sender for onchain spends. */
export const USDC_FEE = 0.01;

/** Upper bound for a single credited deposit (Float columns kept; rejects absurd values). */
export const MAX_DEPOSIT_USDC = 10_000_000;

/**
 * Centralized deposit amount parsing/validation.
 * Returns the finite positive amount, or `null` when the value must be rejected
 * (NaN, non-finite, <= 0, or absurdly large). Used at every credit boundary.
 */
export function parseDepositAmount(raw: unknown): number | null {
  const amount = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN;
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_DEPOSIT_USDC) return null;
  return amount;
}

/**
 * Single sweep retry policy used by `apps/worker` `ChainDepositProcessor.processSweepRetries`
 * (the sole sweep owner per ADR-0001) and shared across sweep/reconciliation helpers so
 * all deposit sweeps converge on one status set, one attempt cap, and one backoff schedule.
 */
export const SWEEP_RETRY_POLICY = {
  MAX_ATTEMPTS: 5,
  BASE_BACKOFF_MIN: 1,
  MAX_BACKOFF_MIN: 64
} as const;

/** Next retry time under the shared exponential-backoff schedule (capped). */
export function computeSweepRetryDelay(attemptCount: number): Date {
  const delayMin = Math.min(
    SWEEP_RETRY_POLICY.BASE_BACKOFF_MIN * Math.pow(2, Math.max(1, attemptCount) - 1),
    SWEEP_RETRY_POLICY.MAX_BACKOFF_MIN
  );
  return new Date(Date.now() + delayMin * 60_000);
}

/** Deposit cash-out statuses that represent credited-but-unbacked liability. */
export const UNBACKED_CASHOUT_STATUSES: readonly string[] = [
  'PENDING',
  'FAILED'
];

/**
 * Pure helper computing total un-swept (unbacked) exposure from Deposit rows.
 * Consumed by reconciliation alerting and health endpoints without restructuring
 * the reconciliation pipeline.
 */
export function computeUnbackedExposure(
  deposits: Array<{ cashOutStatus?: string | null; amountUSDC?: number | string | null }>
): { totalUSDC: number; byStatus: Record<string, number> } {
  const byStatus: Record<string, number> = {};
  let totalUSDC = 0;
  for (const d of deposits) {
    const status = d.cashOutStatus ?? 'UNKNOWN';
    const amount = Number(d.amountUSDC ?? 0);
    if (!UNBACKED_CASHOUT_STATUSES.includes(status)) continue;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    byStatus[status] = (byStatus[status] ?? 0) + amount;
    totalUSDC += amount;
  }
  return { totalUSDC, byStatus };
}

/**
 * Exact BigInt token unit helpers (no floating-point precision loss for 6 or 18 decimals).
 */
function formatTokenUnits(raw: bigint, decimals: number): string {
  const zero = BigInt(0);
  const negative = raw < zero;
  const abs = negative ? -raw : raw;
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const base = BigInt('1' + '0'.repeat(safeDecimals));
  const whole = abs / base;
  const frac = abs % base;
  if (safeDecimals === 0 || frac === zero) {
    return `${negative ? '-' : ''}${whole.toString()}`;
  }
  const fracStr = frac.toString().padStart(safeDecimals, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toString()}.${fracStr}`;
}

function parseTokenUnits(amount: number | string, decimals: number): bigint {
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const fixed = typeof amount === 'number' ? amount.toFixed(safeDecimals) : String(amount).trim();
  const [wholePart, fracPart = ''] = fixed.split('.');
  const paddedFrac = fracPart.slice(0, safeDecimals).padEnd(safeDecimals, '0');
  const base = BigInt('1' + '0'.repeat(safeDecimals));
  return BigInt(wholePart || '0') * base + BigInt(paddedFrac || '0');
}

/** Optional per-call EVM chain override for dynamic chain registry support. */
export interface EvmChainOverride {
  chainId?: number;
  rpcUrl?: string;
  tokenAddress?: string;
  tokenDecimals?: number;
}

/** Reserve held back from each sweep for rent/dust/rounding (per chain, USDC). */
export const SWEEP_RESERVE_USDC: Record<string, number> = {
  solana: 0.01,
  monad: 0.01,
  stellar: 0.01
};

/**
 * Clamp a sweep to on-chain reality: sweep min(detected, available - reserve).
 * Returns the amount safe to broadcast plus any shortfall vs detected.
 */
export function resolveSweepAmount(params: {
  detectedUSDC: number;
  availableUSDC: number;
  chain: string;
}): { sweepAmount: number; shortfallUSDC: number } {
  const reserve = SWEEP_RESERVE_USDC[params.chain] ?? 0.01;
  const spendable = Math.max(0, params.availableUSDC - reserve);
  const sweepAmount = Math.min(params.detectedUSDC, spendable);
  return { sweepAmount, shortfallUSDC: Math.max(0, params.detectedUSDC - sweepAmount) };
}

/**
 * Structured sweep-failure classifier (drip hardening / farming defense).
 *
 * The treasury native-gas drip exists for ONE reason: deposit wallets start
 * with zero native balance, so a sweep can fail purely because the signer
 * cannot pay fees. Dripping on any other failure — especially token
 * shortfalls — lets anyone mint dust deposits and harvest treasury native on
 * every retry, so the classifier is deliberately narrow:
 *
 * - GAS: native fee-payment shortfall only (lamports, fee payer, rent, Privy
 *   "Signer had insufficient balance", EVM gas phrasing). ONLY this class may
 *   trigger a treasury drip.
 * - TOKEN: token-side shortfall/config (mint, ATA, token balance/amount,
 *   USDC/AUSD phrasing). NEVER drips — throws immediately.
 * - BLOCKHASH: stale blockhash. Retried once WITHOUT dripping.
 * - OTHER: everything else, including ambiguous "insufficient funds" with no
 *   native qualifier, and ExceededMaxRepresentationSize (explicitly excluded
 *   from GAS — it is a transaction-size error, not a fee shortfall). Never
 *   drips — throws immediately.
 *
 * Tie-break direction is fail-safe: a message matching both TOKEN-strong and
 * GAS-strong phrases classifies as TOKEN (no drip beats a wasted/minted drip).
 */
type SweepFailureClass = 'GAS' | 'TOKEN' | 'BLOCKHASH' | 'OTHER';

/** Token-side phrases: strong enough to VETO a drip on their own. */
const TOKEN_STRONG_PATTERNS: readonly string[] = [
  'insufficient token',
  'insufficient usdc',
  'insufficient ausd',
  'not enough usdc',
  'not enough ausd',
  'not enough token',
  'token balance',
  'token amount',
  'tokenamount',
  'token account',
  'tokenaccount',
  'associated token',
  'associatedtoken',
  'invalid mint',
  'unknown mint',
  'no mint',
  'transferchecked',
  'transfer checked',
  'spl token',
  'spl-token',
  'token program',
  'tokenkeg'
];

/** Native fee-payment phrases: the ONLY signals that may trigger a drip. */
const GAS_STRONG_PATTERNS: readonly string[] = [
  'lamport',
  'fee payer',
  'feepayer',
  'rent',
  'signer had insufficient balance',
  'insufficient funds for fee',
  'insufficient balance for fee',
  'insufficient funds to cover',
  'insufficient balance to cover',
  'insufficient sol',
  'insufficient mon',
  'insufficient native',
  'not enough sol',
  'not enough mon',
  'not enough native',
  'native balance',
  'insufficient gas',
  'not enough gas',
  'for gas',
  'out of gas',
  'intrinsic gas',
  'underpriced',
  'attempt to debit an account but found no record'
];

export function classifySweepFailure(msg: unknown): SweepFailureClass {
  const raw = typeof msg === 'string' ? msg : msg instanceof Error ? msg.message : String(msg ?? '');
  // Normalize separators so 'fee-payer'/'fee_payer' match 'fee payer', etc.
  const lower = raw.toLowerCase().replace(/[-_]+/g, ' ');

  // Transaction-size error, never a fee shortfall — excluded from GAS.
  if (lower.includes('exceededmaxrepresentationsize')) return 'OTHER';

  if (
    lower.includes('blockhash') &&
    (lower.includes('not found') || lower.includes('notfound') || lower.includes('expired') || lower.includes('stale'))
  ) {
    return 'BLOCKHASH';
  }

  // Fail-safe order: TOKEN veto is checked before GAS so an ambiguous message
  // mentioning both sides never mints a drip.
  for (const p of TOKEN_STRONG_PATTERNS) {
    if (lower.includes(p)) return 'TOKEN';
  }
  if (/\bata\b/.test(lower) || lower.includes('mint')) return 'TOKEN';

  for (const p of GAS_STRONG_PATTERNS) {
    if (lower.includes(p)) return 'GAS';
  }

  return 'OTHER';
}

/**
 * Native gas drip receipt: who got how much native on which chain, and in
 * which transaction. Returned by dripNativeGas/sendCryptoWithGasRetry so
 * sweep engines can persist the drip (farming-defense ledger) without
 * restructuring their retry logic.
 */
export interface GasDripReceipt {
  txHash: string;
  amountNative: number;
  chain: 'solana' | 'monad' | 'stellar';
  toAddress: string;
}

/** Validated drip tuning (env-tunable, parse-time validated — see below). */
export interface DripTuning {
  solMinBalance: number;
  solDripAmount: number;
  monMinBalance: number;
  monDripAmount: number;
}

/**
 * Parse a non-negative finite env float. Throws a clear error on garbage
 * (NaN/Infinity/negative/non-numeric) INSTEAD of feeding it into BigInt
 * conversions downstream, where it would surface as an obscure crash.
 */
function parseDripEnvFloat(name: string, raw: string | undefined, def: number): number {
  if (raw === undefined || raw === '') return def;
  const v = Number(raw);
  if (!Number.isFinite(v)) {
    throw new Error(`[SelfCustody] Invalid ${name}=${JSON.stringify(raw)}: must be a finite number (default ${def}). Refusing to drip on garbage env.`);
  }
  if (v < 0) {
    throw new Error(`[SelfCustody] Invalid ${name}=${v}: must be non-negative (default ${def}). Refusing to drip on garbage env.`);
  }
  return v;
}

/**
 * Validated drip tuning. Env knobs (all optional, defaults shown):
 * - SWEEP_SOL_MIN_BALANCE (default 0.002): skip drip when the Solana wallet
 *   already holds at least this much SOL.
 * - SWEEP_SOL_DRIP_AMOUNT (default 0.005): SOL sent per drip.
 * - SWEEP_MON_MIN_BALANCE (default 0.001): skip drip when the Monad wallet
 *   already holds at least this much MON.
 * - SWEEP_MON_DRIP_AMOUNT (default 0.005): MON sent per drip.
 */
export function getDripTuning(): DripTuning {
  return {
    solMinBalance: parseDripEnvFloat('SWEEP_SOL_MIN_BALANCE', process.env.SWEEP_SOL_MIN_BALANCE, 0.002),
    solDripAmount: parseDripEnvFloat('SWEEP_SOL_DRIP_AMOUNT', process.env.SWEEP_SOL_DRIP_AMOUNT, 0.005),
    monMinBalance: parseDripEnvFloat('SWEEP_MON_MIN_BALANCE', process.env.SWEEP_MON_MIN_BALANCE, 0.001),
    monDripAmount: parseDripEnvFloat('SWEEP_MON_DRIP_AMOUNT', process.env.SWEEP_MON_DRIP_AMOUNT, 0.005)
  };
}

/**
 * Optional drip-guard hooks for sendCryptoWithGasRetry. The chains package
 * has no DB dependency by design, so sweep engines (which own the DB) inject
 * eligibility + persistence here. When hooks are absent (e.g. non-sweep
 * callers), classification/drip behavior is unchanged but nothing is
 * persisted. `depositAmountUSDC` feeds the dust floor inside the eligibility
 * check; `trigger` defaults to 'SWEEP_RETRY' at the persistence layer.
 */
interface DripHooks {
  depositAmountUSDC?: number;
  checkDripEligibility?: (ctx: {
    walletAddress: string;
    chain: 'solana' | 'monad' | 'stellar';
    depositAmountUSDC?: number;
    dripAmountNative?: number;
  }) => Promise<{ eligible: boolean; reason?: string }>;
  recordDrip?: (rec: {
    walletAddress: string;
    chain: 'solana' | 'monad' | 'stellar';
    amountNative: number;
    txHash: string;
    trigger: string;
    status: string;
  }) => Promise<void>;
}

/** High-value ETH-denominated EVM chain IDs and slugs where a 0.005 native drip is excessive. */
const ETH_DENOMINATED_CHAIN_IDS = new Set([1, 10, 8453, 42161, 59144, 534352, 324]);
const ETH_DENOMINATED_SLUGS = new Set([
  'ethereum',
  'eth',
  'mainnet',
  'base',
  'arbitrum',
  'optimism',
  'linea',
  'scroll',
  'zksync'
]);

/**
 * Resolve chain-safe EVM native drip amount & min balance threshold.
 *
 * Prevents accidentally dripping 0.005 ETH (~$15-20) on Ethereum mainnet or L2s
 * while honoring Monad defaults and explicit per-chain env overrides:
 * - `SWEEP_EVM_DRIP_AMOUNT_<chainId>` (explicit per-chain override)
 * - `SWEEP_EVM_MIN_BALANCE_<chainId>` (explicit per-chain override)
 * - `SWEEP_ETH_DRIP_AMOUNT` / `SWEEP_ETH_MIN_BALANCE` (for ETH-denominated chains)
 * - `SWEEP_MAX_ETH_DRIP_AMOUNT` (hard safety cap for ETH chains unless per-chain override set; default 0.002 ETH)
 */
function resolveEvmDripConfig(
  chain: string,
  evmChainId: number | undefined,
  tuning: DripTuning
): { minBalance: number; dripAmount: number; nativeSymbol: string } {
  const normalized = (chain || '').trim().toLowerCase();
  const isMonad = normalized === 'monad' || normalized.startsWith('monad-') || evmChainId === 10143;
  const isEthChain =
    (evmChainId !== undefined && ETH_DENOMINATED_CHAIN_IDS.has(evmChainId)) ||
    ETH_DENOMINATED_SLUGS.has(normalized) ||
    Array.from(ETH_DENOMINATED_SLUGS).some((slug) => normalized.startsWith(`${slug}-`));

  const chainSpecificAmountEnv =
    evmChainId !== undefined ? process.env[`SWEEP_EVM_DRIP_AMOUNT_${evmChainId}`] : undefined;
  const chainSpecificMinEnv =
    evmChainId !== undefined ? process.env[`SWEEP_EVM_MIN_BALANCE_${evmChainId}`] : undefined;

  if (chainSpecificAmountEnv !== undefined && chainSpecificAmountEnv !== '') {
    const dripAmount = parseDripEnvFloat(
      `SWEEP_EVM_DRIP_AMOUNT_${evmChainId}`,
      chainSpecificAmountEnv,
      0.0005
    );
    const minBalance =
      chainSpecificMinEnv !== undefined && chainSpecificMinEnv !== ''
        ? parseDripEnvFloat(`SWEEP_EVM_MIN_BALANCE_${evmChainId}`, chainSpecificMinEnv, 0.0001)
        : isMonad
          ? tuning.monMinBalance
          : 0.0001;
    return { minBalance, dripAmount, nativeSymbol: isMonad ? 'MON' : isEthChain ? 'ETH' : 'NATIVE' };
  }

  if (isMonad) {
    return {
      minBalance: tuning.monMinBalance,
      dripAmount: tuning.monDripAmount,
      nativeSymbol: 'MON'
    };
  }

  if (isEthChain) {
    const maxEthCap = parseDripEnvFloat(
      'SWEEP_MAX_ETH_DRIP_AMOUNT',
      process.env.SWEEP_MAX_ETH_DRIP_AMOUNT,
      0.002
    );
    const configuredEthDrip = parseDripEnvFloat(
      'SWEEP_ETH_DRIP_AMOUNT',
      process.env.SWEEP_ETH_DRIP_AMOUNT,
      0.0005
    );
    const minBalance = parseDripEnvFloat(
      'SWEEP_ETH_MIN_BALANCE',
      process.env.SWEEP_ETH_MIN_BALANCE,
      0.0001
    );
    return {
      minBalance,
      dripAmount: Math.min(configuredEthDrip, maxEthCap),
      nativeSymbol: 'ETH'
    };
  }

  // Other non-Monad EVM chains: safely cap at 0.002 native unless explicitly overridden per-chain
  return {
    minBalance: Math.min(tuning.monMinBalance, 0.001),
    dripAmount: Math.min(tuning.monDripAmount, 0.002),
    nativeSymbol: 'NATIVE'
  };
}

/** Decode a single ABI-encoded dynamic string returned by `eth_call` (e.g. ERC-20 `name()` / `version()`). */
function decodeAbiString(hex: string | undefined | null): string | null {
  if (!hex || typeof hex !== 'string' || !hex.startsWith('0x') || hex.length < 130) {
    return null;
  }
  try {
    const clean = hex.slice(2);
    const offsetBytes = Number(BigInt('0x' + clean.slice(0, 64)));
    const lenStart = offsetBytes * 2;
    if (lenStart + 64 > clean.length) return null;
    const strLen = Number(BigInt('0x' + clean.slice(lenStart, lenStart + 64)));
    const dataStart = lenStart + 64;
    if (strLen <= 0 || dataStart + strLen * 2 > clean.length) return null;
    const decoded = Buffer.from(clean.slice(dataStart, dataStart + strLen * 2), 'hex').toString('utf8').trim();
    return decoded || null;
  } catch {
    return null;
  }
}

const RPC_TIMEOUT_MS = 15_000;
const PRIVY_TIMEOUT_MS = 30_000;
const DEFAULT_STELLAR_TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
const DEFAULT_STELLAR_PUBLIC_HORIZON = 'https://horizon.stellar.org';
const DEFAULT_STELLAR_TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const DEFAULT_STELLAR_PUBLIC_USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const SOLANA_MAINNET_CAIP2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOLANA_DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';

/** Commitment at which Solana deposits are eligible for ledger credit. */
const SOLANA_CREDIT_COMMITMENT = 'finalized' as const;

export class SelfCustodyProvider implements CustodyProvider {
  public readonly track = CustodyTrack.TRACK_A_SELF_CUSTODY;
  public readonly name = 'Privy / KMS Self Custody (Track A)';

  private privyAppId: string;
  private privyAppSecret: string;
  private defaultRpcUrl: string;
  private solanaRpcUrl: string;
  private solanaUsdcMintAddress: string;
  private solanaTreasuryAddress: string;
  private solanaTreasuryWalletId: string;
  private evmTreasuryAddress: string;
  private evmTreasuryWalletId: string;
  private privySolanaGasWalletId: string;
  private privySolanaGasWalletPubkey: string;
  private privyStellarGasWalletId: string;
  private privyStellarGasWalletPubkey: string;
  private privyEvmGasWalletId: string;
  private privyEvmSettlementLiquidityWalletId: string;
  private privyEvmFeesWalletId: string;
  private cachedEvmTreasuryAddress?: string;
  private solanaCaip2: string;
  private ausdTokenAddress: string;
  private monadChainId: number;

  private get appId(): string {
    return this.privyAppId;
  }

  private get appSecret(): string {
    return this.privyAppSecret;
  }

  private get rpcUrlSolana(): string {
    return this.solanaRpcUrl || (process.env.NODE_ENV === 'production' ? '' : 'https://api.devnet.solana.com');
  }

  private get rpcUrlDefault(): string {
    return this.defaultRpcUrl || (process.env.NODE_ENV === 'production' ? '' : 'https://testnet-rpc.monad.xyz');
  }

  private getStellarNetwork(): 'testnet' | 'public' {
    if (process.env.STELLAR_NETWORK === 'public') return 'public';
    if (process.env.STELLAR_NETWORK === 'testnet') return 'testnet';
    return process.env.NODE_ENV === 'production' ? 'public' : 'testnet';
  }

  private getStellarHorizonUrls(override?: string): string[] {
    const network = this.getStellarNetwork();
    const defaultHorizon =
      network === 'public' ? DEFAULT_STELLAR_PUBLIC_HORIZON : DEFAULT_STELLAR_TESTNET_HORIZON;
    const primary = (override || process.env.STELLAR_HORIZON_URL || defaultHorizon).replace(/\/+$/, '');
    const fallback = !override
      ? (process.env.STELLAR_HORIZON_URL_FALLBACK || '').replace(/\/+$/, '')
      : '';
    return [primary, fallback].filter(Boolean);
  }

  private getStellarUsdcIssuer(): string {
    const network = this.getStellarNetwork();
    return (
      process.env.STELLAR_USDC_ISSUER ||
      (network === 'public' ? DEFAULT_STELLAR_PUBLIC_USDC_ISSUER : DEFAULT_STELLAR_TESTNET_USDC_ISSUER)
    ).trim();
  }

  private isStellarChain(chain: string, addressOrHash?: string): boolean {
    const normalized = (chain || '').trim().toLowerCase();
    if (normalized === 'stellar' || normalized.startsWith('stellar-')) return true;
    if (addressOrHash && /^G[A-Z2-7]{55}$/.test(addressOrHash.trim())) return true;
    return false;
  }

  private isSolanaChain(chain: string): boolean {
    const normalized = (chain || '').trim().toLowerCase();
    return normalized === 'solana' || normalized.startsWith('solana-');
  }

  private shouldSponsorTransactions(): boolean {
    return process.env.PRIVY_SPONSOR_TRANSACTIONS === 'true' || process.env.PRIVY_SPONSOR_SWEEPS === 'true';
  }

  private getGasPaymentMode(): 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | 'USER_PAYS' {
    // Env-only fallback (this module has no DB access). Callers with DB access
    // must pass the stored sweep_config value through resolveGasPaymentMode()
    // so the DB value wins; this is only the env/default leg.
    return resolveGasPaymentMode(undefined);
  }

  constructor(
    privyAppId = process.env.PRIVY_APP_ID || '',
    privyAppSecret = process.env.PRIVY_APP_SECRET || '',
    defaultRpcUrl = process.env.MONAD_RPC_URL || process.env.EVM_RPC_URL || '',
    solanaRpcUrl = process.env.SOLANA_RPC_URL || '',
    solanaUsdcMintAddress = process.env.USDC_MINT_ADDRESS ||
      (process.env.NODE_ENV === 'production' ? '' : '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
    solanaTreasuryAddress = process.env.KUDI_TREASURY_SOLANA_ADDRESS || '',
    solanaCaip2 = process.env.SOLANA_CAIP2 ||
      (process.env.NODE_ENV === 'production' ? SOLANA_MAINNET_CAIP2 : SOLANA_DEVNET_CAIP2),
    ausdTokenAddress = process.env.AUSD_TOKEN_ADDRESS ||
      (process.env.NODE_ENV === 'production' ? '' : '0x534b2f3A21130d7a60830c2Df862319e593943A3'),
    monadChainId = Number(process.env.MONAD_CHAIN_ID || 10143),
    solanaTreasuryWalletId = process.env.KUDI_SOLANA_TREASURY_WALLET_ID || '',
    evmTreasuryAddress = process.env.KUDI_TREASURY_EVM_ADDRESS || '',
    evmTreasuryWalletId = process.env.KUDI_EVM_TREASURY_WALLET_ID || '',
    privySolanaGasWalletId = process.env.PRIVY_SOLANA_GAS_WALLET_ID || '',
    privySolanaGasWalletPubkey = process.env.PRIVY_SOLANA_GAS_WALLET_PUBKEY || '',
    privyStellarGasWalletId = process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
    privyStellarGasWalletPubkey = process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
    privyEvmGasWalletId = process.env.PRIVY_EVM_GAS_WALLET_ID || '',
    privyEvmSettlementLiquidityWalletId = process.env.PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID || '',
    privyEvmFeesWalletId = process.env.PRIVY_EVM_FEES_WALLET_ID || ''
  ) {
    this.privyAppId = privyAppId.trim().replace(/^['"]|['"]$/g, '');
    this.privyAppSecret = privyAppSecret.trim().replace(/^['"]|['"]$/g, '');
    this.defaultRpcUrl = defaultRpcUrl;
    this.solanaRpcUrl = solanaRpcUrl;
    this.solanaUsdcMintAddress = solanaUsdcMintAddress;
    this.solanaTreasuryAddress = solanaTreasuryAddress;
    this.solanaCaip2 = solanaCaip2;
    this.ausdTokenAddress = ausdTokenAddress;
    this.monadChainId = monadChainId;
    this.solanaTreasuryWalletId = solanaTreasuryWalletId;
    this.evmTreasuryAddress = evmTreasuryAddress;
    this.evmTreasuryWalletId = evmTreasuryWalletId;
    this.privySolanaGasWalletId = privySolanaGasWalletId;
    this.privySolanaGasWalletPubkey = privySolanaGasWalletPubkey;
    this.privyStellarGasWalletId = privyStellarGasWalletId;
    this.privyStellarGasWalletPubkey = privyStellarGasWalletPubkey;
    this.privyEvmGasWalletId = privyEvmGasWalletId;
    this.privyEvmSettlementLiquidityWalletId = privyEvmSettlementLiquidityWalletId;
    this.privyEvmFeesWalletId = privyEvmFeesWalletId;
  }

  async generateWallet(userId: string, chain: string): Promise<DepositWallet> {
    let privyFailure: string | null = null;

    if (this.appId && this.appSecret) {
      try {
        const normalizedChain = chain.toLowerCase();
        const privyChainType = normalizedChain.includes('solana')
          ? 'solana'
          : normalizedChain.includes('stellar')
            ? 'stellar'
            : 'ethereum';

        // Call Privy Server Wallet API to generate server-side wallet for user across Solana, Stellar, or EVM
        const res = await fetch('https://api.privy.io/v1/wallets', {
          method: 'POST',
          headers: {
            'privy-app-id': this.appId,
            Authorization: `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            chain_type: privyChainType
          })
        });

        if (res.ok) {
          const data = await res.json();
          const walletMetadata: Record<string, unknown> = {
            privyWalletId: data.id,
            createdAt: new Date().toISOString()
          };

          // Option A: If this is a Stellar wallet and a valid G... gas sponsor is configured,
          // automatically sponsor account activation + USDC trustline via CAP-33 so the user needs 0 XLM.
          if (
            privyChainType === 'stellar' &&
            this.privyStellarGasWalletId &&
            /^G[A-Z2-7]{55}$/.test(this.privyStellarGasWalletPubkey)
          ) {
            try {
              const { StellarProvider } = await import('@kudi/provider-stellar');
              const stellar = new StellarProvider({
                gasWalletId: this.privyStellarGasWalletId,
                gasWalletPubkey: this.privyStellarGasWalletPubkey,
                network: this.getStellarNetwork(),
                horizonUrl: process.env.STELLAR_HORIZON_URL,
                horizonUrlFallback: process.env.STELLAR_HORIZON_URL_FALLBACK,
                privyAppId: this.appId,
                privyAppSecret: this.appSecret
              });
              const sponsored = await stellar.sponsorAccountAndTrustline({
                userWalletId: data.id,
                userPubkey: data.address
              });
              walletMetadata.stellarSponsored = true;
              walletMetadata.stellarActivationTxHash = sponsored.txHash || undefined;
              walletMetadata.sponsoredAssets = sponsored.sponsoredAssets;
            } catch (sponsorErr: unknown) {
              console.warn(
                `⚠️ [SelfCustody] Stellar CAP-33 activation deferred for ${data.address}: ${
                  sponsorErr instanceof Error ? sponsorErr.message : String(sponsorErr)
                }`
              );
              walletMetadata.stellarSponsored = false;
            }
          }

          return {
            address: data.address,
            chain,
            metadata: walletMetadata
          };
        }

        const errText = await res.text();
        privyFailure = `Privy Server Wallet API response (${res.status}): ${errText}`;
        console.warn(`⚠️ [SelfCustody] ${privyFailure}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        privyFailure = `Privy API call error: ${msg}`;
        console.warn(`⚠️ [SelfCustody] ${privyFailure}`);
      }
    } else {
      privyFailure = 'PRIVY_APP_ID/PRIVY_APP_SECRET are not configured';
    }

    // Production: fail fast if Privy wallet creation fails. No mock fallbacks.
    throw new Error(`[SelfCustody] Cannot create deposit wallet: ${privyFailure || 'Privy wallet creation failed'}`);
  }

  /**
   * Token balance read with explicit decimals across Stellar, Solana, and EVM.
   * Throws on transport/RPC errors so callers can distinguish "balance unknown → retry"
   * from genuine zero. Preserves full token precision (never truncates to 2 decimals).
   */
  async getWalletBalance(
    address: string,
    chain: string,
    tokenAddress?: string,
    tokenDecimals?: number,
    rpcUrlOverride?: string
  ): Promise<string> {
    const isStellar = this.isStellarChain(chain, address);
    const isSolana = !isStellar && (this.isSolanaChain(chain) || address.startsWith('Sol'));

    if (isStellar) {
      const horizonUrls = this.getStellarHorizonUrls(rpcUrlOverride);
      let lastErr: Error | null = null;
      for (const base of horizonUrls) {
        try {
          const res = await fetch(`${base}/accounts/${encodeURIComponent(address)}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });
          if (res.status === 404) {
            return '0.000000';
          }
          if (!res.ok) {
            const text = await res.text().catch(() => '');
            lastErr = new Error(`Stellar Horizon balance HTTP ${res.status}: ${text.slice(0, 150)}`);
            if (res.status === 429 || res.status >= 500) continue;
            throw lastErr;
          }
          const data = (await res.json()) as {
            balances?: Array<{
              asset_type: string;
              asset_code?: string;
              asset_issuer?: string;
              balance: string;
            }>;
          };
          const balances = Array.isArray(data.balances) ? data.balances : [];
          if (tokenAddress) {
            const trimmedToken = tokenAddress.trim();
            const isIssuer = /^G[A-Z2-7]{55}$/.test(trimmedToken);
            const matched = isIssuer
              ? balances.find(
                  (b) => b.asset_issuer === trimmedToken && b.asset_code?.toUpperCase() === 'USDC'
                ) ?? balances.find((b) => b.asset_issuer === trimmedToken)
              : balances.find((b) => b.asset_code?.toUpperCase() === trimmedToken.toUpperCase());
            if (!matched) return '0.000000';
            const num = Number(matched.balance);
            return Number.isFinite(num) ? num.toFixed(Math.min(tokenDecimals ?? 6, 7)) : '0.000000';
          }
          const nativeBal = balances.find((b) => b.asset_type === 'native');
          if (!nativeBal) return '0.000000';
          const num = Number(nativeBal.balance);
          return Number.isFinite(num) ? num.toFixed(6) : '0.000000';
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (base === horizonUrls[horizonUrls.length - 1]) {
            console.warn('Stellar Horizon Balance query failed:', lastErr.message);
            throw lastErr;
          }
        }
      }
      throw lastErr ?? new Error('[SelfCustody] Stellar Horizon balance query failed: no endpoints configured');
    }

    if (isSolana) {
      const solanaUrls = [
        rpcUrlOverride || this.rpcUrlSolana,
        !rpcUrlOverride ? process.env.SOLANA_RPC_URL_FALLBACK : undefined
      ].filter((u): u is string => Boolean(u && u.trim()));

      if (solanaUrls.length === 0) {
        throw new Error('[SelfCustody] Solana RPC URL is not configured for getWalletBalance.');
      }

      let lastErr: Error | null = null;
      for (const rpcUrl of solanaUrls) {
        try {
          if (tokenAddress) {
            const res = await fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'getTokenAccountsByOwner',
                params: [address, { mint: tokenAddress }, { encoding: 'jsonParsed' }],
                id: 1
              }),
              signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
            });
            if (!res.ok) {
              throw new Error(`Solana RPC HTTP ${res.status}`);
            }
            const data = await res.json();
            if (data.error) {
              throw new Error(`Solana RPC getTokenAccountsByOwner failed: ${JSON.stringify(data.error).slice(0, 200)}`);
            }
            const accounts: any[] = data.result?.value || [];
            if (accounts.length === 0) return '0.000000';
            if (accounts.length === 1) {
              const tokenAmount = accounts[0].account?.data?.parsed?.info?.tokenAmount;
              if (typeof tokenAmount?.uiAmountString === 'string' && tokenAmount.uiAmountString.length > 0) {
                return tokenAmount.uiAmountString;
              }
              const dec = tokenDecimals ?? tokenAmount?.decimals ?? 6;
              return formatTokenUnits(BigInt(tokenAmount?.amount || '0'), dec);
            }
            let totalRaw = BigInt(0);
            let dec = tokenDecimals ?? 6;
            for (const acc of accounts) {
              const tokenAmount = acc?.account?.data?.parsed?.info?.tokenAmount;
              if (tokenAmount?.decimals !== undefined && tokenDecimals === undefined) {
                dec = Number(tokenAmount.decimals);
              }
              if (tokenAmount?.amount) {
                totalRaw += BigInt(tokenAmount.amount);
              }
            }
            return formatTokenUnits(totalRaw, dec);
          } else {
            const res = await fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'getBalance',
                params: [address],
                id: 1
              }),
              signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
            });
            if (!res.ok) {
              throw new Error(`Solana RPC HTTP ${res.status}`);
            }
            const data = await res.json();
            if (data.error) {
              throw new Error(`Solana RPC getBalance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
            }
            if (typeof data.result?.value === 'number') {
              return formatTokenUnits(BigInt(data.result.value), 9);
            }
            return '0';
          }
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (rpcUrl === solanaUrls[solanaUrls.length - 1]) {
            // Unknown balance must NOT look like zero (see EVM branch note).
            console.warn('Solana RPC Balance query failed:', lastErr.message);
            throw lastErr;
          }
        }
      }
      throw lastErr ?? new Error('[SelfCustody] Solana RPC balance query failed');
    }

    const evmRpcUrl = rpcUrlOverride || this.rpcUrlDefault;
    if (!evmRpcUrl) {
      throw new Error(`[SelfCustody] EVM RPC URL is not configured for chain ${chain}.`);
    }

    const evmRpcUrls = [
      evmRpcUrl,
      !rpcUrlOverride ? process.env.MONAD_RPC_URL_FALLBACK : undefined
    ].filter((u): u is string => Boolean(u && u.trim()));

    let lastEvmErr: Error | null = null;
    for (const rpcUrl of evmRpcUrls) {
      try {
        if (tokenAddress) {
          // ERC20 balanceOf(address) eth_call query
          const cleanAddress = address.startsWith('0x') ? address.slice(2) : address;
          const callData = `0x70a08231000000000000000000000000${cleanAddress.padStart(40, '0')}`;
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'eth_call',
              params: [{ to: tokenAddress, data: callData }, 'latest'],
              id: 1
            }),
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });
          if (!res.ok) {
            throw new Error(`EVM RPC HTTP ${res.status}`);
          }

          const data = await res.json();
          if (data.error) {
            throw new Error(`EVM RPC eth_call balance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
          }
          if (data.result && data.result !== '0x') {
            const raw = BigInt(data.result);
            const knownSix = new Set(
              [this.solanaUsdcMintAddress, this.ausdTokenAddress]
                .filter(Boolean)
                .map((a) => a.toLowerCase())
            );
            const decimals =
              tokenDecimals ??
              (tokenAddress && knownSix.has(tokenAddress.toLowerCase()) ? 6 : 18);
            // Preserve full token precision via exact BigInt formatting (never truncate to 2 decimals)
            return formatTokenUnits(raw, decimals);
          }
          throw new Error('EVM RPC eth_call balance returned no result');
        } else {
          // JSON-RPC eth_getBalance query for EVM native currency
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'eth_getBalance',
              params: [address, 'latest'],
              id: 1
            }),
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });
          if (!res.ok) {
            throw new Error(`EVM RPC HTTP ${res.status}`);
          }

          const data = await res.json();
          if (data.error) {
            throw new Error(`EVM RPC eth_getBalance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
          }
          if (data.result) {
            const wei = BigInt(data.result);
            return formatTokenUnits(wei, 18);
          }
          return '0';
        }
      } catch (err) {
        lastEvmErr = err instanceof Error ? err : new Error(String(err));
        if (rpcUrl === evmRpcUrls[evmRpcUrls.length - 1]) {
          // Unknown balance (transport/RPC failure) must NOT look like zero —
          // callers treat zero as INSUFFICIENT_FUNDS (permanent), unknown must retry.
          console.warn('EVM RPC Balance query failed:', lastEvmErr.message);
          throw lastEvmErr;
        }
      }
    }
    throw lastEvmErr ?? new Error('[SelfCustody] EVM RPC balance query failed');
  }

  async verifyDepositTransaction(
    txHash: string,
    chain: string,
    options?: {
      tokenDecimals?: number;
      rpcUrl?: string;
      targetAddress?: string;
      tokenMintAddress?: string;
      expectedAssetCode?: string;
      expectedAssetIssuer?: string;
    }
  ): Promise<{
    confirmed: boolean;
    amount: string;
    sender: string;
    tokenAddress: string;
    blockNumber?: number;
  }> {
    const isStellar = this.isStellarChain(chain);
    const isSolana = !isStellar && this.isSolanaChain(chain);
    const isEvm = !isStellar && !isSolana && txHash.startsWith('0x');

    // ── Branch 1: Stellar Horizon verification ───────────────────────────────
    if (isStellar) {
      const [rawTxHash, targetOpId] = txHash.includes(':') ? txHash.split(':') : [txHash, undefined];
      const horizonUrls = this.getStellarHorizonUrls(options?.rpcUrl);
      const expectedIssuer = (options?.expectedAssetIssuer || this.getStellarUsdcIssuer()).trim();
      const expectedCode = (options?.expectedAssetCode || 'USDC').toUpperCase();

      for (const base of horizonUrls) {
        try {
          const txRes = await fetch(`${base}/transactions/${encodeURIComponent(rawTxHash)}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });
          if (txRes.status === 404) {
            return { confirmed: false, amount: '0.00', sender: '', tokenAddress: '', blockNumber: undefined };
          }
          if (!txRes.ok) {
            if (txRes.status === 429 || txRes.status >= 500) continue;
            return { confirmed: false, amount: '0.00', sender: '', tokenAddress: '', blockNumber: undefined };
          }

          const txData = (await txRes.json()) as {
            successful?: boolean;
            ledger?: number;
            source_account?: string;
          };
          const blockNumber = typeof txData.ledger === 'number' ? txData.ledger : undefined;
          if (txData.successful !== true) {
            return {
              confirmed: false,
              amount: '0.00',
              sender: txData.source_account || '',
              tokenAddress: '',
              blockNumber
            };
          }

          // Inspect operations to extract payment amount, sender, and asset issuer
          let amount = '0.00';
          let sender = txData.source_account || '';
          let tokenAddress = expectedIssuer;

          try {
            const opsRes = await fetch(
              `${base}/transactions/${encodeURIComponent(rawTxHash)}/operations?limit=100`,
              {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
              }
            );
            if (opsRes.ok) {
              const opsJson = (await opsRes.json()) as { _embedded?: { records?: any[] } };
              const ops: any[] = opsJson?._embedded?.records || [];
              const paymentOps = ops.filter(
                (op) =>
                  op &&
                  (op.type === 'payment' ||
                    op.type === 'path_payment_strict_receive' ||
                    op.type === 'path_payment_strict_send')
              );

              let matchedOp = targetOpId
                ? paymentOps.find((op) => String(op.id) === targetOpId)
                : undefined;

              if (!matchedOp && options?.targetAddress) {
                matchedOp = paymentOps.find(
                  (op) =>
                    op.to === options.targetAddress &&
                    (!options.expectedAssetIssuer || op.asset_issuer === options.expectedAssetIssuer) &&
                    (!options.expectedAssetCode ||
                      String(op.asset_code || '').toUpperCase() === options.expectedAssetCode.toUpperCase())
                );
              }
              if (!matchedOp) {
                matchedOp =
                  paymentOps.find(
                    (op) =>
                      String(op.asset_code || '').toUpperCase() === expectedCode &&
                      (!expectedIssuer || op.asset_issuer === expectedIssuer)
                  ) ?? paymentOps[0];
              }

              if (matchedOp) {
                const parsedAmt = Number(matchedOp.amount);
                if (Number.isFinite(parsedAmt) && parsedAmt > 0) {
                  amount = parsedAmt.toFixed(Math.min(options?.tokenDecimals ?? 6, 7));
                }
                sender = matchedOp.from || sender;
                tokenAddress =
                  matchedOp.asset_issuer || (matchedOp.asset_type === 'native' ? 'XLM' : expectedIssuer);
              }
            }
          } catch (opsErr) {
            console.warn(
              `[SelfCustody] Stellar operations lookup warning for ${rawTxHash.slice(0, 16)}...:`,
              opsErr instanceof Error ? opsErr.message : opsErr
            );
          }

          console.log(
            `[SelfCustody] 🔍 Stellar tx ${rawTxHash.slice(0, 20)}... verified on ${base}: confirmed=true, ledger=${blockNumber}`
          );
          return {
            confirmed: true,
            amount,
            sender,
            tokenAddress,
            blockNumber
          };
        } catch (err) {
          console.warn(
            `[SelfCustody] Stellar Horizon verification failed on ${base}:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      console.warn(
        `[SelfCustody] ⚠️ Could not verify Stellar transaction ${rawTxHash.slice(0, 20)}... — returning unconfirmed (fail closed).`
      );
      return {
        confirmed: false,
        amount: '0.00',
        sender: '',
        tokenAddress: '',
        blockNumber: undefined
      };
    }

    // ── Branch 2: EVM JSON-RPC verification ──────────────────────────────────
    const primaryEvmRpcUrl = options?.rpcUrl || this.rpcUrlDefault;

    if (isEvm && primaryEvmRpcUrl) {
      const evmRpcUrls = [primaryEvmRpcUrl];
      if (!options?.rpcUrl && process.env.MONAD_RPC_URL_FALLBACK) {
        evmRpcUrls.push(process.env.MONAD_RPC_URL_FALLBACK);
      }

      for (const rpcUrl of evmRpcUrls) {
        try {
          const [receiptRes, txRes] = await Promise.all([
            fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'eth_getTransactionReceipt',
                params: [txHash],
                id: 1
              }),
              signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
            }),
            fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'eth_getTransactionByHash',
                params: [txHash],
                id: 2
              }),
              signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
            })
          ]);

          const receiptData = await receiptRes.json();
          const txData = await txRes.json();

          if (receiptData.result) {
            const receipt = receiptData.result;
            const tx = txData.result || {};
            const confirmed = receipt.status === '0x1';
            const blockNumber = receipt.blockNumber ? parseInt(receipt.blockNumber, 16) : undefined;

            // Check for ERC-20 Transfer log (topic0 = Transfer(address,address,uint256))
            const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
            const transferLogs = (receipt.logs || []).filter(
              (l: any) => l.topics && l.topics[0]?.toLowerCase() === transferTopic && l.topics.length >= 3
            );
            const targetPadded = options?.targetAddress
              ? `0x000000000000000000000000${options.targetAddress.trim().toLowerCase().replace(/^0x/, '').padStart(40, '0')}`
              : null;
            const transferLog =
              (targetPadded
                ? transferLogs.find((l: any) => l.topics[2]?.toLowerCase() === targetPadded)
                : undefined) ?? transferLogs[0];

            if (transferLog) {
              const sender = `0x${transferLog.topics[1].slice(26)}`;
              const tokenAddress = transferLog.address;
              const rawAmount = BigInt(transferLog.data || '0x0');
              const knownSix = new Set(
                [this.solanaUsdcMintAddress, this.ausdTokenAddress]
                  .filter(Boolean)
                  .map((a) => a.toLowerCase())
              );
              const decimals =
                options?.tokenDecimals ??
                (tokenAddress && knownSix.has(tokenAddress.toLowerCase()) ? 6 : 18);
              const amount = formatTokenUnits(rawAmount, decimals);

              console.log(`[SelfCustody] 🔍 EVM tx ${txHash.slice(0, 20)}... verified on ${rpcUrl}: confirmed=${confirmed}, block=${blockNumber}`);
              return {
                confirmed,
                amount,
                sender,
                tokenAddress,
                blockNumber
              };
            }

            // Native EVM transfer value (never synthesized — report what is on-chain)
            const rawValue = BigInt(tx.value || '0x0');
            const nativeAmount = formatTokenUnits(rawValue, 18);

            console.log(`[SelfCustody] 🔍 EVM tx ${txHash.slice(0, 20)}... verified on ${rpcUrl}: confirmed=${confirmed}, block=${blockNumber}`);
            return {
              confirmed,
              amount: nativeAmount,
              sender: receipt.from || tx.from || '',
              tokenAddress: receipt.to || tx.to || 'native',
              blockNumber
            };
          }
        } catch (err) {
          console.warn('RPC Tx receipt query failed:', err);
        }
      }
    } else if (!isEvm) {
      // ── Branch 3: Solana JSON-RPC verification (strictly finalized commitment) ─
      const rpcUrls = [
        options?.rpcUrl || this.rpcUrlSolana,
        !options?.rpcUrl ? process.env.SOLANA_RPC_URL_FALLBACK : undefined
      ].filter((u): u is string => Boolean(u && u.trim()));

      const expectedMint = (options?.tokenMintAddress || this.solanaUsdcMintAddress || '').trim();
      const targetAddress = options?.targetAddress?.trim();

      const extractSolanaTokenDelta = (tx: any): { amount: string; tokenAddress: string; sender: string } => {
        const meta = tx?.meta;
        const keys: any[] = tx?.transaction?.message?.accountKeys || [];
        const getKey = (idx: number): string => {
          const k = keys[idx];
          if (!k) return '';
          return typeof k === 'string' ? k : k.pubkey || '';
        };
        const sender = getKey(0);

        const preList: any[] = Array.isArray(meta?.preTokenBalances) ? meta.preTokenBalances : [];
        const postList: any[] = Array.isArray(meta?.postTokenBalances) ? meta.postTokenBalances : [];

        const preByAccountIdx = new Map<number, any>();
        for (const pre of preList) {
          if (typeof pre?.accountIndex === 'number') {
            preByAccountIdx.set(pre.accountIndex, pre);
          }
        }

        const parseUi = (entry: any): number => {
          if (!entry?.uiTokenAmount) return 0;
          if (typeof entry.uiTokenAmount.uiAmount === 'number') return entry.uiTokenAmount.uiAmount;
          if (entry.uiTokenAmount.uiAmountString) return Number(entry.uiTokenAmount.uiAmountString) || 0;
          if (entry.uiTokenAmount.amount) {
            const dec = entry.uiTokenAmount.decimals ?? options?.tokenDecimals ?? 6;
            return Number(entry.uiTokenAmount.amount) / Math.pow(10, dec);
          }
          return 0;
        };

        // Filter candidates by configured mint (when available) and target owner/account (when provided)
        const matchingPosts = postList.filter((post) => {
          const mintOk = !expectedMint || post?.mint === expectedMint;
          const ownerOk =
            !targetAddress ||
            post?.owner === targetAddress ||
            getKey(post?.accountIndex) === targetAddress;
          return mintOk && ownerOk;
        });

        let bestDelta = 0;
        let bestMint = expectedMint;
        let bestAbsDelta = 0;
        let bestAbsMint = expectedMint;

        for (const post of matchingPosts) {
          const pre = preByAccountIdx.get(post.accountIndex);
          const delta = parseUi(post) - parseUi(pre);
          if (delta > bestDelta) {
            bestDelta = delta;
            bestMint = post.mint || expectedMint;
          }
          if (Math.abs(delta) > bestAbsDelta) {
            bestAbsDelta = Math.abs(delta);
            bestAbsMint = post.mint || expectedMint;
          }
        }

        if (bestDelta > 0) {
          return { amount: bestDelta.toFixed(6), tokenAddress: bestMint || '', sender };
        }
        // For outbound/withdrawal verification where targetAddress wasn't specified, use max positive/abs delta
        if (!targetAddress && bestAbsDelta > 0) {
          return { amount: bestAbsDelta.toFixed(6), tokenAddress: bestAbsMint || '', sender };
        }

        return { amount: '0.00', tokenAddress: expectedMint || '', sender };
      };

      // Step 1: Check signature status — ONLY 'finalized' (SOLANA_CREDIT_COMMITMENT) counts as confirmed
      for (const rpcUrl of rpcUrls) {
        try {
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'getSignatureStatuses',
              params: [[txHash], { searchTransactionHistory: true }],
              id: 1
            }),
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });

          const data = await res.json();
          const status = data.result?.value?.[0];
          if (status) {
            if (status.err) {
              console.log(`[SelfCustody] 🔍 Tx ${txHash.slice(0, 20)}... failed on-chain: ${JSON.stringify(status.err)}`);
              return {
                confirmed: false,
                amount: '0.00',
                sender: '',
                tokenAddress: expectedMint || '',
                blockNumber: typeof status.slot === 'number' ? status.slot : undefined
              };
            }

            // Strictly enforce SOLANA_CREDIT_COMMITMENT ('finalized') — never mark 'confirmed'/'processed' as confirmed
            const isFinalized = status.confirmationStatus === SOLANA_CREDIT_COMMITMENT;
            if (!isFinalized) {
              console.log(
                `[SelfCustody] ⏳ Solana tx ${txHash.slice(0, 20)}... status=${status.confirmationStatus ?? 'unknown'} (waiting for ${SOLANA_CREDIT_COMMITMENT}).`
              );
              return {
                confirmed: false,
                amount: '0.00',
                sender: '',
                tokenAddress: expectedMint || '',
                blockNumber: typeof status.slot === 'number' ? status.slot : undefined
              };
            }

            console.log(`[SelfCustody] 🔍 Signature finalized on ${rpcUrl}: slot=${status.slot}`);
            try {
              const txRes = await fetch(rpcUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  method: 'getTransaction',
                  params: [
                    txHash,
                    {
                      encoding: 'jsonParsed',
                      commitment: SOLANA_CREDIT_COMMITMENT,
                      maxSupportedTransactionVersion: 0
                    }
                  ],
                  id: 1
                }),
                signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
              });
              const txData = await txRes.json();
              if (txData.result) {
                const tx = txData.result;
                if (tx.meta?.err) {
                  return {
                    confirmed: false,
                    amount: '0.00',
                    sender: '',
                    tokenAddress: expectedMint || '',
                    blockNumber: tx.slot
                  };
                }
                const extracted = extractSolanaTokenDelta(tx);
                return {
                  confirmed: true,
                  amount: extracted.amount,
                  sender: extracted.sender,
                  tokenAddress: extracted.tokenAddress,
                  blockNumber: tx.slot
                };
              }
            } catch {
              /* fall through to status-based finalized result below */
            }

            return {
              confirmed: true,
              amount: '0.00',
              sender: '',
              tokenAddress: expectedMint || '',
              blockNumber: typeof status.slot === 'number' ? status.slot : undefined
            };
          }
        } catch (err) {
          console.warn(
            `[SelfCustody] getSignatureStatuses failed on ${rpcUrl}:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      // Step 2: Fallback to getTransaction strictly at SOLANA_CREDIT_COMMITMENT ('finalized')
      for (const rpcUrl of rpcUrls) {
        try {
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'getTransaction',
              params: [
                txHash,
                {
                  encoding: 'jsonParsed',
                  commitment: SOLANA_CREDIT_COMMITMENT,
                  maxSupportedTransactionVersion: 0
                }
              ],
              id: 1
            }),
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
          });

          const data = await res.json();
          if (data.result) {
            const tx = data.result;
            const confirmed = Boolean(tx.meta && tx.meta.err === null);
            const extracted = extractSolanaTokenDelta(tx);

            console.log(
              `[SelfCustody] 🔍 Verified Solana tx ${txHash.slice(0, 20)}... on ${rpcUrl} (${SOLANA_CREDIT_COMMITMENT}): confirmed=${confirmed}, slot=${tx.slot}`
            );
            return {
              confirmed,
              amount: extracted.amount,
              sender: extracted.sender,
              tokenAddress: extracted.tokenAddress,
              blockNumber: tx.slot
            };
          }
        } catch (err) {
          console.warn(
            `[SelfCustody] Solana getTransaction verification failed on ${rpcUrl}:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      console.log(`[SelfCustody] 🔍 Tx ${txHash.slice(0, 20)}... not finalized/found on any Solana RPC`);
    }

    // Fail closed on any RPC/parse failure: confirmed:false with a zero amount.
    console.warn(`[SelfCustody] ⚠️ Could not verify transaction ${txHash.slice(0, 20)}... on ${chain} — returning unconfirmed (fail closed).`);
    return {
      confirmed: false,
      amount: '0.00',
      sender: '',
      tokenAddress: isEvm || isStellar ? '' : this.solanaUsdcMintAddress || '',
      blockNumber: undefined
    };
  }

  /**
   * Send stablecoins from a Kudi Privy wallet (user deposit wallet or central treasury)
   * to any external or treasury address across Solana, Stellar, and EVM chains.
   */
  async sendCrypto(params: {
    treasuryWalletId: string;
    toAddress: string;
    amountUSDC: number;
    chain: string;
    usdcMintAddress?: string;
    usdcContractAddress?: string;
    tokenDecimals?: number;
    evmOverride?: EvmChainOverride;
    fromAddress?: string;
    depositWalletId?: string;
    idempotencyKey?: string;
    feeUSDC?: number;
    feePayerAddress?: string;
    gasPaymentMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | 'USER_PAYS';
  }): Promise<{ txHash: string }> {
    const {
      treasuryWalletId,
      toAddress,
      amountUSDC,
      chain,
      usdcMintAddress,
      usdcContractAddress,
      evmOverride,
      fromAddress,
      depositWalletId,
      idempotencyKey,
      feeUSDC
    } = params;

    if (!this.appId || !this.appSecret || !treasuryWalletId) {
      const missing = {
        hasAppId: !!this.appId,
        hasAppSecret: !!this.appSecret,
        hasTreasuryWalletId: !!treasuryWalletId,
        treasuryWalletIdProvided: treasuryWalletId,
        chain
      };

      throw new Error(`[SelfCustody] Missing chain-send credentials: ${JSON.stringify(missing)}`);
    }

    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error(`[SelfCustody] Invalid transfer amountUSDC: ${amountUSDC}`);
    }

    const authHeader = `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`;
    const isTargetSolana = this.isSolanaChain(chain);
    const isTargetStellar = this.isStellarChain(chain);
    const isTargetEvm = !isTargetSolana && !isTargetStellar;

    // ── Branch 1: Stellar (CAP-15 Fee-Bump via @kudi/provider-stellar + Privy raw_sign) ──
    if (isTargetStellar) {
      const {
        StellarProvider,
        isValidStellarPublicKey
      } = await import('@kudi/provider-stellar');

      if (!isValidStellarPublicKey(toAddress)) {
        throw new Error(`[SelfCustody] Invalid Stellar destination public key: ${toAddress}`);
      }

      // Resolve source Stellar G... public key from explicit params or Privy wallet metadata
      let sourcePubkey = '';
      if (isValidStellarPublicKey(fromAddress)) {
        sourcePubkey = fromAddress.trim();
      } else if (isValidStellarPublicKey(depositWalletId)) {
        sourcePubkey = depositWalletId.trim();
      } else {
        // Look up the Stellar public key of treasuryWalletId from Privy
        const walletRes = await fetch(`https://api.privy.io/v1/wallets/${encodeURIComponent(treasuryWalletId)}`, {
          headers: {
            'privy-app-id': this.appId,
            Authorization: authHeader
          },
          signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
        });
        if (walletRes.ok) {
          const walletData = (await walletRes.json()) as { address?: string; data?: { address?: string } };
          const addr = walletData.address || walletData.data?.address || '';
          if (isValidStellarPublicKey(addr)) {
            sourcePubkey = addr;
          }
        }
      }

      if (!sourcePubkey) {
        throw new Error(
          '[SelfCustody] Stellar sendCrypto requires a valid G... source public key (fromAddress) for signing.'
        );
      }

      const stellarNetwork = this.getStellarNetwork();
      const usdcIssuer = (
        usdcContractAddress ||
        usdcMintAddress ||
        this.getStellarUsdcIssuer()
      ).trim();

      const stellar = new StellarProvider({
        gasWalletId: this.privyStellarGasWalletId || process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
        gasWalletPubkey: this.privyStellarGasWalletPubkey || process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
        network: stellarNetwork,
        horizonUrl: process.env.STELLAR_HORIZON_URL,
        horizonUrlFallback: process.env.STELLAR_HORIZON_URL_FALLBACK,
        privyAppId: this.appId,
        privyAppSecret: this.appSecret,
        usdcIssuer
      });

      const res = await stellar.executeSponsoredPayment({
        userWalletId: treasuryWalletId,
        userPubkey: sourcePubkey,
        toAddress: toAddress.trim(),
        amount: amountUSDC.toFixed(7),
        assetCode: 'USDC',
        assetIssuer: usdcIssuer
      });

      console.log(
        `[SelfCustody] ✅ Broadcast ${amountUSDC} USDC on stellar (${stellarNetwork}, fee-bump sponsored): ${res.feeBumpTxHash.slice(0, 20)}...`
      );
      return { txHash: res.feeBumpTxHash };
    }

    const gasPaymentMode = resolveGasPaymentMode(params.gasPaymentMode);
    const feeAmountUSDC = feeUSDC ?? USDC_FEE;

    let requestBody: Record<string, unknown>;
    let sponsorFlag = gasPaymentMode === 'PRIVY_SPONSOR';

    // Hoisted helpers — only populated by the Solana branch, referenced by blockhash-retry handler
    let fetchFreshBlockhash: (() => Promise<{ blockhash: Blockhash; lastValidBlockHeight: bigint }>) | null = null;
    let buildSerializedTx: ((blockhash: { blockhash: Blockhash; lastValidBlockHeight: bigint }) => string) | null = null;

    if (isTargetSolana) {
      const mintAddr = (usdcMintAddress || this.solanaUsdcMintAddress || '').trim();
      if (!mintAddr) {
        throw new Error('[SelfCustody] Solana USDC mint address is not configured.');
      }
      const tokenDecimals = params.tokenDecimals ?? 6;
      const signerAddrStr = (fromAddress || depositWalletId || this.solanaTreasuryAddress || '').trim();
      if (!signerAddrStr) {
        throw new Error('Solana signing address is not configured. Cannot build Solana transaction.');
      }

      // TREASURY_FEE_PAYER on Solana: when sending from a user deposit wallet (not treasury itself),
      // delegate to two-signer partial composition (treasury pays SOL fees, deposit wallet signs authority).
      const isSendingFromTreasury =
        (this.solanaTreasuryWalletId && treasuryWalletId === this.solanaTreasuryWalletId) ||
        (this.solanaTreasuryAddress && signerAddrStr === this.solanaTreasuryAddress.trim());

      if (gasPaymentMode === 'TREASURY_FEE_PAYER' && !isSendingFromTreasury) {
        return await this.solanaTreasuryFeePayer({
          depositWalletId: treasuryWalletId,
          depositWalletAddress: signerAddrStr,
          toAddress,
          amountUSDC,
          usdcMintAddress: mintAddr,
          tokenDecimals,
          feeUSDC: feeAmountUSDC,
          idempotencyKey
        });
      }

      const mintPubkey = solanaAddress(mintAddr as Address);
      const signerAddr = solanaAddress(signerAddrStr as Address);
      const recipientAddr = solanaAddress(toAddress as Address);

      const rpcUrl = this.rpcUrlSolana;
      if (!rpcUrl) {
        throw new Error('[SelfCustody] Solana RPC URL is not configured.');
      }
      const rpc = createSolanaRpc(rpcUrl);

      fetchFreshBlockhash = async () => {
        const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
        return { blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight };
      };

      const addrEncoder = getAddressEncoder();
      const SYSTEM_PROGRAM_ADDRESS = solanaAddress('11111111111111111111111111111111' as Address);

      const [derivedSourceAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(signerAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });

      let sourceAta = derivedSourceAta;
      let sourceAtaExists = false;
      try {
        const tokenAccountsRes = await rpc
          .getTokenAccountsByOwner(signerAddr, { mint: mintPubkey }, { encoding: 'jsonParsed' })
          .send();
        if (tokenAccountsRes.value?.[0]?.pubkey) {
          sourceAta = solanaAddress(tokenAccountsRes.value[0].pubkey as Address);
          const sourceAtaInfo = await rpc.getAccountInfo(sourceAta, { encoding: 'jsonParsed' }).send();
          if (sourceAtaInfo.value !== null) {
            sourceAtaExists = true;
          }
        }
      } catch {
        // Fall back to derived ATA check below
      }

      if (!sourceAtaExists) {
        throw new Error(
          `[SelfCustody] Source USDC token account not found for ${signerAddrStr}. Wallet has no USDC token account.`
        );
      }

      const [destAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(recipientAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });

      let destAtaExists = false;
      try {
        const destAtaInfo = await rpc.getAccountInfo(destAta, { encoding: 'jsonParsed' }).send();
        if (destAtaInfo.value !== null) {
          destAtaExists = true;
        }
      } catch {
        // Fall back to CreateIdempotent ATA instruction if check fails
      }

      const amountRaw = parseTokenUnits(amountUSDC, tokenDecimals);
      const feeRaw = feeAmountUSDC > 0 ? parseTokenUnits(feeAmountUSDC, tokenDecimals) : BigInt(0);

      // Only append transferToTreasuryIx when feeUSDC > 0 AND recipient is NOT already the treasury address
      const treasuryAddrStr = (this.solanaTreasuryAddress || '').trim();
      const includeTreasuryFee =
        feeRaw > BigInt(0) &&
        Boolean(treasuryAddrStr) &&
        toAddress.trim() !== treasuryAddrStr;

      let treasuryAddr: Address | null = null;
      let treasuryAta: Address | null = null;
      let treasuryAtaExists = true;

      if (includeTreasuryFee) {
        treasuryAddr = solanaAddress(treasuryAddrStr as Address);
        const [derivedTreasuryAta] = await getProgramDerivedAddress({
          programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
          seeds: [
            addrEncoder.encode(treasuryAddr),
            addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
            addrEncoder.encode(mintPubkey)
          ]
        });
        treasuryAta = derivedTreasuryAta;
        treasuryAtaExists = false;
        try {
          const treasuryAtaInfo = await rpc.getAccountInfo(treasuryAta, { encoding: 'jsonParsed' }).send();
          if (treasuryAtaInfo.value !== null) {
            treasuryAtaExists = true;
          }
        } catch {
          // Conservatively include CreateIdempotent
        }
      }

      const feePayerAddr = signerAddr; // single-signer path

      const transferToRecipientIx = getTransferCheckedInstruction({
        source: sourceAta,
        mint: mintPubkey,
        destination: destAta,
        authority: signerAddr,
        amount: amountRaw,
        decimals: tokenDecimals
      });

      const transferToTreasuryIx =
        includeTreasuryFee && treasuryAta
          ? getTransferCheckedInstruction({
              source: sourceAta,
              mint: mintPubkey,
              destination: treasuryAta,
              authority: signerAddr,
              amount: feeRaw,
              decimals: tokenDecimals
            })
          : null;

      // Fetch blockhash as LATE as possible (after all slow RPC lookups)
      const latestBlockhash = await fetchFreshBlockhash();

      buildSerializedTx = (blockhash: { blockhash: Blockhash; lastValidBlockHeight: bigint }): string => {
        const instructions: any[] = [];

        if (!destAtaExists) {
          instructions.push({
            programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
            accounts: [
              { address: feePayerAddr, role: 3 as const },
              { address: destAta, role: 1 as const },
              { address: recipientAddr, role: 0 as const },
              { address: mintPubkey, role: 0 as const },
              { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const },
              { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
            ],
            data: new Uint8Array([1]) // CreateIdempotent
          });
        }

        if (includeTreasuryFee && !treasuryAtaExists && treasuryAta && treasuryAddr) {
          instructions.push({
            programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
            accounts: [
              { address: feePayerAddr, role: 3 as const },
              { address: treasuryAta, role: 1 as const },
              { address: treasuryAddr, role: 0 as const },
              { address: mintPubkey, role: 0 as const },
              { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const },
              { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
            ],
            data: new Uint8Array([1]) // CreateIdempotent
          });
        }

        instructions.push(transferToRecipientIx);
        if (transferToTreasuryIx) {
          instructions.push(transferToTreasuryIx);
        }

        let txMsg = pipe(
          createTransactionMessage({ version: 0 as const }),
          (tx) => setTransactionMessageFeePayer(feePayerAddr, tx),
          (tx) => setTransactionMessageLifetimeUsingBlockhash(blockhash, tx)
        ) as any;
        for (const ix of instructions) {
          txMsg = appendTransactionMessageInstruction(ix, txMsg) as any;
        }
        return this.compileUnsignedBase64(txMsg);
      };

      if (!destAtaExists) {
        console.log(
          `[SelfCustody] ℹ️ Recipient ATA does not exist — including CreateIdempotent ATA instruction.`
        );
      }
      if (includeTreasuryFee && !treasuryAtaExists) {
        console.log(
          `[SelfCustody] ℹ️ Treasury ATA does not exist — including CreateIdempotent ATA instruction.`
        );
      }

      sponsorFlag = gasPaymentMode === 'PRIVY_SPONSOR' && Boolean(this.privySolanaGasWalletId);
      const userPaysFlag = gasPaymentMode === 'USER_PAYS' || (gasPaymentMode === 'TREASURY_FEE_PAYER' && isSendingFromTreasury);

      requestBody = {
        method: 'signAndSendTransaction',
        caip2: this.solanaCaip2,
        ...(sponsorFlag
          ? {
              sponsor: true,
              gasWalletId: this.privySolanaGasWalletId,
              gasWalletPubkey: this.privySolanaGasWalletPubkey
            }
          : {}),
        ...(userPaysFlag ? { sponsor: false } : {}),
        params: { transaction: buildSerializedTx(latestBlockhash), encoding: 'base64' }
      };
    } else if (isTargetEvm) {
      // Dynamic EVM: ERC-20 transfer(address,uint256) or EIP-2612 permit+transferFrom in TREASURY_FEE_PAYER mode
      const evmChainId = evmOverride?.chainId ?? this.monadChainId;
      const contract = (evmOverride?.tokenAddress || usdcContractAddress || this.ausdTokenAddress || '').trim();
      if (!contract) {
        throw new Error(`[SelfCustody] EVM token contract address is not configured for chain ${chain}.`);
      }
      const tokenDecimals = evmOverride?.tokenDecimals ?? params.tokenDecimals ?? 6;
      const depositEvmAddress = (fromAddress || depositWalletId || '').trim();

      const isSendingFromEvmTreasury =
        (this.evmTreasuryWalletId && treasuryWalletId === this.evmTreasuryWalletId) ||
        (this.evmTreasuryAddress &&
          depositEvmAddress.toLowerCase() === this.evmTreasuryAddress.trim().toLowerCase());

      if (gasPaymentMode === 'TREASURY_FEE_PAYER' && !isSendingFromEvmTreasury) {
        if (!this.evmTreasuryWalletId || !depositEvmAddress || !depositEvmAddress.startsWith('0x')) {
          throw new Error(
            `[SelfCustody] TREASURY_FEE_PAYER on EVM (${chain}) requires KUDI_EVM_TREASURY_WALLET_ID and a 0x depositWalletAddress (fromAddress). Refusing silent fallback to USER_PAYS.`
          );
        }
        return await this.evmPermitAndSweep({
          depositWalletId: treasuryWalletId,
          depositWalletAddress: depositEvmAddress,
          toAddress,
          amountUSDC,
          usdcContractAddress: contract,
          chain,
          evmOverride: {
            chainId: evmChainId,
            rpcUrl: evmOverride?.rpcUrl || this.rpcUrlDefault,
            tokenAddress: contract,
            tokenDecimals
          }
        });
      }

      const amountWei = parseTokenUnits(amountUSDC, tokenDecimals).toString(16).padStart(64, '0');
      const recipientPadded = toAddress.replace(/^0x/i, '').padStart(64, '0');
      // ERC-20 transfer(address,uint256) = selector 0xa9059cbb
      const data = `0xa9059cbb${recipientPadded}${amountWei}`;
      requestBody = {
        method: 'eth_sendTransaction',
        caip2: `eip155:${evmChainId}`,
        ...(sponsorFlag ? { sponsor: true } : {}),
        params: {
          transaction: {
            to: contract,
            data,
            value: '0x0'
          }
        }
      };
    } else {
      throw new Error(`[SelfCustody] Unsupported chain: ${chain}`);
    }

    // Helper to send requestBody to Privy and handle gas-sponsorship fallback
    const sendToPrivy = async (body: Record<string, unknown>): Promise<Response> => {
      let res = await fetch(`https://api.privy.io/v1/wallets/${treasuryWalletId}/rpc`, {
        method: 'POST',
        headers: {
          'privy-app-id': this.appId,
          Authorization: authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(PRIVY_TIMEOUT_MS)
      });

      if (!res.ok) {
        const errText = await res.text();
        // Retry without sponsor flag if Privy dashboard has gas sponsorship disabled
        if (sponsorFlag && errText.includes('Gas sponsorship is not configured')) {
          console.warn('[SelfCustody] ℹ️ Privy gas sponsorship not enabled in dashboard; retrying without sponsor flag...');
          const { sponsor: _omitted, ...bodyWithoutSponsor } = body;
          res = await fetch(`https://api.privy.io/v1/wallets/${treasuryWalletId}/rpc`, {
            method: 'POST',
            headers: {
              'privy-app-id': this.appId,
              Authorization: authHeader,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(bodyWithoutSponsor),
            signal: AbortSignal.timeout(PRIVY_TIMEOUT_MS)
          });
        }
        if (!res.ok) {
          const finalErrText = await res.text().catch(() => '');
          throw new Error(`Privy RPC error ${res.status}: ${finalErrText || errText}`);
        }
      }
      return res;
    };

    try {
      let res: Response;

      try {
        res = await sendToPrivy(requestBody);
      } catch (firstErr: any) {
        const isBlockhashError =
          firstErr?.message?.includes('Blockhash not found') ||
          firstErr?.message?.includes('blockhash not found') ||
          firstErr?.message?.includes('BlockhashNotFound') ||
          firstErr?.message?.includes('block hash not found');

        if (isTargetSolana && isBlockhashError && fetchFreshBlockhash && buildSerializedTx) {
          console.warn('[SelfCustody] ⚠️ Privy blockhash rejected — fetching fresh blockhash and rebuilding tx (1 retry)...');
          try {
            const freshHash = await fetchFreshBlockhash();
            const freshTx = buildSerializedTx(freshHash);
            const retryBody = { ...requestBody, params: { transaction: freshTx, encoding: 'base64' } };
            res = await sendToPrivy(retryBody);
            console.log('[SelfCustody] ✅ Blockhash retry succeeded with fresh hash.');
          } catch (retryErr: any) {
            console.error('[SelfCustody] ❌ Blockhash retry also failed:', retryErr?.message);
            throw retryErr;
          }
        } else {
          throw firstErr;
        }
      }

      const data = (await res.json()) as any;
      const txHash = data.data?.hash || data.hash || data.data?.signature || data.signature || data.result;

      if (!txHash) {
        throw new Error(
          `Privy RPC returned success but no transaction hash/signature was found in response: ${JSON.stringify(data)}`
        );
      }

      console.log(
        `[SelfCustody] ✅ Broadcast ${amountUSDC} USDC on ${chain}${sponsorFlag ? ' (gas sponsored)' : ''}: ${txHash.slice(0, 20)}...`
      );
      return { txHash };
    } catch (err: any) {
      console.error(`[SelfCustody] ❌ Privy broadcast failed: ${err?.message || err}`);
      throw err;
    }
  }

  /**
   * Resolve the treasury EVM address: explicit env first, else the address of
   * the configured Privy EVM server wallet (fetched once and cached).
   */
  private async getEvmTreasuryAddress(): Promise<string> {
    if (this.evmTreasuryAddress) return this.evmTreasuryAddress;
    if (this.cachedEvmTreasuryAddress) return this.cachedEvmTreasuryAddress;
    if (!this.evmTreasuryWalletId) {
      throw new Error(
        '[SelfCustody] EVM treasury address unresolved: set KUDI_TREASURY_EVM_ADDRESS or KUDI_EVM_TREASURY_WALLET_ID.'
      );
    }
    const res = await fetch(`https://api.privy.io/v1/wallets/${this.evmTreasuryWalletId}`, {
      headers: {
        'privy-app-id': this.appId,
        Authorization: `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`
      }
    });
    if (!res.ok) {
      throw new Error(`[SelfCustody] Could not resolve EVM treasury address from Privy wallet ${this.evmTreasuryWalletId}: ${res.status}`);
    }
    const data = await res.json() as any;
    const address = data.address || data.data?.address;
    if (!address) throw new Error('[SelfCustody] Privy wallet lookup returned no address for EVM treasury.');
    this.cachedEvmTreasuryAddress = address;
    return address;
  }

  /** Compile an unsigned @solana/kit transaction message to Privy wire format. */
  private compileUnsignedBase64(txMessage: any): string {
    const compiled = compileTransaction(txMessage);
    const msgBytes = compiled.messageBytes as unknown as Uint8Array;
    const numSigs = Object.keys(compiled.signatures).length || 1;
    const wireBytes = new Uint8Array(1 + (numSigs * 64) + msgBytes.length);
    wireBytes[0] = numSigs;
    wireBytes.set(msgBytes, 1 + (numSigs * 64));
    return Buffer.from(wireBytes).toString('base64');
  }

  private privyRpc(walletId: string, body: Record<string, unknown>): Promise<Response> {
    return fetch(`https://api.privy.io/v1/wallets/${walletId}/rpc`, {
      method: 'POST',
      headers: {
        'privy-app-id': this.appId,
        Authorization: `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PRIVY_TIMEOUT_MS)
    });
  }

  // ─── TREASURY_FEE_PAYER: Solana ─────────────────────────────────────────────
  //
  // Two sequential Privy signTransaction calls (no broadcast), then one
  // self-broadcast via the Solana RPC. The deposit wallet signs as token
  // authority; the treasury wallet signs as fee payer.
  private async solanaTreasuryFeePayer(params: {
    depositWalletId: string;
    depositWalletAddress: string;
    toAddress: string;
    amountUSDC: number;
    usdcMintAddress: string;
    tokenDecimals?: number;
    feeUSDC?: number;
    idempotencyKey?: string;
  }): Promise<{ txHash: string }> {
    const {
      depositWalletId,
      depositWalletAddress,
      toAddress,
      amountUSDC,
      usdcMintAddress,
      tokenDecimals = 6,
      feeUSDC = 0
    } = params;

    if (!this.solanaTreasuryAddress || !this.solanaTreasuryWalletId) {
      throw new Error(
        '[SelfCustody] solanaTreasuryFeePayer: KUDI_TREASURY_SOLANA_ADDRESS / KUDI_SOLANA_TREASURY_WALLET_ID not configured.'
      );
    }
    if (!depositWalletAddress) {
      throw new Error('[SelfCustody] solanaTreasuryFeePayer: depositWalletAddress is required (fromAddress param).');
    }
    const rpcUrl = this.rpcUrlSolana;
    if (!rpcUrl) {
      throw new Error('[SelfCustody] solanaTreasuryFeePayer: Solana RPC URL is not configured.');
    }

    const rpc = createSolanaRpc(rpcUrl);
    const addrEncoder = getAddressEncoder();
    const SYSTEM_PROGRAM_ADDRESS = solanaAddress('11111111111111111111111111111111' as Address);

    const mintPubkey = solanaAddress(usdcMintAddress as Address);
    const depositAddr = solanaAddress(depositWalletAddress as Address);
    const treasuryAddr = solanaAddress(this.solanaTreasuryAddress as Address);
    const recipientAddr = solanaAddress(toAddress as Address);

    // Derive deposit-wallet source ATA (lookup first, derive as fallback)
    const [derivedSourceAta] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        addrEncoder.encode(depositAddr),
        addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
        addrEncoder.encode(mintPubkey)
      ]
    });
    let sourceAta = derivedSourceAta;
    try {
      const res = await rpc
        .getTokenAccountsByOwner(depositAddr, { mint: mintPubkey }, { encoding: 'jsonParsed' })
        .send();
      if (res.value?.[0]?.pubkey) sourceAta = solanaAddress(res.value[0].pubkey as Address);
    } catch {
      /* fall through to derived */
    }

    // Derive / check destination ATA
    const [destAta] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        addrEncoder.encode(recipientAddr),
        addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
        addrEncoder.encode(mintPubkey)
      ]
    });
    let destAtaExists = false;
    try {
      const info = await rpc.getAccountInfo(destAta, { encoding: 'jsonParsed' }).send();
      if (info.value !== null) destAtaExists = true;
    } catch {
      /* assume absent */
    }

    const amountRaw = parseTokenUnits(amountUSDC, tokenDecimals);
    const feeRaw = feeUSDC > 0 ? parseTokenUnits(feeUSDC, tokenDecimals) : BigInt(0);
    const includeTreasuryFee =
      feeRaw > BigInt(0) && toAddress.trim() !== this.solanaTreasuryAddress.trim();

    let treasuryAta: Address | null = null;
    let treasuryAtaExists = true;
    if (includeTreasuryFee) {
      const [derivedTreasuryAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(treasuryAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });
      treasuryAta = derivedTreasuryAta;
      treasuryAtaExists = false;
      try {
        const info = await rpc.getAccountInfo(treasuryAta, { encoding: 'jsonParsed' }).send();
        if (info.value !== null) treasuryAtaExists = true;
      } catch {
        /* assume absent */
      }
    }

    const depositAuthoritySigner = createNoopSigner(depositAddr);
    const transferIx = getTransferCheckedInstruction({
      source: sourceAta,
      mint: mintPubkey,
      destination: destAta,
      authority: depositAuthoritySigner,
      amount: amountRaw,
      decimals: tokenDecimals
    });

    const instructions: any[] = [];
    if (!destAtaExists) {
      instructions.push({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: [
          { address: treasuryAddr, role: 3 as const },
          { address: destAta, role: 1 as const },
          { address: recipientAddr, role: 0 as const },
          { address: mintPubkey, role: 0 as const },
          { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const },
          { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
        ],
        data: new Uint8Array([1]) // CreateIdempotent
      });
    }
    if (includeTreasuryFee && !treasuryAtaExists && treasuryAta) {
      instructions.push({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: [
          { address: treasuryAddr, role: 3 as const },
          { address: treasuryAta, role: 1 as const },
          { address: treasuryAddr, role: 0 as const },
          { address: mintPubkey, role: 0 as const },
          { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const },
          { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
        ],
        data: new Uint8Array([1]) // CreateIdempotent
      });
    }
    instructions.push(transferIx);
    if (includeTreasuryFee && treasuryAta) {
      instructions.push(
        getTransferCheckedInstruction({
          source: sourceAta,
          mint: mintPubkey,
          destination: treasuryAta,
          authority: depositAuthoritySigner,
          amount: feeRaw,
          decimals: tokenDecimals
        })
      );
    }

    // Fetch blockhash late (after slow RPC lookups are done)
    const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();

    let txMessage: any = pipe(
      createTransactionMessage({ version: 0 as const }),
      (tx: any) => setTransactionMessageFeePayer(treasuryAddr, tx),
      (tx: any) => setTransactionMessageLifetimeUsingBlockhash(bh, tx)
    );
    for (const ix of instructions) {
      txMessage = appendTransactionMessageInstruction(ix, txMessage);
    }

    // Step 1: treasury signs as fee payer
    const unsignedBase64 = this.compileUnsignedBase64(txMessage);
    const step1Res = await this.privyRpc(this.solanaTreasuryWalletId, {
      method: 'signTransaction',
      params: { transaction: unsignedBase64, encoding: 'base64' }
    });
    if (!step1Res.ok) {
      const txt = await step1Res.text();
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: treasury signTransaction failed (${step1Res.status}): ${txt}`);
    }
    const step1Data = (await step1Res.json()) as any;
    const partiallySignedBase64: string =
      step1Data?.data?.signed_transaction ||
      step1Data?.data?.transaction ||
      step1Data?.transaction ||
      step1Data?.data?.signedTransaction ||
      step1Data?.signedTransaction;
    if (!partiallySignedBase64) {
      throw new Error(
        `[SelfCustody] solanaTreasuryFeePayer: treasury signTransaction returned no transaction bytes: ${JSON.stringify(step1Data)}`
      );
    }

    // Step 2: deposit wallet signs as token authority
    const step2Res = await this.privyRpc(depositWalletId, {
      method: 'signTransaction',
      params: { transaction: partiallySignedBase64, encoding: 'base64' }
    });
    if (!step2Res.ok) {
      const txt = await step2Res.text();
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: deposit signTransaction failed (${step2Res.status}): ${txt}`);
    }
    const step2Data = (await step2Res.json()) as any;
    const fullySignedBase64: string =
      step2Data?.data?.signed_transaction ||
      step2Data?.data?.transaction ||
      step2Data?.transaction ||
      step2Data?.data?.signedTransaction ||
      step2Data?.signedTransaction;
    if (!fullySignedBase64) {
      throw new Error(
        `[SelfCustody] solanaTreasuryFeePayer: deposit signTransaction returned no transaction bytes: ${JSON.stringify(step2Data)}`
      );
    }

    // Step 3: self-broadcast via Solana RPC (sendRawTransaction)
    const broadcastRes = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'sendRawTransaction',
        params: [fullySignedBase64, { encoding: 'base64', preflightCommitment: 'confirmed' }]
      }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
    });
    const broadcastData = (await broadcastRes.json()) as any;
    if (broadcastData.error) {
      throw new Error(
        `[SelfCustody] solanaTreasuryFeePayer: sendRawTransaction failed: ${JSON.stringify(broadcastData.error)}`
      );
    }
    const txHash: string = broadcastData.result;
    if (!txHash) {
      throw new Error(
        `[SelfCustody] solanaTreasuryFeePayer: sendRawTransaction returned no signature: ${JSON.stringify(broadcastData)}`
      );
    }
    console.log(
      `[SelfCustody] ✅ TREASURY_FEE_PAYER sweep on solana — treasury paid fees, deposit wallet signed authority: ${txHash.slice(0, 20)}...`
    );
    return { txHash };
  }

  // ─── TREASURY_FEE_PAYER: Dynamic EVM (EIP-2612 permit + direct transferFrom) ─
  //
  // Deposit wallet signs an EIP-712 Permit with `spender = treasuryAddress`
  // (off-chain, zero gas, zero Multicall3 msg.sender mismatch or MEV exposure).
  // Treasury wallet then submits `token.permit(...)` directly, confirms it on-chain,
  // and submits `token.transferFrom(depositWalletAddress, toAddress, amountWei)`
  // directly (so msg.sender === treasuryAddress === spender on any EVM chain).
  private async evmPermitAndSweep(params: {
    depositWalletId: string;
    depositWalletAddress: string;
    toAddress: string;
    amountUSDC: number;
    usdcContractAddress: string;
    chain?: string;
    evmOverride?: EvmChainOverride;
  }): Promise<{ txHash: string }> {
    const {
      depositWalletId,
      depositWalletAddress,
      toAddress,
      amountUSDC,
      usdcContractAddress,
      chain = 'monad',
      evmOverride
    } = params;

    const treasuryAddress = await this.getEvmTreasuryAddress();
    if (!this.evmTreasuryWalletId) {
      throw new Error('[SelfCustody] evmPermitAndSweep: KUDI_EVM_TREASURY_WALLET_ID not configured.');
    }
    if (!depositWalletAddress) {
      throw new Error('[SelfCustody] evmPermitAndSweep: depositWalletAddress is required (fromAddress param).');
    }

    const evmChainId = evmOverride?.chainId ?? this.monadChainId;
    const evmRpcUrl = evmOverride?.rpcUrl || this.rpcUrlDefault;
    const tokenDecimals = evmOverride?.tokenDecimals ?? 6;
    if (!evmRpcUrl) {
      throw new Error(`[SelfCustody] evmPermitAndSweep: EVM RPC URL is not configured for chain ${chain}.`);
    }
    if (!Number.isInteger(evmChainId) || evmChainId <= 0) {
      throw new Error(`[SelfCustody] evmPermitAndSweep: invalid EVM chainId (${evmChainId}) for chain ${chain}.`);
    }

    const amountWei = parseTokenUnits(amountUSDC, tokenDecimals);

    const ethCall = async (data: string): Promise<string | null> => {
      const res = await fetch(evmRpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: [{ to: usdcContractAddress, data }, 'latest']
        }),
        signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
      });
      const json = (await res.json()) as { result?: string; error?: unknown };
      if (json.error) {
        throw new Error(`eth_call failed: ${JSON.stringify(json.error)}`);
      }
      return json.result ?? null;
    };

    // ── 1. Read nonce + optional EIP-712 name()/version() from token contract ─
    // nonces(address) = 0x7ecebe00 | name() = 0x06fdde03 | version() = 0x54fd4d50
    const nonceCalldata = `0x7ecebe00${depositWalletAddress.replace(/^0x/i, '').padStart(64, '0')}`;
    const nonceHex = await ethCall(nonceCalldata);
    const nonce = BigInt(nonceHex && nonceHex !== '0x' ? nonceHex : '0x0');

    let onChainName: string | null = null;
    let onChainVersion: string | null = null;
    if (!process.env.EIP712_TOKEN_NAME) {
      try {
        onChainName = decodeAbiString(await ethCall('0x06fdde03'));
      } catch {
        // Fall back to default below
      }
    }
    if (!process.env.EIP712_TOKEN_VERSION) {
      try {
        onChainVersion = decodeAbiString(await ethCall('0x54fd4d50'));
      } catch {
        // Some EIP-2612 tokens do not expose version()
      }
    }

    const eip712Name = process.env.EIP712_TOKEN_NAME || onChainName || 'USDC';
    const eip712Version = process.env.EIP712_TOKEN_VERSION || onChainVersion || '2';

    // ── 2. Build EIP-712 Permit message (spender = treasuryAddress) ───────────
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const typedData = {
      domain: {
        name: eip712Name,
        version: eip712Version,
        chainId: evmChainId,
        verifyingContract: usdcContractAddress
      },
      types: {
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' }
        ]
      },
      primaryType: 'Permit',
      message: {
        owner: depositWalletAddress,
        spender: treasuryAddress,
        value: amountWei.toString(),
        nonce: nonce.toString(),
        deadline: deadline.toString()
      }
    };

    // ── 3. Sign permit off-chain with DEPOSIT wallet (zero gas) ──────────────
    const signRes = await this.privyRpc(depositWalletId, {
      method: 'eth_signTypedData_v4',
      caip2: `eip155:${evmChainId}`,
      params: { typed_data: typedData }
    });
    if (!signRes.ok) {
      const txt = await signRes.text();
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: deposit signTypedData failed (${signRes.status}): ${txt}`
      );
    }
    const signData = (await signRes.json()) as any;
    const signature: string = signData?.data?.signature || signData?.signature || signData?.result;
    if (!signature || signature.length < 130) {
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: deposit signTypedData returned no/short signature: ${JSON.stringify(signData)}`
      );
    }

    const sig = signature.startsWith('0x') ? signature.slice(2) : signature;
    const r = sig.slice(0, 64).padStart(64, '0');
    const s = sig.slice(64, 128).padStart(64, '0');
    let v = parseInt(sig.slice(128, 130), 16);
    if (v < 27) v += 27;

    const padAddr = (a: string): string => a.replace(/^0x/i, '').padStart(64, '0');
    const padUint = (n: bigint | number): string => BigInt(n).toString(16).padStart(64, '0');

    // ── 4. Treasury submits permit() directly (no Multicall3 msg.sender mismatch) ──
    const permitCalldata =
      '0xd505accf' +
      padAddr(depositWalletAddress) +
      padAddr(treasuryAddress) +
      padUint(amountWei) +
      padUint(deadline) +
      padUint(v) +
      r +
      s;

    const permitRes = await this.privyRpc(this.evmTreasuryWalletId, {
      method: 'eth_sendTransaction',
      caip2: `eip155:${evmChainId}`,
      params: { transaction: { to: usdcContractAddress, data: permitCalldata, value: '0x0' } }
    });
    if (!permitRes.ok) {
      const txt = await permitRes.text();
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: treasury permit() failed (${permitRes.status}): ${txt}`
      );
    }
    const permitData = (await permitRes.json()) as any;
    const permitTxHash: string = permitData?.data?.hash || permitData?.hash || permitData?.result;
    if (!permitTxHash) {
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: treasury permit() returned no hash: ${JSON.stringify(permitData)}`
      );
    }

    const permitConfirmed = await this.waitForConfirmation(permitTxHash, chain, 90_000, evmRpcUrl);
    if (!permitConfirmed) {
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: permit tx ${permitTxHash} did not confirm before timeout on ${chain}.`
      );
    }

    // ── 5. Treasury submits transferFrom() directly (msg.sender === treasuryAddress) ──
    const transferFromCalldata =
      '0x23b872dd' +
      padAddr(depositWalletAddress) +
      padAddr(toAddress) +
      padUint(amountWei);

    const txRes = await this.privyRpc(this.evmTreasuryWalletId, {
      method: 'eth_sendTransaction',
      caip2: `eip155:${evmChainId}`,
      params: { transaction: { to: usdcContractAddress, data: transferFromCalldata, value: '0x0' } }
    });
    if (!txRes.ok) {
      const txt = await txRes.text();
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: treasury transferFrom() failed (${txRes.status}): ${txt}`
      );
    }
    const txData = (await txRes.json()) as any;
    const txHash: string = txData?.data?.hash || txData?.hash || txData?.result;
    if (!txHash) {
      throw new Error(
        `[SelfCustody] evmPermitAndSweep: treasury transferFrom() returned no hash: ${JSON.stringify(txData)}`
      );
    }
    console.log(
      `[SelfCustody] ✅ TREASURY_FEE_PAYER sweep on ${chain} (eip155:${evmChainId}) — direct permit+transferFrom, treasury paid gas: ${txHash.slice(0, 20)}...`
    );
    return { txHash };
  }

  /**
   * Treasury gas drip: fund a deposit wallet's NATIVE balance from treasury so
   * it can pay its own transaction fees.
   *
   * - Guards Stellar: Stellar uses CAP-15 Fee-Bump / CAP-33 sponsored reserves, NEVER native gas drips.
   * - Applies chain-safe EVM drip amounts/caps via `resolveEvmDripConfig` so high-value
   *   ETH chains (Ethereum mainnet, Base, Arbitrum, Optimism) never receive 0.005 ETH unless explicitly configured.
   */
  async dripNativeGas(params: {
    toAddress: string;
    chain: string;
    force?: boolean;
    evmOverride?: EvmChainOverride;
  }): Promise<{
    dripped: boolean;
    txHash?: string;
    amountNative?: number;
    chain?: 'solana' | 'monad' | 'stellar';
    toAddress?: string;
    drip?: GasDripReceipt;
    confirmed?: boolean;
  }> {
    const { toAddress, chain, force, evmOverride } = params;

    if (this.isStellarChain(chain, toAddress)) {
      throw new Error(
        '[SelfCustody] Native gas drip is unsupported for Stellar. Stellar uses CAP-15 Fee-Bump transactions and CAP-33 sponsored reserves instead of EVM/SOL native drips.'
      );
    }

    const isSolana = this.isSolanaChain(chain);
    const dripChain: 'solana' | 'monad' | 'stellar' = isSolana ? 'solana' : 'monad';
    const tuning = getDripTuning();
    const evmChainId = evmOverride?.chainId ?? this.monadChainId;
    const evmDrip = !isSolana ? resolveEvmDripConfig(chain, evmChainId, tuning) : null;
    const minBalance = isSolana ? tuning.solMinBalance : evmDrip!.minBalance;
    const dripAmount = isSolana ? tuning.solDripAmount : evmDrip!.dripAmount;

    if (!Number.isFinite(dripAmount) || dripAmount <= 0) {
      throw new Error(`[SelfCustody] Refusing to drip non-positive native gas amount (${dripAmount}) on ${chain}.`);
    }

    const current = Number(await this.getWalletBalance(toAddress, chain, undefined, undefined, evmOverride?.rpcUrl));
    if (!force && Number.isFinite(current) && current >= minBalance) {
      return { dripped: false };
    }

    if (isSolana) {
      if (!this.solanaTreasuryAddress || !this.solanaTreasuryWalletId) {
        throw new Error(
          '[SelfCustody] Cannot drip SOL: KUDI_TREASURY_SOLANA_ADDRESS / KUDI_SOLANA_TREASURY_WALLET_ID not configured.'
        );
      }
      const rpcUrl = this.rpcUrlSolana;
      if (!rpcUrl) {
        throw new Error('[SelfCustody] Cannot drip SOL: Solana RPC URL is not configured.');
      }
      const fromAddr = solanaAddress(this.solanaTreasuryAddress as Address);
      const toAddr = solanaAddress(toAddress as Address);
      const lamports = parseTokenUnits(dripAmount, 9);
      // SystemProgram.transfer (index 2): u32 LE discriminator + u64 LE lamports.
      const data = new Uint8Array(12);
      const view = new DataView(data.buffer);
      view.setUint32(0, 2, true);
      view.setBigUint64(4, lamports, true);
      const transferIx = {
        programAddress: solanaAddress('11111111111111111111111111111111' as Address),
        accounts: [
          { address: fromAddr, role: 3 as const },
          { address: toAddr, role: 1 as const }
        ],
        data
      };
      const rpc = createSolanaRpc(rpcUrl);
      let res: Response | null = null;
      let lastErrText = '';
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
        const txMessage = pipe(
          createTransactionMessage({ version: 0 as const }),
          (tx) => setTransactionMessageFeePayer(fromAddr, tx),
          (tx) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, tx),
          (tx) => appendTransactionMessageInstruction(transferIx, tx)
        );
        res = await this.privyRpc(this.solanaTreasuryWalletId, {
          method: 'signAndSendTransaction',
          caip2: this.solanaCaip2,
          params: { transaction: this.compileUnsignedBase64(txMessage), encoding: 'base64' }
        });
        if (res.ok) break;
        lastErrText = (await res.text()).slice(0, 300);
        const staleHash = lastErrText.toLowerCase().includes('blockhash not found');
        if (!staleHash || attempt === 2) {
          throw new Error(`[SelfCustody] Treasury SOL drip failed: ${res.status} ${lastErrText}`);
        }
        console.log('[SelfCustody] 🔄 Drip broadcast hit stale blockhash, retrying once with a fresh hash...');
      }
      if (!res || !res.ok) {
        throw new Error(`[SelfCustody] Treasury SOL drip failed: ${res?.status} ${lastErrText}`);
      }
      const data2 = (await res.json()) as any;
      const txHash = data2.data?.signature || data2.signature || data2.data?.hash || data2.hash || data2.result;
      if (!txHash) throw new Error('[SelfCustody] Treasury SOL drip returned no signature.');
      console.log(`[SelfCustody] 💧 Dripped ${dripAmount} SOL treasury → deposit wallet for gas: ${String(txHash).slice(0, 20)}...`);
      const confirmed = await this.waitForConfirmation(txHash, 'solana');
      if (!confirmed) {
        console.warn(`[SelfCustody] ⏰ Treasury SOL drip ${String(txHash).slice(0, 20)}... broadcast but NOT confirmed before timeout (persist as TIMEOUT).`);
      }
      const drip: GasDripReceipt = { txHash, amountNative: dripAmount, chain: dripChain, toAddress };
      return { dripped: true, txHash, amountNative: dripAmount, chain: dripChain, toAddress, drip, confirmed };
    }

    // EVM native transfer: treasury signs its own tx using chain-safe drip amount/cap
    await this.getEvmTreasuryAddress();
    const dripWei = parseTokenUnits(dripAmount, 18);
    const res = await this.privyRpc(this.evmTreasuryWalletId, {
      method: 'eth_sendTransaction',
      caip2: `eip155:${evmChainId}`,
      params: { transaction: { to: toAddress, value: `0x${dripWei.toString(16)}` } }
    });
    if (!res.ok) {
      throw new Error(
        `[SelfCustody] Treasury ${evmDrip!.nativeSymbol} drip failed on ${chain}: ${res.status} ${(await res.text()).slice(0, 300)}`
      );
    }
    const data3 = (await res.json()) as any;
    const txHash = data3.data?.hash || data3.hash || data3.result;
    if (!txHash) throw new Error(`[SelfCustody] Treasury ${evmDrip!.nativeSymbol} drip returned no hash.`);
    console.log(
      `[SelfCustody] 💧 Dripped ${dripAmount} ${evmDrip!.nativeSymbol} on ${chain} (eip155:${evmChainId}) treasury → deposit wallet: ${String(txHash).slice(0, 20)}...`
    );
    const confirmed = await this.waitForConfirmation(txHash, chain, undefined, evmOverride?.rpcUrl);
    if (!confirmed) {
      console.warn(`[SelfCustody] ⏰ Treasury native drip ${String(txHash).slice(0, 20)}... broadcast but NOT confirmed before timeout (persist as TIMEOUT).`);
    }
    const drip: GasDripReceipt = { txHash, amountNative: dripAmount, chain: dripChain, toAddress };
    return { dripped: true, txHash, amountNative: dripAmount, chain: dripChain, toAddress, drip, confirmed };
  }

  /**
   * Sponsored transaction send with strictly classified gas drip fallback.
   *
   * Uses `classifySweepFailure` so ONLY genuine `GAS` failures may trigger `dripNativeGas`:
   * - `BLOCKHASH`: retried once WITHOUT dripping.
   * - `TOKEN` / `OTHER`: NEVER drips — rethrows original error immediately.
   * - Stellar: NEVER drips (uses CAP-15 Fee-Bump / CAP-33 sponsorship).
   * - `GAS`: enforces balance threshold + `dripHooks.checkDripEligibility` (fail-closed)
   *   before dripping native gas, confirming on-chain, and retrying unsponsored.
   */
  async sendCryptoWithGasRetry(
    params: Parameters<SelfCustodyProvider['sendCrypto']>[0],
    signerAddress: string,
    dripHooks?: DripHooks
  ): Promise<{ txHash: string; drip?: GasDripReceipt }> {
    try {
      return await this.sendCrypto(params);
    } catch (err: any) {
      const originalMsg = err?.message || String(err);

      // Step 1: Classify the failure using the strict anti-farming classifier
      const failureClass = classifySweepFailure(originalMsg);

      if (failureClass === 'BLOCKHASH') {
        console.log(`[SelfCustody] 🔄 Stale blockhash, retrying broadcast once WITHOUT drip (${params.chain})...`);
        return await this.sendCrypto(params);
      }

      if (failureClass !== 'GAS') {
        console.warn(
          `[SelfCustody] 🛑 Broadcast failure on ${params.chain} classified as ${failureClass} (not GAS) — refusing gas drip and rethrowing.`
        );
        throw err;
      }

      // Stellar uses CAP-15 Fee-Bump / CAP-33 reserves, never native gas dripping
      if (this.isStellarChain(params.chain, signerAddress)) {
        console.warn('[SelfCustody] 🛑 Gas drip skipped for Stellar (uses CAP-15 Fee-Bump sponsorship).');
        throw err;
      }

      if (!signerAddress) {
        throw err;
      }

      console.log(
        `[SelfCustody] 🛡️ Failure classified as GAS on ${params.chain}, evaluating gas drip eligibility...`
      );

      // Step 2: Check native balance and compute chain-safe drip thresholds
      const currentBalance = Number(
        await this.getWalletBalance(signerAddress, params.chain, undefined, undefined, params.evmOverride?.rpcUrl)
      );

      const tuning = getDripTuning();
      const isSolana = this.isSolanaChain(params.chain);
      const dripChain: 'solana' | 'monad' | 'stellar' = isSolana ? 'solana' : 'monad';
      const evmChainId = params.evmOverride?.chainId ?? this.monadChainId;
      const evmDrip = !isSolana ? resolveEvmDripConfig(params.chain, evmChainId, tuning) : null;
      const minBalance = isSolana ? tuning.solMinBalance : evmDrip!.minBalance;
      const dripAmount = isSolana ? tuning.solDripAmount : evmDrip!.dripAmount;
      const nativeSymbol = isSolana ? 'SOL' : evmDrip!.nativeSymbol;

      // Step 3: Determine drip eligibility strictly (only when genuine GAS shortfall)
      let dripEligible = false;
      let dripReason = '';

      const isExplicitSignerGasShortfall =
        /signer had insufficient balance|insufficient funds for fee|insufficient balance for fee|insufficient funds to cover|insufficient balance to cover|insufficient gas|not enough gas|insufficient sol|insufficient mon|insufficient native/i.test(
          originalMsg
        );

      if (Number.isFinite(currentBalance) && currentBalance < minBalance) {
        dripEligible = true;
        dripReason = `GAS failure with native balance ${currentBalance} ${nativeSymbol} below minimum ${minBalance}`;
      } else if (isExplicitSignerGasShortfall) {
        // RPC may lag behind Privy's simulation node or tx gas estimate exceeds minBalance
        dripEligible = true;
        dripReason = `Explicit signer gas shortfall (reported balance: ${currentBalance} ${nativeSymbol})`;
      } else {
        dripEligible = false;
        dripReason = `Native balance ${currentBalance} ${nativeSymbol} >= min ${minBalance} without explicit signer gas shortfall`;
      }

      // Step 4: Apply drip anti-farming checks via hooks (fail CLOSED if guard errors)
      if (dripEligible && dripHooks?.checkDripEligibility) {
        try {
          const eligibilityDecision = await dripHooks.checkDripEligibility({
            walletAddress: signerAddress,
            chain: dripChain,
            depositAmountUSDC: dripHooks.depositAmountUSDC,
            dripAmountNative: dripAmount
          });

          if (!eligibilityDecision.eligible) {
            dripEligible = false;
            dripReason = `DripBlocked:${eligibilityDecision.reason || 'INELIGIBLE'}`;
            console.log(`[SelfCustody] 🚫 Drip ineligible by hooks: ${dripReason}`);
          }
        } catch (guardErr: any) {
          dripEligible = false;
          dripReason = `DripBlocked:ELIGIBILITY_CHECK_ERROR:${guardErr?.message || String(guardErr)}`;
          console.error('[SelfCustody] 🚫 Drip eligibility check errored — failing closed (no drip):', guardErr?.message);
        }
      }

      if (!dripEligible) {
        console.error(`[SelfCustody] 🛑 Drip not eligible: ${dripReason} — throwing original error`);
        throw new Error(`${originalMsg} [drip not eligible: ${dripReason}]`);
      }

      // Step 5: Execute drip from treasury
      console.log(
        `[SelfCustody] ⛽ Dripping ${dripAmount} ${nativeSymbol} to ${signerAddress.slice(0, 8)}...${isExplicitSignerGasShortfall ? ' (forced — explicit gas shortfall)' : ''}`
      );
      let dripResult: Awaited<ReturnType<SelfCustodyProvider['dripNativeGas']>>;
      try {
        dripResult = await this.dripNativeGas({
          toAddress: signerAddress,
          chain: params.chain,
          force: isExplicitSignerGasShortfall,
          evmOverride: params.evmOverride
        });
      } catch (dripErr: any) {
        throw new Error(`${originalMsg} [gas drip also failed: ${dripErr?.message || dripErr}]`);
      }

      const dripReceipt = dripResult.drip;
      if (!dripReceipt) {
        console.warn(`[SelfCustody] ⚠️ Drip skipped (balance already sufficient per RPC) — proceeding to broadcast retry`);
      }

      // Step 6: Persist drip record via hooks
      if (dripReceipt && dripHooks?.recordDrip) {
        try {
          await dripHooks.recordDrip({
            walletAddress: signerAddress,
            chain: dripChain,
            amountNative: dripReceipt.amountNative,
            txHash: dripReceipt.txHash,
            trigger: 'SPONSORSHIP_FALLBACK',
            status: dripResult.confirmed ? 'CONFIRMED' : 'TIMEOUT'
          });
        } catch (recordErr: any) {
          console.error(
            `[SelfCustody] ⚠️ Drip broadcast succeeded but recordDrip failed (caps may under-count until DB recovers): ${recordErr?.message || recordErr}`
          );
        }
      }

      // Step 7: Wait for drip confirmation if not already confirmed by dripNativeGas
      if (dripReceipt && !dripResult.confirmed) {
        console.log(`[SelfCustody] ⏳ Waiting for drip to be confirmed on ${params.chain} before retry...`);
        const dripConfirmed = await this.waitForConfirmation(
          dripReceipt.txHash,
          params.chain,
          undefined,
          params.evmOverride?.rpcUrl
        );
        if (!dripConfirmed) {
          throw new Error(`${originalMsg} [drip broadcast but not confirmed before timeout: ${dripReceipt.txHash}]`);
        }
        console.log(`[SelfCustody] ✅ Drip confirmed, funds available for gas`);
      }

      // Step 8: Poll until the signer's native balance is visible via RPC
      let visibleBalance = 0;
      const balanceDeadline = Date.now() + 60_000;
      while (Date.now() < balanceDeadline) {
        visibleBalance = Number(
          await this.getWalletBalance(signerAddress, params.chain, undefined, undefined, params.evmOverride?.rpcUrl)
        );
        if (Number.isFinite(visibleBalance) && visibleBalance > 0) break;
        await new Promise((r) => setTimeout(r, 5_000));
      }
      console.log(`[SelfCustody] 💰 Signer balance after drip: ${visibleBalance} ${nativeSymbol}`);
      if (!Number.isFinite(visibleBalance) || visibleBalance <= 0) {
        const dripRef = dripReceipt?.txHash || 'no-drip';
        throw new Error(`${originalMsg} [signer balance still invisible after 60s: ${dripRef}]`);
      }

      // Step 9: Retry unsponsored broadcast with backoff
      let retryRes: { txHash: string } | null = null;
      let lastRetryErr: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        if (attempt > 1) {
          const backoffMs = attempt * 5_000;
          console.log(`[SelfCustody] 🔄 Retry ${attempt}/3 after ${backoffMs / 1000}s backoff (${params.chain})...`);
          await new Promise((r) => setTimeout(r, backoffMs));
        } else {
          console.log(`[SelfCustody] 🔄 Retrying unsponsored broadcast after drip confirmed (${params.chain})...`);
        }
        try {
          retryRes = await this.sendCrypto({
            ...params,
            gasPaymentMode: 'USER_PAYS'
          });
          break;
        } catch (retryErr: any) {
          lastRetryErr = retryErr;
          const retryMsg = retryErr?.message || String(retryErr);
          const stillGasErr = classifySweepFailure(retryMsg) === 'GAS';
          console.warn(`[SelfCustody] ⚠️ Unsponsored retry ${attempt}/3 failed: ${retryMsg.slice(0, 200)}`);
          if (!stillGasErr) break;
        }
      }
      if (!retryRes) {
        throw new Error(
          `${originalMsg} [retry after confirmed drip failed: ${(lastRetryErr as any)?.message || lastRetryErr}]`
        );
      }

      console.log(`[SelfCustody] ✅ Unsponsored retry succeeded after drip: ${retryRes.txHash.slice(0, 20)}...`);
      return { txHash: retryRes.txHash, drip: dripReceipt };
    }
  }

  /**
   * Poll the chain until a transaction is confirmed or timeout is reached.
   *
   * - Stellar: polls Horizon `GET ${horizonUrl}/transactions/${txHash}` (with fallback + 15s timeout).
   * - Solana: polls via `verifyDepositTransaction` at `finalized` commitment.
   * - EVM: polls receipt via `verifyDepositTransaction`.
   * - Never bypasses verification in production or for non-0x Stellar hashes.
   */
  async waitForConfirmation(
    txHash: string,
    chain: string,
    timeoutMs = this.isSolanaChain(chain) ? 300_000 : 90_000,
    rpcUrl?: string
  ): Promise<boolean> {
    const pollIntervalMs = 5_000;
    const deadline = Date.now() + timeoutMs;
    const isSolana = this.isSolanaChain(chain);
    const isStellar = this.isStellarChain(chain);
    const isProd = process.env.NODE_ENV === 'production';

    // Non-production mock-hash shortcut ONLY (never active in production, never bypasses real hashes)
    if (!isProd && txHash.startsWith('mock_')) {
      console.log(`[SelfCustody] 🧪 Non-production mock confirmation for ${txHash.slice(0, 20)}...`);
      return true;
    }

    // ── Stellar: Real Horizon transaction status polling ─────────────────────
    if (isStellar) {
      const rawTxHash = txHash.includes(':') ? txHash.split(':')[0] : txHash;
      const horizonUrls = this.getStellarHorizonUrls(rpcUrl);
      console.log(
        `[SelfCustody] ⏳ Waiting for Stellar Horizon confirmation: ${rawTxHash.slice(0, 20)}... (timeout: ${timeoutMs / 1000}s)`
      );

      while (Date.now() < deadline) {
        for (const base of horizonUrls) {
          try {
            const res = await fetch(`${base}/transactions/${encodeURIComponent(rawTxHash)}`, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
            });
            if (res.status === 404) {
              // Not yet indexed on Horizon — continue polling
              break;
            }
            if (!res.ok) {
              if (res.status === 429 || res.status >= 500) continue;
              console.warn(`[SelfCustody] Stellar Horizon poll returned HTTP ${res.status} for ${rawTxHash.slice(0, 20)}...`);
              break;
            }
            const data = (await res.json()) as { successful?: boolean; ledger?: number };
            if (data.successful === true) {
              console.log(
                `[SelfCustody] ✅ Confirmed on stellar (ledger ${data.ledger ?? 'unknown'}): ${rawTxHash.slice(0, 20)}...`
              );
              return true;
            }
            if (data.successful === false) {
              console.warn(`[SelfCustody] ❌ Stellar tx ${rawTxHash.slice(0, 20)}... failed on-chain.`);
              return false;
            }
          } catch (err) {
            console.warn(
              `[SelfCustody] Stellar Horizon polling error on ${base} (will retry):`,
              err instanceof Error ? err.message : err
            );
          }
        }
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }

      console.warn(`[SelfCustody] ⏰ Stellar confirmation timeout for ${rawTxHash.slice(0, 20)}...`);
      return false;
    }

    // Small initial delay to let Solana RPC index the transaction
    if (isSolana) {
      console.log(`[SelfCustody] ⏳ Waiting for RPC to index transaction (initial 3s delay)...`);
      await new Promise((r) => setTimeout(r, 3_000));
    }

    console.log(
      `[SelfCustody] ⏳ Waiting for confirmation on ${chain}: ${txHash.slice(0, 20)}... (timeout: ${timeoutMs / 1000}s)`
    );

    while (Date.now() < deadline) {
      try {
        const result = await this.verifyDepositTransaction(txHash, chain, rpcUrl ? { rpcUrl } : undefined);
        if (result.confirmed) {
          console.log(`[SelfCustody] ✅ Confirmed on ${chain}: ${txHash.slice(0, 20)}...`);
          return true;
        }
        if (result.amount !== '0.00' || result.sender) {
          console.log(
            `[SelfCustody] ⏳ Tx ${txHash.slice(0, 20)}... found but not confirmed yet (${result.blockNumber ? 'pending finality' : 'not found'})`
          );
        }
      } catch (err) {
        console.warn(`[SelfCustody] Polling error (will retry):`, err);
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    console.warn(`[SelfCustody] ⏰ Confirmation timeout for ${txHash.slice(0, 20)}...`);
    return false;
  }
}
