import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrderStatusDetail } from './api-client.ts';
import {
  formatPaymentReference,
  formatSittingValidityLabel,
  getCheckoutStatusViewModel,
  resolveCheckoutOrderId,
} from './checkout-helpers.ts';

function buildOrder(overrides: Partial<OrderStatusDetail> = {}): OrderStatusDetail {
  return {
    orderId: '11111111-1111-4111-8111-111111111111',
    productId: '22222222-2222-4222-8222-222222222222',
    productName: 'Season Pass — Computer Science',
    status: 'PENDING',
    totalAmountMinor: 29900,
    currency: 'ETB',
    txRef: 'EXITPASS-111111111111-1',
    paymentStatus: 'INITIATED',
    entitlementStatus: null,
    entitlementValidUntil: null,
    paidAt: null,
    expiresAt: '2026-12-12T10:00:00.000Z',
    createdAt: '2026-12-11T10:00:00.000Z',
    ...overrides,
  };
}

test('resolveCheckoutOrderId ignores untrusted ?status=success redirect params and resolves orderId safely', () => {
  const fromQuery = resolveCheckoutOrderId('?status=success&tx_ref=FAKE&orderId=ord-123', {
    orderId: 'ord-stored',
    txRef: 'EXITPASS-STORED-1',
  });
  assert.equal(fromQuery, 'ord-123');

  const fromStored = resolveCheckoutOrderId('?status=success', {
    orderId: 'ord-stored',
    txRef: 'EXITPASS-STORED-1',
  });
  assert.equal(fromStored, 'ord-stored');

  const missing = resolveCheckoutOrderId('?status=success', null);
  assert.equal(missing, null);
});

test('getCheckoutStatusViewModel maps order states to plain-English copy without jargon', () => {
  const pending = getCheckoutStatusViewModel(buildOrder({ status: 'PENDING' }));
  assert.equal(pending.phase, 'checking');
  assert.equal(pending.headline, 'Checking your payment...');
  assert.equal(pending.shouldPoll, true);

  const active = getCheckoutStatusViewModel(
    buildOrder({
      status: 'PAID',
      paymentStatus: 'VERIFIED_PAID',
      entitlementStatus: 'ACTIVE',
      entitlementValidUntil: '2027-07-15T20:59:59.000Z',
      paidAt: '2026-12-11T10:05:00.000Z',
    }),
  );
  assert.equal(active.phase, 'active');
  assert.equal(active.headline, 'Full Access Active');
  assert.equal(active.shouldPoll, false);
  assert.ok(active.description.includes('unlocked'));

  const expiredPass = getCheckoutStatusViewModel(
    buildOrder({
      status: 'PAID',
      paymentStatus: 'VERIFIED_PAID',
      entitlementStatus: 'EXPIRED',
      entitlementValidUntil: '2026-12-01T00:00:00.000Z',
    }),
  );
  assert.equal(expiredPass.phase, 'expired');
  assert.equal(expiredPass.headline, 'Full Access Ended');
  assert.equal(expiredPass.shouldPoll, false);

  const failed = getCheckoutStatusViewModel(
    buildOrder({ status: 'FAILED', paymentStatus: 'FAILED' }),
  );
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.headline, 'Payment Not Finished');
  assert.equal(failed.shouldPoll, false);

  const disputed = getCheckoutStatusViewModel(
    buildOrder({ status: 'DISPUTED', paymentStatus: 'FAILED' }),
  );
  assert.equal(disputed.phase, 'needs_review');
  assert.equal(disputed.headline, 'Payment Needs a Quick Check');
  assert.equal(disputed.description.includes('DISPUTED'), false);
  assert.equal(disputed.description.includes('tx_ref'), false);
  assert.ok(disputed.description.includes('@Exit_pass'));
});

test('formatPaymentReference prefers txRef and falls back cleanly to orderId', () => {
  assert.equal(
    formatPaymentReference(buildOrder({ txRef: 'EXITPASS-ABC-1' }), null),
    'EXITPASS-ABC-1',
  );
  assert.equal(
    formatPaymentReference(buildOrder({ txRef: null, orderId: 'ord-fallback' }), null),
    'ord-fallback',
  );
  assert.equal(
    formatPaymentReference(null, { orderId: 'ord-stored', txRef: 'EXITPASS-STORED-1' }),
    'EXITPASS-STORED-1',
  );
});

test('formatSittingValidityLabel formats date cleanly in Africa/Addis_Ababa English', () => {
  const formatted = formatSittingValidityLabel('2026-12-10T10:00:00.000Z');
  assert.ok(formatted.includes('Dec 10, 2026'));
  assert.equal(formatted.includes('E.C.'), false);
});
