import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiEnvSchema,
  workerEnvSchema,
  looksLikePlaceholderAddress,
  isTestnetOrSandboxUrl
} from '../dist/index.js';

const BASE_ADDRESSES = {
  USDC_MINT_ADDRESS: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
  AUSD_TOKEN_ADDRESS: '0x534b2f3A21130d7a60830c2Df862319e593943A3'
};

const PROD_VALID_API_ENV = {
  NODE_ENV: 'production',
  ...BASE_ADDRESSES,
  JWT_SECRET: 'super-strong-prod-jwt-secret',
  ADMIN_API_KEY: 'super-strong-admin-key',
  SOLANA_RPC_URL: 'https://api.mainnet-beta.solana.com',
  MONAD_RPC_URL: 'https://rpc.monad.xyz',
  MONAD_CHAIN_ID: '143',
  STELLAR_HORIZON_URL: 'https://horizon.stellar.org',
  STELLAR_NETWORK: 'public',
  ACTIVE_PAYMENT_PROVIDER: 'MONNIFY',
  MONNIFY_API_KEY: 'MK_PROD_KEY',
  MONNIFY_SECRET_KEY: 'MK_PROD_SECRET',
  MONNIFY_CONTRACT_CODE: '1234567890',
  MONNIFY_BASE_URL: 'https://api.monnify.com',
  MONNIFY_SOURCE_ACCOUNT: '0123456789',
  MONNIFY_WEBHOOK_SECRET: 'monnify-webhook-secret',
  PRIVY_APP_ID: 'privy_app_123',
  PRIVY_APP_SECRET: 'privy_secret_123',
  PRIVY_VERIFICATION_KEY_PEM: 'pem_key',
  PRIVY_WALLET_OWNER_KEY_QUORUM_ID: 'quorum_123',
  PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: 'auth_key_b64',
  PRIVY_AUTHORIZATION_KEY_ID: 'auth_key_id',
  PRIVY_SOLANA_GAS_WALLET_ID: 'sol_wallet_1',
  PRIVY_SOLANA_GAS_WALLET_PUBKEY: '7HZUQrmHYo5o7uqGAd1mLPTr3g6uT7HoRgUpF7s81dEa',
  PRIVY_STELLAR_GAS_WALLET_ID: 'xlm_wallet_1',
  PRIVY_STELLAR_GAS_WALLET_PUBKEY: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  PRIVY_EVM_GAS_WALLET_ID: 'evm_gas_1',
  PRIVY_EVM_SETTLEMENT_LIQUIDITY_WALLET_ID: 'evm_liq_1',
  PRIVY_EVM_FEES_WALLET_ID: 'evm_fees_1'
};

test('config: dev environment succeeds without Privy gas/quorum vars and gets dev/sandbox defaults', () => {
  const parsed = apiEnvSchema.safeParse({
    NODE_ENV: 'development',
    ...BASE_ADDRESSES
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.SOLANA_RPC_URL, 'https://api.devnet.solana.com');
    assert.equal(parsed.data.MONAD_RPC_URL, 'https://testnet-rpc.monad.xyz');
    assert.equal(parsed.data.STELLAR_HORIZON_URL, 'https://horizon-testnet.stellar.org');
    assert.equal(parsed.data.STELLAR_NETWORK, 'testnet');
    assert.equal(parsed.data.MONNIFY_BASE_URL, 'https://sandbox.monnify.com');
    assert.equal(parsed.data.BACHS_BASE_URL, 'https://sandbox-api.bachs.io');
    assert.equal(parsed.data.BVNK_BASE_URL, 'https://api.sandbox.bvnk.com');
    assert.equal(parsed.data.CLEAR_JUNCTION_BASE_URL, 'https://sandbox.clearjunction.com');
    assert.equal(parsed.data.ACTIVE_PAYMENT_PROVIDER, 'BACHS');
    assert.equal(parsed.data.PRIVY_APP_ID, '');
  }
});

test('config: production fails when RPC or active provider URLs are omitted (no silent testnet/sandbox leak)', () => {
  const { SOLANA_RPC_URL: _s, MONAD_RPC_URL: _m, STELLAR_HORIZON_URL: _st, MONNIFY_BASE_URL: _mb, ...missingUrls } =
    PROD_VALID_API_ENV;
  const parsed = apiEnvSchema.safeParse(missingUrls);
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const paths = new Set(parsed.error.issues.map((i) => i.path.join('.')));
    assert.ok(paths.has('SOLANA_RPC_URL'));
    assert.ok(paths.has('MONAD_RPC_URL'));
    assert.ok(paths.has('STELLAR_HORIZON_URL'));
    assert.ok(paths.has('MONNIFY_BASE_URL'));
  }
});

