import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_MIN_DEPOSIT_USDC,
  DEFAULT_RATE_SPREAD_PCT,
  RECONCILIATION_UNBACKED_STATUSES,
  SWEEP_CLAIM_SQL_TEMPLATE,
  addressesEqual,
  applySpreadToRate,
  blendP2PQuotes,
  computeClampedSweepAmount,
  computeMedian,
  extractBinanceP2PAdPrices,
  extractBybitP2PAdPrices,
  extractPrivyWalletId,
  extractProcessedSolanaSignaturesForWallet,
  formatDepositUniqueSignature,
  isDepositEligibleForSweep,
  parseRateEnginePausedConfig,
  parseRateSpreadConfig,
  resolveMinDepositThreshold,
  safeParseMetadata
} from '../dist/lib/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(__dirname, '..');

// ============================================================================
// 1. Rate Blending, P2P Parsing & Admin Rate Config Tests
// ============================================================================

test('rate helpers: computeMedian resists P2P outlier ads for odd and even counts', () => {
  assert.equal(computeMedian([1580, 1590, 99999]), 1590);
  assert.equal(computeMedian([1580, 1584, 1588, 1592]), 1586);
  assert.equal(computeMedian([NaN, -5, 0, 1600]), 1600);
  assert.equal(computeMedian([]), null);
  assert.equal(computeMedian([0, -10, NaN]), null);
});

test('rate helpers: extractBinanceP2PAdPrices & extractBybitP2PAdPrices parse valid ads and drop junk', () => {
  const binancePayload = {
    data: [
      { adv: { price: '1605.50' } },
      { adv: { price: '1608.00' } },
      { adv: { price: '12.00' } }, // below 500 NGN floor
      { adv: { price: 'not-a-number' } },
      {}
    ]
  };
  assert.deepEqual(extractBinanceP2PAdPrices(binancePayload), [1605.5, 1608]);

  const bybitPayload = {
    result: {
      items: [
        { price: '1602.25' },
        { price: '1606.75' },
        { price: '0' },
        { price: null }
      ]
    }
  };
  assert.deepEqual(extractBybitP2PAdPrices(bybitPayload), [1602.25, 1606.75]);
});

test('rate helpers: blendP2PQuotes computes true average across responding sources with real bid/ask', () => {
  const blended = blendP2PQuotes([
    { source: 'binance_p2p_usdt', bidRate: 1600.0, askRate: 1612.0 },
    { source: 'bybit_p2p_usdt', bidRate: 1604.0, askRate: 1618.0 }
  ]);

  assert.ok(blended);
  assert.equal(blended.source, 'binance_p2p_usdt+bybit_p2p_usdt');
  assert.equal(blended.sourceCount, 2);
  assert.equal(blended.bidRate, 1602);
  assert.equal(blended.askRate, 1615);
  assert.equal(blended.midRate, 1608.5);
  // Real spread (13 NGN), not fabricated bid + 2
  assert.notEqual(blended.askRate, blended.bidRate + 2);

  // Single surviving P2P source still succeeds cleanly
  const single = blendP2PQuotes([
    { source: 'bybit_p2p_usdt', bidRate: 1595.5, askRate: 1605.5 }
  ]);
  assert.ok(single);
  assert.equal(single.source, 'bybit_p2p_usdt');
  assert.equal(single.bidRate, 1595.5);
  assert.equal(single.askRate, 1605.5);
  assert.equal(single.midRate, 1600.5);

  // Empty or invalid quotes return null
  assert.equal(blendP2PQuotes([]), null);
  assert.equal(blendP2PQuotes([{ source: 'bad', bidRate: 0, askRate: 1600 }]), null);
});

