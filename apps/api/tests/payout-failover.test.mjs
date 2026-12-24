import test from 'node:test';
import assert from 'node:assert/strict';
import { PaymentProviderRegistry } from '../../../packages/payment-providers/dist/index.mjs';
import { PaymentProviderId } from '../../../packages/types/dist/index.mjs';
import { validateChainAddress } from '../../../packages/chains-core/dist/index.mjs';
import {
  PayoutReconcilerService,
  RECONCILABLE_PROVIDERS,
  RECONCILABLE_PENDING_STATUSES,
  resolveNigerianBankName,
} from '../dist/testExports.mjs';

test('payout-failover: PaymentProviderRegistry registers Monnify, Squad, Bachs (no Paystack) and enforces failover order', () => {
  const registry = new PaymentProviderRegistry({
    monnifyApiKey: 'MK_TEST_123',
    monnifySecretKey: 'MS_TEST_456',
    squadSecretKey: 'sk_test_789',
    bachsSecretKey: 'bachs_test_000',
    activeProvider: PaymentProviderId.MONNIFY,
  });

  const statuses = registry.getProviderStatus();
  const ids = statuses.map((s) => s.id);
  assert.deepEqual(ids.sort(), ['bachs', 'monnify', 'squad']);
  assert.equal(registry.getActiveProviderId(), PaymentProviderId.MONNIFY);

  registry.setAutoFailover(false);
  assert.equal(registry.isAutoFailoverEnabled(), false);

  registry.setFailoverOrder([PaymentProviderId.BACHS, PaymentProviderId.MONNIFY, PaymentProviderId.SQUAD]);
  assert.deepEqual(registry.getFailoverOrder(), [
    PaymentProviderId.BACHS,
    PaymentProviderId.MONNIFY,
    PaymentProviderId.SQUAD,
  ]);
});

test('payout-failover: PayoutReconcilerService supports Monnify, Squad, Bachs and both uppercase/lowercase statuses', async () => {
  assert.ok(RECONCILABLE_PROVIDERS.includes(PaymentProviderId.MONNIFY));
  assert.ok(RECONCILABLE_PROVIDERS.includes(PaymentProviderId.SQUAD));
  assert.ok(RECONCILABLE_PROVIDERS.includes(PaymentProviderId.BACHS));
  assert.ok(RECONCILABLE_PENDING_STATUSES.includes('PENDING'));
  assert.ok(RECONCILABLE_PENDING_STATUSES.includes('pending'));
  assert.ok(RECONCILABLE_PENDING_STATUSES.includes('PROCESSING'));
  assert.ok(RECONCILABLE_PENDING_STATUSES.includes('processing'));

  let confirmedRef = null;
  let reversedRef = null;
  const mockLedger = {
    confirmSpendTransaction: async (ref) => {
      confirmedRef = ref;
      return { updated: true };
    },
    reverseSpendTransaction: async (ref) => {
      reversedRef = ref;
      return { reversed: true, message: 'reversed' };
    },
  };

  const mockRegistry = {
    getProvider: (id) => ({
      id,
      checkTransferStatus: async (ref) => ({
        reference: ref,
        provider: id,
        status: ref.includes('OK') ? 'success' : 'failed',
        message: 'mock poll',
      }),
    }),
  };

  const reconciler = new PayoutReconcilerService(mockLedger, mockRegistry);
  const didConfirm = await reconciler.reconcileRow({
    reference: 'KUDI_SPEND_OK_1',
    payoutProvider: 'MONNIFY',
    status: 'pending',
  });
  assert.equal(didConfirm, true);
  assert.equal(confirmedRef, 'KUDI_SPEND_OK_1');

  const didReverse = await reconciler.reconcileRow({
    reference: 'KUDI_SPEND_FAIL_1',
    payoutProvider: 'SQUAD',
    status: 'PROCESSING',
  });
  assert.equal(didReverse, true);
  assert.equal(reversedRef, 'KUDI_SPEND_FAIL_1');
});

test('payout-failover: resolves real Nigerian bank names and validates Solana, EVM, and Stellar addresses', () => {
  assert.equal(resolveNigerianBankName('058'), 'Guaranty Trust Bank');
  assert.equal(resolveNigerianBankName('044'), 'Access Bank');
  assert.equal(resolveNigerianBankName('999992'), 'OPay Digital Services Limited (OPay)');

  // Valid addresses across Solana, EVM, and Stellar
  assert.equal(validateChainAddress('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', 'solana'), true);
  assert.equal(validateChainAddress('0x534b2f3A21130d7a60830c2Df862319e593943A3', 'monad'), true);
  assert.equal(validateChainAddress('GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5', 'stellar'), true);
  assert.equal(validateChainAddress('0x534b2f3A21130d7a60830c2Df862319e593943A3', 'stellar'), false);
});
