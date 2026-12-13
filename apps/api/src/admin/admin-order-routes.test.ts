import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURRENCY_ETB } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import type {
  AdminOrderDetailRecord,
  AdminOrderRepository,
  AdminOrderSummaryRecord,
} from './admin-order-repository.ts';
import { createAdminOrderService } from './admin-order-service.ts';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const LEARNER_ID = '00000000-0000-4000-8000-000000000002';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function testConfig() {
  return loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
}

function buildRouteTestHarness(options?: { readonly verifyOutcome?: 'activated' | 'timeout' }) {
  let orderStatus: AdminOrderSummaryRecord['status'] = 'PENDING';
  let paymentStatus: 'INITIATED' | 'VERIFIED_PAID' = 'INITIATED';
  let verifiedAt: string | null = null;
  let paidAt: string | null = null;

  const repository: AdminOrderRepository = {
    async listOrders(input) {
      if (input.normalizedPhone !== undefined && input.normalizedPhone !== '+251911234567') {
        return [];
      }
      return [
        {
          orderId: ORDER_ID,
          userId: LEARNER_ID,
          customerDisplayName: 'Tigist Lemma',
          customerPhone: '+2519****4567',
          productId: '44444444-4444-4444-8444-444444444444',
          productCode: 'SEASON_PASS_CS_2027',
          productName: 'CS Season Pass 2027',
          status: orderStatus,
          totalAmountMinor: 29900,
          taxAmountMinor: 3900,
          currency: CURRENCY_ETB,
          latestTxRef: 'EXITPASS-111111111111-1',
          latestPaymentStatus: paymentStatus,
          paymentCount: 1,
          eventCount: 1,
          entitlementStatus: orderStatus === 'PAID' ? 'ACTIVE' : null,
          paidAt,
          expiresAt: '2026-12-14T11:00:00.000Z',
          createdAt: '2026-12-13T11:00:00.000Z',
        },
      ];
    },
    async getOrderDetail(orderId): Promise<AdminOrderDetailRecord | null> {
      if (orderId !== ORDER_ID) return null;
      return {
        order: {
          id: ORDER_ID,
          userId: LEARNER_ID,
          customerDisplayName: 'Tigist Lemma',
          customerPhone: '+2519****4567',
          productId: '44444444-4444-4444-8444-444444444444',
          productCode: 'SEASON_PASS_CS_2027',
          productName: 'CS Season Pass 2027',
          priceVersionId: '55555555-5555-4555-8555-555555555555',
          quantity: 1,
          currency: CURRENCY_ETB,
          totalAmountMinor: 29900,
          taxAmountMinor: 3900,
          status: orderStatus,
          idempotencyKey: 'idem-1',
          paidAt,
          expiresAt: '2026-12-14T11:00:00.000Z',
          createdAt: '2026-12-13T11:00:00.000Z',
          updatedAt: '2026-12-13T11:05:00.000Z',
        },
        payments: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            orderId: ORDER_ID,
            provider: 'CHAPA',
            txRef: 'EXITPASS-111111111111-1',
            providerRef: paymentStatus === 'VERIFIED_PAID' ? 'CHAPA-1' : null,
            checkoutUrl: 'https://checkout.chapa.co/checkout/payment/EXITPASS-111111111111-1',
            currency: CURRENCY_ETB,
            expectedAmountMinor: 29900,
            verifiedAmountMinor: paymentStatus === 'VERIFIED_PAID' ? 29900 : null,
            paymentChannel: paymentStatus === 'VERIFIED_PAID' ? 'telebirr' : null,
            status: paymentStatus,
            verifiedAt,
            createdAt: '2026-12-13T11:00:00.000Z',
            updatedAt: '2026-12-13T11:00:00.000Z',
          },
        ],
        paymentEvents: [
          {
            id: '66666666-6666-4666-8666-666666666666',
            paymentId: '22222222-2222-4222-8222-222222222222',
            txRef: 'EXITPASS-111111111111-1',
            eventType: 'charge.success',
            rawHeadersJson: { 'x-chapa-signature': 'sig' },
            rawBodyText: '{"tx_ref":"EXITPASS-111111111111-1"}',
            signatureValid: true,
            processedAt: null,
            processingError: null,
            receivedAt: '2026-12-13T11:02:00.000Z',
          },
        ],
        entitlements:
          orderStatus === 'PAID'
            ? [
                {
                  id: '77777777-7777-4777-8777-777777777777',
                  userId: LEARNER_ID,
                  examSittingId: '33333333-3333-4333-8333-333333333333',
                  examSittingCode: 'EAES_2027',
                  examSittingLabel: 'EAES 2027',
                  sourceType: 'DIRECT_ORDER',
                  sourceOrderId: ORDER_ID,
                  status: 'ACTIVE',
                  validFrom: '2026-12-01T00:00:00.000Z',
                  validUntil: '2027-07-15T20:59:59.000Z',
                  revokedReason: null,
                  createdAt: '2026-12-13T12:00:00.000Z',
                },
              ]
            : [],
        refunds: [],
      };
    },
    async recordOrderReverifyAudit() {},
  };

  const adminOrderService = createAdminOrderService({
    repository,
    paymentService: {
      async verifyAndProcessPayment(txRef) {
        if (options?.verifyOutcome === 'timeout') {
          return {
            outcome: 'verification_deferred',
            txRef,
            deferredReason: 'GATEWAY_TIMEOUT',
          };
        }
        orderStatus = 'PAID';
        paymentStatus = 'VERIFIED_PAID';
        verifiedAt = '2026-12-13T12:00:00.000Z';
        paidAt = '2026-12-13T12:00:00.000Z';
        return { outcome: 'activated', txRef };
      },
    },
  });

  return adminOrderService;
}

