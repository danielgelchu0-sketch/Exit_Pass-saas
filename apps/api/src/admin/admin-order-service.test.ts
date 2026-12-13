import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { maskPhone } from '../observability/logger.ts';
import { createMockChapaGateway, type ChapaVerifyResult } from '../payments/chapa-gateway.ts';
import type {
  ActivateVerifiedPaymentInput,
  MarkOrderDisputedInput,
  MarkVerificationFailedInput,
  PaymentRepository,
  PaymentVerificationTarget,
} from '../payments/payment-repository.ts';
import { createPaymentService } from '../payments/payment-service.ts';
import type {
  AdminOrderDetailRecord,
  AdminOrderEntitlementRecord,
  AdminOrderPaymentRecord,
  AdminOrderRepository,
  AdminOrderSummaryRecord,
  AdminPaymentEventRecord,
  ListAdminOrdersRepoInput,
  RecordOrderReverifyAuditInput,
} from './admin-order-repository.ts';
import { createAdminOrderService } from './admin-order-service.ts';

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const STUDENT_ID = '00000000-0000-4000-8000-000000000002';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222';
const SITTING_ID = '33333333-3333-4333-8333-333333333333';
const PRODUCT_ID = '44444444-4444-4444-8444-444444444444';
const PRICE_ID = '55555555-5555-4555-8555-555555555555';

interface HarnessState {
  orderStatus: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'DISPUTED';
  paidAt: string | null;
  customerPhone: string;
  payments: AdminOrderPaymentRecord[];
  paymentEvents: AdminPaymentEventRecord[];
  entitlements: AdminOrderEntitlementRecord[];
  audits: RecordOrderReverifyAuditInput[];
  lastListInput: ListAdminOrdersRepoInput | null;
  verifyCalls: string[];
}

