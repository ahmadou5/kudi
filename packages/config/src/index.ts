import { z } from 'zod';

const nodeEnvSchema = z.enum(['development', 'test', 'production']).default('development');

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const stripWrappingQuotes = (value: unknown) =>
  typeof value === 'string' ? value.trim().replace(/^['"]|['"]$/g, '') : value;

const optionalString = z.preprocess(emptyStringToUndefined, z.string().optional());
const optionalSanitizedString = z.preprocess(
  (value) => emptyStringToUndefined(stripWrappingQuotes(value)),
  z.string().optional()
);
const optionalUrl = z.preprocess(
  (value) => emptyStringToUndefined(stripWrappingQuotes(value)),
  z.string().url().optional()
);

const evmAddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Invalid EVM address');
const solanaAddressSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Invalid Solana address');
const stellarAddressSchema = z.string().regex(/^G[A-Z2-7]{55}$/, 'Invalid Stellar address');
const stellarOrLegacyPubkeySchema = z.union([stellarAddressSchema, solanaAddressSchema]);

const optionalSolanaAddress = z.preprocess(emptyStringToUndefined, solanaAddressSchema.optional());
const optionalStellarAddress = z.preprocess(emptyStringToUndefined, stellarAddressSchema.optional());
const optionalStellarOrLegacyPubkey = z.preprocess(
  emptyStringToUndefined,
  stellarOrLegacyPubkeySchema.optional()
);

const activePaymentProviderSchema = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().toUpperCase();
    return trimmed === '' ? undefined : trimmed;
  },
  z.enum(['MONNIFY', 'SQUAD', 'BACHS']).default('BACHS')
);

const gasPaymentModeSchema = z.preprocess(
  emptyStringToUndefined,
  z.enum(['PRIVY_SPONSOR', 'TREASURY_FEE_PAYER', 'USER_PAYS']).default('PRIVY_SPONSOR')
);

const DEV_DEFAULTS = {
  SOLANA_RPC_URL: 'https://api.devnet.solana.com',
  MONAD_RPC_URL: 'https://testnet-rpc.monad.xyz',
  MONAD_CHAIN_ID: 10143,
  SOLANA_CAIP2_DEVNET: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
  SOLANA_CAIP2_MAINNET: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  STELLAR_HORIZON_URL: 'https://horizon-testnet.stellar.org',
  STELLAR_USDC_ISSUER_TESTNET: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  STELLAR_USDC_ISSUER_MAINNET: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  MONNIFY_BASE_URL: 'https://sandbox.monnify.com',
  SQUAD_BASE_URL: 'https://sandbox-api-d.squadco.com',
  BACHS_BASE_URL: 'https://sandbox-api.bachs.io',
  BRIDGE_BASE_URL: 'https://api.bridge.xyz',
  BVNK_BASE_URL: 'https://api.sandbox.bvnk.com',
  CLEAR_JUNCTION_BASE_URL: 'https://sandbox.clearjunction.com'
} as const;

/**
 * Returns true if a URL targets a known testnet, devnet, or sandbox environment.
 * Used to reject non-production endpoints when NODE_ENV === 'production'.
 */
export function isTestnetOrSandboxUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    return (
      /(^|[.-])(devnet|testnet|sandbox)([.-]|$)/.test(host) ||
      /\/(devnet|testnet|sandbox)(\/|$)/.test(pathname)
    );
  } catch {
    return false;
  }
}

function enforceProductionUrl(
  ctx: z.RefinementCtx,
  field: string,
  value: string | undefined,
  required: boolean,
  label: string
): void {
  if (required && !value) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} is required in production (no testnet/sandbox fallback)`
    });
    return;
  }
  if (value && isTestnetOrSandboxUrl(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} must not point to a ${label} testnet/devnet/sandbox URL in production`
    });
  }
}