test('admin order routes enforce auth (401/403) and serve lookup + detail + reverify (200)', async () => {
  const tokenService = createTokenService({
    jwtSecret: TEST_JWT_SECRET,
    accessTokenTtlSec: 900,
    refreshTokenTtlSec: 3600,
  });
  const adminOrderService = buildRouteTestHarness();
  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    tokenService,
    adminOrderService,
  });

  try {
    const unauth = await app.inject({ method: 'GET', url: '/v1/admin/orders' });
    assert.equal(unauth.statusCode, 401);

    const learnerToken = tokenService.signAccessToken({
      userId: LEARNER_ID,
      deviceId: 'dev-1',
      role: 'LEARNER',
    });
    const forbidden = await app.inject({
      method: 'GET',
      url: '/v1/admin/orders',
      headers: { authorization: `Bearer ${learnerToken}` },
    });
    assert.equal(forbidden.statusCode, 403);

    const adminToken = tokenService.signAccessToken({
      userId: ADMIN_ID,
      deviceId: 'dev-admin',
      role: 'OPS_ADMIN',
    });

    const listRes = await app.inject({
      method: 'GET',
      url: '/v1/admin/orders?q=0911234567&status=PENDING',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.statusCode, 200);
    const listBody = listRes.json() as {
      orders: Array<{ orderId: string; customerPhone: string }>;
    };
    assert.equal(listBody.orders.length, 1);
    assert.equal(listBody.orders[0]?.orderId, ORDER_ID);
    assert.equal(listBody.orders[0]?.customerPhone, '+2519****4567');

    const detailRes = await app.inject({
      method: 'GET',
      url: `/v1/admin/orders/${ORDER_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(detailRes.statusCode, 200);
    const detailBody = detailRes.json() as AdminOrderDetailRecord;
    assert.equal(detailBody.paymentEvents.length, 1);
    assert.equal(detailBody.payments[0]?.txRef, 'EXITPASS-111111111111-1');

    const missingRes = await app.inject({
      method: 'GET',
      url: '/v1/admin/orders/99999999-9999-4999-8999-999999999999',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(missingRes.statusCode, 404);

    const reverifyRes = await app.inject({
      method: 'POST',
      url: `/v1/admin/orders/${ORDER_ID}/reverify`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    assert.equal(reverifyRes.statusCode, 200);
    const reverifyBody = reverifyRes.json() as {
      orderStatus: string;
      paymentStatus: string;
      verifiedAt: string | null;
      outcome: string;
    };
    assert.equal(reverifyBody.orderStatus, 'PAID');
    assert.equal(reverifyBody.paymentStatus, 'VERIFIED_PAID');
    assert.equal(reverifyBody.verifiedAt, '2026-12-13T12:00:00.000Z');
    assert.equal(reverifyBody.outcome, 'activated');
  } finally {
    await app.close();
  }
});

test('POST /v1/admin/orders/:orderId/reverify returns 504 on Chapa gateway timeout', async () => {
  const tokenService = createTokenService({
    jwtSecret: TEST_JWT_SECRET,
    accessTokenTtlSec: 900,
    refreshTokenTtlSec: 3600,
  });
  const adminOrderService = buildRouteTestHarness({ verifyOutcome: 'timeout' });
  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    tokenService,
    adminOrderService,
  });

  try {
    const adminToken = tokenService.signAccessToken({
      userId: ADMIN_ID,
      deviceId: 'dev-admin',
      role: 'SUPER_ADMIN',
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/orders/${ORDER_ID}/reverify`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    assert.equal(res.statusCode, 504);
    const body = res.json() as { error: { code: string } };
    assert.equal(body.error.code, 'GATEWAY_TIMEOUT');
  } finally {
    await app.close();
  }
});