test('config: production rejects explicit testnet/devnet/sandbox URLs across all chains & rails', () => {
  const parsed = apiEnvSchema.safeParse({
    ...PROD_VALID_API_ENV,
    SOLANA_RPC_URL: 'https://api.devnet.solana.com',
    MONAD_RPC_URL: 'https://testnet-rpc.monad.xyz',
    STELLAR_HORIZON_URL: 'https://horizon-testnet.stellar.org',
    MONNIFY_BASE_URL: 'https://sandbox.monnify.com',
    SQUAD_BASE_URL: 'https://sandbox-api-d.squadco.com',
    BACHS_BASE_URL: 'https://sandbox-api.bachs.io',
    BVNK_BASE_URL: 'https://api.sandbox.bvnk.com',
    CLEAR_JUNCTION_BASE_URL: 'https://sandbox.clearjunction.com'
  });
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const paths = new Set(parsed.error.issues.map((i) => i.path.join('.')));
    for (const field of [
      'SOLANA_RPC_URL',
      'MONAD_RPC_URL',
      'STELLAR_HORIZON_URL',
      'MONNIFY_BASE_URL',
      'SQUAD_BASE_URL',
      'BACHS_BASE_URL',
      'BVNK_BASE_URL',
      'CLEAR_JUNCTION_BASE_URL'
    ]) {
      assert.ok(paths.has(field), `Expected validation error for ${field}`);
    }
  }
});

test('config: production succeeds with valid live URLs and never injects sandbox defaults for unused providers', () => {
  const parsed = apiEnvSchema.safeParse(PROD_VALID_API_ENV);
  assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues));
  if (parsed.success) {
    assert.equal(parsed.data.ACTIVE_PAYMENT_PROVIDER, 'MONNIFY');
    assert.equal(parsed.data.MONNIFY_BASE_URL, 'https://api.monnify.com');
    assert.equal(parsed.data.MONNIFY_WEBHOOK_SECRET, 'monnify-webhook-secret');
    assert.equal(parsed.data.BACHS_BASE_URL, undefined);
    assert.equal(parsed.data.BVNK_BASE_URL, undefined);
    assert.equal(parsed.data.CLEAR_JUNCTION_BASE_URL, undefined);
    assert.equal(parsed.data.SQUAD_BASE_URL, undefined);
  }
});

test('config: workerEnvSchema includes REDIS_URL, DATABASE_URL, ALCHEMY_* and makes Privy optional in dev', () => {
  const parsed = workerEnvSchema.safeParse({
    NODE_ENV: 'development',
    ...BASE_ADDRESSES,
    REDIS_URL: 'redis://localhost:6379',
    DATABASE_URL: 'postgresql://localhost:5432/kudi',
    ALCHEMY_API_KEY: 'alch_123',
    ALCHEMY_GAS_POLICY_ID: 'policy_123'
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.REDIS_URL, 'redis://localhost:6379');
    assert.equal(parsed.data.DATABASE_URL, 'postgresql://localhost:5432/kudi');
    assert.equal(parsed.data.ALCHEMY_API_KEY, 'alch_123');
    assert.equal(parsed.data.ALCHEMY_GAS_POLICY_ID, 'policy_123');
  }
});

test('config: looksLikePlaceholderAddress rejects placeholders without false-positiving on ausd/kudi substrings', () => {
  // Real random base58 Solana addresses containing short substrings like "ausd" or "kudi"
  assert.equal(looksLikePlaceholderAddress('7HZUQrmHYo5o7uqGAd1mLPTr3g6uT7HoRgUpF7s81dEa'), false);
  assert.equal(looksLikePlaceholderAddress('AbC1kudiXyZ9ausdMnP3qRsTuVw123456789ABCDEFGH'), false);
  assert.equal(looksLikePlaceholderAddress('0x534b2f3A21130d7a60830c2Df862319e593943A3'), false);

  // Explicit placeholder patterns
  assert.equal(looksLikePlaceholderAddress('KudiTreasurySolanaDevnet11111111111111111111'), true);
  assert.equal(looksLikePlaceholderAddress('0x...AUSD'), true);
  assert.equal(looksLikePlaceholderAddress('0xYOUR_EVM_ADDRESS'), true);
  assert.equal(looksLikePlaceholderAddress('placeholder_address'), true);
  assert.equal(looksLikePlaceholderAddress('changeme'), true);
  assert.equal(looksLikePlaceholderAddress('0x1234567890xxx'), true);
  assert.equal(looksLikePlaceholderAddress('xxxx1111'), true);
  assert.equal(looksLikePlaceholderAddress(''), true);
  assert.equal(looksLikePlaceholderAddress(undefined), true);

  assert.equal(isTestnetOrSandboxUrl('https://api-d.squadco.com'), false);
  assert.equal(isTestnetOrSandboxUrl('https://sandbox-api-d.squadco.com'), true);
});
