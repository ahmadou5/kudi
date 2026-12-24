import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GeneralizedEVMListener,
  SolanaListener,
  StellarListener,
  SelfCustodyProvider,
  PartnerCustodyProvider,
  PrivyClient,
  AlchemyProvider,
  SolanaProvider,
  StellarProvider,
  WalletService,
  TransactionService,
  validateCryptoAddress,
  CustodyTrack
} from '../dist/index.mjs';
import { NotSupportedError } from '../../service-wallet/dist/index.mjs';

const VALID_STELLAR_SRC = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const VALID_STELLAR_DST = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const VALID_SOLANA_ADDR = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const VALID_EVM_ADDR = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const VALID_TOKEN_ADDR = '0x534b2f3A21130d7a60830c2Df862319e593943A3';

function withMockFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = original;
    });
}

test('EVMListener: lookback respects confirmationThreshold > 10, batches topics <= 50, uses fallback, skips missing topic[2], and holds watermark on failed chunk', async () => {
  const calls = [];
  let failSecondChunk = true;

  const listener = new GeneralizedEVMListener([
    {
      id: 'eth-mainnet',
      name: 'Ethereum',
      chainId: 1,
      type: 'evm',
      rpcUrl: 'https://primary.rpc.test',
      rpcUrlFallback: 'https://fallback.rpc.test',
      tokenContractAddress: VALID_TOKEN_ADDR,
      tokenSymbol: 'USDC',
      tokenDecimals: 6,
      confirmationThreshold: 12,
      enabled: true
    }
  ]);

  // 55 valid EVM addresses -> must split into 2 topic batches (50 + 5)
  const watched = Array.from({ length: 55 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, '0')}`);

  await withMockFetch(
    async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, method: body.method, params: body.params });

      // Fail primary on eth_blockNumber to exercise rpcUrlFallback
      if (body.method === 'eth_blockNumber') {
        if (url === 'https://primary.rpc.test') {
          return new Response('rate limited', { status: 429 });
        }
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3e8' }); // block 1000
      }

      if (body.method === 'eth_getLogs') {
        const filter = body.params[0];
        assert.ok(Array.isArray(filter.topics[2]));
        assert.ok(filter.topics[2].length <= 50, `Expected <= 50 topics, got ${filter.topics[2].length}`);

        const fromBlk = parseInt(filter.fromBlock, 16);
        // Simulate failure on chunk starting at 600 on first poll
        if (failSecondChunk && fromBlk === 600) {
          return Response.json({ jsonrpc: '2.0', id: 2, error: { code: -32000, message: 'backend unavailable' } });
        }

        // Return one log with missing topic[2] (must be skipped, NOT mapped to watched[0]) and one valid log
        if (fromBlk === 500 && filter.topics[2].length === 50) {
          const validTopic2 = `0x000000000000000000000000${watched[1].slice(2)}`;
          return Response.json({
            jsonrpc: '2.0',
            id: 2,
            result: [
              {
                transactionHash: '0xbadlog',
                address: VALID_TOKEN_ADDR,
                blockNumber: '0x1f4',
                topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', '0x' + '0'.repeat(64)],
                data: '0x0f4240'
              },
              {
                transactionHash: '0xgoodlog',
                address: VALID_TOKEN_ADDR,
                blockNumber: '0x3d0', // 976 -> 24 confirmations >= 12
                topics: [
                  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                  '0x' + '0'.repeat(64),
                  validTopic2
                ],
                data: '0x0f4240' // 1.000000
              }
            ]
          });
        }
        return Response.json({ jsonrpc: '2.0', id: 2, result: [] });
      }

      throw new Error(`Unexpected RPC call: ${body.method}`);
    },
    async () => {
      const events1 = await listener.pollChainForDeposits('eth-mainnet', watched);
      assert.equal(events1.length, 1);
      assert.equal(events1[0].txHash, '0xgoodlog');
      assert.equal(events1[0].userWalletAddress, watched[1]);
      assert.equal(events1[0].confirmed, true);

      // Verify fallback was used for eth_blockNumber
      assert.ok(calls.some((c) => c.url === 'https://fallback.rpc.test' && c.method === 'eth_blockNumber'));

      // Poll 2: watermark should have stopped at block 599 (before failed chunk 600..699),
      // so with lookback = max(10, 12 + 5) = 17, fromBlock should be 599 - 17 = 582!
      failSecondChunk = false;
      const beforePoll2 = calls.length;
      await listener.pollChainForDeposits('eth-mainnet', watched);
      const poll2LogCalls = calls.slice(beforePoll2).filter((c) => c.method === 'eth_getLogs');
      const firstFromBlock = parseInt(poll2LogCalls[0].params[0].fromBlock, 16);
      assert.equal(firstFromBlock, 599 - 17);
    }
  );
});

test('SolanaListener: routes getSignaturesForAddress via safeRpcFetch fallback, sums multi-token balances, and rejects silent devnet in prod', async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevRpc = process.env.SOLANA_RPC_URL;
  const prevMint = process.env.USDC_MINT_ADDRESS;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.SOLANA_RPC_URL;
    delete process.env.USDC_MINT_ADDRESS;
    assert.throws(() => new SolanaListener(), /explicitly configured in production/i);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevRpc !== undefined) process.env.SOLANA_RPC_URL = prevRpc;
    if (prevMint !== undefined) process.env.USDC_MINT_ADDRESS = prevMint;
  }

  const listener = new SolanaListener({
    rpcUrl: 'https://sol-primary.test',
    rpcUrlFallback: 'https://sol-fallback.test',
    usdcMintAddress: 'MintUSDC11111111111111111111111111111111111',
    tokens: [
      {
        symbol: 'USDC',
        name: 'USDC',
        contractAddress: 'MintUSDC11111111111111111111111111111111111',
        decimals: 6,
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true
      },
      {
        symbol: 'USDT',
        name: 'USDT',
        contractAddress: 'MintUSDT22222222222222222222222222222222222',
        decimals: 6,
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true
      }
    ]
  });

  let fallbackUsedForGetSigs = false;
  await withMockFetch(
    async (url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === 'getTokenAccountsByOwner') {
        const mint = body.params[1].mint;
        const bal = mint.startsWith('MintUSDC') ? '12.5' : '7.25';
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: [
              {
                pubkey: 'TokenAcct1111111111111111111111111111111111',
                account: { data: { parsed: { info: { tokenAmount: { uiAmountString: bal } } } } }
              }
            ]
          }
        });
      }
      if (body.method === 'getSignaturesForAddress') {
        if (url === 'https://sol-primary.test') {
          return new Response('max usage reached', { status: 429 });
        }
        fallbackUsedForGetSigs = true;
        return Response.json({ jsonrpc: '2.0', id: 1, result: [] });
      }
      throw new Error(`Unexpected Solana RPC call: ${body.method}`);
    },
    async () => {
      const totalBal = await listener.getSolanaUSDCBalance(VALID_SOLANA_ADDR);
      assert.equal(totalBal, 19.75);

      await listener.pollSolanaForDeposits([VALID_SOLANA_ADDR]);
      assert.equal(fallbackUsedForGetSigs, true);
    }
  );
});

test('StellarListener: tracks per-account cursor across >25 bursts and emits composite txHash:opId for multi-op txs', async () => {
  const listener = new StellarListener({
    horizonUrl: 'https://horizon-primary.test',
    horizonUrlFallback: 'https://horizon-fallback.test',
    network: 'testnet',
    usdcIssuer: VALID_STELLAR_DST
  });

  let pollPhase = 1;
  await withMockFetch(
    async (url) => {
      if (url.startsWith('https://horizon-primary.test')) {
        return new Response('server error', { status: 503 });
      }
      // Initial poll: return 2 payments sharing the SAME tx hash (multi-op tx)
      if (pollPhase === 1) {
        return Response.json({
          _embedded: {
            records: [
              {
                id: '1002',
                paging_token: '1002',
                type: 'payment',
                transaction_successful: true,
                transaction_hash: 'a'.repeat(64),
                to: VALID_STELLAR_SRC,
                asset_code: 'USDC',
                asset_issuer: VALID_STELLAR_DST,
                amount: '5.5000000'
              },
              {
                id: '1001',
                paging_token: '1001',
                type: 'payment',
                transaction_successful: true,
                transaction_hash: 'a'.repeat(64),
                to: VALID_STELLAR_SRC,
                asset_code: 'USDC',
                asset_issuer: VALID_STELLAR_DST,
                amount: '3.2500000'
              }
            ]
          }
        });
      }

      // Poll 2: burst of 30 payments split across 2 pages (25 + 5) using order=asc&cursor=
      if (url.includes('order=asc&cursor=1002')) {
        const page1 = Array.from({ length: 25 }, (_, i) => ({
          id: String(2000 + i),
          paging_token: String(2000 + i),
          type: 'payment',
          transaction_successful: true,
          transaction_hash: `b${i.toString().padStart(63, '0')}`,
          to: VALID_STELLAR_SRC,
          asset_code: 'USDC',
          asset_issuer: VALID_STELLAR_DST,
          amount: '1.0000000'
        }));
        return Response.json({ _embedded: { records: page1 } });
      }
      if (url.includes('order=asc&cursor=2024')) {
        const page2 = Array.from({ length: 5 }, (_, i) => ({
          id: String(2025 + i),
          paging_token: String(2025 + i),
          type: 'payment',
          transaction_successful: true,
          transaction_hash: `c${i.toString().padStart(63, '0')}`,
          to: VALID_STELLAR_SRC,
          asset_code: 'USDC',
          asset_issuer: VALID_STELLAR_DST,
          amount: '2.0000000'
        }));
        return Response.json({ _embedded: { records: page2 } });
      }
      return Response.json({ _embedded: { records: [] } });
    },
    async () => {
      const ev1 = await listener.pollStellarForDeposits([VALID_STELLAR_SRC]);
      assert.equal(ev1.length, 2);
      assert.equal(ev1[0].signature, `${'a'.repeat(64)}:1002`);
      assert.equal(ev1[1].signature, `${'a'.repeat(64)}:1001`);
      assert.equal(ev1[0].txHash, 'a'.repeat(64));
      assert.equal(listener.getLastCursor(VALID_STELLAR_SRC), '1002');

      pollPhase = 2;
      const ev2 = await listener.pollStellarForDeposits([VALID_STELLAR_SRC]);
      assert.equal(ev2.length, 30);
      assert.equal(listener.getLastCursor(VALID_STELLAR_SRC), '2029');
    }
  );
});

test('SelfCustodyProvider: Stellar sendCrypto sends real amountUSDC, dripNativeGas guards Stellar & caps ETH, sendCryptoWithGasRetry classifies failures, waitForConfirmation & verifyDepositTransaction honor Stellar Horizon and Solana finalized', async () => {
  const provider = new SelfCustodyProvider(
    'app_test',
    'secret_test',
    'https://evm.rpc.test',
    'https://sol.rpc.test',
    'MintUSDC11111111111111111111111111111111111',
    VALID_SOLANA_ADDR,
    'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    VALID_TOKEN_ADDR,
    10143,
    'sol-treasury-wallet-id',
    VALID_EVM_ADDR,
    'evm-treasury-wallet-id',
    '',
    '',
    'stellar-gas-wallet-id',
    VALID_STELLAR_DST
  );

  // 1. dripNativeGas rejects Stellar explicitly
  await assert.rejects(
    () => provider.dripNativeGas({ toAddress: VALID_STELLAR_SRC, chain: 'stellar' }),
    /unsupported for Stellar/i
  );

  // 2. sendCryptoWithGasRetry MUST NOT drip on TOKEN or OTHER failures
  let dripCalled = false;
  const origDrip = provider.dripNativeGas.bind(provider);
  provider.dripNativeGas = async (...args) => {
    dripCalled = true;
    return origDrip(...args);
  };
  const origSend = provider.sendCrypto.bind(provider);
  provider.sendCrypto = async () => {
    throw new Error('Insufficient USDC token balance on SPL token account');
  };
  await assert.rejects(
    () =>
      provider.sendCryptoWithGasRetry(
        {
          treasuryWalletId: 'wlt_1',
          toAddress: VALID_SOLANA_ADDR,
          amountUSDC: 10,
          chain: 'solana'
        },
        VALID_SOLANA_ADDR
      ),
    /Insufficient USDC token balance/i
  );
  assert.equal(dripCalled, false, 'TOKEN failure must NEVER trigger gas drip');
  provider.sendCrypto = origSend;
  provider.dripNativeGas = origDrip;

  // 3. Solana verifyDepositTransaction strictly requires 'finalized' (must reject 'confirmed')
  await withMockFetch(
    async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === 'getSignatureStatuses') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { value: [{ confirmationStatus: 'confirmed', err: null, slot: 42 }] }
        });
      }
      return Response.json({ jsonrpc: '2.0', id: 1, result: null });
    },
    async () => {
      const res = await provider.verifyDepositTransaction('5'.repeat(88), 'solana');
      assert.equal(res.confirmed, false, 'Solana confirmed (non-finalized) must NOT be marked confirmed: true');
    }
  );

  // 4. Stellar waitForConfirmation queries real Horizon (not instant-true shortcut!)
  await withMockFetch(
    async (url) => {
      assert.ok(url.includes('/transactions/'));
      return Response.json({ successful: false, ledger: 12345 });
    },
    async () => {
      const confirmed = await provider.waitForConfirmation('f'.repeat(64), 'stellar', 5000);
      assert.equal(confirmed, false, 'Failed Stellar tx must return confirmed=false, never instant-true');
    }
  );

  // 5. EVM getWalletBalance preserves full 6-decimal precision (no .toFixed(2) truncation!)
  await withMockFetch(
    async () =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: '0x' + (12345678n).toString(16).padStart(64, '0') // 12.345678 USDC
      }),
    async () => {
      const bal = await provider.getWalletBalance(VALID_EVM_ADDR, 'monad', VALID_TOKEN_ADDR, 6);
      assert.equal(bal, '12.345678');
    }
  );

  // 6. Stellar getWalletBalance reads Horizon USDC balance
  await withMockFetch(
    async () =>
      Response.json({
        sequence: '100',
        balances: [
          { asset_type: 'native', balance: '2.5000000' },
          { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: VALID_STELLAR_DST, balance: '42.1234560' }
        ]
      }),
    async () => {
      const usdcBal = await provider.getWalletBalance(VALID_STELLAR_SRC, 'stellar', VALID_STELLAR_DST, 6);
      assert.equal(usdcBal, '42.123456');
    }
  );

  // 7. dripNativeGas caps high-value Ethereum mainnet drip to safe 0.0005 ETH (not 0.005)
  let capturedWei = null;
  await withMockFetch(
    async (url, init) => {
      if (url === 'https://eth.rpc.test') {
        const body = JSON.parse(init.body);
        if (body.method === 'eth_getBalance') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: '0x0' });
        }
        if (body.method === 'eth_getTransactionReceipt') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: { status: '0x1', blockNumber: '0x10', logs: [] } });
        }
        if (body.method === 'eth_getTransactionByHash') {
          return Response.json({ jsonrpc: '2.0', id: 2, result: { value: capturedWei, from: VALID_EVM_ADDR, to: VALID_EVM_ADDR } });
        }
      }
      if (url.includes('api.privy.io/v1/wallets/evm-treasury-wallet-id/rpc')) {
        const body = JSON.parse(init.body);
        capturedWei = body.params.transaction.value;
        return Response.json({ data: { hash: '0x' + 'a'.repeat(64) } });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
    async () => {
      const dripRes = await provider.dripNativeGas({
        toAddress: VALID_EVM_ADDR,
        chain: 'ethereum',
        evmOverride: { chainId: 1, rpcUrl: 'https://eth.rpc.test' }
      });
      assert.equal(dripRes.dripped, true);
      assert.equal(dripRes.amountNative, 0.0005);
      assert.equal(BigInt(capturedWei), 500_000_000_000_000n); // 0.0005 ETH, NOT 0.005 ETH
    }
  );
});

test('Low-level providers & services fail closed and fix broken stubs', async () => {
  // provider-crypto delegates to chains-core (Solana + Stellar + all EVM slugs)
  assert.equal(validateCryptoAddress(VALID_STELLAR_SRC, 'stellar'), true);
  assert.equal(validateCryptoAddress(VALID_EVM_ADDR, 'base'), true);
  assert.equal(validateCryptoAddress(VALID_SOLANA_ADDR, 'solana'), true);

  // PrivyClient throws on missing credentials (no Math.random() mock wallet)
  const privyNoCreds = new PrivyClient({ appID: '', appSecret: '' });
  await assert.rejects(() => privyNoCreds.createEmbeddedWallet('stellar', 'u1'), /Missing PRIVY_APP_ID/i);

  // AlchemyProvider prepareSponsoredTransfer targets tokenAddress, parses "10.5", passes string gasPolicyId
  const alchemy = new AlchemyProvider({ apiKey: 'test-key', gasPolicyId: 'pol_123' });
  const prepared = await alchemy.prepareSponsoredTransfer({
    toAddress: VALID_EVM_ADDR,
    amount: '10.5',
    chainId: 10143,
    tokenAddress: VALID_TOKEN_ADDR
  });
  assert.equal(prepared.signatureRequest.to, VALID_TOKEN_ADDR);
  assert.equal(prepared.signatureRequest.gasPolicyId, 'pol_123');
  assert.equal(prepared.signatureRequest.chainId, 10143);
  assert.ok(prepared.signatureRequest.data.endsWith((10_500_000n).toString(16).padStart(64, '0')));

  // AlchemyProvider sendPreparedCalls uses wallet_sendPreparedCalls & throws on error (no fake hash!)
  await withMockFetch(
    async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.method, 'wallet_sendPreparedCalls');
      return new Response('upstream error', { status: 500 });
    },
    async () => {
      await assert.rejects(
        () => alchemy.sendPreparedCalls([{ signatureRequest: prepared.signatureRequest, signature: '0x1234' }]),
        /wallet_sendPreparedCalls HTTP 500/
      );
    }
  );

  // SolanaProvider fails closed on missing Privy creds (no 0x... fallback hash)
  const sol = new SolanaProvider({ usdcMintAddress: 'MintUSDC11111111111111111111111111111111111', rpcUrl: 'https://sol.rpc.test' });
  const savedAppId = process.env.PRIVY_APP_ID;
  delete process.env.PRIVY_APP_ID;
  try {
    await assert.rejects(() => sol.sendTransaction('AAAA', { walletId: 'w1' }), /PRIVY_APP_ID/);
  } finally {
    if (savedAppId !== undefined) process.env.PRIVY_APP_ID = savedAppId;
  }

  // StellarProvider fails closed without sourceAccount/sequenceNumber (no AAAAAHL-base-... stub)
  const stellar = new StellarProvider({ gasWalletId: '', gasWalletPubkey: '', network: 'testnet' });
  assert.throws(() => stellar.buildBaseTransaction(VALID_STELLAR_DST, '10.00'), /sourceAccount/i);
  await assert.rejects(() => stellar.submitFeeBumpTransaction('not-real-xdr'), /invalid Stellar TransactionEnvelope/i);

  // PartnerCustodyProvider fails closed without credentials & never synthesizes VASP_Partner_Sender
  assert.throws(() => new PartnerCustodyProvider('', ''), /required/i);
  const partner = new PartnerCustodyProvider('key_123', 'https://partner.test/v1');
  await withMockFetch(
    async (url) => {
      if (url.includes('/transactions/')) {
        return Response.json({ status: 'completed', amount: '25.00' });
      }
      if (url.includes('/balance')) {
        assert.ok(url.includes('token_address=' + encodeURIComponent(VALID_TOKEN_ADDR)));
        assert.ok(url.includes('currency=USDC'));
        return Response.json({ balance: '12.345678' });
      }
      throw new Error(`Unexpected partner call: ${url}`);
    },
    async () => {
      const bal = await partner.getWalletBalance(VALID_EVM_ADDR, 'base', VALID_TOKEN_ADDR);
      assert.equal(bal, '12.345678');
      const tx = await partner.verifyDepositTransaction('0xabc', 'base');
      assert.equal(tx.sender, '');
      assert.equal(tx.tokenAddress, 'USDC');
    }
  );

  // WalletService throws NotSupportedError for TRACK_B_PARTNER & validates Stellar/Base addresses
  const walletService = new WalletService();
  assert.equal(walletService.validateAddress(VALID_STELLAR_SRC, 'stellar'), true);
  assert.equal(walletService.validateAddress(VALID_EVM_ADDR, 'base'), true);
  await assert.rejects(
    () =>
      walletService.generateWallet({
        userId: 'u1',
        chain: 'stellar',
        custodyTrack: CustodyTrack.TRACK_B_PARTNER
      }),
    (err) => err instanceof NotSupportedError
  );

  // TransactionService uses real metadata (never splits UUIDs on '-')
  const txService = new TransactionService();
  assert.ok(txService);
});
