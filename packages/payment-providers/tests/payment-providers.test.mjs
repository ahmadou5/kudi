import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import {
  PaymentProviderRegistry,
  MonnifyProvider,
  SquadProvider,
  BachsProvider,
  ClearJunctionProvider,
  BvnkProvider,
  BridgeProvider,
  GlobalFiatProviderRegistry,
  NIGERIAN_BANKS,
  computeClearJunctionSignature,
  buildHawkAuthHeader
} from '../dist/index.js';
import { PaymentProviderId, GlobalFiatProviderId } from '@kudi/types';

function withMockedFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
    });
}

function withNodeEnv(value, fn) {
  const previous = process.env.NODE_ENV;
  if (value === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = value;
  }
  try {
    return fn();
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

test('registry: registers Monnify, Squad, and Bachs (NO Paystack) with default failover order MONNIFY -> SQUAD -> BACHS', () => {
  const registry = new PaymentProviderRegistry();

  assert.equal(registry.getActiveProviderId(), PaymentProviderId.BACHS);
  assert.ok(registry.getProvider(PaymentProviderId.MONNIFY));
  assert.ok(registry.getProvider(PaymentProviderId.SQUAD));
  assert.ok(registry.getProvider(PaymentProviderId.BACHS));

  assert.deepEqual(registry.getFailoverOrder(), [
    PaymentProviderId.MONNIFY,
    PaymentProviderId.SQUAD,
    PaymentProviderId.BACHS
  ]);

  assert.equal(registry.isAutoFailoverEnabled(), true);

  // Switch between all 3 registered providers
  registry.setActiveProvider('monnify');
  assert.equal(registry.getActiveProviderId(), PaymentProviderId.MONNIFY);
  registry.setActiveProvider('squad');
  assert.equal(registry.getActiveProviderId(), PaymentProviderId.SQUAD);
  registry.setActiveProvider('bachs');
  assert.equal(registry.getActiveProviderId(), PaymentProviderId.BACHS);

  // Paystack and unknown providers MUST be rejected
  assert.throws(() => registry.setActiveProvider('paystack'), /unregistered id/);
  assert.throws(() => registry.setActiveProvider('non_existent_provider'), /unregistered id/);
  assert.throws(() => registry.setFailoverOrder(['paystack', 'squad']), /unregistered provider/);
});

test('registry: dynamic setFailoverOrder, setAutoFailover, and getProviderStatus (real vs placeholder credentials)', () => {
  const registry = new PaymentProviderRegistry({
    monnifyApiKey: 'MK_TEST_REAL_KEY',
    monnifySecretKey: 'monnify_real_secret',
    squadSecretKey: 'squad_secret_key_here', // placeholder
    bachsSecretKey: 'sk_sandbox_real_bachs_key'
  });

  const customOrder = [PaymentProviderId.SQUAD, PaymentProviderId.BACHS, PaymentProviderId.MONNIFY];
  registry.setFailoverOrder(customOrder);
  assert.deepEqual(registry.getFailoverOrder(), customOrder);

  const statuses = registry.getProviderStatus();
  const byId = Object.fromEntries(statuses.map((s) => [s.id, s]));

  assert.equal(byId[PaymentProviderId.MONNIFY].configured, true);
  assert.equal(byId[PaymentProviderId.SQUAD].configured, false);
  assert.equal(byId[PaymentProviderId.BACHS].configured, true);
  assert.equal(byId[PaymentProviderId.BACHS].active, true);
  assert.equal(byId[PaymentProviderId.SQUAD].failoverPriority, 1);
  assert.equal(byId[PaymentProviderId.BACHS].failoverPriority, 2);
  assert.equal(byId[PaymentProviderId.MONNIFY].failoverPriority, 3);
  assert.equal(statuses.length, 3);

  registry.setAutoFailover(false);
  assert.equal(registry.isAutoFailoverEnabled(), false);
});

test('registry: initiateTransferWithFailover respects autoFailoverEnabled and skips unconfigured providers', async () => {
  const calls = [];
  const registry = new PaymentProviderRegistry({
    activeProvider: PaymentProviderId.MONNIFY,
    failoverOrder: [PaymentProviderId.MONNIFY, PaymentProviderId.SQUAD, PaymentProviderId.BACHS]
  });

  registry.registerProvider({
    id: PaymentProviderId.MONNIFY,
    name: 'Monnify',
    isConfigured: () => true,
    resolveAccount: async () => {
      throw new Error('not used');
    },
    initiateTransfer: async (req) => {
      calls.push('monnify');
      return { reference: req.reference, status: 'failed', provider: PaymentProviderId.MONNIFY, message: 'Monnify down' };
    },
    checkTransferStatus: async () => {
      throw new Error('not used');
    },
    listSupportedBanks: async () => []
  });

  // Unconfigured Squad should be skipped cleanly during failover
  registry.registerProvider({
    id: PaymentProviderId.SQUAD,
    name: 'Squad',
    isConfigured: () => false,
    resolveAccount: async () => {
      throw new Error('should not be called');
    },
    initiateTransfer: async () => {
      calls.push('squad');
      throw new Error('should not be called');
    },
    checkTransferStatus: async () => {
      throw new Error('not used');
    },
    listSupportedBanks: async () => []
  });

  registry.registerProvider({
    id: PaymentProviderId.BACHS,
    name: 'Bachs',
    isConfigured: () => true,
    resolveAccount: async () => {
      throw new Error('not used');
    },
    initiateTransfer: async (req) => {
      calls.push('bachs');
      return {
        reference: req.reference,
        status: 'pending',
        provider: PaymentProviderId.BACHS,
        providerReference: 'po_123'
      };
    },
    checkTransferStatus: async () => {
      throw new Error('not used');
    },
    listSupportedBanks: async () => []
  });

  const transferReq = {
    reference: 'KUDI_TEST_1',
    amountNGN: 5000,
    bankCode: '058',
    accountNumber: '0123456789',
    accountName: 'Ada Lovelace'
  };

  // Auto-failover enabled: tries Monnify (fails), skips unconfigured Squad, succeeds on Bachs
  const result = await registry.initiateTransferWithFailover(transferReq);
  assert.equal(result.provider, PaymentProviderId.BACHS);
  assert.equal(result.status, 'pending');
  assert.deepEqual(calls, ['monnify', 'bachs']);

  // Auto-failover disabled: ONLY tries active provider (Monnify) and throws without calling Bachs
  calls.length = 0;
  registry.setAutoFailover(false);
  await assert.rejects(
    () => registry.initiateTransferWithFailover(transferReq),
    /Monnify: Monnify down/
  );
  assert.deepEqual(calls, ['monnify']);
});

test('env-aware base URLs default to live in production and sandbox otherwise', () => {
  withNodeEnv('production', () => {
    assert.equal(new MonnifyProvider('k', 's').getBaseUrl(), 'https://api.monnify.com');
    assert.equal(new SquadProvider('k').getBaseUrl(), 'https://api-d.squadco.com');
    assert.equal(new BachsProvider('sk_live_1').getBaseUrl(), 'https://api.bachs.io');
    assert.equal(new ClearJunctionProvider('k', 'p').getBaseUrl(), 'https://client.clearjunction.com');
    assert.equal(new BvnkProvider('k', 's').getBaseUrl(), 'https://api.bvnk.com');
    assert.equal(new BridgeProvider('k').getBaseUrl(), 'https://api.bridge.xyz');
  });

  withNodeEnv('development', () => {
    assert.equal(new MonnifyProvider('k', 's').getBaseUrl(), 'https://sandbox.monnify.com');
    assert.equal(new SquadProvider('k').getBaseUrl(), 'https://sandbox-api-d.squadco.com');
    assert.equal(new BachsProvider('sk_sandbox_1').getBaseUrl(), 'https://sandbox-api.bachs.io');
    assert.equal(new ClearJunctionProvider('k', 'p').getBaseUrl(), 'https://sandbox.clearjunction.com');
    assert.equal(new BvnkProvider('k', 's').getBaseUrl(), 'https://api.sandbox.bvnk.com');
    assert.equal(new BridgeProvider('k').getBaseUrl(), 'https://api.sandbox.bridge.xyz');
  });
});

test('MonnifyProvider: maps transfer statuses accurately and fetches live banks with NIGERIAN_BANKS fallback', async () => {
  const provider = new MonnifyProvider('MK_TEST_123', 'secret_123', 'https://sandbox.monnify.com', '1234567890');

  const statusCases = [
    ['SUCCESS', 'success'],
    ['FAILED', 'failed'],
    ['REVERSED', 'failed'],
    ['EXPIRED', 'failed'],
    ['PENDING', 'pending'],
    ['AWAITING_PROCESSING', 'pending'],
    ['IN_PROGRESS', 'pending']
  ];

  for (const [monnifyStatus, expected] of statusCases) {
    await withMockedFetch(
      async (url, init) => {
        assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
        if (String(url).includes('/api/v1/auth/login')) {
          return jsonResponse({ requestSuccessful: true, responseBody: { accessToken: 'tok_1' } });
        }
        return jsonResponse({
          requestSuccessful: true,
          responseBody: { status: monnifyStatus, transactionReference: 'MFY_REF_1' }
        });
      },
      async () => {
        const res = await provider.checkTransferStatus('REF_1');
        assert.equal(res.status, expected, `Monnify status ${monnifyStatus} should map to ${expected}`);
        assert.equal(res.provider, PaymentProviderId.MONNIFY);
      }
    );
  }

  // Live banks fetch succeeds
  await withMockedFetch(
    async (url) => {
      if (String(url).includes('/api/v1/auth/login')) {
        return jsonResponse({ requestSuccessful: true, responseBody: { accessToken: 'tok_2' } });
      }
      if (String(url).includes('/api/v1/banks')) {
        return jsonResponse({
          requestSuccessful: true,
          responseBody: [
            { code: '058', name: 'Guaranty Trust Bank' },
            { code: '044', name: 'Access Bank' }
          ]
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
    async () => {
      const banks = await provider.listSupportedBanks();
      assert.equal(banks.length, 2);
      assert.equal(banks[0].code, '058');
    }
  );

  // Live banks fetch fails -> falls back to full NIGERIAN_BANKS (not a tiny 16-bank stub)
  await withMockedFetch(
    async () => {
      throw new Error('network down');
    },
    async () => {
      const banks = await provider.listSupportedBanks();
      assert.ok(banks.length > 50, `Expected full NIGERIAN_BANKS fallback, got ${banks.length}`);
      assert.equal(banks.length, NIGERIAN_BANKS.length);
    }
  );
});

test('SquadProvider: maps failed/declined/reversed/error statuses, guards missing data.data, and uses full NIGERIAN_BANKS', async () => {
  const provider = new SquadProvider('sandbox_sk_real', 'https://sandbox-api-d.squadco.com');

  // Verify status mapping
  const cases = [
    ['success', 'success'],
    ['failed', 'failed'],
    ['declined', 'failed'],
    ['reversed', 'failed'],
    ['error', 'failed'],
    ['pending', 'pending']
  ];
  for (const [squadStatus, expected] of cases) {
    await withMockedFetch(
      async (_url, init) => {
        assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
        return jsonResponse({
          status: 200,
          message: 'ok',
          data: { transaction_status: squadStatus, transaction_reference: 'SQ_1' }
        });
      },
      async () => {
        const res = await provider.checkTransferStatus('SQ_1');
        assert.equal(res.status, expected, `Squad status ${squadStatus} should map to ${expected}`);
      }
    );
  }

  // Verify missing data.data in initiateTransfer does not throw TypeError
  await withMockedFetch(
    async () => jsonResponse({ status: 200, message: 'Accepted' }),
    async () => {
      const res = await provider.initiateTransfer({
        reference: 'SQ_REF_MISSING_DATA',
        amountNGN: 2500,
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'Ada Lovelace'
      });
      assert.equal(res.status, 'pending');
      assert.equal(res.transferCode, 'SQ_REF_MISSING_DATA');
      assert.equal(res.providerReference, 'SQ_REF_MISSING_DATA');
    }
  );

  // Full NIGERIAN_BANKS list instead of 16 hardcoded banks
  const banks = await provider.listSupportedBanks();
  assert.ok(banks.length > 50);
  assert.equal(banks.length, NIGERIAN_BANKS.length);
});

test('BachsProvider: maps paid/completed/succeeded/failed/cancelled/reversed and paginates payout destinations skipping rejected/unusable', async () => {
  const provider = new BachsProvider('sk_sandbox_real', 'https://sandbox-api.bachs.io');

  const statusCases = [
    ['paid', 'success'],
    ['completed', 'success'],
    ['succeeded', 'success'],
    ['failed', 'failed'],
    ['cancelled', 'failed'],
    ['reversed', 'failed'],
    ['processing', 'pending'],
    ['pending', 'pending']
  ];

  for (const [bachsStatus, expected] of statusCases) {
    await withMockedFetch(
      async (_url, init) => {
        assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
        return jsonResponse({
          items: [{ id: 'po_1', status: bachsStatus, reference: 'REF_B1' }]
        });
      },
      async () => {
        const res = await provider.checkTransferStatus('REF_B1');
        assert.equal(res.status, expected, `Bachs status ${bachsStatus} should map to ${expected}`);
      }
    );
  }

  // Paginated destinations: page 1 has rejected & unusable entries; page 2 has usable match
  const seenUrls = [];
  let postedDestinationId = null;

  await withMockedFetch(
    async (url, init) => {
      const urlStr = String(url);
      seenUrls.push(urlStr);
      if (urlStr.endsWith('/v1/payouts/destinations')) {
        return jsonResponse({
          items: [
            {
              id: 'pd_rejected',
              currency: 'NGN',
              bank_code: '058',
              account_number: '0123456789',
              status: 'rejected',
              is_usable: true
            },
            {
              id: 'pd_unusable',
              currency: 'NGN',
              bank_code: '058',
              account_number: '0123456789',
              status: 'pending_review',
              is_usable: false
            }
          ],
          next_cursor: 'page_2_cursor'
        });
      }
      if (urlStr.includes('cursor=page_2_cursor')) {
        return jsonResponse({
          items: [
            {
              id: 'pd_usable_page2',
              currency: 'NGN',
              bank_code: '058',
              account_number: '0123456789',
              status: 'approved',
              is_usable: true
            }
          ],
          next_cursor: null
        });
      }
      if (urlStr.endsWith('/v1/payouts') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        postedDestinationId = body.destination;
        return jsonResponse({ id: 'po_page2', status: 'processing' });
      }
      throw new Error(`Unexpected request: ${urlStr}`);
    },
    async () => {
      const res = await provider.initiateTransfer({
        reference: 'BACHS_PAGINATED_1',
        amountNGN: 10000,
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'Grace Hopper'
      });
      assert.equal(res.status, 'pending');
      assert.equal(postedDestinationId, 'pd_usable_page2');
      assert.equal(seenUrls.filter((u) => u.includes('/v1/payouts/destinations')).length, 2);
    }
  );
});

test('ClearJunctionProvider: computes SHA-512 Authorization Bearer header accurately and sends per-currency wire fields', async () => {
  const apiKey = 'cj_api_key_abc';
  const apiPassword = 'cj_secret_password';
  const dateIso = '2026-01-15T12:00:00.000Z';
  const rawBody = JSON.stringify({ amount: 100 });

  const expectedPassHash = createHash('sha512').update(apiPassword, 'utf8').digest('hex').toUpperCase();
  const expectedSig = createHash('sha512')
    .update(`${apiKey.toUpperCase()}${dateIso}${expectedPassHash}${rawBody.toUpperCase()}`, 'utf8')
    .digest('hex');

  assert.equal(
    computeClearJunctionSignature(apiKey, apiPassword, dateIso, rawBody),
    expectedSig
  );

  const provider = new ClearJunctionProvider(apiKey, apiPassword, 'https://sandbox.clearjunction.com');
  let capturedHeaders = null;
  let capturedBody = null;

  await withMockedFetch(
    async (_url, init) => {
      assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
      capturedHeaders = init?.headers;
      capturedBody = String(init?.body || '');
      return jsonResponse({ orderReference: 'CJ_ORD_1', status: 'captured' });
    },
    async () => {
      const res = await provider.initiatePayout({
        reference: 'CJ_REF_USD',
        currency: 'USD',
        amount: 250.5,
        recipientName: 'Ada Lovelace',
        routingNumber: '021000021',
        accountNumber: '9876543210',
        bic: 'CHASUS33',
        bankName: 'JPMorgan Chase'
      });
      assert.equal(res.status, 'success');
      assert.equal(res.providerReference, 'CJ_ORD_1');
    }
  );

  assert.equal(capturedHeaders['X-API-KEY'], apiKey);
  assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capturedHeaders['Date']), 'Date header must be UTC ISO');
  const expectedRuntimeSig = computeClearJunctionSignature(
    apiKey,
    apiPassword,
    capturedHeaders['Date'],
    capturedBody
  );
  assert.equal(capturedHeaders['Authorization'], `Bearer ${expectedRuntimeSig}`);

  const parsedPayload = JSON.parse(capturedBody);
  assert.equal(parsedPayload.payeeRequisite.routingNumber, '021000021');
  assert.equal(parsedPayload.payeeRequisite.accountNumber, '9876543210');
  assert.equal(parsedPayload.payeeRequisite.bic, 'CHASUS33');
});

test('BvnkProvider: sends RFC Hawk Authorization header (NO X-Api-Secret) and merchantId v2 channel fields', async () => {
  const apiKey = 'bvnk_hawk_id_123';
  const apiSecret = 'bvnk_hawk_secret_xyz';
  const ts = '1700000000';
  const nonce = 'abcdef1234567890';
  const url = 'https://api.sandbox.bvnk.com/api/v2/channel';

  const normalized = `hawk.1.header\n${ts}\n${nonce}\nPOST\n/api/v2/channel\napi.sandbox.bvnk.com\n443\n\n\n`;
  const expectedMac = createHmac('sha256', apiSecret).update(normalized, 'utf8').digest('base64');
  const deterministicHeader = buildHawkAuthHeader({
    id: apiKey,
    secret: apiSecret,
    method: 'POST',
    url,
    ts,
    nonce
  });
  assert.equal(
    deterministicHeader,
    `Hawk id="${apiKey}", ts="${ts}", nonce="${nonce}", mac="${expectedMac}"`
  );

  const provider = new BvnkProvider(apiKey, apiSecret, 'https://api.sandbox.bvnk.com', 'MERCHANT_99');
  let capturedHeaders = null;
  let capturedBody = null;

  await withMockedFetch(
    async (_url, init) => {
      assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
      capturedHeaders = init?.headers;
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return jsonResponse({
        uuid: 'ch_123',
        bankDetails: {
          accountNumber: '12345678',
          sortCode: '040004',
          bankName: 'BVNK UK Bank'
        }
      });
    },
    async () => {
      const va = await provider.provisionVirtualAccount({
        userId: 'user_42',
        currency: 'GBP',
        fullName: 'Alan Turing',
        email: 'alan@example.com'
      });
      assert.equal(va.accountNumber, '12345678');
      assert.equal(va.sortCode, '040004');
      assert.equal(va.provider, GlobalFiatProviderId.BVNK);
    }
  );

  // Must send valid Hawk header and MUST NOT send X-Api-Secret
  const headerKeysLower = Object.keys(capturedHeaders).map((k) => k.toLowerCase());
  assert.equal(headerKeysLower.includes('x-api-secret'), false, 'X-Api-Secret header must never be sent');

  const auth = capturedHeaders['Authorization'];
  const match = /^Hawk id="([^"]+)", ts="(\d+)", nonce="([^"]+)", mac="([^"]+)"$/.exec(auth);
  assert.ok(match, `Authorization header must match Hawk format, got: ${auth}`);
  assert.equal(match[1], apiKey);

  const verifyHeader = buildHawkAuthHeader({
    id: apiKey,
    secret: apiSecret,
    method: 'POST',
    url,
    ts: match[2],
    nonce: match[3]
  });
  assert.equal(auth, verifyHeader);

  // Verify compliant v2 channel fields
  assert.equal(capturedBody.merchantId, 'MERCHANT_99');
  assert.equal(capturedBody.payCurrency, 'GBP');
  assert.equal(capturedBody.displayCurrency, 'GBP');
  assert.equal(capturedBody.reference, 'kudi-user_42-GBP');
});

test('BridgeProvider: resolves/creates customer, creates external account for payout, and maps transfer states', async () => {
  const provider = new BridgeProvider('bridge_live_key_1', 'https://api.sandbox.bridge.xyz', {
    destinationWalletAddress: 'SolanaTreasuryPubkey11111111111111111111111',
    destinationPaymentRail: 'solana',
    defaultCustomerId: 'bridge_cust_default'
  });

  const requests = [];
  await withMockedFetch(
    async (url, init) => {
      assert.ok(init?.signal, 'fetch must pass AbortSignal timeout');
      const u = String(url);
      requests.push({ method: init?.method, url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });

      if (u.includes('/v0/customers?email=')) {
        return jsonResponse({ data: [] });
      }
      if (u.endsWith('/v0/customers') && init?.method === 'POST') {
        return jsonResponse({ id: 'bridge_cust_created_1' });
      }
      if (u.includes('/v0/customers/bridge_cust_created_1/virtual_accounts')) {
        return jsonResponse({
          id: 'va_bridge_1',
          source_deposit_instructions: {
            bank_account_number: '4455667788',
            bank_routing_number: '021000021',
            bank_name: 'Lead Bank',
            bank_address: '1801 Main St, Kansas City, MO'
          }
        });
      }
      if (u.includes('/v0/customers/bridge_cust_default/external_accounts')) {
        return jsonResponse({ id: 'ext_acct_77' });
      }
      if (u.endsWith('/v0/transfers') && init?.method === 'POST') {
        return jsonResponse({ id: 'tr_bridge_99', state: 'payment_processed' });
      }
      if (u.includes('/v0/transfers/tr_bridge_99')) {
        return jsonResponse({ id: 'tr_bridge_99', state: 'returned' });
      }
      throw new Error(`Unexpected Bridge request: ${init?.method} ${u}`);
    },
    async () => {
      const va = await provider.provisionVirtualAccount({
        userId: 'kudi_user_9',
        currency: 'USD',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com'
      });
      assert.equal(va.accountNumber, '4455667788');
      assert.equal(va.bankAddress, '1801 Main St, Kansas City, MO');
      assert.equal(va.metadata?.bridgeCustomerId, 'bridge_cust_created_1');

      const vaReq = requests.find((r) => r.url.includes('/virtual_accounts'));
      assert.equal(vaReq.body.destination.address, 'SolanaTreasuryPubkey11111111111111111111111');
      assert.equal(vaReq.body.destination.payment_rail, 'solana');

      const payout = await provider.initiatePayout({
        reference: 'GLB_USD_1',
        currency: 'USD',
        amount: 100,
        recipientName: 'Ada Lovelace',
        routingNumber: '021000021',
        accountNumber: '123456789'
      });
      assert.equal(payout.status, 'success');
      assert.equal(payout.providerReference, 'tr_bridge_99');

      const transferReq = requests.find((r) => r.url.endsWith('/v0/transfers'));
      assert.equal(transferReq.body.on_behalf_of, 'bridge_cust_default');
      assert.equal(transferReq.body.destination.external_account_id, 'ext_acct_77');

      const statusRes = await provider.checkPayoutStatus('tr_bridge_99');
      assert.equal(statusRes.status, 'failed');
    }
  );

  // Verify GlobalFiatProviderRegistry wires all 3 global providers
  const globalRegistry = new GlobalFiatProviderRegistry({
    bridgeApiKey: 'bridge_key',
    bvnkApiKey: 'bvnk_key',
    bvnkApiSecret: 'bvnk_secret',
    bvnkMerchantId: 'merch_1',
    clearJunctionApiKey: 'cj_key',
    clearJunctionApiPassword: 'cj_pass'
  });
  const summaries = globalRegistry.listProviderSummaries();
  assert.equal(summaries.length, 3);
  assert.ok(summaries.every((s) => s.configured === true));
});