test('rate helpers: admin spread & pause config parsers and applySpreadToRate', () => {
  assert.equal(parseRateSpreadConfig(JSON.stringify({ spreadPercentage: 1.5 })), 1.5);
  assert.equal(parseRateSpreadConfig('2.25'), 2.25);
  assert.equal(parseRateSpreadConfig(JSON.stringify({ spreadPercentage: 0 })), 0);
  assert.equal(parseRateSpreadConfig(JSON.stringify({ spreadPercentage: 50 })), DEFAULT_RATE_SPREAD_PCT);
  assert.equal(parseRateSpreadConfig('invalid-json'), DEFAULT_RATE_SPREAD_PCT);
  assert.equal(parseRateSpreadConfig(null), DEFAULT_RATE_SPREAD_PCT);

  assert.equal(parseRateEnginePausedConfig(JSON.stringify({ paused: true })), true);
  assert.equal(parseRateEnginePausedConfig(JSON.stringify({ paused: false })), false);
  assert.equal(parseRateEnginePausedConfig(JSON.stringify({ enabled: true })), true);
  assert.equal(parseRateEnginePausedConfig('true'), true);
  assert.equal(parseRateEnginePausedConfig('false'), false);
  assert.equal(parseRateEnginePausedConfig(undefined), false);

  assert.equal(applySpreadToRate(1600, 1.0), 1584);
  assert.equal(applySpreadToRate(1600, 1.5), 1576);
  assert.equal(applySpreadToRate(1600, 0), 1600);
  assert.throws(() => applySpreadToRate(0, 1), /Invalid raw rate/);
});

// ============================================================================
// 2. Sweep Eligibility, Clamping & Atomic SQL Helper Tests
// ============================================================================

test('sweep helpers: SWEEP_CLAIM_SQL_TEMPLATE uses atomic subquery FOR UPDATE SKIP LOCKED without outer join', () => {
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /UPDATE "Deposit"/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /SET "cashOutStatus" = 'PENDING'/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /WHERE id IN \(\s*SELECT id\s+FROM "Deposit"/s);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /"creditStatus" = 'CREDITED'/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /"privyWalletId" IS NOT NULL/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /"cashOutStatus" IS NULL OR "cashOutStatus" IN \('PENDING', 'FAILED'\)/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /INTERVAL '30 seconds'/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /FOR UPDATE SKIP LOCKED/);
  assert.match(SWEEP_CLAIM_SQL_TEMPLATE, /RETURNING/);
  assert.doesNotMatch(SWEEP_CLAIM_SQL_TEMPLATE, /LEFT\s+JOIN|RIGHT\s+JOIN|OUTER\s+JOIN/i);
});

test('sweep helpers: isDepositEligibleForSweep enforces creditStatus, privyWalletId, cashOutStatus, and 30s cooldown', () => {
  const now = Date.now();
  const oldDate = new Date(now - 60_000);
  const freshDate = new Date(now - 5_000);

  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: 'wallet_123', cashOutStatus: null, updatedAt: oldDate },
      now
    ),
    true
  );
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: 'wallet_123', cashOutStatus: 'FAILED', updatedAt: oldDate },
      now
    ),
    true
  );
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: 'wallet_123', cashOutStatus: 'PENDING', updatedAt: oldDate },
      now
    ),
    true
  );
  // Too recent (< 30s)
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: 'wallet_123', cashOutStatus: null, updatedAt: freshDate },
      now
    ),
    false
  );
  // Float / self-custody wallet (privyWalletId IS NULL)
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: null, cashOutStatus: null, updatedAt: oldDate },
      now
    ),
    false
  );
  // Already confirmed
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'CREDITED', privyWalletId: 'wallet_123', cashOutStatus: 'CONFIRMED', updatedAt: oldDate },
      now
    ),
    false
  );
  // Not credited
  assert.equal(
    isDepositEligibleForSweep(
      { creditStatus: 'PENDING', privyWalletId: 'wallet_123', cashOutStatus: null, updatedAt: oldDate },
      now
    ),
    false
  );
});

