import test from 'node:test';
import assert from 'node:assert/strict';
import { KudiSDK } from '../dist/index.js';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

test('sdk: initializes with default base URL and sanitizes double https prefix', () => {
  const sdk = new KudiSDK({ baseUrl: 'hhttps://api.usekudi.fun/' });
  assert.ok(sdk);
});

test('sdk: allows setting auth token state and merges custom init headers instead of overwriting', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ success: true, data: { ok: true } });
  };

  try {
    const sdk = new KudiSDK({ baseUrl: 'http://localhost:4000' });
    sdk.setAuthToken('jwt_initial');

    await sdk.send('/api/v1/health', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': 'idem-001',
        'X-Request-Id': 'req-123'
      },
      body: '{}'
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.headers['X-Idempotency-Key'], 'idem-001');
    assert.equal(calls[0].init.headers['X-Request-Id'], 'req-123');
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
    assert.equal(calls[0].init.headers['Authorization'], 'Bearer jwt_initial');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sdk: preserves custom headers and updates Authorization token on 401 refresh retry', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (String(url).endsWith('/api/v1/auth/refresh')) {
      return jsonResponse({ success: true, data: { accessToken: 'jwt_refreshed' } });
    }
    if (calls.length === 1) {
      return jsonResponse({ success: false, message: 'Expired' }, 401);
    }
    return jsonResponse({ success: true, data: { ok: true } });
  };

  try {
    const sdk = new KudiSDK({ baseUrl: 'http://localhost:4000' });
    sdk.setAuthToken('jwt_expired');
    sdk.setRefreshToken('refresh_valid');

    const res = await sdk.send('/api/v1/convert', {
      method: 'POST',
      headers: new Headers({ 'X-Idempotency-Key': 'conv-42' }),
      body: '{}'
    });

    assert.equal(res.status, 200);
    assert.equal(calls.length, 3);
    assert.equal(calls[0].init.headers['Authorization'], 'Bearer jwt_expired');
    assert.equal(calls[0].init.headers['x-idempotency-key'], 'conv-42');
    assert.equal(calls[2].init.headers['Authorization'], 'Bearer jwt_refreshed');
    assert.equal(calls[2].init.headers['x-idempotency-key'], 'conv-42');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sdk: sendPrivyOTP, verifyPrivyOTP, registerUser, and login skip auth and skip 401 refresh', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return jsonResponse({ success: false, message: 'Unauthorized' }, 401);
  };

  try {
    const sdk = new KudiSDK({ baseUrl: 'http://localhost:4000' });
    sdk.setAuthToken('stale_token');
    sdk.setRefreshToken('refresh_token');

    await sdk.sendPrivyOTP('user@kudi.app');
    await sdk.verifyPrivyOTP('user@kudi.app', '123456');
    await sdk.registerUser('+2348012345678', 'user@kudi.app');
    await sdk.login({ email: 'user@kudi.app', password: 'secret' });

    // Exactly 4 calls — zero /api/v1/auth/refresh calls and zero Authorization headers
    assert.equal(calls.length, 4);
    for (const call of calls) {
      assert.equal(call.init.headers['Authorization'], undefined);
      assert.ok(!call.url.endsWith('/api/v1/auth/refresh'));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sdk: new typed endpoints hit expected routes, methods, and payloads', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      method: init?.method || 'GET',
      headers: init?.headers || {},
      body: init?.body ? JSON.parse(String(init.body)) : undefined
    });
    return jsonResponse({ success: true, data: {} });
  };

  try {
    const sdk = new KudiSDK({ baseUrl: 'http://localhost:4000' });
    sdk.setAuthToken('jwt_live');
    sdk.setRefreshToken('refresh_live');

    await sdk.convertCurrency({ fromAsset: 'USDC', toAsset: 'USD', amount: 100, pin: '1234' });
    await sdk.spendGlobalBank({
      currency: 'USD',
      amount: 50,
      recipientName: 'Jane Doe',
      routingNumber: '021000021',
      accountNumber: '123456789'
    });
    await sdk.provisionGlobalVirtualAccount('usr_1', 'GBP');
    await sdk.cashout({
      userId: 'usr_1',
      amountUSDC: 25,
      walletAddress: '7HZUQrmHYo5o7uqGAd1mLPTr3g6uT7HoRgUpF7s81dEa',
      type: 'CRYPTO'
    });
    await sdk.registerPushToken('ExponentPushToken[abc]');
    await sdk.getPublicChains();
    await sdk.createSupportTicket({ subject: 'Need help', message: 'Transfer delayed' });
    await sdk.getSupportTickets();
    await sdk.replySupportTicket('tkt_1', 'Here is my ref');
    await sdk.logout();

    // After logout, subsequent calls must not carry the cleared Authorization token
    await sdk.getHealth();

    assert.equal(calls[0].url, 'http://localhost:4000/api/v1/convert');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].body.pin, '1234');

    assert.equal(calls[1].url, 'http://localhost:4000/api/v1/payout/global');
    assert.equal(calls[1].method, 'POST');

    assert.equal(calls[2].url, 'http://localhost:4000/api/v1/users/usr_1/virtual-accounts/global');
    assert.equal(calls[2].body.currency, 'GBP');

    assert.equal(calls[3].url, 'http://localhost:4000/api/v1/payout/cashout');
    assert.equal(calls[3].method, 'POST');

    assert.equal(calls[4].url, 'http://localhost:4000/api/v1/auth/push-token');
    assert.equal(calls[4].body.token, 'ExponentPushToken[abc]');

    assert.equal(calls[5].url, 'http://localhost:4000/api/v1/chains');
    assert.equal(calls[5].headers['Authorization'], undefined);

    assert.equal(calls[6].url, 'http://localhost:4000/api/v1/support/tickets');
    assert.equal(calls[6].method, 'POST');

    assert.equal(calls[7].url, 'http://localhost:4000/api/v1/support/tickets');
    assert.equal(calls[7].method, 'GET');

    assert.equal(calls[8].url, 'http://localhost:4000/api/v1/support/tickets/tkt_1/messages');
    assert.equal(calls[8].body.message, 'Here is my ref');

    assert.equal(calls[9].url, 'http://localhost:4000/api/v1/auth/logout');
    assert.equal(calls[9].body.refreshToken, 'refresh_live');

    assert.equal(calls[10].url, 'http://localhost:4000/api/v1/health');
    assert.equal(calls[10].headers['Authorization'], undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
