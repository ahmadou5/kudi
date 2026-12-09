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
 * Single sweep retry policy shared by the API SweepWorkerService and the
 * worker ChainDepositProcessor engines.
 *
 * Single-owner note: the API `SweepWorkerService` is the designated sweep
 * owner (DB-claimed queue with exponential backoff). The worker
 * `ChainDepositProcessor.processSweepRetries` is a legacy second engine kept
 * for coverage; it MUST reuse these constants so deposits converge on one
 * status set, one attempt cap, and one backoff schedule instead of flapping
 * between divergent policies.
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
 * Consumed by reconciliation alerting (e.g. SweepWorkerService.getQueueHealth)
 * without restructuring the reconciliation pipeline.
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
    return this.solanaRpcUrl || 'https://api.devnet.solana.com';
  }

  private get rpcUrlDefault(): string {
    return this.defaultRpcUrl || 'https://testnet-rpc.monad.xyz';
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
    solanaUsdcMintAddress = process.env.USDC_MINT_ADDRESS || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
    solanaTreasuryAddress = process.env.KUDI_TREASURY_SOLANA_ADDRESS || '',
    solanaCaip2 = process.env.SOLANA_CAIP2 || 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
    ausdTokenAddress = process.env.AUSD_TOKEN_ADDRESS || '0x534b2f3A21130d7a60830c2Df862319e593943A3',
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
                network: process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet',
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
   * Token balance read with explicit decimals. Throws on transport/RPC errors
   * so callers can distinguish "balance unknown → retry" from genuine zero.
   * '0.00' is returned ONLY for a valid empty/zero result.
   */
  async getWalletBalance(
    address: string,
    chain: string,
    tokenAddress?: string,
    tokenDecimals?: number,
    rpcUrlOverride?: string
  ): Promise<string> {
    const isSolana = chain.includes('solana') || address.startsWith('Sol');

    if (isSolana) {
      try {
        if (tokenAddress) {
          // Query Solana SPL Token Account balance
          const res = await fetch(this.solanaRpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'getTokenAccountsByOwner',
              params: [address, { mint: tokenAddress }, { encoding: 'jsonParsed' }],
              id: 1
            })
          });
          const data = await res.json();
          if (data.error) {
            throw new Error(`Solana RPC getTokenAccountsByOwner failed: ${JSON.stringify(data.error).slice(0, 200)}`);
          }
          const accounts = data.result?.value || [];
          if (accounts.length > 0) {
            const tokenAmount = accounts[0].account?.data?.parsed?.info?.tokenAmount;
            return tokenAmount?.uiAmountString || (Number(tokenAmount?.amount || 0) / 1e6).toFixed(2);
          }
          return '0.00';
        } else {
          // Query native SOL balance
          const res = await fetch(this.solanaRpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'getBalance',
              params: [address],
              id: 1
            })
          });
          const data = await res.json();
          if (data.error) {
            throw new Error(`Solana RPC getBalance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
          }
          if (typeof data.result?.value === 'number') {
            return (data.result.value / 1e9).toFixed(4);
          }
          return '0.00';
        }
      } catch (err) {
        // Unknown balance must NOT look like zero (see EVM branch note).
        console.warn('Solana RPC Balance query failed:', err instanceof Error ? err.message : err);
        throw err instanceof Error ? err : new Error(String(err));
      }
    }

    const evmRpcUrl = rpcUrlOverride || this.defaultRpcUrl;
    if (!evmRpcUrl) {
      return '0.00';
    }

    try {
      if (tokenAddress) {
        // ERC20 balanceOf(address) eth_call query
        const cleanAddress = address.startsWith('0x') ? address.slice(2) : address;
        const callData = `0x70a08231000000000000000000000000${cleanAddress.padStart(40, '0')}`;
        const res = await fetch(evmRpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'eth_call',
            params: [{ to: tokenAddress, data: callData }, 'latest'],
            id: 1
          })
        });

        const data = await res.json();
        if (data.error) {
          throw new Error(`EVM RPC eth_call balance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
        }
        if (data.result && data.result !== '0x') {
          const raw = BigInt(data.result);
          // Decimals: explicit param wins, then known 6-decimal stablecoins
          // (USDC mint + AUSD contract), else standard ERC-20 18. Never guess
          // from address substrings — AUSD misread as 18 decimals once caused
          // every Monad sweep to see balance 0 (INSUFFICIENT_FUNDS loop).
          const knownSix = new Set(
            [this.solanaUsdcMintAddress, this.ausdTokenAddress].map((a) => a.toLowerCase())
          );
          const decimals = tokenDecimals
            ?? (tokenAddress && knownSix.has(tokenAddress.toLowerCase()) ? 6 : 18);
          const formatted = formatTokenUnits(raw, decimals);
          return Number(formatted).toFixed(decimals === 6 ? 2 : 4);
        }
        throw new Error('EVM RPC eth_call balance returned no result');
      } else {
        // JSON-RPC eth_getBalance query for EVM native currency
        const res = await fetch(evmRpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'eth_getBalance',
            params: [address, 'latest'],
            id: 1
          })
        });

        const data = await res.json();
        if (data.error) {
          throw new Error(`EVM RPC eth_getBalance failed: ${JSON.stringify(data.error).slice(0, 200)}`);
        }
        if (data.result) {
          const wei = BigInt(data.result);
          const eth = Number(formatTokenUnits(wei, 18));
          return eth.toFixed(4);
        }
        return '0.00';
      }
    } catch (err) {
      // Unknown balance (transport/RPC failure) must NOT look like zero —
      // callers treat zero as INSUFFICIENT_FUNDS (permanent), unknown must retry.
      console.warn('EVM RPC Balance query failed:', err instanceof Error ? err.message : err);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  async verifyDepositTransaction(
    txHash: string,
    chain: string,
    options?: { tokenDecimals?: number; rpcUrl?: string }
  ): Promise<{
    confirmed: boolean;
    amount: string;
    sender: string;
    tokenAddress: string;
    blockNumber?: number;
  }> {
    const isEvm = txHash.startsWith('0x');
    const primaryEvmRpcUrl = options?.rpcUrl || this.defaultRpcUrl;

    if (isEvm && primaryEvmRpcUrl) {
      // Try primary RPC, then fallback if configured (same pattern as Solana)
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
            })
          }),
          fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'eth_getTransactionByHash',
              params: [txHash],
              id: 2
            })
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
          const transferLog = receipt.logs?.find((l: any) => l.topics && l.topics[0]?.toLowerCase() === transferTopic);

          if (transferLog && transferLog.topics.length >= 3) {
            const sender = `0x${transferLog.topics[1].slice(26)}`;
            const tokenAddress = transferLog.address;
            const rawAmount = BigInt(transferLog.data || '0x0');
            const knownSix = new Set(
              [this.solanaUsdcMintAddress, this.ausdTokenAddress].map((a) => a.toLowerCase())
            );
            const decimals = options?.tokenDecimals
              ?? (tokenAddress && knownSix.has(tokenAddress.toLowerCase()) ? 6 : 18);
            const amount = formatTokenUnits(rawAmount, decimals);

            console.log(`[SelfCustody] 🔍 EVM tx ${txHash.slice(0, 20)}... verified on ${rpcUrl}: confirmed=${confirmed}, slot=${blockNumber}`);
            return {
              confirmed,
              amount,
              sender,
              tokenAddress,
              blockNumber
            };
          }

          // Native EVM transfer value (never synthesized — report what is on-chain,
          // even if zero; credit paths validate positivity separately)
          const rawValue = BigInt(tx.value || '0x0');
          const nativeAmount = (Number(rawValue) / 1e18).toFixed(4);

          console.log(`[SelfCustody] 🔍 EVM tx ${txHash.slice(0, 20)}... verified on ${rpcUrl}: confirmed=${confirmed}, slot=${blockNumber}`);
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
      // Solana JSON-RPC: Try getSignatureStatuses first (faster, more reliable for confirmation),
      // then fall back to getTransaction for full details.
      const rpcUrls = [this.solanaRpcUrl];
      if (process.env.SOLANA_RPC_URL_FALLBACK) {
        rpcUrls.push(process.env.SOLANA_RPC_URL_FALLBACK);
      }

      // First, try getSignatureStatuses with multiple commitments (fast confirmation check)
      for (const rpcUrl of rpcUrls) {
        const commitments: Array<'processed' | 'confirmed' | 'finalized'> = ['processed', 'confirmed', 'finalized'];
        for (const commitment of commitments) {
          try {
            const res = await fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'getSignatureStatuses',
                // searchTransactionHistory: true is REQUIRED for txs older than the
                // ~151-slot status cache — otherwise getSignatureStatuses returns null
                // even though the transaction is final on-chain.
                params: [[txHash], { commitment, searchTransactionHistory: true }],
                id: 1
              })
            });

            const data = await res.json();
            const status = data.result?.value?.[0];
            if (status) {
              const confirmed = status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized';
              const err = status.err;
              if (confirmed && !err) {
                console.log(`[SelfCustody] 🔍 Signature status verified on ${rpcUrl} (${commitment}): confirmed=${confirmed}, err=${err}`);
                // Now get full transaction details for amount/sender
                try {
                  const txRes = await fetch(rpcUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      jsonrpc: '2.0',
                      method: 'getTransaction',
                      // maxSupportedTransactionVersion: 0 REQUIRED — withdrawals are
                      // built as v0 (versioned) txs; without this param the RPC
                      // errors instead of returning the transaction.
                      params: [txHash, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }],
                      id: 1
                    })
                  });
                  const txData = await txRes.json();
                  if (txData.result) {
                    const tx = txData.result;
                    const meta = tx.meta;
                    const blockNumber = tx.slot;
                    const keys = tx.transaction?.message?.accountKeys || [];
                    const sender = keys[0]?.pubkey || keys[0] || 'SolanaSender';
                    let parsedAmount = '0.00';
                    if (meta?.preTokenBalances?.length && meta?.postTokenBalances?.length) {
                      const pre = meta.preTokenBalances[0]?.uiTokenAmount?.uiAmount || 0;
                      const post = meta.postTokenBalances[0]?.uiTokenAmount?.uiAmount || 0;
                      const diff = Math.abs(post - pre);
                      if (diff > 0) parsedAmount = diff.toFixed(2);
                    }
                    return {
                      confirmed: true,
                      amount: parsedAmount,
                      sender,
                      tokenAddress: meta?.postTokenBalances[0]?.mint || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
                      blockNumber
                    };
                  }
                } catch { /* ignore, return status-based result */ }
                // Return status-based result if getTransaction fails
                return {
                  confirmed: true,
                  amount: '0.00',
                  sender: '',
                  tokenAddress: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
                  blockNumber: undefined
                };
              } else if (err) {
                console.log(`[SelfCustody] 🔍 Tx ${txHash.slice(0, 20)}... failed on-chain: ${JSON.stringify(err)}`);
                return {
                  confirmed: false,
                  amount: '0.00',
                  sender: '',
                  tokenAddress: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
                  blockNumber: undefined
                };
              }
              // Not confirmed yet, continue checking other commitments
            }
          } catch (err) {
            console.warn(`[SelfCustody] getSignatureStatuses failed on ${rpcUrl} (${commitment}):`, err instanceof Error ? err.message : err);
          }
        }
      }

      // Fallback: Try getTransaction with multiple commitments (original logic)
      for (const rpcUrl of rpcUrls) {
        const commitments: Array<'processed' | 'confirmed' | 'finalized'> = ['processed', 'confirmed', 'finalized'];
        for (const commitment of commitments) {
          try {
            const res = await fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'getTransaction',
                params: [txHash, { encoding: 'jsonParsed', commitment, maxSupportedTransactionVersion: 0 }],
                id: 1
              })
            });

            const data = await res.json();
            if (data.result) {
              const tx = data.result;
              const meta = tx.meta;
              const confirmed = meta && meta.err === null;
              const blockNumber = tx.slot;
              const keys = tx.transaction?.message?.accountKeys || [];
              const sender = keys[0]?.pubkey || keys[0] || 'SolanaSender';

              let parsedAmount = '0.00';
              if (meta?.preTokenBalances?.length && meta?.postTokenBalances?.length) {
                const pre = meta.preTokenBalances[0]?.uiTokenAmount?.uiAmount || 0;
                const post = meta.postTokenBalances[0]?.uiTokenAmount?.uiAmount || 0;
                const diff = Math.abs(post - pre);
                if (diff > 0) parsedAmount = diff.toFixed(2);
              }

              console.log(`[SelfCustody] 🔍 Verified tx ${txHash.slice(0, 20)}... on ${rpcUrl} (${commitment}): confirmed=${confirmed}, err=${meta?.err}, slot=${blockNumber}`);
              return {
                confirmed,
                amount: parsedAmount,
                sender,
                tokenAddress: meta?.postTokenBalances[0]?.mint || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
                blockNumber
              };
            }
          } catch (err) {
            console.warn(`[SelfCustody] Verification failed on ${rpcUrl} (${commitment}):`, err instanceof Error ? err.message : err);
          }
        }
      }

      console.log(`[SelfCustody] 🔍 Tx ${txHash.slice(0, 20)}... not found on any RPC after retries`);
    }

    // Fail closed on any RPC/parse failure: confirmed:false with a zero amount.
    // This function must NEVER synthesize a confirmed deposit — no credit path
    // may trust a fallback value, and RPC outages must not become spendable
    // ledger balance. Callers gate credit on `confirmed === true`.
    console.warn(`[SelfCustody] ⚠️ Could not verify transaction ${txHash.slice(0, 20)}... on ${chain} — returning unconfirmed (fail closed).`);
    return {
      confirmed: false,
      amount: '0.00',
      sender: '',
      tokenAddress: isEvm ? '' : '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
      blockNumber: undefined
    };
  }

