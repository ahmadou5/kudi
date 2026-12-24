import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RateService,
  getDefaultFeeConfig,
  calculateFiatFeeNGN,
  extractFiatFeeFromGrossNGN,
  calculateCryptoFeeUSDC,
} from '../dist/testExports.mjs';

test('balance-ledger: RateService boots stale until first live rate and computes blended P2P average', () => {
  const rateService = new RateService();
  const bootState = rateService.getRateState();
  assert.equal(bootState.isStale, true);
  assert.equal(bootState.paused, false);

  // Blended average of Binance P2P + Bybit P2P
  assert.equal(rateService.computeBlendedP2PRate(1600, 1620), 1610);
  assert.equal(rateService.computeBlendedP2PRate(1590, null), 1590);
  assert.equal(rateService.computeBlendedP2PRate(null, 1605), 1605);
  assert.equal(rateService.computeBlendedP2PRate(null, null), null);
});

test('balance-ledger: fiat & crypto fee math invert cleanly with FeeConfig', () => {
  const cfg = getDefaultFeeConfig();
  assert.equal(cfg.fiatWithdrawal.flatNGN, 20);

  const fee = calculateFiatFeeNGN(50_000, cfg);
  assert.equal(fee, 20);

  const extracted = extractFiatFeeFromGrossNGN(50_020, cfg);
  assert.equal(extracted.feeNGN, 20);
  assert.equal(extracted.netAmountNGN, 50_000);

  // Percentage + flat fee test
  const pctCfg = {
    ...cfg,
    fiatWithdrawal: { flatNGN: 50, percent: 1, minNGN: 100, maxNGN: 500 },
  };
  assert.equal(calculateFiatFeeNGN(1000, pctCfg), 100); // clamped to minNGN
  assert.equal(calculateFiatFeeNGN(200_000, pctCfg), 500); // clamped to maxNGN

  const cryptoFee = calculateCryptoFeeUSDC(100, 'stellar', cfg);
  assert.equal(cryptoFee, cfg.cryptoWithdrawal.flatUSDC);
});
