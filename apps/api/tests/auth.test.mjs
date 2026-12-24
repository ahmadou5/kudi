import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPin,
  verifyPin,
  hashPinAsync,
  verifyPinAsync,
  hashPasswordAsync,
  verifyPasswordAsync,
  signAccessToken,
  signRefreshToken,
  revokeTokenJti,
  isTokenRevoked,
  clearMemoryRevocations,
  checkPinLockout,
  recordPinFailure,
  clearPinFailures,
} from '../dist/testExports.mjs';

test('auth: hashes and verifies PIN with salted PBKDF2 (sync & async) and rejects legacy bypasses', async () => {
  const pin = '4829';
  const syncHash = hashPin(pin);
  const asyncHash = await hashPinAsync(pin);

  assert.ok(syncHash.startsWith('pbkdf2_sha256$'));
  assert.ok(asyncHash.startsWith('pbkdf2_sha256$'));
  assert.notEqual(syncHash, asyncHash, 'Each hash must use a fresh random salt');

  assert.equal(verifyPin(pin, syncHash), true);
  assert.equal(verifyPin('0000', syncHash), false);
  assert.equal(await verifyPinAsync(pin, asyncHash), true);
  assert.equal(await verifyPinAsync('0000', asyncHash), false);

  // Legacy hashed_${pin} bypass and plaintext fallback MUST be rejected
  assert.equal(verifyPin(pin, `hashed_${pin}`), false);
  assert.equal(await verifyPinAsync(pin, `hashed_${pin}`), false);
  assert.equal(verifyPin(pin, pin), false);
});

test('auth: hashes and verifies password strictly without plaintext fallback', async () => {
  const pw = 'SuperSecureAdminPass!2026';
  const hash = await hashPasswordAsync(pw);

  assert.equal(await verifyPasswordAsync(pw, hash), true);
  assert.equal(await verifyPasswordAsync('wrong-password', hash), false);
  // Plaintext password stored in hash column must NEVER match
  assert.equal(await verifyPasswordAsync(pw, pw), false);
});

test('auth: JWT helpers embed type (access/refresh) & jti and support revocation', async () => {
  clearMemoryRevocations();
  const signedPayloads = [];
  const fakeServer = {
    redis: undefined,
    jwt: {
      sign(payload, opts) {
        signedPayloads.push({ payload, opts });
        return JSON.stringify(payload);
      },
    },
  };

  const accessRaw = signAccessToken(fakeServer, { userId: 'usr_1', role: 'USER' });
  const refreshRaw = signRefreshToken(fakeServer, { userId: 'usr_1', role: 'USER' });

  const access = JSON.parse(accessRaw);
  const refresh = JSON.parse(refreshRaw);

  assert.equal(access.type, 'access');
  assert.equal(refresh.type, 'refresh');
  assert.ok(typeof access.jti === 'string' && access.jti.length >= 16);
  assert.ok(typeof refresh.jti === 'string' && refresh.jti.length >= 16);
  assert.notEqual(access.jti, refresh.jti);

  assert.equal(await isTokenRevoked(fakeServer, access.jti), false);
  await revokeTokenJti(fakeServer, access.jti, 3600);
  assert.equal(await isTokenRevoked(fakeServer, access.jti), true);
  assert.equal(await isTokenRevoked(fakeServer, refresh.jti), false);
});

test('auth: PIN lockout triggers after 5 consecutive failures and resets on clear', async () => {
  const fakeServer = { redis: undefined };
  const userId = 'usr_lockout_test';
  await clearPinFailures(fakeServer, userId);

  for (let i = 1; i <= 4; i += 1) {
    const res = await recordPinFailure(fakeServer, userId);
    assert.equal(res.locked, false);
    assert.equal(res.remainingAttempts, 5 - i);
  }

  const fifth = await recordPinFailure(fakeServer, userId);
  assert.equal(fifth.locked, true);
  assert.equal(fifth.remainingAttempts, 0);

  const lockCheck = await checkPinLockout(fakeServer, userId);
  assert.equal(lockCheck.locked, true);
  assert.ok((lockCheck.retryAfterSec || 0) > 0);

  await clearPinFailures(fakeServer, userId);
  assert.equal((await checkPinLockout(fakeServer, userId)).locked, false);
});