function createOrderTestHarness(options?: {
  onVerify?: (txRef: string) => ChapaVerifyResult | Promise<ChapaVerifyResult>;
  initialOrderStatus?: HarnessState['orderStatus'];
  initialPaymentStatus?: AdminOrderPaymentRecord['status'];
}) {
  const now = new Date('2026-12-13T12:00:00.000Z');
  const initialPaymentStatus = options?.initialPaymentStatus ?? 'INITIATED';
  const initialOrderStatus = options?.initialOrderStatus ?? 'PENDING';

  const state: HarnessState = {
    orderStatus: initialOrderStatus,
    paidAt: initialOrderStatus === 'PAID' ? '2026-12-13T11:30:00.000Z' : null,
    customerPhone: '+251911234567',
    payments: [
      {
        id: PAYMENT_ID,
        orderId: ORDER_ID,
        provider: 'CHAPA',
        txRef: 'EXITPASS-111111111111-1',
        providerRef: initialPaymentStatus === 'VERIFIED_PAID' ? 'CHAPA-REF-1' : null,
        checkoutUrl: 'https://checkout.chapa.co/checkout/payment/EXITPASS-111111111111-1',
        currency: CURRENCY_ETB,
        expectedAmountMinor: 29900,
        verifiedAmountMinor: initialPaymentStatus === 'VERIFIED_PAID' ? 29900 : null,
        paymentChannel: initialPaymentStatus === 'VERIFIED_PAID' ? 'telebirr' : null,
        status: initialPaymentStatus,
        verifiedAt: initialPaymentStatus === 'VERIFIED_PAID' ? '2026-12-13T11:30:00.000Z' : null,
        createdAt: '2026-12-13T11:00:00.000Z',
        updatedAt: '2026-12-13T11:00:00.000Z',
      },
    ],
    paymentEvents: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        paymentId: PAYMENT_ID,
        txRef: 'EXITPASS-111111111111-1',
        eventType: 'charge.success',
        rawHeadersJson: { 'x-chapa-signature': 'abc123' },
        rawBodyText: '{"tx_ref":"EXITPASS-111111111111-1","status":"success"}',
        signatureValid: true,
        processedAt: null,
        processingError: 'VERIFY_GATEWAY_TIMEOUT',
        receivedAt: '2026-12-13T11:05:00.000Z',
      },
    ],
    entitlements:
      initialOrderStatus === 'PAID'
        ? [
            {
              id: '77777777-7777-4777-8777-777777777777',
              userId: STUDENT_ID,
              examSittingId: SITTING_ID,
              examSittingCode: 'EAES_2027',
              examSittingLabel: 'EAES 2027 Main Sitting',
              sourceType: 'DIRECT_ORDER',
              sourceOrderId: ORDER_ID,
              status: 'ACTIVE',
              validFrom: '2026-12-01T00:00:00.000Z',
              validUntil: '2027-07-15T20:59:59.000Z',
              revokedReason: null,
              createdAt: '2026-12-13T11:30:00.000Z',
            },
          ]
        : [],
    audits: [],
    lastListInput: null,
    verifyCalls: [],
  };

  const paymentRepository: PaymentRepository = {
    async reservePaymentAttempt() {
      throw new Error('Not used in admin tests');
    },
    async saveCheckoutUrl() {
      throw new Error('Not used in admin tests');
    },
    async markPaymentInitFailed() {},
    async findPaymentForVerification(txRef: string): Promise<PaymentVerificationTarget | null> {
      const payment = state.payments.find((p) => p.txRef === txRef);
      if (payment === undefined) return null;
      return {
        paymentId: payment.id,
        orderId: ORDER_ID,
        userId: STUDENT_ID,
        txRef: payment.txRef,
        paymentStatus: payment.status,
        orderStatus: state.orderStatus,
        expectedAmountMinor: payment.expectedAmountMinor,
        currency: payment.currency,
        productType: 'SEASON_PASS',
        examSittingId: SITTING_ID,
        passValidFrom: new Date('2026-12-01T00:00:00.000Z'),
        passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
      };
    },
    async recordPaymentEvent() {
      return { eventId: 'evt-new' };
    },
    async markPaymentEventProcessed() {},
    async activateVerifiedPayment(input: ActivateVerifiedPaymentInput) {
      const idx = state.payments.findIndex((p) => p.id === input.paymentId);
      const current = state.payments[idx];
      if (current === undefined || current.status !== 'INITIATED') {
        return { outcome: 'already_processed' };
      }
      if (state.orderStatus !== 'PENDING') {
        return { outcome: 'order_not_pending' };
      }
      state.payments[idx] = {
        ...current,
        status: 'VERIFIED_PAID',
        verifiedAmountMinor: input.verifiedAmountMinor,
        verifiedAt: input.now.toISOString(),
        providerRef: input.providerRef ?? null,
        paymentChannel: input.paymentChannel ?? null,
        updatedAt: input.now.toISOString(),
      };
      state.orderStatus = 'PAID';
      state.paidAt = input.now.toISOString();
      const entitlementId = '77777777-7777-4777-8777-777777777777';
      state.entitlements.push({
        id: entitlementId,
        userId: input.userId,
        examSittingId: input.examSittingId,
        examSittingCode: 'EAES_2027',
        examSittingLabel: 'EAES 2027 Main Sitting',
        sourceType: 'DIRECT_ORDER',
        sourceOrderId: input.orderId,
        status: 'ACTIVE',
        validFrom: input.passValidFrom.toISOString(),
        validUntil: input.passValidUntil.toISOString(),
        revokedReason: null,
        createdAt: input.now.toISOString(),
      });
      return { outcome: 'activated', entitlementId };
    },
    async markVerificationFailed(input: MarkVerificationFailedInput): Promise<boolean> {
      const idx = state.payments.findIndex((p) => p.id === input.paymentId);
      const current = state.payments[idx];
      if (current === undefined || current.status !== 'INITIATED') return false;
      state.payments[idx] = {
        ...current,
        status: 'FAILED',
        providerRef: input.providerRef ?? null,
        paymentChannel: input.paymentChannel ?? null,
      };
      if (state.orderStatus === 'PENDING') {
        state.orderStatus = 'FAILED';
      }
      return true;
    },
    async markOrderDisputed(input: MarkOrderDisputedInput): Promise<boolean> {
      const idx = state.payments.findIndex((p) => p.id === input.paymentId);
      const current = state.payments[idx];
      if (current === undefined || current.status !== 'INITIATED') return false;
      state.payments[idx] = {
        ...current,
        status: 'FAILED',
        verifiedAmountMinor: input.verifiedAmountMinor,
        providerRef: input.providerRef ?? null,
        paymentChannel: input.paymentChannel ?? null,
      };
      if (state.orderStatus === 'PENDING') {
        state.orderStatus = 'DISPUTED';
      }
      return true;
    },
  };

  const chapaGateway = createMockChapaGateway({
    onVerify: async (txRef: string): Promise<ChapaVerifyResult> => {
      state.verifyCalls.push(txRef);
      if (options?.onVerify !== undefined) {
        return options.onVerify(txRef);
      }
      return {
        status: 'success',
        txRef,
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        providerRef: 'CHAPA-TX-999',
        paymentChannel: 'telebirr',
      };
    },
  });

  const paymentService = createPaymentService({
    repository: paymentRepository,
    chapaGateway,
    allowedReturnOrigins: ['http://localhost:5173'],
    now: () => now,
  });

  const orderRepository: AdminOrderRepository = {
    async listOrders(input: ListAdminOrdersRepoInput): Promise<readonly AdminOrderSummaryRecord[]> {
      state.lastListInput = input;
      const latest = state.payments[0];
      const summary: AdminOrderSummaryRecord = {
        orderId: ORDER_ID,
        userId: STUDENT_ID,
        customerDisplayName: 'Abebe Kebede',
        customerPhone: maskPhone(state.customerPhone),
        productId: PRODUCT_ID,
        productCode: 'SEASON_PASS_CS_2027',
        productName: 'CS Season Pass 2027',
        status: state.orderStatus,
        totalAmountMinor: 29900,
        taxAmountMinor: 3900,
        currency: CURRENCY_ETB,
        latestTxRef: latest?.txRef ?? null,
        latestPaymentStatus: latest?.status ?? null,
        paymentCount: state.payments.length,
        eventCount: state.paymentEvents.length,
        entitlementStatus: state.entitlements[0]?.status ?? null,
        paidAt: state.paidAt,
        expiresAt: '2026-12-14T11:00:00.000Z',
        createdAt: '2026-12-13T11:00:00.000Z',
      };

      if (input.status !== undefined && input.status !== summary.status) {
        return [];
      }
      if (input.normalizedPhone !== undefined && input.normalizedPhone !== state.customerPhone) {
        return [];
      }
      if (
        input.query !== undefined &&
        input.normalizedPhone === undefined &&
        !summary.latestTxRef?.toLowerCase().includes(input.query.toLowerCase()) &&
        summary.orderId !== input.query
      ) {
        return [];
      }
      return [summary];
    },

    async getOrderDetail(orderId: string): Promise<AdminOrderDetailRecord | null> {
      if (orderId !== ORDER_ID) {
        return null;
      }
      return {
        order: {
          id: ORDER_ID,
          userId: STUDENT_ID,
          customerDisplayName: 'Abebe Kebede',
          customerPhone: maskPhone(state.customerPhone),
          productId: PRODUCT_ID,
          productCode: 'SEASON_PASS_CS_2027',
          productName: 'CS Season Pass 2027',
          priceVersionId: PRICE_ID,
          quantity: 1,
          currency: CURRENCY_ETB,
          totalAmountMinor: 29900,
          taxAmountMinor: 3900,
          status: state.orderStatus,
          idempotencyKey: 'idem-123',
          paidAt: state.paidAt,
          expiresAt: '2026-12-14T11:00:00.000Z',
          createdAt: '2026-12-13T11:00:00.000Z',
          updatedAt: '2026-12-13T11:05:00.000Z',
        },
        payments: [...state.payments],
        paymentEvents: [...state.paymentEvents],
        entitlements: [...state.entitlements],
        refunds: [],
      };
    },

    async recordOrderReverifyAudit(input: RecordOrderReverifyAuditInput): Promise<void> {
      state.audits.push(input);
    },
  };

  const service = createAdminOrderService({
    repository: orderRepository,
    paymentService,
    now: () => now,
  });

  return { service, state };
}