function enforceProductionPrivyVars(
  ctx: z.RefinementCtx,
  env: {
    PRIVY_APP_ID?: string;
    PRIVY_APP_SECRET?: string;
    PRIVY_VERIFICATION_KEY_PEM?: string;
    PRIVY_WALLET_OWNER_KEY_QUORUM_ID?: string;
    PRIVY_AUTHORIZATION_PRIVATE_KEY_B64?: string;
    PRIVY_AUTHORIZATION_KEY_ID?: string;
    PRIVY_SOLANA_GAS_WALLET_ID?: string;
    PRIVY_SOLANA_GAS_WALLET_PUBKEY?: string;
    PRIVY_STELLAR_GAS_WALLET_ID?: string;
    PRIVY_STELLAR_GAS_WALLET_PUBKEY?: string;
    PRIVY_EVM_GAS_WALLET_ID?: string;
    PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID?: string;
    PRIVY_EVM_FEES_WALLET_ID?: string;
  }
): void {
  const requiredFields = [
    'PRIVY_APP_ID',
    'PRIVY_APP_SECRET',
    'PRIVY_VERIFICATION_KEY_PEM',
    'PRIVY_WALLET_OWNER_KEY_QUORUM_ID',
    'PRIVY_AUTHORIZATION_PRIVATE_KEY_B64',
    'PRIVY_AUTHORIZATION_KEY_ID',
    'PRIVY_SOLANA_GAS_WALLET_ID',
    'PRIVY_SOLANA_GAS_WALLET_PUBKEY',
    'PRIVY_STELLAR_GAS_WALLET_ID',
    'PRIVY_STELLAR_GAS_WALLET_PUBKEY',
    'PRIVY_EVM_GAS_WALLET_ID',
    'PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID',
    'PRIVY_EVM_FEES_WALLET_ID'
  ] as const;

  for (const field of requiredFields) {
    if (!env[field]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} is required in production`
      });
    }
  }
}

export const apiEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: optionalString,
    JWT_SECRET: optionalString,
    ADMIN_API_KEY: optionalString,
    CORS_ORIGIN: optionalString,
    REDIS_URL: optionalString,
    ENABLE_REDIS: z.enum(['true', 'false']).default('false'),
    SENTRY_DSN: optionalUrl,

    // Core chain config (no dev/testnet defaults before production validation)
    SOLANA_RPC_URL: optionalUrl,
    SOLANA_RPC_URL_FALLBACK: optionalUrl,
    MONAD_RPC_URL: optionalUrl,
    MONAD_RPC_URL_FALLBACK: optionalUrl,
    USDC_MINT_ADDRESS: solanaAddressSchema,
    USDT_MINT_ADDRESS: optionalSolanaAddress,
    AUSD_TOKEN_ADDRESS: evmAddressSchema,
    MONAD_CHAIN_ID: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()),
    SOLANA_CAIP2: optionalString,

    // Stellar network config
    STELLAR_HORIZON_URL: optionalUrl,
    STELLAR_HORIZON_URL_FALLBACK: optionalUrl,
    STELLAR_NETWORK: z.preprocess(emptyStringToUndefined, z.enum(['testnet', 'public']).optional()),
    STELLAR_USDC_ISSUER: optionalStellarAddress,
    KUDI_TREASURY_STELLAR_ADDRESS: optionalStellarAddress,
    KUDI_STELLAR_TREASURY_WALLET_ID: optionalString,

    // Three-chain sponsorship configuration (optional outside production)
    PRIVY_SOLANA_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_SOLANA_GAS_WALLET_PUBKEY: optionalSolanaAddress,
    PRIVY_STELLAR_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_STELLAR_GAS_WALLET_PUBKEY: optionalStellarOrLegacyPubkey,
    PRIVY_EVM_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID: optionalSanitizedString,
    PRIVY_EVM_FEES_WALLET_ID: optionalSanitizedString,

    // Privy app & key quorum credentials (required in production, optional in dev/test)
    PRIVY_APP_ID: optionalSanitizedString,
    PRIVY_APP_SECRET: optionalSanitizedString,
    PRIVY_VERIFICATION_KEY_PEM: optionalSanitizedString,
    PRIVY_WALLET_OWNER_KEY_QUORUM_ID: optionalSanitizedString,
    PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: optionalSanitizedString,
    PRIVY_AUTHORIZATION_KEY_ID: optionalSanitizedString,

    // Gas payment mode
    GAS_PAYMENT_MODE: gasPaymentModeSchema,

    // Treasury addresses (required by API/worker startup validation)
    KUDI_TREASURY_SOLANA_ADDRESS: optionalString,
    KUDI_TREASURY_EVM_ADDRESS: optionalString,

    // Alchemy gas manager (EVM sponsorship)
    ALCHEMY_API_KEY: optionalString,
    ALCHEMY_GAS_POLICY_ID: optionalString,

    // Fiat payout providers (NGN off-ramp: MONNIFY | SQUAD | BACHS)
    MONNIFY_API_KEY: optionalString,
    MONNIFY_SECRET_KEY: optionalString,
    MONNIFY_CONTRACT_CODE: optionalString,
    MONNIFY_BASE_URL: optionalUrl,
    MONNIFY_SOURCE_ACCOUNT: optionalString,
    MONNIFY_WEBHOOK_SECRET: optionalString,
    SQUAD_SECRET_KEY: optionalString,
    SQUAD_BASE_URL: optionalUrl,
    SQUAD_BENEFICIARY_ACCOUNT: optionalString,
    BACHS_SECRET_KEY: optionalString,
    BACHS_BASE_URL: optionalUrl,
    BACHS_WEBHOOK_SIGNING_SECRET: optionalString,

    // Virtual-account & payout provider (MONNIFY | SQUAD | BACHS)
    ACTIVE_PAYMENT_PROVIDER: activePaymentProviderSchema,

    // Global fiat BaaS providers (USD / GBP / EUR virtual accounts & payouts)
    BRIDGE_API_KEY: optionalString,
    BRIDGE_BASE_URL: optionalUrl,
    BVNK_API_KEY: optionalString,
    BVNK_API_SECRET: optionalString,
    BVNK_BASE_URL: optionalUrl,
    CLEAR_JUNCTION_API_KEY: optionalString,
    CLEAR_JUNCTION_API_PASSWORD: optionalString,
    CLEAR_JUNCTION_BASE_URL: optionalUrl,
    ACTIVE_GLOBAL_PROVIDER_USD: z.string().optional().default('bridge'),
    ACTIVE_GLOBAL_PROVIDER_GBP: z.string().optional().default('clear_junction'),
    ACTIVE_GLOBAL_PROVIDER_EUR: z.string().optional().default('clear_junction'),

    // Identity verification simulation (never enable in production)
    IDENTITY_SIMULATE: optionalString,

    // Token config
    EIP712_TOKEN_NAME: z.string().default('USDC'),
    EIP712_TOKEN_VERSION: z.string().default('2'),

    // VASP partner
    VASP_PARTNER_API_KEY: optionalString,
    VASP_PARTNER_API_URL: z.string().url().default('https://api.busha.co/v1'),

    // Monitoring
    RECONCILIATION_ALERT_THRESHOLD_USDC: z.coerce.number().int().positive().default(10000),
    USDC_FEE: z.coerce.number().positive().default(0.01)
  })
  .superRefine((env, ctx) => {
    // Production: every required secret & live URL must be explicitly provided — zero testnet/sandbox defaults
    if (env.NODE_ENV === 'production') {
      if (!env.JWT_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET is required in production'
        });
      }
      if (!env.ADMIN_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ADMIN_API_KEY'],
          message: 'ADMIN_API_KEY is required in production'
        });
      }

      enforceProductionPrivyVars(ctx, env);

      // Core blockchain RPC / Horizon URLs must be explicit and non-testnet
      enforceProductionUrl(ctx, 'SOLANA_RPC_URL', env.SOLANA_RPC_URL, true, 'Solana');
      enforceProductionUrl(ctx, 'SOLANA_RPC_URL_FALLBACK', env.SOLANA_RPC_URL_FALLBACK, false, 'Solana');
      enforceProductionUrl(ctx, 'MONAD_RPC_URL', env.MONAD_RPC_URL, true, 'Monad');
      enforceProductionUrl(ctx, 'MONAD_RPC_URL_FALLBACK', env.MONAD_RPC_URL_FALLBACK, false, 'Monad');
      enforceProductionUrl(ctx, 'STELLAR_HORIZON_URL', env.STELLAR_HORIZON_URL, true, 'Stellar');
      enforceProductionUrl(ctx, 'STELLAR_HORIZON_URL_FALLBACK', env.STELLAR_HORIZON_URL_FALLBACK, false, 'Stellar');

      if (!env.MONAD_CHAIN_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONAD_CHAIN_ID'],
          message: 'MONAD_CHAIN_ID is required in production'
        });
      }
      if (env.STELLAR_NETWORK === 'testnet') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STELLAR_NETWORK'],
          message: 'STELLAR_NETWORK must be "public" in production'
        });
      }
      if (env.STELLAR_USDC_ISSUER === DEV_DEFAULTS.STELLAR_USDC_ISSUER_TESTNET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STELLAR_USDC_ISSUER'],
          message: 'STELLAR_USDC_ISSUER must not use the testnet USDC issuer in production'
        });
      }
      if (env.SOLANA_CAIP2 === DEV_DEFAULTS.SOLANA_CAIP2_DEVNET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SOLANA_CAIP2'],
          message: 'SOLANA_CAIP2 must not use the Solana devnet genesis hash in production'
        });
      }

      // Payment & global BaaS URLs: never allow sandbox URLs in production, and require
      // an explicit live URL whenever a provider is active or has credentials configured.
      const monnifyEnabled =
        env.ACTIVE_PAYMENT_PROVIDER === 'MONNIFY' || Boolean(env.MONNIFY_API_KEY || env.MONNIFY_SECRET_KEY);
      const squadEnabled =
        env.ACTIVE_PAYMENT_PROVIDER === 'SQUAD' || Boolean(env.SQUAD_SECRET_KEY);
      const bachsEnabled =
        env.ACTIVE_PAYMENT_PROVIDER === 'BACHS' || Boolean(env.BACHS_SECRET_KEY);
      const bridgeEnabled = Boolean(env.BRIDGE_API_KEY);
      const bvnkEnabled = Boolean(env.BVNK_API_KEY || env.BVNK_API_SECRET);
      const clearJunctionEnabled = Boolean(env.CLEAR_JUNCTION_API_KEY || env.CLEAR_JUNCTION_API_PASSWORD);

      enforceProductionUrl(ctx, 'MONNIFY_BASE_URL', env.MONNIFY_BASE_URL, monnifyEnabled, 'Monnify');
      enforceProductionUrl(ctx, 'SQUAD_BASE_URL', env.SQUAD_BASE_URL, squadEnabled, 'Squad');
      enforceProductionUrl(ctx, 'BACHS_BASE_URL', env.BACHS_BASE_URL, bachsEnabled, 'Bachs');
      enforceProductionUrl(ctx, 'BRIDGE_BASE_URL', env.BRIDGE_BASE_URL, bridgeEnabled, 'Bridge');
      enforceProductionUrl(ctx, 'BVNK_BASE_URL', env.BVNK_BASE_URL, bvnkEnabled, 'BVNK');
      enforceProductionUrl(
        ctx,
        'CLEAR_JUNCTION_BASE_URL',
        env.CLEAR_JUNCTION_BASE_URL,
        clearJunctionEnabled,
        'Clear Junction'
      );

      if (env.IDENTITY_SIMULATE === 'true') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IDENTITY_SIMULATE'],
          message: 'IDENTITY_SIMULATE must not be enabled in production'
        });
      }
    }
  })
  .transform((env) => {
    const isProd = env.NODE_ENV === 'production';
    return {
      ...env,
      SOLANA_RPC_URL: env.SOLANA_RPC_URL ?? DEV_DEFAULTS.SOLANA_RPC_URL,
      MONAD_RPC_URL: env.MONAD_RPC_URL ?? DEV_DEFAULTS.MONAD_RPC_URL,
      MONAD_CHAIN_ID: env.MONAD_CHAIN_ID ?? DEV_DEFAULTS.MONAD_CHAIN_ID,
      SOLANA_CAIP2:
        env.SOLANA_CAIP2 ?? (isProd ? DEV_DEFAULTS.SOLANA_CAIP2_MAINNET : DEV_DEFAULTS.SOLANA_CAIP2_DEVNET),
      STELLAR_HORIZON_URL: env.STELLAR_HORIZON_URL ?? DEV_DEFAULTS.STELLAR_HORIZON_URL,
      STELLAR_NETWORK: (env.STELLAR_NETWORK ?? (isProd ? 'public' : 'testnet')) as 'testnet' | 'public',
      STELLAR_USDC_ISSUER:
        env.STELLAR_USDC_ISSUER ??
        (isProd ? DEV_DEFAULTS.STELLAR_USDC_ISSUER_MAINNET : DEV_DEFAULTS.STELLAR_USDC_ISSUER_TESTNET),

      // Dev/test sandbox defaults NEVER apply in production
      MONNIFY_BASE_URL: isProd ? env.MONNIFY_BASE_URL : (env.MONNIFY_BASE_URL ?? DEV_DEFAULTS.MONNIFY_BASE_URL),
      SQUAD_BASE_URL: isProd ? env.SQUAD_BASE_URL : (env.SQUAD_BASE_URL ?? DEV_DEFAULTS.SQUAD_BASE_URL),
      BACHS_BASE_URL: isProd ? env.BACHS_BASE_URL : (env.BACHS_BASE_URL ?? DEV_DEFAULTS.BACHS_BASE_URL),
      BRIDGE_BASE_URL: isProd ? env.BRIDGE_BASE_URL : (env.BRIDGE_BASE_URL ?? DEV_DEFAULTS.BRIDGE_BASE_URL),
      BVNK_BASE_URL: isProd ? env.BVNK_BASE_URL : (env.BVNK_BASE_URL ?? DEV_DEFAULTS.BVNK_BASE_URL),
      CLEAR_JUNCTION_BASE_URL: isProd
        ? env.CLEAR_JUNCTION_BASE_URL
        : (env.CLEAR_JUNCTION_BASE_URL ?? DEV_DEFAULTS.CLEAR_JUNCTION_BASE_URL),

      // Preserve string types for callers while keeping Privy gas/quorum vars optional outside production
      PRIVY_APP_ID: env.PRIVY_APP_ID ?? '',
      PRIVY_APP_SECRET: env.PRIVY_APP_SECRET ?? '',
      PRIVY_VERIFICATION_KEY_PEM: env.PRIVY_VERIFICATION_KEY_PEM ?? '',
      PRIVY_WALLET_OWNER_KEY_QUORUM_ID: env.PRIVY_WALLET_OWNER_KEY_QUORUM_ID ?? '',
      PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: env.PRIVY_AUTHORIZATION_PRIVATE_KEY_B64 ?? '',
      PRIVY_AUTHORIZATION_KEY_ID: env.PRIVY_AUTHORIZATION_KEY_ID ?? '',
      PRIVY_SOLANA_GAS_WALLET_ID: env.PRIVY_SOLANA_GAS_WALLET_ID ?? '',
      PRIVY_SOLANA_GAS_WALLET_PUBKEY: env.PRIVY_SOLANA_GAS_WALLET_PUBKEY ?? '',
      PRIVY_STELLAR_GAS_WALLET_ID: env.PRIVY_STELLAR_GAS_WALLET_ID ?? '',
      PRIVY_STELLAR_GAS_WALLET_PUBKEY: env.PRIVY_STELLAR_GAS_WALLET_PUBKEY ?? '',
      PRIVY_EVM_GAS_WALLET_ID: env.PRIVY_EVM_GAS_WALLET_ID ?? '',
      PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID: env.PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID ?? '',
      PRIVY_EVM_FEES_WALLET_ID: env.PRIVY_EVM_FEES_WALLET_ID ?? ''
    };
  });

export const workerEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    HOSTNAME: optionalString,
    DATABASE_URL: optionalString,
    REDIS_URL: optionalString,
    ALCHEMY_API_KEY: optionalString,
    ALCHEMY_GAS_POLICY_ID: optionalString,
    MONAD_RPC_URL: optionalUrl,
    MONAD_RPC_URL_FALLBACK: optionalUrl,
    USDC_MINT_ADDRESS: solanaAddressSchema,
    USDT_MINT_ADDRESS: optionalSolanaAddress,
    AUSD_TOKEN_ADDRESS: evmAddressSchema,
    MONAD_CHAIN_ID: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()),
    SOLANA_RPC_URL: optionalUrl,
    SOLANA_RPC_URL_FALLBACK: optionalUrl,
    STELLAR_HORIZON_URL: optionalUrl,
    STELLAR_HORIZON_URL_FALLBACK: optionalUrl,
    STELLAR_NETWORK: z.preprocess(emptyStringToUndefined, z.enum(['testnet', 'public']).optional()),
    STELLAR_USDC_ISSUER: optionalStellarAddress,
    KUDI_TREASURY_STELLAR_ADDRESS: optionalStellarAddress,
    KUDI_STELLAR_TREASURY_WALLET_ID: optionalString,
    PRIVY_SOLANA_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_SOLANA_GAS_WALLET_PUBKEY: optionalSolanaAddress,
    PRIVY_STELLAR_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_STELLAR_GAS_WALLET_PUBKEY: optionalStellarOrLegacyPubkey,
    PRIVY_EVM_GAS_WALLET_ID: optionalSanitizedString,
    PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID: optionalSanitizedString,
    PRIVY_EVM_FEES_WALLET_ID: optionalSanitizedString,
    KUDI_TREASURY_SOLANA_ADDRESS: optionalString,
    KUDI_TREASURY_EVM_ADDRESS: optionalString,
    KUDI_SOLANA_TREASURY_WALLET_ID: optionalString,
    KUDI_EVM_TREASURY_WALLET_ID: optionalString,
    PRIVY_APP_ID: optionalSanitizedString,
    PRIVY_APP_SECRET: optionalSanitizedString,
    PRIVY_VERIFICATION_KEY_PEM: optionalSanitizedString,
    PRIVY_WALLET_OWNER_KEY_QUORUM_ID: optionalSanitizedString,
    PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: optionalSanitizedString,
    PRIVY_AUTHORIZATION_KEY_ID: optionalSanitizedString,
    GAS_PAYMENT_MODE: gasPaymentModeSchema,
    EIP712_TOKEN_NAME: z.string().default('USDC'),
    EIP712_TOKEN_VERSION: z.string().default('2'),
    RECONCILIATION_ALERT_THRESHOLD_USDC: z.coerce.number().int().positive().default(10000),
    USDC_FEE: z.coerce.number().positive().default(0.01)
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production'
        });
      }
      if (!env.REDIS_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'REDIS_URL is required in production'
        });
      }
      if (!env.KUDI_TREASURY_SOLANA_ADDRESS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['KUDI_TREASURY_SOLANA_ADDRESS'],
          message: 'KUDI_TREASURY_SOLANA_ADDRESS is required in production'
        });
      }
      if (!env.KUDI_TREASURY_EVM_ADDRESS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['KUDI_TREASURY_EVM_ADDRESS'],
          message: 'KUDI_TREASURY_EVM_ADDRESS is required in production'
        });
      }

      enforceProductionPrivyVars(ctx, env);

      enforceProductionUrl(ctx, 'SOLANA_RPC_URL', env.SOLANA_RPC_URL, true, 'Solana');
      enforceProductionUrl(ctx, 'SOLANA_RPC_URL_FALLBACK', env.SOLANA_RPC_URL_FALLBACK, false, 'Solana');
      enforceProductionUrl(ctx, 'MONAD_RPC_URL', env.MONAD_RPC_URL, true, 'Monad');
      enforceProductionUrl(ctx, 'MONAD_RPC_URL_FALLBACK', env.MONAD_RPC_URL_FALLBACK, false, 'Monad');
      enforceProductionUrl(ctx, 'STELLAR_HORIZON_URL', env.STELLAR_HORIZON_URL, true, 'Stellar');
      enforceProductionUrl(ctx, 'STELLAR_HORIZON_URL_FALLBACK', env.STELLAR_HORIZON_URL_FALLBACK, false, 'Stellar');

      if (!env.MONAD_CHAIN_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONAD_CHAIN_ID'],
          message: 'MONAD_CHAIN_ID is required in production'
        });
      }
      if (env.STELLAR_NETWORK === 'testnet') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STELLAR_NETWORK'],
          message: 'STELLAR_NETWORK must be "public" in production'
        });
      }
      if (env.STELLAR_USDC_ISSUER === DEV_DEFAULTS.STELLAR_USDC_ISSUER_TESTNET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STELLAR_USDC_ISSUER'],
          message: 'STELLAR_USDC_ISSUER must not use the testnet USDC issuer in production'
        });
      }

      if (env.GAS_PAYMENT_MODE === 'TREASURY_FEE_PAYER') {
        if (!env.KUDI_SOLANA_TREASURY_WALLET_ID) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['KUDI_SOLANA_TREASURY_WALLET_ID'],
            message: 'KUDI_SOLANA_TREASURY_WALLET_ID is required when GAS_PAYMENT_MODE=TREASURY_FEE_PAYER'
          });
        }
        if (!env.KUDI_EVM_TREASURY_WALLET_ID) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['KUDI_EVM_TREASURY_WALLET_ID'],
            message: 'KUDI_EVM_TREASURY_WALLET_ID is required when GAS_PAYMENT_MODE=TREASURY_FEE_PAYER'
          });
        }
      }
    }
  })
  .transform((env) => {
    const isProd = env.NODE_ENV === 'production';
    return {
      ...env,
      SOLANA_RPC_URL: env.SOLANA_RPC_URL ?? DEV_DEFAULTS.SOLANA_RPC_URL,
      MONAD_RPC_URL: env.MONAD_RPC_URL ?? DEV_DEFAULTS.MONAD_RPC_URL,
      MONAD_CHAIN_ID: env.MONAD_CHAIN_ID ?? DEV_DEFAULTS.MONAD_CHAIN_ID,
      STELLAR_HORIZON_URL: env.STELLAR_HORIZON_URL ?? DEV_DEFAULTS.STELLAR_HORIZON_URL,
      STELLAR_NETWORK: (env.STELLAR_NETWORK ?? (isProd ? 'public' : 'testnet')) as 'testnet' | 'public',
      STELLAR_USDC_ISSUER:
        env.STELLAR_USDC_ISSUER ??
        (isProd ? DEV_DEFAULTS.STELLAR_USDC_ISSUER_MAINNET : DEV_DEFAULTS.STELLAR_USDC_ISSUER_TESTNET),
      PRIVY_APP_ID: env.PRIVY_APP_ID ?? '',
      PRIVY_APP_SECRET: env.PRIVY_APP_SECRET ?? '',
      PRIVY_VERIFICATION_KEY_PEM: env.PRIVY_VERIFICATION_KEY_PEM ?? '',
      PRIVY_WALLET_OWNER_KEY_QUORUM_ID: env.PRIVY_WALLET_OWNER_KEY_QUORUM_ID ?? '',
      PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: env.PRIVY_AUTHORIZATION_PRIVATE_KEY_B64 ?? '',
      PRIVY_AUTHORIZATION_KEY_ID: env.PRIVY_AUTHORIZATION_KEY_ID ?? '',
      PRIVY_SOLANA_GAS_WALLET_ID: env.PRIVY_SOLANA_GAS_WALLET_ID ?? '',
      PRIVY_SOLANA_GAS_WALLET_PUBKEY: env.PRIVY_SOLANA_GAS_WALLET_PUBKEY ?? '',
      PRIVY_STELLAR_GAS_WALLET_ID: env.PRIVY_STELLAR_GAS_WALLET_ID ?? '',
      PRIVY_STELLAR_GAS_WALLET_PUBKEY: env.PRIVY_STELLAR_GAS_WALLET_PUBKEY ?? '',
      PRIVY_EVM_GAS_WALLET_ID: env.PRIVY_EVM_GAS_WALLET_ID ?? '',
      PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID: env.PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID ?? '',
      PRIVY_EVM_FEES_WALLET_ID: env.PRIVY_EVM_FEES_WALLET_ID ?? ''
    };
  });

const adminEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  KUDI_API_URL: z.string().url().default('http://localhost:4000')
});

const walletPublicEnvSchema = z.object({
  EXPO_PUBLIC_API_URL: z.string().url().optional(),
  EXPO_PUBLIC_PRIVY_APP_ID: z.string().optional()
});

function formatConfigError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
}

function parseEnv<T extends z.ZodTypeAny>(schema: T, env: NodeJS.ProcessEnv, name: string): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`[Config] Invalid ${name} environment: ${formatConfigError(result.error)}`);
  }
  return result.data;
}

function lazyConfig<T extends z.ZodTypeAny>(schema: T, name: string): z.infer<T> {
  let parsed: z.infer<T> | undefined;

  const getParsed = () => {
    if (!parsed) {
      parsed = parseEnv(schema, process.env, name);
    }
    return parsed;
  };

  return new Proxy({} as z.infer<T>, {
    get(_target, property) {
      const config = getParsed() as Record<PropertyKey, unknown>;
      return config[property];
    },
    has(_target, property) {
      const config = getParsed() as Record<PropertyKey, unknown>;
      return property in config;
    },
    ownKeys() {
      return Reflect.ownKeys(getParsed() as object);
    },
    getOwnPropertyDescriptor(_target, property) {
      const config = getParsed() as object;
      if (!(property in config)) return undefined;
      return { enumerable: true, configurable: true };
    }
  });
}

export const apiConfig = lazyConfig(apiEnvSchema, 'api');
export const workerConfig = lazyConfig(workerEnvSchema, 'worker');
export const adminConfig = lazyConfig(adminEnvSchema, 'admin');
export const walletPublicConfig = lazyConfig(walletPublicEnvSchema, 'wallet public');

export type ApiConfig = z.infer<typeof apiEnvSchema>;
export type WorkerConfig = z.infer<typeof workerEnvSchema>;
export type AdminConfig = z.infer<typeof adminEnvSchema>;
export type WalletPublicConfig = z.infer<typeof walletPublicEnvSchema>;

// ---------------------------------------------------------------------------
// R6: shared chain-config validation (fail closed), log redaction, RPC failover
// Single validator used by both API and worker at startup so placeholder or
// missing treasury/mint addresses can never reach transaction builders.
// ---------------------------------------------------------------------------

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58ToBytes(value: string): Uint8Array | undefined {
  const bytes: number[] = [0];
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) return undefined;
    let carry = digit;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (const char of value) {
    if (char !== '1') break;
    leadingZeros++;
  }
  const decoded = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    decoded[decoded.length - 1 - i] = bytes[i];
  }
  return decoded;
}

/** True for a real Solana pubkey: base58 decoding to exactly 32 bytes. */
export function isValidSolanaAddress(value: string | undefined): value is string {
  if (!value || typeof value !== 'string') return false;
  const decoded = base58ToBytes(value.trim());
  return !!decoded && decoded.length === 32;
}

/** True for a real EVM address: 0x + 40 hex chars. */
export function isValidEvmAddress(value: string | undefined): value is string {
  return !!value && /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}

/** True for a Stellar StrKey public key: G + 55 base32 chars. */
export function isValidStellarAddress(value: string | undefined): value is string {
  return !!value && /^G[A-Z2-7]{55}$/.test(value.trim());
}

/**
 * Matches explicit placeholder tokens/prefixes (e.g. `KudiTreasury...`, `0x...`,
 * `your_`, `placeholder`, `changeme`, `xxxx`, trailing/delimited `xxx`) without
 * false-positiving on short substrings (like `ausd` or `kudi`) that naturally
 * occur in valid random base58 Solana public keys.
 */
const PLACEHOLDER_HINT =
  /(\.\.\.|…|kuditreasury|your_|test_|todo_|sample_|fake_|mock_|replace_|insert_|_here|placeholder|changeme|example|dummy|xxxx|(?:^|[^a-zA-Z0-9])xxx(?:[^a-zA-Z0-9]|$)|xxx$)/i;

/** Catches dev placeholders (KudiTreasury..., 0x...AUSD, 0xYOUR_...) even if format-adjacent. */
export function looksLikePlaceholderAddress(value: string | undefined): boolean {
  if (!value || !value.trim()) return true;
  const trimmed = value.trim();
  return trimmed.includes('...') || /^0x\.{2,}/i.test(trimmed) || PLACEHOLDER_HINT.test(trimmed);
}

export interface ChainRuntimeConfigInput {
  nodeEnv?: string;
  solanaTreasuryAddress?: string;
  evmTreasuryAddress?: string;
  usdcMintAddress?: string;
  ausdTokenAddress?: string;
  monadChainId?: number;
  solanaCaip2?: string;
  privyAppId?: string;
  privyAppSecret?: string;
  privyVerificationKeyPEM?: string;
  privyWalletOwnerKeyQuorumID?: string;
  privyAuthorizationPrivateKeyB64?: string;
  privyAuthorizationKeyID?: string;
}

/**
 * Fail-closed startup validation shared by API and worker.
 * Throws with a clear, actionable message on any missing/invalid chain config.
 * Money-path addresses (treasury, mints) are validated in ALL environments;
 * third-party secrets (Privy) are required in production and warn otherwise.
 */
export function validateChainRuntimeConfig(input: ChainRuntimeConfigInput, serviceName = 'service'): void {
  const failures: string[] = [];

  if (!isValidSolanaAddress(input.solanaTreasuryAddress) || looksLikePlaceholderAddress(input.solanaTreasuryAddress)) {
    failures.push(
      'KUDI_TREASURY_SOLANA_ADDRESS must be a valid base58 Solana pubkey (no placeholders like KudiTreasury...)'
    );
  } else if (input.solanaTreasuryAddress.trim() === '11111111111111111111111111111111') {
    failures.push('KUDI_TREASURY_SOLANA_ADDRESS must not be the system program address');
  }
  if (!isValidEvmAddress(input.evmTreasuryAddress) || looksLikePlaceholderAddress(input.evmTreasuryAddress)) {
    failures.push(
      'KUDI_TREASURY_EVM_ADDRESS must be a valid 0x EVM address (no placeholders like 0x...AUSD)'
    );
  } else if (/^0x0{40}$/i.test(input.evmTreasuryAddress.trim())) {
    failures.push('KUDI_TREASURY_EVM_ADDRESS must not be the zero address (funds would be unrecoverable)');
  }
  if (!isValidSolanaAddress(input.usdcMintAddress)) {
    failures.push('USDC_MINT_ADDRESS must be a valid base58 Solana mint address');
  }
  if (!isValidEvmAddress(input.ausdTokenAddress) || looksLikePlaceholderAddress(input.ausdTokenAddress)) {
    failures.push('AUSD_TOKEN_ADDRESS must be a valid 0x EVM token contract address');
  } else if (/^0x0{40}$/i.test(input.ausdTokenAddress.trim())) {
    failures.push('AUSD_TOKEN_ADDRESS must not be the zero address');
  }
  if (!input.monadChainId || !Number.isInteger(input.monadChainId) || input.monadChainId <= 0) {
    failures.push('MONAD_CHAIN_ID must be a positive integer chain ID');
  }
  if (input.solanaCaip2 !== undefined && !/^solana:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.solanaCaip2)) {
    failures.push('SOLANA_CAIP2 must look like solana:<base58-genesis-hash>');
  }

  if (failures.length > 0) {
    throw new Error(
      `[Config] ${serviceName} refusing to boot with invalid chain config: ${failures.join('; ')}. ` +
        'Set the listed env vars to real chain values (see .env.example).'
    );
  }

  if (input.nodeEnv === 'production' && (!input.privyAppId || !input.privyAppSecret)) {
    throw new Error(
      `[Config] ${serviceName} refusing to boot: PRIVY_APP_ID and PRIVY_APP_SECRET are required in production.`
    );
  }
  if (input.nodeEnv !== 'production' && (!input.privyAppId || !input.privyAppSecret)) {
    console.warn(
      `[Config] ${serviceName} starting without PRIVY_APP_ID/PRIVY_APP_SECRET — Privy signing paths will fail at runtime.`
    );
  }
  // Pila pattern: optional key quorum vars — warn if missing outside production,
  // but don't hard-fail (backward-compatible).
  if (
    input.nodeEnv !== 'production' &&
    (!input.privyVerificationKeyPEM ||
      !input.privyWalletOwnerKeyQuorumID ||
      !input.privyAuthorizationPrivateKeyB64 ||
      !input.privyAuthorizationKeyID)
  ) {
    console.warn(
      '[Config] Starting without pila Privy key quorum variables (PRIVY_VERIFICATION_KEY_PEM, PRIVY_WALLET_OWNER_KEY_QUORUM_ID, PRIVY_AUTHORIZATION_PRIVATE_KEY_B64, PRIVY_AUTHORIZATION_KEY_ID). ' +
        'Run-time authorization context may be limited. Set these for pila‑style RPC auth.'
    );
  }
}

/** Truncate an address for logs: first/last 4 chars (e.g. "Abc1…wxyz"). Never log full addresses. */
export function redactAddress(address: string | undefined | null, visible = 4): string {
  if (!address || typeof address !== 'string') return '<missing>';
  if (address.length <= visible * 2 + 1) return '…';
  return `${address.slice(0, visible)}…${address.slice(-visible)}`;
}

/** Strip query strings/credentials from an RPC URL before logging (keys often live in query params). */
export function redactRpcUrl(url: string | undefined): string {
  if (!url) return '<missing>';
  try {
    const parsed = new URL(url);
    parsed.search = '';
    parsed.username = '';
    parsed.password = '';
    // Provider keys are also commonly embedded as the last path segment
    // (e.g. /v2/<KEY>, /v3/<KEY>) — mask anything that looks like a key.
    const segments = parsed.pathname.split('/').map((segment) => {
      if (/^[A-Za-z0-9_-]{20,}$/.test(segment)) return '[key]';
      const eq = segment.indexOf('=');
      if (eq >= 0) return `${segment.slice(0, eq + 1)}[redacted]`;
      return segment;
    });
    parsed.pathname = segments.join('/');
    return parsed.toString();
  } catch {
    return '<invalid-url>';
  }
}

/** Never log push tokens or secret-like values — log this placeholder instead. */
export const REDACTED = '[redacted]';

/**
 * POST JSON to the first healthy RPC endpoint (primary, then fallbacks).
 * Minimal failover helper for RPC read paths; listeners keep their own logic.
 */
export async function fetchJsonWithRpcFallback(
  endpoints: Array<string | undefined>,
  body: unknown,
  label = 'RPC'
): Promise<unknown> {
  const urls = endpoints.filter((u): u is string => !!u && u.length > 0);
  if (urls.length === 0) {
    throw new Error(`[${label}] No RPC endpoints configured (primary or fallback)`);
  }
  let lastError: unknown;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return (await res.json()) as unknown;
    } catch (err) {
      lastError = err;
      console.warn(
        `[${label}] RPC endpoint failed (${redactRpcUrl(url)}): ${err instanceof Error ? err.message : String(err)} — trying next`
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`[${label}] All RPC endpoints failed`);
}
