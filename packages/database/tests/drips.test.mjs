import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDripEligibility, recordDrip } from '../dist/index.js';

test('drips: supports stellar chain and executes cap checks inside advisory-locked transaction', async () => {
  const originalFetch = globalThis.fetch;
  const savedTreasury = process.env.KUDI_TREASURY_STELLAR_ADDRESS;
  const savedHorizon = process.env.STELLAR_HORIZON_URL;

  process.env.KUDI_TREASURY_STELLAR_ADDRESS = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
  process.env.STELLAR_HORIZON_URL = 'https://horizon.stellar.org';

  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes('/accounts/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'));
    return new Response(
      JSON.stringify({
        balances: [{ asset_type: 'native', balance: '250.0000000' }]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const sqlQueries = [];
  let txUsed = false;
  const fakePrisma = {
    $transaction: async (fn) => {
      txUsed = true;
      return fn({
        $queryRaw: async (strings, ...values) => {
          const sql = strings.join('?');
          sqlQueries.push({ sql, values });
          if (sql.includes('COUNT(*)')) return [{ count: 0 }];
          if (sql.includes('SUM("amountNative")')) return [{ total: 1.5 }];
          return [];
        },
        $executeRaw: async (strings, ...values) => {
          sqlQueries.push({ sql: strings.join('?'), values });
          return 1;
        }
      });
    },
    $queryRaw: async () => {
      throw new Error('Expected $transaction to be used');
    },
    $executeRaw: async () => {
      throw new Error('Expected $transaction to be used');
    }
  };

  try {
    const decision = await checkDripEligibility(fakePrisma, {
      walletAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      chain: 'stellar',
      depositAmountUSDC: 25
    });

    assert.equal(decision.eligible, true);
    assert.equal(txUsed, true);
    assert.ok(sqlQueries.some((q) => q.sql.includes('pg_advisory_xact_lock')));

    await recordDrip(fakePrisma, {
      walletAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      chain: 'stellar',
      amountNative: 1.5,
      txHash: 'stellar_tx_hash_123',
      status: 'CONFIRMED'
    });
    assert.ok(sqlQueries.some((q) => q.sql.includes('INSERT INTO "GasDrip"')));
  } finally {
    globalThis.fetch = originalFetch;
    if (savedTreasury === undefined) delete process.env.KUDI_TREASURY_STELLAR_ADDRESS;
    else process.env.KUDI_TREASURY_STELLAR_ADDRESS = savedTreasury;
    if (savedHorizon === undefined) delete process.env.STELLAR_HORIZON_URL;
    else process.env.STELLAR_HORIZON_URL = savedHorizon;
  }
});

test('drips: enforces Stellar daily cap and rejects unknown chains', async () => {
  const fakePrisma = {
    $transaction: async (fn) =>
      fn({
        $queryRaw: async (strings) => {
          const sql = strings.join('?');
          if (sql.includes('COUNT(*)')) return [{ count: 0 }];
          if (sql.includes('SUM("amountNative")')) return [{ total: 49.5 }];
          return [];
        },
        $executeRaw: async () => 1
      }),
    $queryRaw: async () => [],
    $executeRaw: async () => 1
  };

  const blocked = await checkDripEligibility(fakePrisma, {
    walletAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    chain: 'stellar',
    depositAmountUSDC: 10
  });
  assert.equal(blocked.eligible, false);
  assert.match(blocked.reason || '', /GLOBAL_DAILY_CAP/);

  await assert.rejects(
    () =>
      checkDripEligibility(fakePrisma, {
        walletAddress: '0xabc',
        chain: 'unknown',
        depositAmountUSDC: 10
      }),
    /Invalid chain/
  );
});