/**
   * Send USDC from the Kudi treasury wallet to any external address.
   *
   * Custodial model (Track B): Kudi signs from its own treasury Privy wallet
   * on behalf of the user. Supports Solana, Stellar, and Monad (EVM).
   *
   * @param treasuryWalletId  - Privy wallet ID of the signing wallet
   * @param fromAddress       - Optional Solana owner address for non-treasury signing wallets
   * @param toAddress         - Recipient on-chain address
   * @param amountUSDC        - Amount in USDC (will be converted to token units)
   * @param chain             - 'solana' | 'stellar' | 'monad'
   * @returns { txHash }      - Broadcast transaction hash
   */
  async sendCrypto(params: {
    treasuryWalletId: string;
    toAddress: string;
    amountUSDC: number;
    chain: string;
    usdcMintAddress?: string;
    usdcContractAddress?: string;
    evmOverride?: EvmChainOverride;
    fromAddress?: string;
    depositWalletId?: string;
    idempotencyKey?: string; // Unique key to prevent duplicate submissions (e.g., deposit signature)
    feeUSDC?: number // Fixed fee in USDC to deduct from sender (added to amount for user to see)
    feePayerAddress?: string; // Treasury address covering fees in TREASURY_FEE_PAYER mode
    gasPaymentMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | 'USER_PAYS';
  }): Promise<{ txHash: string }> {
    const { treasuryWalletId, toAddress, amountUSDC, chain, usdcMintAddress, usdcContractAddress, evmOverride, fromAddress, depositWalletId, idempotencyKey, feeUSDC } = params;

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

    const authHeader = `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`;
    const isSolana = chain === 'solana';

    let requestBody: Record<string, unknown>;

    // Resolve gas payment mode: PRIVY_SPONSOR or USER_PAYS
    const gasPaymentMode = resolveGasPaymentMode(params.gasPaymentMode);
    const sponsorFlag = gasPaymentMode === 'PRIVY_SPONSOR';
    const userPaysFlag = gasPaymentMode === 'USER_PAYS';

    // Use configured fee if not overridden per-request
    const feeAmountUSDC = feeUSDC ?? USDC_FEE;

    // Hoisted helpers — only populated by the Solana branch, but referenced by the
    // outer blockhash-retry handler so they must live at the sendCrypto scope level.
    let fetchFreshBlockhash: (() => Promise<{ blockhash: Blockhash; lastValidBlockHeight: bigint }>) | null = null;
    let buildSerializedTx: ((blockhash: { blockhash: Blockhash; lastValidBlockHeight: bigint }) => string) | null = null;

    // Determine chain-specific sponsorship config
    const isTargetSolana = chain === 'solana';
    const isTargetStellar = chain === 'stellar';
    const isTargetEvm = !isTargetSolana && !isTargetStellar;

    // Sponsorship config from env
    const privySolanaGasWalletId = isTargetSolana ? this.privySolanaGasWalletId : '';
    const privySolanaGasWalletPubkey = isTargetSolana ? this.privySolanaGasWalletPubkey : '';
    const privyStellarGasWalletId = isTargetStellar ? this.privyStellarGasWalletId : '';
    const privyStellarGasWalletPubkey = isTargetStellar ? this.privyStellarGasWalletPubkey : '';
    const privyEvmGasWalletId = isTargetEvm ? this.privyEvmGasWalletId : '';
    const privyEvmSettlementLiquidityWalletId = isTargetEvm ? this.privyEvmSettlementLiquidityWalletId : '';
    const privyEvmFeesWalletId = isTargetEvm ? this.privyEvmFeesWalletId : '';
    const alchemyApiKey = process.env.ALCHEMY_API_KEY || '';
    const alchemyGasPolicyId = process.env.ALCHEMY_GAS_POLICY_ID || '';

    if (isTargetSolana) {
      // Solana: Build a real SPL USDC transfer via @solana/kit (v2 — no rpc-websockets dep)
      // Uses functional transaction message API, then passes unsigned wire-format tx to Privy.
      // Sponsored mode: gas wallet signs+send via CAIP-2 (privy.SolanaSignAndSendTransactionBytes)
      // Unsponsored mode: user wallet pays its own fees
      const mintAddr = usdcMintAddress || this.solanaUsdcMintAddress;
      const USDC_DECIMALS = 6; // USDC always has 6 decimals

const signerAddrStr = fromAddress || depositWalletId || this.solanaTreasuryAddress;

      if (!signerAddrStr) {
        throw new Error('Solana signing address is not configured. Cannot build Solana transaction.');
      }

      const mintPubkey = solanaAddress(mintAddr as Address);
      const signerAddr = solanaAddress(signerAddrStr as Address);
      const recipientAddr = solanaAddress(toAddress as Address);

      // Blockhash is fetched AFTER all slow RPC lookups (ATA derivation, account checks)
      // so it is as fresh as possible when Privy receives and simulates the transaction.
      // We will fetch it below, right before building the transaction message.

      // Create Solana JSON-RPC client (HTTP only — no WebSocket needed)
      const rpc = createSolanaRpc(this.rpcUrlSolana);

      // Provide fetchFreshBlockhash for blockhash retry logic (used later in this method)
      // Use 'confirmed' commitment for better Privy RPC compatibility (processed can be too new)
      fetchFreshBlockhash = async () => {
        const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
        return { blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight };
      };

      // Derive source Associated Token Account (ATA)
      // ATA = PDA([owner, TOKEN_PROGRAM, mint], ATA_PROGRAM)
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
        const tokenAccountsRes = await rpc.getTokenAccountsByOwner(signerAddr, { mint: mintPubkey }, { encoding: 'jsonParsed' }).send();
        if (tokenAccountsRes.value?.[0]?.pubkey) {
          sourceAta = solanaAddress(tokenAccountsRes.value[0].pubkey as Address);
          // Verify the account actually exists on-chain
          const sourceAtaInfo = await rpc.getAccountInfo(sourceAta, { encoding: 'jsonParsed' }).send();
          if (sourceAtaInfo.value !== null) {
            sourceAtaExists = true;
          }
        }
      } catch (err: unknown) {
        // Fall back to derived ATA if RPC lookup fails
      }

      if (!sourceAtaExists) {
        throw new Error(`[SelfCustody] Source USDC token account not found for ${signerAddrStr}. Wallet has no USDC token account.`);
      }

      const [destAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(recipientAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });

      // Check if destination Associated Token Account already exists on-chain
      let destAtaExists = false;
      try {
        const destAtaInfo = await rpc.getAccountInfo(destAta, { encoding: 'jsonParsed' }).send();
        if (destAtaInfo.value !== null) {
          destAtaExists = true;
        }
      } catch {
        // Fall back to creating ATA if check fails
      }

      // Derive treasury destination ATA (where fee will be sent)
      // Use treasury address as owner, not signer (user wallet)
      const treasuryAddr = solanaAddress(this.solanaTreasuryAddress as Address);
      const [treasuryAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(treasuryAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });

      // Check if treasury ATA exists
      let treasuryAtaExists = false;
      try {
        const treasuryAtaInfo = await rpc.getAccountInfo(treasuryAta, { encoding: 'jsonParsed' }).send();
        if (treasuryAtaInfo.value !== null) {
          treasuryAtaExists = true;
        }
      } catch {
        // Fall back to creating ATA if check fails
      }

      // IMPORTANT: Fee payer MUST be the same wallet as the signer (signerAddr / user wallet).
      // Using a different address (e.g. treasury) as fee payer would create a 2-signer transaction
      // (user authority + treasury fee payer), but Privy only signs with the single wallet passed
      // as treasuryWalletId → the treasury signature slot is empty → signature verification fails.
      // Solution: user wallet always pays its own fees (Solana fees are ~0.000005 SOL / ~$0.001).
      const feePayerAddr = signerAddr; // always single-signer: user wallet pays fees

      // Calculate amounts in raw units
      const amountRaw = BigInt(Math.floor(amountUSDC * Math.pow(10, USDC_DECIMALS)));
      const feeRaw = BigInt(Math.floor(feeAmountUSDC * Math.pow(10, USDC_DECIMALS)));
      const totalRaw = amountRaw + feeRaw; // total debited from user

      // SPL Token transferChecked instruction to recipient
      const transferToRecipientIx = getTransferCheckedInstruction({
        source: sourceAta,
        mint: mintPubkey,
        destination: destAta,
        authority: signerAddr,
        amount: amountRaw,
        decimals: USDC_DECIMALS
      });

      // SPL Token transferChecked instruction to treasury (fee)
      const transferToTreasuryIx = getTransferCheckedInstruction({
        source: sourceAta,
        mint: mintPubkey,
        destination: treasuryAta,
        authority: signerAddr,
        amount: feeRaw,
        decimals: USDC_DECIMALS
      });

      // ─── Fetch blockhash as LATE as possible (after all slow RPC lookups) ─────────────
      // Using 'processed' commitment returns the very latest slot seen by this node,
      // minimising the gap between our fetch and Privy's simulation clock.
      // Solana blockhashes are valid for ~150 blocks (~60-90 s) so 'processed' still
      // gives plenty of runway while being the freshest option available.
      const targetIsSolana = chain === 'solana';
      let latestBlockhash: { blockhash: Blockhash; lastValidBlockHeight: bigint } | null = null;
      if (fetchFreshBlockhash && typeof fetchFreshBlockhash === 'function') {
        latestBlockhash = await (fetchFreshBlockhash as any)();
      }
      if (!latestBlockhash) {
        throw new Error('[SelfCustody] fetchFreshBlockhash not available for Solana chain');
      }
      // ─────────────────────────────────────────────────────────────────────────────────

/**
        * Build the unsigned wire-format transaction bytes for Privy.
        * Extracted as a helper so we can rebuild with a fresh blockhash on retry.
        * Now includes BOTH: (1) user→recipient transfer + (2) user→treasury fee transfer.
        */
       buildSerializedTx = (blockhash: { blockhash: Blockhash; lastValidBlockHeight: bigint }): string => {
         let txMessage;
         const instructions = [];

         // Create destination ATA (recipient) if needed
         if (!destAtaExists) {
           const createDestAtaIx = {
             programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
             accounts: [
               { address: feePayerAddr, role: 3 as const },           // Writable Signer (Payer = user)
               { address: destAta,      role: 1 as const },           // Writable (ATA to create)
               { address: recipientAddr, role: 0 as const },          // Readonly (Owner = recipient)
               { address: mintPubkey,   role: 0 as const },           // Readonly (Mint)
               { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const }, // Readonly (System Program)
               { address: TOKEN_PROGRAM_ADDRESS,  role: 0 as const }  // Readonly (SPL Token Program)
             ],
             data: new Uint8Array([1]) // 1 = CreateIdempotent
           };
           instructions.push(createDestAtaIx);
         }

         // Create treasury ATA if needed
         if (!treasuryAtaExists) {
           const createTreasuryAtaIx = {
             programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
             accounts: [
               { address: feePayerAddr, role: 3 as const },           // Writable Signer (Payer = user)
               { address: treasuryAta,  role: 1 as const },           // Writable (ATA to create)
               { address: treasuryAddr, role: 0 as const },           // Readonly (Owner = treasury)
               { address: mintPubkey,   role: 0 as const },           // Readonly (Mint)
               { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const }, // Readonly (System Program)
               { address: TOKEN_PROGRAM_ADDRESS,  role: 0 as const }  // Readonly (SPL Token Program)
             ],
             data: new Uint8Array([1]) // 1 = CreateIdempotent
           };
           instructions.push(createTreasuryAtaIx);
         }

         // Add transfer instructions
         instructions.push(transferToRecipientIx);
         instructions.push(transferToTreasuryIx);

// Build transaction message
          let txMsg = pipe(
            createTransactionMessage({ version: 0 as const }),
            (tx) => setTransactionMessageFeePayer(feePayerAddr, tx),
            (tx) => setTransactionMessageLifetimeUsingBlockhash(blockhash, tx)
          ) as any;
          for (const ix of instructions) {
            txMsg = appendTransactionMessageInstruction(ix, txMsg) as any;
          }
          txMessage = txMsg;
        const compiled = compileTransaction(txMessage);
        const msgBytes = compiled.messageBytes as unknown as Uint8Array;
        const numSigs = Object.keys(compiled.signatures).length || 1;
        const wireBytes = new Uint8Array(1 + (numSigs * 64) + msgBytes.length);
        wireBytes[0] = numSigs;
        wireBytes.set(msgBytes, 1 + (numSigs * 64));
        return Buffer.from(wireBytes).toString('base64');
      };

      if (!destAtaExists || !treasuryAtaExists) {
        if (!destAtaExists) {
          console.log(`[SelfCustody] ℹ️ Recipient ATA does not exist — including CreateIdempotent ATA instruction (user wallet pays).`);
        }
        if (!treasuryAtaExists) {
          console.log(`[SelfCustody] ℹ️ Treasury ATA does not exist — including CreateIdempotent ATA instruction (user wallet pays).`);
        }
      }

      // Build request body with sponsorship config
      const sponsorFlag = gasPaymentMode === 'PRIVY_SPONSOR' && !!privySolanaGasWalletId;
      const userPaysFlag = gasPaymentMode === 'USER_PAYS';

      requestBody = {
        method: 'signAndSendTransaction',
        caip2: this.solanaCaip2,
        ...(sponsorFlag ? { sponsor: true, gasWalletId: privySolanaGasWalletId, gasWalletPubkey: privySolanaGasWalletPubkey } : {}),
        ...(userPaysFlag ? { sponsor: false } : {}),
        params: { transaction: buildSerializedTx(latestBlockhash), encoding: 'base64' }
      };
    } else {
      // Dynamic EVM: ERC-20 transfer(address,uint256) via eth_sendTransaction
      const evmChainId = evmOverride?.chainId ?? this.monadChainId;
      const contract = evmOverride?.tokenAddress || usdcContractAddress || this.ausdTokenAddress;
      const tokenDecimals = evmOverride?.tokenDecimals ?? 6;
      const amountWei = parseTokenUnits(amountUSDC, tokenDecimals).toString(16).padStart(64, '0');
      const recipientPadded = toAddress.replace('0x', '').padStart(64, '0');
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
    }

    // Stellar: Build inner transaction, user signs via privy.StellarRawSign,
    // gas wallet signs fee bump, submit fee bump tx (pila pattern)
    if (isTargetStellar) {
      // Stellar: Build inner transaction, user signs via privy RPC,
      // gas wallet signs fee bump, submit fee bump tx (pila pattern)
      // Using the existing privyRpc helper with Stellar-specific methods

      const stellarToAddress = params.toAddress;
      const stellarFeeUSDC = feeUSDC ?? 0.01;

      // Step 1: Build the base inner transaction operations
      // In a full implementation, this would use the Stellar SDK to build
      // PaymentOperation, ManageSellOfferOperation, etc.
      // For now, we construct the minimal required structure
      const baseTxOptions = {
        network: process.env.SOLANA_NETWORK || 'testnet', // Stellar network env
        baseOperations: [
          {
            type: 'payment',
            destination: stellarToAddress,
            asset: 'USDC',
            amount: stellarFeeUSDC
          }
        ]
      };

      // Step 1: User signs the base transaction via privy.StellarRawSign
      // This method returns the base transaction XDR signed by the user's wallet
      const userSignRes = await this.privyRpc(privyStellarGasWalletId, {
        method: 'stellarSign', // Privy's Stellar sign method
        params: baseTxOptions
      });

      if (!userSignRes.ok) {
        const errText = await userSignRes.text();
        throw new Error(`[SelfCustody] Stellar user sign failed: ${errText}`);
      }
      const userSignData = await userSignRes.json() as any;
      const baseTxXdr = userSignData?.data?.xdr || userSignData?.xdr;

      if (!baseTxXdr) {
        throw new Error(`[SelfCustody] Stellar user sign returned no XDR: ${JSON.stringify(userSignData)}`);
      }

      // Step 2: Build fee bump transaction with gas account
      // The fee bump tx wraps the base tx and includes the gas account for fee payment
      const feeBumpRes = await this.privyRpc(privyStellarGasWalletId, {
        method: 'stellarFeeBumpSign', // Privy's fee bump sign method
        params: {
          baseTxXdr,
          gasAccount: privyStellarGasWalletPubkey
        }
      });

      if (!feeBumpRes.ok) {
        const errText = await feeBumpRes.text();
        throw new Error(`[SelfCustody] Stellar fee bump sign failed: ${errText}`);
      }
      const feeBumpData = await feeBumpRes.json() as any;
      const feeBumpXdr = feeBumpData?.data?.xdr || feeBumpData?.xdr;

      if (!feeBumpXdr) {
        throw new Error(`[SelfCustody] Stellar fee bump returned no XDR: ${JSON.stringify(feeBumpData)}`);
      }

      // Step 3: Submit the fee bump transaction to the network
      const submitRes = await this.privyRpc(privyStellarGasWalletId, {
        method: 'stellarSubmit', // Privy's transaction submit method
        params: {
          txXdr: feeBumpXdr
        }
      });

      if (!submitRes.ok) {
        const errText = await submitRes.text();
        throw new Error(`[SelfCustody] Stellar submit failed: ${errText}`);
      }
      const submitData = await submitRes.json() as any;
      const txHash = submitData?.hash || submitData?.xdr || submitData?.result;

      if (!txHash) {
        throw new Error(`[SelfCustody] Stellar submit returned no hash: ${JSON.stringify(submitData)}`);
      }

      requestBody = {
        method: 'stellarSubmit',
        caip2: `stellar:${process.env.SOLANA_NETWORK || 'testnet'}`,
        params: { transaction: txHash }
      };
      return { txHash };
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
        body: JSON.stringify(body)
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
            body: JSON.stringify(bodyWithoutSponsor)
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
        // ── Blockhash not found: automatic single retry with fresh blockhash ────────────
        // Privy's RPC node may lag behind ours by a slot or two, causing it to reject the
        // blockhash we embedded. We fetch a brand-new 'processed' blockhash and rebuild the
        // serialized transaction, then retry once. This is always safe — the tx hasn't been
        // signed or broadcast yet, so there is no double-spend risk.
        const isBlockhashError =
          firstErr?.message?.includes('Blockhash not found') ||
          firstErr?.message?.includes('blockhash not found') ||
          firstErr?.message?.includes('BlockhashNotFound') ||
          firstErr?.message?.includes('block hash not found');

        if (isSolana && isBlockhashError && typeof fetchFreshBlockhash === 'function' && buildSerializedTx) {
          console.warn('[SelfCustody] ⚠️ Privy blockhash rejected — fetching fresh blockhash and rebuilding tx (1 retry)...');
          try {
            let freshHash: { blockhash: Blockhash; lastValidBlockHeight: bigint } | null = null;
            if (typeof fetchFreshBlockhash === 'function') {
              freshHash = await (fetchFreshBlockhash as any)();
            }
            if (!freshHash) throw new Error('Failed to fetch fresh blockhash');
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

      const data = await res.json() as any;
      const txHash = data.data?.hash || data.hash || data.data?.signature || data.signature || data.result;

      if (!txHash) {
        throw new Error(`Privy RPC returned success but no transaction hash/signature was found in response: ${JSON.stringify(data)}`);
      }

      console.log(`[SelfCustody] ✅ Broadcast ${amountUSDC} USDC on ${chain}${sponsorFlag ? ' (gas sponsored)' : ''}: ${txHash.slice(0, 20)}...`);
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
      body: JSON.stringify(body)
    });
  }

  // ─── TREASURY_FEE_PAYER: Solana ─────────────────────────────────────────────
  //
  // Two sequential Privy signTransaction calls (no broadcast), then one
  // self-broadcast via the public RPC.  The deposit wallet signs as token
  // authority; the treasury wallet signs as fee payer.  Neither call requires
  // the other wallet's credentials — Privy composes partial signatures across
  // separate wallet IDs provided the same serialized tx bytes are passed.
  //
  // Wire format note: Privy's signTransaction returns the FULLY serialised
  // transaction (including the signature it just added) as base64.  We feed
  // that verbatim into the second signTransaction call so Solana's multi-signer
  // composition works correctly.
  private async solanaTreasuryFeePayer(params: {
    depositWalletId: string;
    depositWalletAddress: string;
    toAddress: string;
    amountUSDC: number;
    usdcMintAddress: string;
    idempotencyKey?: string;
  }): Promise<{ txHash: string }> {
    const {
      depositWalletId, depositWalletAddress, toAddress, amountUSDC, usdcMintAddress
    } = params;

    if (!this.solanaTreasuryAddress || !this.solanaTreasuryWalletId) {
      throw new Error(
        '[SelfCustody] solanaTreasuryFeePayer: KUDI_TREASURY_SOLANA_ADDRESS / KUDI_SOLANA_TREASURY_WALLET_ID not configured.'
      );
    }
    if (!depositWalletAddress) {
      throw new Error('[SelfCustody] solanaTreasuryFeePayer: depositWalletAddress is required (fromAddress param).');
    }

    const USDC_DECIMALS = 6;
    const rpc = createSolanaRpc(this.rpcUrlSolana);
    const addrEncoder = getAddressEncoder();
    const SYSTEM_PROGRAM_ADDRESS = solanaAddress('11111111111111111111111111111111' as Address);

    const mintPubkey      = solanaAddress(usdcMintAddress as Address);
    const depositAddr     = solanaAddress(depositWalletAddress as Address);
    const treasuryAddr    = solanaAddress(this.solanaTreasuryAddress as Address);
    const recipientAddr   = solanaAddress(toAddress as Address);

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
      const res = await rpc.getTokenAccountsByOwner(depositAddr, { mint: mintPubkey }, { encoding: 'jsonParsed' }).send();
      if (res.value?.[0]?.pubkey) sourceAta = solanaAddress(res.value[0].pubkey as Address);
    } catch { /* fall through to derived */ }

    // Derive / check treasury destination ATA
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
    } catch { /* assume absent */ }

    const amountRaw = BigInt(Math.floor(amountUSDC * Math.pow(10, USDC_DECIMALS)));
    // Use noop signer for deposit wallet authority so instruction builder marks it as a signer.
    // Privy will provide the actual signature via signTransaction.
    const depositAuthoritySigner = createNoopSigner(depositAddr);
    const transferIx = getTransferCheckedInstruction({
      source: sourceAta,
      mint: mintPubkey,
      destination: destAta,
      authority: depositAuthoritySigner,
      amount: amountRaw,
      decimals: USDC_DECIMALS
    });

    // Fetch blockhash late (after slow RPC lookups are done)
    const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'processed' }).send();

    // Build transaction: feePayer = treasury, signers = [treasury (fee), deposit (authority)]
    // The deposit authority is now a signer via the noop signer in transferIx.
    let txMessage: any;
    if (!destAtaExists) {
      const createDestAtaIx = {
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: [
          { address: treasuryAddr, role: 3 as const },  // Writable Signer (treasury pays ATA creation)
          { address: destAta,       role: 1 as const },
          { address: recipientAddr, role: 0 as const },
          { address: mintPubkey,    role: 0 as const },
          { address: SYSTEM_PROGRAM_ADDRESS, role: 0 as const },
          { address: TOKEN_PROGRAM_ADDRESS,  role: 0 as const }
        ],
        data: new Uint8Array([1]) // CreateIdempotent
      };
      txMessage = pipe(
        createTransactionMessage({ version: 0 as const }),
        (tx: any) => setTransactionMessageFeePayer(treasuryAddr, tx),
        (tx: any) => setTransactionMessageLifetimeUsingBlockhash(bh, tx),
        (tx: any) => appendTransactionMessageInstruction(createDestAtaIx, tx),
        (tx: any) => appendTransactionMessageInstruction(transferIx, tx)
      );
    } else {
      txMessage = pipe(
        createTransactionMessage({ version: 0 as const }),
        (tx: any) => setTransactionMessageFeePayer(treasuryAddr, tx),
        (tx: any) => setTransactionMessageLifetimeUsingBlockhash(bh, tx),
        (tx: any) => appendTransactionMessageInstruction(transferIx, tx)
      );
    }

    // Step 1: treasury signs as fee payer (partial — deposit authority slot still empty)
    const unsignedBase64 = this.compileUnsignedBase64(txMessage);
    const step1Res = await this.privyRpc(this.solanaTreasuryWalletId, {
      method: 'signTransaction',
      params: { transaction: unsignedBase64, encoding: 'base64' }
    });
    if (!step1Res.ok) {
      const txt = await step1Res.text();
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: treasury signTransaction failed (${step1Res.status}): ${txt}`);
    }
    const step1Data = await step1Res.json() as any;
    // Privy returns the partially-signed tx as base64 in data.signed_transaction or data.transaction
    const partiallySignedBase64: string =
      step1Data?.data?.signed_transaction || step1Data?.data?.transaction || step1Data?.transaction ||
      step1Data?.data?.signedTransaction || step1Data?.signedTransaction;
    if (!partiallySignedBase64) {
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: treasury signTransaction returned no transaction bytes: ${JSON.stringify(step1Data)}`);
    }

    // Step 2: deposit wallet signs as token authority (adds its signature to treasury-signed tx)
    const step2Res = await this.privyRpc(depositWalletId, {
      method: 'signTransaction',
      params: { transaction: partiallySignedBase64, encoding: 'base64' }
    });
    if (!step2Res.ok) {
      const txt = await step2Res.text();
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: deposit signTransaction failed (${step2Res.status}): ${txt}`);
    }
    const step2Data = await step2Res.json() as any;
    const fullySignedBase64: string =
      step2Data?.data?.signed_transaction || step2Data?.data?.transaction || step2Data?.transaction ||
      step2Data?.data?.signedTransaction || step2Data?.signedTransaction;
    if (!fullySignedBase64) {
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: deposit signTransaction returned no transaction bytes: ${JSON.stringify(step2Data)}`);
    }

    // Step 3: self-broadcast via public RPC (sendRawTransaction)
    const broadcastRes = await fetch(this.rpcUrlSolana, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'sendRawTransaction',
        params: [fullySignedBase64, { encoding: 'base64', preflightCommitment: 'processed' }]
      })
    });
    const broadcastData = await broadcastRes.json() as any;
    if (broadcastData.error) {
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: sendRawTransaction failed: ${JSON.stringify(broadcastData.error)}`);
    }
    const txHash: string = broadcastData.result;
    if (!txHash) {
      throw new Error(`[SelfCustody] solanaTreasuryFeePayer: sendRawTransaction returned no signature: ${JSON.stringify(broadcastData)}`);
    }
    console.log(`[SelfCustody] ✅ TREASURY_FEE_PAYER sweep on solana — treasury paid fees, deposit wallet signed authority: ${txHash.slice(0, 20)}...`);
    return { txHash };
  }

  // ─── TREASURY_FEE_PAYER: Monad EVM ──────────────────────────────────────────
  //
  // EIP-2612 permit + transferFrom batched via Multicall3 (canonical address
  // confirmed deployed on Monad testnet). The deposit wallet signs an EIP-712
  // permit message (off-chain, zero gas). The treasury submits a single
  // Multicall3 aggregate3() call containing permit() + transferFrom().
  // Deposit wallets never need to hold MON.
  //
  // AUSD at 0x534b2f3A21130d7a60830c2Df862319e593943A3 is confirmed EIP-2612
  // (PERMIT_TYPEHASH, DOMAIN_SEPARATOR, nonces() all return valid data on
  // Monad testnet as verified 2026-09-29).
  private async evmPermitAndSweep(params: {
    depositWalletId: string;
    depositWalletAddress: string;
    toAddress: string;
    amountUSDC: number;
    usdcContractAddress: string;
  }): Promise<{ txHash: string }> {
    const { depositWalletId, depositWalletAddress, toAddress, amountUSDC, usdcContractAddress } = params;

    const treasuryAddress = await this.getEvmTreasuryAddress();
    if (!this.evmTreasuryWalletId) {
      throw new Error('[SelfCustody] evmPermitAndSweep: KUDI_EVM_TREASURY_WALLET_ID not configured.');
    }
    if (!depositWalletAddress) {
      throw new Error('[SelfCustody] evmPermitAndSweep: depositWalletAddress is required (fromAddress param).');
    }

    const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
    const DECIMALS   = 6;
    const amountWei  = BigInt(Math.floor(amountUSDC * Math.pow(10, DECIMALS)));

    // ── 1. Read nonce from AUSD contract ──────────────────────────────────────
    // nonces(address) selector = 0x7ecebe00
    const nonceCalldata = `0x7ecebe00${depositWalletAddress.replace('0x', '').padStart(64, '0')}`;
    const nonceRes = await fetch(this.rpcUrlDefault, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1,
        method: 'eth_call',
        params: [{ to: usdcContractAddress, data: nonceCalldata }, 'latest']
      })
    });
    const nonceData = await nonceRes.json() as any;
    if (nonceData.error) {
      throw new Error(`[SelfCustody] evmPermitAndSweep: nonces() RPC failed: ${JSON.stringify(nonceData.error)}`);
    }
    const nonce = BigInt(nonceData.result || '0x0');

    // ── 2. Build the EIP-712 permit message ───────────────────────────────────
    // deadline = now + 1 hour (plenty of runway; the tx broadcasts immediately)
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    // Privy signTypedData payload.  EIP-2612 types are canonical across all
    // ERC-20 permit implementations.
    // EIP-712 domain: name and version MUST match what the token contract returns
    // from name() and version() exactly — ecrecover uses these in the signed hash.
    // Verified on Monad testnet 2026-09-29:
    //   name()    → "USDC"  (NOT "AUSD")
    //   version() → "2"     (NOT "1")
    // Override via EIP712_TOKEN_NAME / EIP712_TOKEN_VERSION if the contract ever changes.
    const eip712Name    = process.env.EIP712_TOKEN_NAME    || 'USDC';
    const eip712Version = process.env.EIP712_TOKEN_VERSION || '2';

    const typedData = {
      domain: {
        name: eip712Name,
        version: eip712Version,
        chainId: this.monadChainId,
        verifyingContract: usdcContractAddress
      },
      types: {
        Permit: [
          { name: 'owner',    type: 'address' },
          { name: 'spender',  type: 'address' },
          { name: 'value',    type: 'uint256' },
          { name: 'nonce',    type: 'uint256' },
          { name: 'deadline', type: 'uint256' }
        ]
      },
      primaryType: 'Permit',
      message: {
        owner:    depositWalletAddress,
        spender:  treasuryAddress,
        value:    amountWei.toString(),
        nonce:    nonce.toString(),
        deadline: deadline.toString()
      }
    };

    // ── 3. Sign the permit with the DEPOSIT wallet (zero gas) ─────────────────
    const signRes = await this.privyRpc(depositWalletId, {
      method: 'eth_signTypedData_v4',
      caip2: `eip155:${this.monadChainId}`,
      params: { typed_data: typedData }
    });
    if (!signRes.ok) {
      const txt = await signRes.text();
      throw new Error(`[SelfCustody] evmPermitAndSweep: deposit signTypedData failed (${signRes.status}): ${txt}`);
    }
    const signData = await signRes.json() as any;
    const signature: string = signData?.data?.signature || signData?.signature || signData?.result;
    if (!signature || signature.length < 130) {
      throw new Error(`[SelfCustody] evmPermitAndSweep: deposit signTypedData returned no/short signature: ${JSON.stringify(signData)}`);
    }

    // Split the 65-byte signature into v, r, s
    const sig = signature.startsWith('0x') ? signature.slice(2) : signature;
    const r = `0x${sig.slice(0, 64)}`;
    const s = `0x${sig.slice(64, 128)}`;
    const v = parseInt(sig.slice(128, 130), 16);

    // ── 4. Encode permit() calldata ───────────────────────────────────────────
    // function permit(address owner, address spender, uint256 value,
    //                 uint256 deadline, uint8 v, bytes32 r, bytes32 s)
    // selector = 0xd505accf
    function padAddr(a: string): string { return a.replace('0x', '').padStart(64, '0'); }
    function padUint(n: bigint | number): string { return BigInt(n).toString(16).padStart(64, '0'); }
    const permitCalldata =
      '0xd505accf' +
      padAddr(depositWalletAddress) +   // owner
      padAddr(treasuryAddress) +         // spender
      padUint(amountWei) +               // value
      padUint(deadline) +                // deadline
      padUint(v) +                       // v  (uint8 → uint256 padded)
      r.replace('0x', '').padStart(64, '0') + // r
      s.replace('0x', '').padStart(64, '0');   // s

    // ── 5. Encode transferFrom() calldata ────────────────────────────────────
    // function transferFrom(address from, address to, uint256 amount)
    // selector = 0x23b872dd
    const transferFromCalldata =
      '0x23b872dd' +
      padAddr(depositWalletAddress) +   // from
      padAddr(toAddress) +               // to
      padUint(amountWei);                // amount

    // ── 6. Encode Multicall3 aggregate3() calldata ───────────────────────────
    // struct Call3 { address target; bool allowFailure; bytes callData; }
    // function aggregate3(Call3[] calldata calls) returns (Result[] memory)
    // selector = 0x82ad56cb
    //
    // ABI encoding of a dynamic array of Call3 structs with nested bytes:
    //   [0x00] offset to array data                         = 0x20
    //   [0x20] array length                                 = 2
    //   [0x40] offset to Call3[0] from array data start     = 0x40
    //   [0x60] offset to Call3[1] from array data start
    //
    // Each Call3 struct (dynamic because of bytes):
    //   [+0x00] target  (address, 32 bytes padded)
    //   [+0x20] allowFailure (bool = false → 0)
    //   [+0x40] offset to bytes callData (from struct start)
    //   [+0x60] length of callData
    //   [+0x80] callData bytes (padded to 32-byte boundary)
    function encodeMulticall3(calls: Array<{ target: string; data: string }>): string {
      // Strip leading 0x and convert calldata to byte arrays
      const callBytes = calls.map(c => {
        const hex = c.data.startsWith('0x') ? c.data.slice(2) : c.data;
        return { target: c.target, bytes: hex };
      });

      // Word helpers
      const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, '0');
      const addrW = (a: string) => a.replace('0x', '').padStart(64, '0');
      const bytesWord = (hex: string) => {
        const padded = hex.length % 64 === 0 ? hex : hex + '0'.repeat(64 - (hex.length % 64));
        return padded;
      };

      // Compute struct sizes
      // Each Call3 struct layout (dynamic bytes offsets relative to start of struct):
      //   [0]  address target          (32)
      //   [32] bool allowFailure       (32)
      //   [64] offset to callData      (32)  → always 0x60 (3 × 32)
      //   [96] length of callData bytes(32)
      //   [128..] callData padded
      const structSizes = callBytes.map(c => 4 + Math.ceil(c.bytes.length / 64));

      // Head: [selector(4)][ofs to arr(32)][arr len(32)] then per-struct offsets
      // Array data starts at offset 0x40 from arr start (after length word + offset words)
      // Each struct offset is from the start of the array data
      let structStart = callBytes.length * 32; // bytes taken by offset words
      const structOffsets: number[] = [];
      for (const c of callBytes) {
        structOffsets.push(structStart);
        structStart += 3 * 32 + 32 + Math.ceil(c.bytes.length / 64) * 32; // target+allowFail+offset+len+data
      }

      let encoded = '';
      encoded += word(0x20);                  // offset to array from calldata start
      encoded += word(callBytes.length);      // array length
      for (const off of structOffsets) {
        encoded += word(off);                 // per-element offset from array data start
      }
      for (const c of callBytes) {
        encoded += addrW(c.target);           // target
        encoded += word(0);                   // allowFailure = false
        encoded += word(0x60);                // offset to callData bytes (3 * 32 = 0x60 from struct start)
        encoded += word(c.bytes.length / 2); // byte length of callData
        encoded += bytesWord(c.bytes);        // callData padded to 32-byte boundary
      }
      return '0x82ad56cb' + encoded;
    }

    const multicallData = encodeMulticall3([
      { target: usdcContractAddress, data: permitCalldata },
      { target: usdcContractAddress, data: transferFromCalldata }
    ]);

    // ── 7. Treasury broadcasts the single Multicall3 tx (pays all gas) ────────
    const txRes = await this.privyRpc(this.evmTreasuryWalletId, {
      method: 'eth_sendTransaction',
      caip2: `eip155:${this.monadChainId}`,
      params: { transaction: { to: MULTICALL3, data: multicallData, value: '0x0' } }
    });
    if (!txRes.ok) {
      const txt = await txRes.text();
      throw new Error(`[SelfCustody] evmPermitAndSweep: treasury eth_sendTransaction failed (${txRes.status}): ${txt}`);
    }
    const txData = await txRes.json() as any;
    const txHash: string = txData?.data?.hash || txData?.hash || txData?.result;
    if (!txHash) {
      throw new Error(`[SelfCustody] evmPermitAndSweep: treasury broadcast returned no hash: ${JSON.stringify(txData)}`);
    }
    console.log(`[SelfCustody] ✅ TREASURY_FEE_PAYER sweep on monad — permit+transferFrom via Multicall3, treasury paid gas: ${txHash.slice(0, 20)}...`);
    return { txHash };
  }

  /**
   * Treasury gas drip: fund a deposit wallet's NATIVE balance from treasury so
   * it can pay its own transaction fees. The treasury signs its OWN transfer
   * (single signer — no 2-signer problem). Skips when the wallet already holds
   * at least the minimum. Amounts/thresholds are env-tunable and validated at
   * parse time (see getDripTuning — garbage env throws a clear error instead
   * of feeding NaN into BigInt).
   *
   * Returns the drip receipt (amountNative/chain/toAddress) alongside the
   * broadcast hash so sweep engines can persist it. `confirmed` reports the
   * waitForConfirmation outcome — broadcast failures still throw, but a
   * confirmation TIMEOUT is returned (not thrown) so the caller can persist a
   * TIMEOUT drip record instead of losing it inside an exception.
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
    const isSolana = chain === 'solana';
    const dripChain: 'solana' | 'monad' | 'stellar' = isSolana
      ? 'solana'
      : chain === 'stellar'
        ? 'stellar'
        : 'monad';
    const tuning = getDripTuning();
    const minBalance = isSolana ? tuning.solMinBalance : tuning.monMinBalance;
    const dripAmount = isSolana ? tuning.solDripAmount : tuning.monDripAmount;

    const current = Number(await this.getWalletBalance(toAddress, chain, undefined, undefined, evmOverride?.rpcUrl));
    if (!force && Number.isFinite(current) && current >= minBalance) {
      return { dripped: false };
    }

    if (isSolana) {
      if (!this.solanaTreasuryAddress || !this.solanaTreasuryWalletId) {
        throw new Error('[SelfCustody] Cannot drip SOL: KUDI_TREASURY_SOLANA_ADDRESS / KUDI_SOLANA_TREASURY_WALLET_ID not configured.');
      }
      const fromAddr = solanaAddress(this.solanaTreasuryAddress as Address);
      const toAddr = solanaAddress(toAddress as Address);
      const lamports = BigInt(Math.floor(dripAmount * 1e9));
      // SystemProgram.transfer (index 2): u32 LE discriminator + u64 LE lamports.
      const data = new Uint8Array(12);
      const view = new DataView(data.buffer);
      view.setUint32(0, 2, true);
      view.setBigUint64(4, lamports, true);
      const transferIx = {
        programAddress: solanaAddress('11111111111111111111111111111111' as Address),
        accounts: [
          { address: fromAddr, role: 3 as const }, // Writable Signer (treasury pays + signs)
          { address: toAddr, role: 1 as const }    // Writable (deposit wallet)
        ],
        data
      };
      // Broadcast with one stale-blockhash retry: our blockhash comes from the
      // public RPC while Privy simulates on its own node — a lagging Privy
      // node 400s with "Blockhash not found". Each attempt fetches a fresh hash.
      const rpc = createSolanaRpc(this.rpcUrlSolana);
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
      const data2 = await res.json() as any;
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

    // Monad/EVM native transfer: treasury signs its own tx (treasury pays itself).
    await this.getEvmTreasuryAddress();
    const evmChainId = evmOverride?.chainId ?? this.monadChainId;
    const dripWei = BigInt(Math.floor(dripAmount * 1e18));
    const res = await this.privyRpc(this.evmTreasuryWalletId, {
      method: 'eth_sendTransaction',
      caip2: `eip155:${evmChainId}`,
      params: { transaction: { to: toAddress, value: `0x${dripWei.toString(16)}` } }
    });
    if (!res.ok) {
      throw new Error(`[SelfCustody] Treasury MON drip failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    const data3 = await res.json() as any;
    const txHash = data3.data?.hash || data3.hash || data3.result;
    if (!txHash) throw new Error('[SelfCustody] Treasury MON drip returned no hash.');
    console.log(`[SelfCustody] 💧 Dripped ${dripAmount} native gas on ${chain} treasury → deposit wallet: ${String(txHash).slice(0, 20)}...`);
    const confirmed = await this.waitForConfirmation(txHash, chain, undefined, evmOverride?.rpcUrl);
    if (!confirmed) {
      console.warn(`[SelfCustody] ⏰ Treasury native drip ${String(txHash).slice(0, 20)}... broadcast but NOT confirmed before timeout (persist as TIMEOUT).`);
    }
    const drip: GasDripReceipt = { txHash, amountNative: dripAmount, chain: dripChain, toAddress };
    return { dripped: true, txHash, amountNative: dripAmount, chain: dripChain, toAddress, drip, confirmed };
  }

  /**
   * Sponsored transaction send with gas drip fallback (pila pattern).
   *
   * When sponsorship fails → check native balance → drip if eligible → broadcast unsponsored.
   * Drip anti-farming: 1 drip per wallet per 24h sliding window, global 24h cap, treasury safety floor.
   *
   * Flow:
   * 1. Attempt sponsored send (Privy + Alchemy/ Solana gas wallet/ Stellar fee bump)
   * 2. If sponsorship fails (any error), classify failure
   * 3. Check signer's native balance
   * 4. If balance below minimum threshold → drip native gas from treasury
   * 5. After drip, retry the unsponsored broadcast
   * 6. If not eligible for drip → throw original error
   * 7. Drip rate limits apply (1 drip per wallet per 24h, global cap, treasury floor)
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

      // Step 1: Check if this is a blockhash error - retry once without drip
      const isBlockhashError =
        originalMsg?.includes('Blockhash not found') ||
        originalMsg?.includes('blockhash not found') ||
        originalMsg?.includes('BlockhashNotFound') ||
        originalMsg?.includes('block hash not found');

      if (isBlockhashError) {
        console.log(`[SelfCustody] 🔄 Stale blockhash, retrying broadcast once WITHOUT drip (${params.chain})...`);
        return await this.sendCrypto(params);
      }

      // Step 2: Attempt gas drip fallback for ANY sponsorship failure
      // The core pila pattern: when sponsorship fails, check native balance,
      // drip if eligible, then broadcast unsponsored
      console.log(
        `[SelfCustody] 🛡️ Sponsorship failed (${params.chain}), attempting gas drip fallback...`
      );

      // Ensure we have a signer address for balance checks
      if (!signerAddress) {
        throw err;
      }

      // Step 3: Check native balance of the signer/wallet
      const currentBalance = Number(
        await this.getWalletBalance(signerAddress, params.chain, undefined, undefined, params.evmOverride?.rpcUrl)
      );

      const tuning = getDripTuning();
      const isSolana = params.chain === 'solana';
      const dripChain: 'solana' | 'monad' | 'stellar' = isSolana
        ? 'solana'
        : params.chain === 'stellar'
          ? 'stellar'
          : 'monad';
      const minBalance = isSolana ? tuning.solMinBalance : tuning.monMinBalance;
      const dripAmount = isSolana ? tuning.solDripAmount : tuning.monDripAmount;

      // Step 4: Determine if drip is eligible
      let dripEligible = false;
      let dripReason = '';

      // Privy explicitly said the signer can't cover the tx — trust it over our
      // balance read. Privy simulates on its own node which can lag the public
      // RPC, and its gas estimation may need more than our minBalance threshold.
      const isBalanceError = /insufficient balance|insufficient funds/i.test(originalMsg);

      if (isBalanceError) {
        // Broadcast failed with a balance error → always drip regardless of
        // what our RPC reports. The wallet clearly can't cover the tx from
        // Privy's perspective.
        dripEligible = true;
        dripReason = `Broadcast balance error (reported balance: ${currentBalance}), dripping regardless`;
      } else if (Number.isFinite(currentBalance) && currentBalance < minBalance) {
        dripEligible = true;
        dripReason = `Native balance ${currentBalance} below minimum ${minBalance}`;
      } else if (currentBalance >= minBalance) {
        // Balance above minimum but non-balance sponsorship failure — still
        // attempt drip for robustness (the wallet may be just barely above
        // minBalance but below actual gas needs).
        dripEligible = true;
        dripReason = `Balance ${currentBalance} ≥ min ${minBalance} but sponsorship failed, attempting drip`;
      }

      // Step 5: Apply drip anti-farming checks via hooks if provided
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
          // If eligibility check fails, fall back to balance-based decision
          console.warn('[SelfCustody] ⚠️ Drip eligibility check error, using balance-based decision:', guardErr?.message);
        }
      }

      // Step 6: If not eligible, throw original error
      if (!dripEligible) {
        console.error(`[SelfCustody] 🛑 Drip not eligible: ${dripReason} — throwing original error`);
        throw new Error(`${originalMsg} [drip not eligible: ${dripReason}]`);
      }

      // Step 7: Execute drip from treasury.
      // force=true on balance errors: our RPC may report balance ≥ min while
      // Privy's node (which actually broadcasts) sees less — force the drip
      // through instead of letting dripNativeGas skip it.
      console.log(
        `[SelfCustody] ⛽ Dripping ${dripAmount} ${isSolana ? 'SOL' : 'MON'} to ${signerAddress.slice(0, 8)}...${isBalanceError ? ' (forced — balance error)' : ''}`
      );
      let dripResult: Awaited<ReturnType<SelfCustodyProvider['dripNativeGas']>>;
      try {
        dripResult = await this.dripNativeGas({
          toAddress: signerAddress,
          chain: params.chain,
          force: isBalanceError,
          evmOverride: params.evmOverride
        });
      } catch (dripErr: any) {
        throw new Error(`${originalMsg} [gas drip also failed: ${dripErr?.message || dripErr}]`);
      }

      const dripReceipt = dripResult.drip;
      if (!dripReceipt) {
        // Drip was skipped (non-force path with sufficient balance). We can't
        // confirm a drip that never happened — proceed straight to retry with
        // backoff; the balance-visibility polling below absorbs node lag.
        console.warn(`[SelfCustody] ⚠️ Drip skipped (balance already sufficient per RPC) — proceeding to broadcast retry`);
      }

      // Step 8: Persist drip record via hooks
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

      // Step 9: WAIT for drip to be confirmed on-chain before retrying
      // The funds must be available in the signer's account before we can use them for gas
      if (dripReceipt) {
        console.log(
          `[SelfCustody] ⏳ Waiting for drip to be confirmed on ${params.chain} before retry...`
        );
        const dripConfirmed = await this.waitForConfirmation(dripReceipt.txHash, params.chain, undefined, params.evmOverride?.rpcUrl);
        if (!dripConfirmed) {
          throw new Error(`${originalMsg} [drip broadcast but not confirmed before timeout: ${dripReceipt.txHash}]`);
        }
        console.log(`[SelfCustody] ✅ Drip confirmed, funds available for gas`);
      }

      // Step 10: Poll until the signer's balance is VISIBLE via RPC.
      // Privy simulates on its own node which can lag the public RPC by many
      // seconds — a single balance read right after confirmation can still
      // return the pre-drip value, causing Privy to reject with
      // "Signer had insufficient balance". Poll until we see the funds.
      let visibleBalance = 0;
      const balanceDeadline = Date.now() + 60_000;
      while (Date.now() < balanceDeadline) {
        visibleBalance = Number(await this.getWalletBalance(signerAddress, params.chain, undefined, undefined, params.evmOverride?.rpcUrl));
        if (Number.isFinite(visibleBalance) && visibleBalance > 0) break;
        await new Promise((r) => setTimeout(r, 5_000));
      }
      console.log(`[SelfCustody] 💰 Signer balance after drip: ${visibleBalance} ${isSolana ? 'SOL' : 'MON'}`);
      if (!Number.isFinite(visibleBalance) || visibleBalance <= 0) {
        const dripRef = dripReceipt?.txHash || 'no-drip';
        throw new Error(`${originalMsg} [signer balance still invisible after 60s: ${dripRef}]`);
      }

      // Step 11: Retry the unsponsored broadcast with backoff.
      // Privy's node may still lag even after we see the balance on the public
      // RPC — a few spaced retries absorb the lag instead of failing the whole
      // withdrawal on the first rejection.
      let retryRes: { txHash: string } | null = null;
      let lastRetryErr: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        if (attempt > 1) {
          const backoffMs = attempt * 5_000;
          console.log(`[SelfCustody] 🔄 Retry ${attempt}/3 after ${backoffMs / 1000}s backoff (${params.chain})...`);
          await new Promise((r) => setTimeout(r, backoffMs));
        } else {
          console.log(
            `[SelfCustody] 🔄 Retrying unsponsored broadcast after drip confirmed (${params.chain})...`
          );
        }
        try {
          retryRes = await this.sendCrypto({
            ...params,
            gasPaymentMode: 'USER_PAYS' // User pays now that wallet has native gas
          });
          break;
        } catch (retryErr: any) {
          lastRetryErr = retryErr;
          const retryMsg = retryErr?.message || String(retryErr);
          const stillBalanceErr = /insufficient balance|insufficient funds/i.test(retryMsg);
          console.warn(`[SelfCustody] ⚠️ Unsponsored retry ${attempt}/3 failed: ${retryMsg.slice(0, 200)}`);
          if (!stillBalanceErr) break; // Non-balance errors won't heal with waiting
        }
      }
      if (!retryRes) {
        throw new Error(`${originalMsg} [retry after confirmed drip failed: ${(lastRetryErr as any)?.message || lastRetryErr}]`);
      }

      console.log(
        `[SelfCustody] ✅ Unsponsored retry succeeded after drip: ${retryRes.txHash.slice(0, 20)}...`
      );
      return { txHash: retryRes.txHash, drip: dripReceipt };
    }
  }

  /**
   * Poll the chain until a transaction is confirmed or timeout is reached.
   *
   * @param txHash   - Transaction hash / signature to poll
   * @param chain    - 'solana' | 'monad'
   * @param timeoutMs - How long to poll before giving up (default: 90s)
   * @returns true if confirmed, false if timed out or failed
   */
  async waitForConfirmation(
    txHash: string,
    chain: string,
    timeoutMs = chain === 'solana' ? 300_000 : 90_000,
    rpcUrl?: string
  ): Promise<boolean> {
    const pollIntervalMs = 5_000;
    const deadline = Date.now() + timeoutMs;
    const isSolana = chain === 'solana';

    // Sandbox shortcut: mock hashes always confirm instantly
    if (
      (!this.appId || !this.appSecret) ||
      txHash.startsWith('mock_') ||
      (isSolana && !txHash.startsWith('0x') && txHash.length < 20) ||
      (!isSolana && !txHash.startsWith('0x'))
    ) {
      console.log(`[SelfCustody] 🧪 Instant confirmation for ${txHash.slice(0, 20)}...`);
      return true;
    }

    // Small initial delay to let RPC index the transaction (especially on devnet)
    if (isSolana) {
      console.log(`[SelfCustody] ⏳ Waiting for RPC to index transaction (initial 3s delay)...`);
      await new Promise((r) => setTimeout(r, 3_000));
    }

    console.log(`[SelfCustody] ⏳ Waiting for confirmation on ${chain}: ${txHash.slice(0, 20)}... (timeout: ${timeoutMs/1000}s)`);

    while (Date.now() < deadline) {
      try {
        const result = await this.verifyDepositTransaction(txHash, chain, rpcUrl ? { rpcUrl } : undefined);
        if (result.confirmed) {
          console.log(`[SelfCustody] ✅ Confirmed on ${chain}: ${txHash.slice(0, 20)}...`);
          return true;
        }
        // Not confirmed yet, log and continue polling
        if (result.amount !== '0.00' || result.sender) {
          console.log(`[SelfCustody] ⏳ Tx ${txHash.slice(0, 20)}... found but not confirmed yet (err: ${result.blockNumber ? 'pending' : 'not found'})`);
        }
      } catch (err) {
        // Transient RPC error — keep polling
        console.warn(`[SelfCustody] Polling error (will retry):`, err);
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    console.warn(`[SelfCustody] ⏰ Confirmation timeout for ${txHash.slice(0, 20)}...`);
    return false;
  }
}
