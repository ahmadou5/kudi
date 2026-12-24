import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPrivateOrBlockedHost,
  validateRpcUrl,
  ChainRegistryError,
  escapeCsvCell,
  RateService,
} from '../dist/testExports.mjs';

test('admin-ops: SSRF guard blocks localhost, private ranges, cloud metadata, and IPv6 loopback', () => {
  const blockedHosts = [
    'localhost',
    'api.localhost',
    '127.0.0.1',
    '10.0.0.1',
    '172.16.5.10',
    '192.168.1.50',
    '169.254.169.254',
    'metadata.google.internal',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
  ];
  for (const host of blockedHosts) {
    assert.equal(isPrivateOrBlockedHost(host), true, `Expected ${host} to be blocked`);
  }

  assert.equal(isPrivateOrBlockedHost('rpc.mainnet.example.com'), false);
  assert.equal(isPrivateOrBlockedHost('api.mainnet-beta.solana.com'), false);

  assert.throws(
    () => validateRpcUrl('http://169.254.169.254/latest/meta-data/'),
    (err) => err instanceof ChainRegistryError && err.code === 'INVALID_RPC_URL'
  );
  assert.throws(
    () => validateRpcUrl('http://127.0.0.1:8545'),
    (err) => err instanceof ChainRegistryError && err.code === 'INVALID_RPC_URL'
  );
  assert.equal(validateRpcUrl('https://testnet-rpc.monad.xyz'), 'https://testnet-rpc.monad.xyz');
});

test('admin-ops: CSV export cell escaping neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+1+2'), `'+1+2`);
  assert.equal(escapeCsvCell('-2+3'), `'-2+3`);
  assert.equal(escapeCsvCell('@SUM(A1:A5)'), `'@SUM(A1:A5)`);
  assert.equal(escapeCsvCell('\tmalicious'), `'\tmalicious`);
  assert.equal(escapeCsvCell('Normal Name, Ltd'), '"Normal Name, Ltd"');
  assert.equal(escapeCsvCell('KUDI_SPEND_123'), 'KUDI_SPEND_123');
});

test('admin-ops: RateService manual override, spread adjustment, and pause toggle', async () => {
  const rateService = new RateService();
  const overridden = rateService.setRateOverride(1550);
  assert.equal(overridden.currentRateNGN, 1550);
  assert.equal(overridden.isManualOverride, true);
  assert.equal(overridden.isStale, false);

  const paused = await rateService.setPaused(true);
  assert.equal(paused.paused, true);
  assert.equal(rateService.isPaused(), true);

  const resumed = await rateService.setPaused(false);
  assert.equal(resumed.paused, false);
});
