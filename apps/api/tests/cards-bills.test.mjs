import test from 'node:test';
import assert from 'node:assert/strict';
import { BillsController } from '../dist/testExports.mjs';

test('cards-bills: BillsController.payBill returns 501 and NEVER debits user balance', async () => {
  let debitCalled = false;
  const mockLedger = {
    debitBalanceAtomic: async () => {
      debitCalled = true;
      throw new Error('Should never debit');
    },
  };
  const mockRate = { getCurrentRate: () => 1600 };

  const controller = new BillsController(mockLedger, mockRate);

  let statusCode = 200;
  let sentPayload = null;
  const reply = {
    status(code) {
      statusCode = code;
      return this;
    },
    send(payload) {
      sentPayload = payload;
      return payload;
    },
  };

  const request = {
    user: { userId: 'usr_test_1' },
    body: {
      billType: 'AIRTIME',
      billerName: 'MTN',
      recipientIdentifier: '08012345678',
      amountNGN: 1000,
    },
  };

  await controller.payBill(request, reply);

  assert.equal(statusCode, 501);
  assert.equal(debitCalled, false);
  assert.equal(sentPayload?.success, false);
  assert.equal(sentPayload?.error, 'BILL_PAYMENTS_UNAVAILABLE');
  assert.equal(sentPayload?.statusCode, 501);
});
