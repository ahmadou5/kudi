import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveGasPaymentMode,
  resolveSweepAmount,
  computeUnbackedExposure,
} from '../../../packages/chains/dist/index.mjs';
import { looksLikePlaceholderAddress } from '../../../packages/config/dist/index.mjs';
import { isMonnifyConfigured } from '../dist/testExports.mjs';

test('sweep-treasury: looksLikePlaceholderAddress rejects placeholder treasury strings and accepts real addresses', () => {
  assert.equal(looksLikePlaceholderAddress('KudiTreasurySolanaDevnet11111111111111111111'), true);
  assert.equal(looksLikePlaceholderAddress('0xKudiTreasuryMonadMetropolisTestnet000'), true);
  assert.equal(looksLikePlaceholderAddress(''), true);
  assert.equal(looksLikePlaceholderAddress('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'), false);
  assert.equal(looksLikePlaceholderAddress('0x534b2f3A21130d7a60830c2Df862319e593943A3'), false);
});

test('sweep-treasury: computeUnbackedExposure aggregates pending and failed deposits without double counting', () => {
  const result = computeUnbackedExposure([
    { cashOutStatus: 'PENDING', amountUSDC: 25.5 },
    { cashOutStatus: 'FAILED', amountUSDC: 14.5 },
    { cashOutStatus: 'PENDING', amountUSDC: 10 },
  ]);

  assert.equal(result.totalUSDC, 50);
  assert.equal(result.byStatus.PENDING, 35.5);
  assert.equal(result.byStatus.FAILED, 14.5);
});

test('sweep-treasury: resolveSweepAmount clamps partial on-chain balances safely', () => {
  const full = resolveSweepAmount({
    detectedUSDC: 50,
    availableUSDC: 55,
    chain: 'solana',
  });
  assert.ok(full.sweepAmount > 0 && full.sweepAmount <= 50);

  const partial = resolveSweepAmount({
    detectedUSDC: 100,
    availableUSDC: 40,
    chain: 'monad',
  });
  assert.ok(partial.sweepAmount <= 40);
  assert.ok(partial.shortfallUSDC >= 60);
});

test('sweep-treasury: isMonnifyConfigured rejects placeholder credentials', () => {
  const prevApi = process.env.MONNIFY_API_KEY;
  const prevSecret = process.env.MONNIFY_SECRET_KEY;
  const prevCode = process.env.MONNIFY_CONTRACT_CODE;
  try {
    process.env.MONNIFY_API_KEY = 'your_monnify_key_here';
    process.env.MONNIFY_SECRET_KEY = 'placeholder';
    process.env.MONNIFY_CONTRACT_CODE = '123456';
    assert.equal(isMonnifyConfigured(), false);
  } finally {
    if (prevApi === undefined) delete process.env.MONNIFY_API_KEY;
    else process.env.MONNIFY_API_KEY = prevApi;
    if (prevSecret === undefined) delete process.env.MONNIFY_SECRET_KEY;
    else process.env.MONNIFY_SECRET_KEY = prevSecret;
    if (prevCode === undefined) delete process.env.MONNIFY_CONTRACT_CODE;
    else process.env.MONNIFY_CONTRACT_CODE = prevCode;
  }
});

test('sweep-treasury: resolveGasPaymentMode honors stored value, env fallback, and PRIVY_SPONSOR default', () => {
  const savedEnv = process.env.GAS_PAYMENT_MODE;
  try {
    delete process.env.GAS_PAYMENT_MODE;
    assert.equal(resolveGasPaymentMode('TREASURY_FEE_PAYER'), 'TREASURY_FEE_PAYER');
    assert.equal(resolveGasPaymentMode('USER_PAYS'), 'USER_PAYS');
    assert.equal(resolveGasPaymentMode('PRIVY_SPONSOR'), 'PRIVY_SPONSOR');
    assert.equal(resolveGasPaymentMode(undefined), 'PRIVY_SPONSOR');
    assert.equal(resolveGasPaymentMode('unknown_mode'), 'PRIVY_SPONSOR');

    process.env.GAS_PAYMENT_MODE = 'TREASURY_FEE_PAYER';
    assert.equal(resolveGasPaymentMode(undefined), 'TREASURY_FEE_PAYER');
  } finally {
    if (savedEnv === undefined) delete process.env.GAS_PAYMENT_MODE;
    else process.env.GAS_PAYMENT_MODE = savedEnv;
  }
});