test('sweep helpers: computeClampedSweepAmount handles full, clamped, already-at-treasury, and dust cases', () => {
  // Full balance available
  const full = computeClampedSweepAmount({
    depositAmountUSDC: 100,
    onChainBalance: 150,
    walletAddress: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    treasuryAddress: '9xQEWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
  });
  assert.deepEqual(full, { action: 'SWEEP', sweepAmount: 100, shortfallUSDC: 0 });

  // Clamped to lower live on-chain balance
  const clamped = computeClampedSweepAmount({
    depositAmountUSDC: 100,
    onChainBalance: 42.1234569,
    walletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    treasuryAddress: '0x000000000000000000000000000000000000dEaD'
  });
  assert.deepEqual(clamped, { action: 'SWEEP', sweepAmount: 42.123456, shortfallUSDC: 57.876544 });

  // Case-insensitive EIP-55 EVM treasury equality
  const atTreasury = computeClampedSweepAmount({
    depositAmountUSDC: 50,
    onChainBalance: 50,
    walletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    treasuryAddress: '0x71c7656ec7ab88b098defb751b7401b5f6d8976f'
  });
  assert.deepEqual(atTreasury, { action: 'ALREADY_AT_TREASURY', sweepAmount: 0, shortfallUSDC: 0 });

  // Zero / dust on-chain balance
  const empty = computeClampedSweepAmount({
    depositAmountUSDC: 25,
    onChainBalance: 0,
    walletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    treasuryAddress: '0x000000000000000000000000000000000000dEaD'
  });
  assert.deepEqual(empty, { action: 'DUST_OR_EMPTY', sweepAmount: 0, shortfallUSDC: 25 });
});

test('reconciliation helpers: RECONCILIATION_UNBACKED_STATUSES covers all unbacked cashOutStatus states', () => {
  for (const required of [
    'PENDING',
    'FAILED',
    'SWEEP_PENDING',
    'SWEEP_PROCESSING',
    'SWEEP_FAILED',
    'FLOAT_EXPOSURE',
    'SWEEP_UNSUPPORTED',
    'BLOCKED'
  ]) {
    assert.ok(RECONCILIATION_UNBACKED_STATUSES.includes(required), `Missing status ${required}`);
  }
});

// ============================================================================
// 3. Metadata Parsing, Thresholds & Multi-Transfer Signature Helpers
// ============================================================================

test('metadata helpers: safeParseMetadata & extractPrivyWalletId handle JSON strings, objects, and malformed input', () => {
  assert.deepEqual(safeParseMetadata('{"privyWalletId":"pw_abc123"}'), { privyWalletId: 'pw_abc123' });
  assert.deepEqual(safeParseMetadata({ privyWalletId: 'pw_obj' }), { privyWalletId: 'pw_obj' });
  assert.equal(safeParseMetadata('{broken json'), null);
  assert.equal(safeParseMetadata('[1,2,3]'), null);
  assert.equal(safeParseMetadata(''), null);
  assert.equal(safeParseMetadata(null), null);

  // Dedicated column wins over metadata JSON
  assert.equal(
    extractPrivyWalletId({ privyWalletId: 'pw_col', metadata: '{"privyWalletId":"pw_meta"}' }),
    'pw_col'
  );
  // Falls back cleanly to parsed JSON metadata when column is null
  assert.equal(
    extractPrivyWalletId({ privyWalletId: null, metadata: '{"privyWalletId":"pw_from_json"}' }),
    'pw_from_json'
  );
  // Never throws on malformed metadata
  assert.equal(extractPrivyWalletId({ privyWalletId: null, metadata: '{not-json' }), null);
});

