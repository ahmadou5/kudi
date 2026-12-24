import test from 'node:test';
import assert from 'node:assert/strict';
import { KYCTier } from '../../../packages/types/dist/index.mjs';
import {
  formatCheck,
  hashIdentityNumber,
  dailyLimitForTier,
  singleLimitForTier,
  exceedsSingleLimit,
  setComplianceLimitOverrides,
  resetComplianceLimitOverrides,
  createSquadVirtualAccount,
} from '../dist/testExports.mjs';

test('kyc: validates BVN & NIN 11-digit format strictly', () => {
  assert.equal(formatCheck('BVN', '22233344455'), null);
  assert.ok(formatCheck('BVN', '12345'));
  assert.equal(formatCheck('NIN', '99988877766'), null);
  assert.ok(formatCheck('NIN', 'abc'));
});

test('kyc: computes deterministic salted SHA-256 hashes separated by ID type', () => {
  const bvnHash1 = hashIdentityNumber('BVN', '22233344455');
  const bvnHash2 = hashIdentityNumber('BVN', '22233344455');
  const ninHash = hashIdentityNumber('NIN', '22233344455');

  assert.equal(bvnHash1, bvnHash2);
  assert.equal(bvnHash1.length, 64);
  assert.notEqual(bvnHash1, ninHash);
});

test('kyc: enforces TIER_1 single limit <= daily limit and live compliance overrides', () => {
  resetComplianceLimitOverrides();
  assert.equal(dailyLimitForTier(KYCTier.UNVERIFIED), 0);
  assert.equal(dailyLimitForTier(KYCTier.TIER_1), 100_000);
  assert.equal(singleLimitForTier(KYCTier.TIER_1), 100_000);
  assert.ok(singleLimitForTier(KYCTier.TIER_1) <= dailyLimitForTier(KYCTier.TIER_1));
  assert.equal(dailyLimitForTier(KYCTier.TIER_2), 5_000_000);
  assert.equal(singleLimitForTier(KYCTier.TIER_2), 2_000_000);

  assert.equal(exceedsSingleLimit(KYCTier.TIER_1, 100_000), false);
  assert.equal(exceedsSingleLimit(KYCTier.TIER_1, 100_001), true);

  // Dynamic compliance override clamping single <= daily
  setComplianceLimitOverrides({
    tier1DailyLimitNGN: 50_000,
    tier1SingleLimitNGN: 80_000, // should clamp to 50_000
    tier2DailyLimitNGN: 10_000_000,
    tier2SingleLimitNGN: 3_000_000,
  });
  assert.equal(dailyLimitForTier(KYCTier.TIER_1), 50_000);
  assert.equal(singleLimitForTier(KYCTier.TIER_1), 50_000);
  assert.equal(dailyLimitForTier(KYCTier.TIER_2), 10_000_000);
  assert.equal(singleLimitForTier(KYCTier.TIER_2), 3_000_000);

  resetComplianceLimitOverrides();
});

test('kyc: Squad virtual account rejects missing real PII instead of using fake fallbacks', async () => {
  const prevKey = process.env.SQUAD_SECRET_KEY;
  process.env.SQUAD_SECRET_KEY = 'sk_live_real_test_key_12345';
  try {
    await assert.rejects(
      () =>
        createSquadVirtualAccount({
          customerIdentifier: 'KUDI_VA_1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          // Missing mobileNum, dob, address
        }),
      /valid Nigerian phone number/i
    );

    await assert.rejects(
      () =>
        createSquadVirtualAccount({
          customerIdentifier: 'KUDI_VA_1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          mobileNum: '08091112222',
          // Missing dob
        }),
      /date of birth is required/i
    );

    await assert.rejects(
      () =>
        createSquadVirtualAccount({
          customerIdentifier: 'KUDI_VA_1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          mobileNum: '08091112222',
          dob: '1994-05-12',
          // Missing address
        }),
      /residential address is required/i
    );
  } finally {
    if (prevKey === undefined) delete process.env.SQUAD_SECRET_KEY;
    else process.env.SQUAD_SECRET_KEY = prevKey;
  }
});