test('admin order service blocks non-admin roles with 403 FORBIDDEN', async () => {
  const { service } = createOrderTestHarness();
  await assert.rejects(
    () => service.listOrders({ actorUserId: STUDENT_ID, actorRole: 'LEARNER' }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN' && err.statusCode === 403,
  );
  await assert.rejects(
    () => service.reverifyOrder({ actorUserId: STUDENT_ID, actorRole: 'GROUP_ADMIN' }, ORDER_ID),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN' && err.statusCode === 403,
  );
});

test('listOrders normalizes Ethiopian phone numbers and supports tx_ref lookup', async () => {
  const { service, state } = createOrderTestHarness();

  const byLocalPhone = await service.listOrders(
    { actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' },
    { q: '0911 234 567' },
  );
  assert.equal(state.lastListInput?.normalizedPhone, '+251911234567');
  assert.equal(byLocalPhone.length, 1);
  assert.equal(byLocalPhone[0]?.customerPhone, '+2519****4567');

  const byTxRef = await service.listOrders(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    { q: 'EXITPASS-111111111111-1' },
  );
  assert.equal(state.lastListInput?.normalizedPhone, undefined);
  assert.equal(byTxRef.length, 1);
});

test('reverifyOrder activates stuck PENDING order, grants ACTIVE entitlement, and is idempotent on repeat', async () => {
  const { service, state } = createOrderTestHarness();

  const first = await service.reverifyOrder(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    ORDER_ID,
  );
  assert.equal(first.orderStatus, 'PAID');
  assert.equal(first.paymentStatus, 'VERIFIED_PAID');
  assert.equal(first.verifiedAt, '2026-12-13T12:00:00.000Z');
  assert.equal(first.outcome, 'activated');
  assert.equal(state.verifyCalls.length, 1);
  assert.equal(state.entitlements.length, 1);
  assert.equal(state.entitlements[0]?.status, 'ACTIVE');
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0]?.action, 'ADMIN_ORDER_REVERIFIED');

  // Repeat call must be idempotent and not call Chapa verify again
  const second = await service.reverifyOrder(
    { actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' },
    ORDER_ID,
  );
  assert.equal(second.orderStatus, 'PAID');
  assert.equal(second.paymentStatus, 'VERIFIED_PAID');
  assert.equal(second.outcome, 'already_settled');
  assert.equal(state.verifyCalls.length, 1);
  assert.equal(state.entitlements.length, 1);
  assert.equal(state.audits.length, 2);
});

test('reverifyOrder flags DISPUTED and creates 0 entitlements on Chapa amount mismatch', async () => {
  const { service, state } = createOrderTestHarness({
    onVerify: (txRef) => ({
      status: 'success',
      txRef,
      amountMinor: 1000,
      currency: CURRENCY_ETB,
    }),
  });

  const result = await service.reverifyOrder(
    { actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' },
    ORDER_ID,
  );
  assert.equal(result.orderStatus, 'DISPUTED');
  assert.equal(result.paymentStatus, 'FAILED');
  assert.equal(result.verifiedAt, null);
  assert.equal(result.outcome, 'disputed');
  assert.equal(state.entitlements.length, 0);
  assert.equal(state.audits.length, 1);
});

test('reverifyOrder surfaces 504 GATEWAY_TIMEOUT and preserves PENDING state when Chapa times out', async () => {
  const { service, state } = createOrderTestHarness({
    onVerify: () => {
      throw new AppError('GATEWAY_TIMEOUT', 'Payment verification timed out');
    },
  });

  await assert.rejects(
    () => service.reverifyOrder({ actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' }, ORDER_ID),
    (err: unknown) =>
      err instanceof AppError && err.code === 'GATEWAY_TIMEOUT' && err.statusCode === 504,
  );

  assert.equal(state.orderStatus, 'PENDING');
  assert.equal(state.entitlements.length, 0);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0]?.action, 'ADMIN_ORDER_REVERIFY_TIMEOUT');
});

test('getOrderDetail rejects invalid UUIDs and returns 404 for unknown orders', async () => {
  const { service } = createOrderTestHarness();
  await assert.rejects(
    () => service.getOrderDetail({ actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' }, 'not-a-uuid'),
    (err: unknown) =>
      err instanceof AppError && err.code === 'VALIDATION_ERROR' && err.statusCode === 400,
  );
  await assert.rejects(
    () =>
      service.getOrderDetail(
        { actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' },
        '99999999-9999-4999-8999-999999999999',
      ),
    (err: unknown) => err instanceof AppError && err.code === 'NOT_FOUND' && err.statusCode === 404,
  );
});
