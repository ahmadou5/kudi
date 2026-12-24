import test from 'node:test';
import assert from 'node:assert/strict';
import { ReceiptGenerator, escapeHtml } from '../dist/index.js';
import { PaymentProviderId } from '@kudi/types';

test('receipts: HTML receipt generator produces valid HTML document with fee and official footer', () => {
  const data = {
    reference: 'REF_TEST_123',
    timestamp: new Date('2026-06-15T10:30:00.000Z').toISOString(),
    amountUSDC: '50.00',
    exchangeRateNGN: 1550,
    amountNGN: 77500,
    feeNGN: 100,
    recipientBank: 'GTBank',
    recipientAccountNumber: '0123456789',
    recipientAccountName: 'Ahmadou Test',
    payoutProvider: PaymentProviderId.MONNIFY,
    status: 'SUCCESS'
  };

  const html = ReceiptGenerator.generateHTML(data);
  assert.ok(html.includes('REF_TEST_123'));
  assert.ok(html.includes('Ahmadou Test'));
  assert.ok(html.includes('GTBank'));
  assert.ok(html.includes('MONNIFY'));
  assert.ok(html.includes('Transaction Receipt'));
  assert.ok(html.includes('Service Fee'));
  assert.ok(html.includes('100.00'));
  assert.ok(html.includes('Kudi Financial &middot; Official Transaction Receipt'));
  assert.ok(!html.includes('Monad Metropolis Hackathon'));
});

test('receipts: escapes HTML special characters to prevent XSS injection', () => {
  assert.equal(
    escapeHtml(`<script>alert("xss")</script>'&`),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&#39;&amp;'
  );

  const html = ReceiptGenerator.generateHTML({
    reference: 'REF_<img src=x onerror=alert(1)>',
    timestamp: '2026-06-15T10:30:00.000Z',
    amountUSDC: '10.00<script>',
    exchangeRateNGN: 1600,
    amountNGN: 16000,
    feeNGN: 50,
    recipientBank: '<b>Evil Bank</b>',
    recipientAccountNumber: '1234<script>',
    recipientAccountName: '"><script>alert(1)</script>',
    payoutProvider: PaymentProviderId.BACHS,
    status: 'SUCCESS" onclick="alert(1)',
    chain: 'solana<svg/onload=alert(1)>',
    txHash: '0xabc"><script>evil()</script>'
  });

  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<b>Evil Bank</b>'));
  assert.ok(!html.includes('onclick="alert(1)"'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;b&gt;Evil Bank&lt;/b&gt;'));
});

test('receipts: supports multi-currency (USD/GBP/EUR/USDC) and on-chain chain/txHash fields', () => {
  const usdHtml = ReceiptGenerator.generateHTML({
    reference: 'GLB_USD_001',
    timestamp: '2026-06-15T10:30:00.000Z',
    amountUSDC: '250.00',
    exchangeRateNGN: 1,
    amountNGN: 250,
    feeNGN: 2.5,
    currency: 'USD',
    recipientBank: 'Chase Bank',
    recipientAccountNumber: '987654321',
    recipientAccountName: 'Jane Doe',
    payoutProvider: 'bridge',
    status: 'SUCCESS'
  });

  assert.ok(usdHtml.includes('$250.00'));
  assert.ok(usdHtml.includes('$2.50'));
  assert.ok(usdHtml.includes('BRIDGE'));

  const onChainHtml = ReceiptGenerator.generateHTML({
    reference: 'KUDI_ONCHAIN_001',
    timestamp: '2026-06-15T10:30:00.000Z',
    amountUSDC: '125.50',
    exchangeRateNGN: 1,
    amountNGN: 125.5,
    feeNGN: 0.01,
    currency: 'USDC',
    chain: 'stellar',
    txHash: 'a1b2c3d4e5f67890',
    recipientBank: 'External Wallet',
    recipientAccountNumber: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    recipientAccountName: 'Treasury Recipient',
    payoutProvider: 'stellar',
    status: 'CONFIRMED'
  });

  assert.ok(onChainHtml.includes('125.50 USDC'));
  assert.ok(onChainHtml.includes('Network'));
  assert.ok(onChainHtml.includes('STELLAR'));
  assert.ok(onChainHtml.includes('Transaction Hash'));
  assert.ok(onChainHtml.includes('a1b2c3d4e5f67890'));
});