test('deposit helpers: minDeposit threshold, EIP-55 address equality, and multi-transfer composite signatures', () => {
  assert.equal(resolveMinDepositThreshold(undefined), DEFAULT_MIN_DEPOSIT_USDC);
  assert.equal(resolveMinDepositThreshold({ minDeposit: '0.50' }), 0.5);
  assert.equal(resolveMinDepositThreshold({ minDeposit: 2 }), 2);
  assert.equal(resolveMinDepositThreshold({ minDeposit: -1 }), DEFAULT_MIN_DEPOSIT_USDC);

  // EIP-55 EVM addresses match case-insensitively; Solana/Stellar stay exact
  assert.equal(
    addressesEqual('0xAbCdEf0123456789012345678901234567890123', '0xabcdef0123456789012345678901234567890123'),
    true
  );
  assert.equal(
    addressesEqual('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', '7xkxtg2cw87d97txjsdpbd5jbkhetqa83tzrujosgasu'),
    false
  );

  // Multi-transfer batch transactions to two Kudi users produce distinct signatures
  const evmUser1 = formatDepositUniqueSignature({
    chainType: 'EVM',
    signature: '0xtxhash',
    userWalletAddress: '0xAAA0000000000000000000000000000000000001'
  });
  const evmUser2 = formatDepositUniqueSignature({
    chainType: 'EVM',
    signature: '0xtxhash',
    userWalletAddress: '0xBBB0000000000000000000000000000000000002'
  });
  assert.notEqual(evmUser1, evmUser2);
  assert.equal(evmUser1, '0xtxhash:0xaaa0000000000000000000000000000000000001');

  // Stellar preserves composite txHash:operationId
  assert.equal(
    formatDepositUniqueSignature({
      chainType: 'STELLAR',
      signature: 'abcd1234:99887766',
      userWalletAddress: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
    }),
    'abcd1234:99887766'
  );

  // Solana per-wallet processed set skips processed wallet without dropping sibling user in same batch tx
  const stored = new Set(['5batchSig:WalletA', '5legacySig']);
  const forA = extractProcessedSolanaSignaturesForWallet(stored, 'WalletA');
  const forB = extractProcessedSolanaSignaturesForWallet(stored, 'WalletB');
  assert.equal(forA.has('5batchSig'), true);
  assert.equal(forA.has('5legacySig'), true);
  assert.equal(forB.has('5batchSig'), false);
  assert.equal(forB.has('5legacySig'), true);
});

// ============================================================================
// 4. Static Safety & Remediation Regression Guards
// ============================================================================

test('regression guards: removed static rate fallback, alert spam, MySQL LIMIT 1, Paystack/Korapay stubs, and dead scripts', () => {
  const rateSrc = fs.readFileSync(path.join(workerRoot, 'src/processors/ratePollerProcessor.ts'), 'utf8');
  assert.doesNotMatch(rateSrc, /STATIC_FALLBACK/);
  assert.doesNotMatch(rateSrc, /1585\.50/);
  assert.match(rateSrc, /RATE_FEED_DOWN/);
  assert.match(rateSrc, /fx_cross_rates/);

  const reconSrc = fs.readFileSync(path.join(workerRoot, 'src/processors/reconciliationProcessor.ts'), 'utf8');
  assert.doesNotMatch(reconSrc, /unbacked-\$\{Date\.now\(\)\}/);
  assert.match(reconSrc, /unbacked-exposure-active/);
  assert.doesNotMatch(reconSrc, /0::NUMERIC\s+AS\s+"floatExposureUSDC"/);

  const webhookSrc = fs.readFileSync(path.join(workerRoot, 'src/processors/webhookProcessor.ts'), 'utf8');
  assert.doesNotMatch(webhookSrc, /processedEventIds/);
  assert.doesNotMatch(webhookSrc, /korapay|paystack/i);
  assert.match(webhookSrc, /ProcessedWebhook/);

  const transferSrc = fs.readFileSync(path.join(workerRoot, 'src/workers/transferWorker.ts'), 'utf8');
  assert.doesNotMatch(transferSrc, /UPDATE "Transfer"[\s\S]*?LIMIT 1/);
  assert.doesNotMatch(transferSrc, /SELECT metadata FROM "TransferMetadata"/);
  assert.match(transferSrc, /ON CONFLICT \("userId", "walletId", asset, "toAddress", amount, status\)/);

  const workersIndexSrc = fs.readFileSync(path.join(workerRoot, 'src/workers/index.ts'), 'utf8');
  assert.doesNotMatch(workersIndexSrc, /can you run it for me/i);
  assert.match(workersIndexSrc, /deposit-sweep/);
  assert.match(workersIndexSrc, /processSweepRetries/);

  const pkg = JSON.parse(fs.readFileSync(path.join(workerRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.engines?.node, '>=20.0.0');
  assert.equal(pkg.scripts?.['start:river'], undefined);
});
