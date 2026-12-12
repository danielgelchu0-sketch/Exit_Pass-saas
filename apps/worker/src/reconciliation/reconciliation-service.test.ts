import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  EntitlementSourceType,
  EntitlementStatus,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PrismaClient,
  ProductType,
} from '@prisma/client';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { createLogger } from '@exit-pass/api/observability/logger';
import {
  createChapaHttpGateway,
  createMockChapaGateway,
  createPaymentService,
  createPrismaPaymentRepository,
  type ChapaGateway,
} from '@exit-pass/api/payments';
import { createPrismaReconciliationRepository } from './reconciliation-repository.ts';
import { createPaymentReconciliationService } from './reconciliation-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555551';
const SITTING_ID = '66666666-6666-4666-8666-666666666661';

interface StoredOrder {
  id: string;
  userId: string;
  productId: string;
  currency: string;
  totalAmountMinor: number;
  status: OrderStatus;
  paidAt: Date | null;
  createdAt: Date;
  expiresAt: Date;
}

interface StoredPayment {
  id: string;
  orderId: string;
  provider: PaymentProvider;
  txRef: string;
  providerRef: string | null;
  checkoutUrl: string | null;
  currency: string;
  expectedAmountMinor: number;
  verifiedAmountMinor: number | null;
  paymentChannel: string | null;
  status: PaymentStatus;
  verifiedAt: Date | null;
  createdAt: Date;
}

interface StoredEntitlement {
  id: string;
  userId: string;
  examSittingId: string;
  sourceType: EntitlementSourceType;
  sourceOrderId: string | null;
  status: EntitlementStatus;
  validFrom: Date;
  validUntil: Date;
}

function matchesDateFilter(
  value: Date,
  filter: Date | { readonly lt?: Date; readonly lte?: Date; readonly gt?: Date },
): boolean {
  if (filter instanceof Date) {
    return value.getTime() === filter.getTime();
  }
  if (filter.lt !== undefined && !(value.getTime() < filter.lt.getTime())) {
    return false;
  }
  if (filter.lte !== undefined && !(value.getTime() <= filter.lte.getTime())) {
    return false;
  }
  if (filter.gt !== undefined && !(value.getTime() > filter.gt.getTime())) {
    return false;
  }
  return true;
}

function createReconciliationTestHarness(options: {
  readonly now: Date;
  readonly chapaGateway: ChapaGateway;
  readonly initialOrders: readonly StoredOrder[];
  readonly initialPayments: readonly StoredPayment[];
  readonly onBeforeExpireOrder?: (orderId: string) => void;
}) {
  const passValidFrom = new Date('2026-12-01T00:00:00.000Z');
  const passValidUntil = new Date('2027-07-01T23:59:59.000Z');

  const orders = new Map<string, StoredOrder>(
    options.initialOrders.map((order) => [order.id, { ...order }]),
  );
  const payments = new Map<string, StoredPayment>(
    options.initialPayments.map((payment) => [payment.id, { ...payment }]),
  );
  const entitlements: StoredEntitlement[] = [];
  const logLines: Record<string, unknown>[] = [];

  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      const text = chunk.toString().trim();
      if (text.length > 0) {
        for (const line of text.split('\n')) {
          logLines.push(JSON.parse(line) as Record<string, unknown>);
        }
      }
      callback();
    },
  });
  const logger = createLogger(logStream, 'info').child({ service: 'exit-pass-worker' });

  const productRecord = {
    id: PRODUCT_ID,
    type: 'SEASON_PASS' as ProductType,
    examSittingId: SITTING_ID,
    examSitting: {
      id: SITTING_ID,
      passValidFrom,
      passValidUntil,
    },
  };

  let txQueue = Promise.resolve();
  function runSerializedTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const run = txQueue.then(() => fn(prisma as unknown as Prisma.TransactionClient));
    txQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  const prisma = {
    async $transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
      return runSerializedTx(fn);
    },

    order: {
      async findMany(args: {
        where?: {
          status?: OrderStatus;
          createdAt?: { lt?: Date; lte?: Date; gt?: Date };
          expiresAt?: { lt?: Date; lte?: Date; gt?: Date };
          payments?: { some?: { status?: PaymentStatus } };
        };
        include?: {
          payments?: { where?: { status?: PaymentStatus } };
        };
        take?: number;
      }) {
        const where = args.where ?? {};
        const paymentStatusFilter = args.include?.payments?.where?.status;

        const matching = [...orders.values()]
          .filter((order) => {
            if (where.status !== undefined && order.status !== where.status) {
              return false;
            }
            if (
              where.createdAt !== undefined &&
              !matchesDateFilter(order.createdAt, where.createdAt)
            ) {
              return false;
            }
            if (
              where.expiresAt !== undefined &&
              !matchesDateFilter(order.expiresAt, where.expiresAt)
            ) {
              return false;
            }
            if (where.payments?.some?.status !== undefined) {
              const requiredStatus = where.payments.some.status;
              const hasMatchingPayment = [...payments.values()].some(
                (payment) => payment.orderId === order.id && payment.status === requiredStatus,
              );
              if (!hasMatchingPayment) {
                return false;
              }
            }
            return true;
          })
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, args.take ?? 100);

        return matching.map((order) => ({
          ...order,
          product: productRecord,
          payments: [...payments.values()]
            .filter(
              (payment) =>
                payment.orderId === order.id &&
                (paymentStatusFilter === undefined || payment.status === paymentStatusFilter),
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        }));
      },

      async updateMany(args: {
        where: { id?: string; status?: OrderStatus };
        data: { status?: OrderStatus; paidAt?: Date };
      }) {
        if (args.data.status === 'EXPIRED' && args.where.id !== undefined) {
          options.onBeforeExpireOrder?.(args.where.id);
        }

        let count = 0;
        for (const order of orders.values()) {
          if (args.where.id !== undefined && order.id !== args.where.id) continue;
          if (args.where.status !== undefined && order.status !== args.where.status) continue;
          if (args.data.status !== undefined) order.status = args.data.status;
          if (args.data.paidAt !== undefined) order.paidAt = args.data.paidAt;
          count += 1;
        }
        return { count };
      },
    },

    payment: {
      async findUnique(args: { where: { txRef: string } }) {
        const payment = [...payments.values()].find((p) => p.txRef === args.where.txRef);
        if (payment === undefined) return null;
        const order = orders.get(payment.orderId);
        if (order === undefined) return null;
        return {
          ...payment,
          order: {
            ...order,
            product: productRecord,
          },
        };
      },

      async updateMany(args: {
        where: { id?: string; orderId?: string; status?: PaymentStatus };
        data: {
          status?: PaymentStatus;
          verifiedAmountMinor?: number;
          verifiedAt?: Date;
          providerRef?: string;
          paymentChannel?: string;
        };
      }) {
        let count = 0;
        for (const payment of payments.values()) {
          if (args.where.id !== undefined && payment.id !== args.where.id) continue;
          if (args.where.orderId !== undefined && payment.orderId !== args.where.orderId) continue;
          if (args.where.status !== undefined && payment.status !== args.where.status) continue;
          if (args.data.status !== undefined) payment.status = args.data.status;
          if (args.data.verifiedAmountMinor !== undefined) {
            payment.verifiedAmountMinor = args.data.verifiedAmountMinor;
          }
          if (args.data.verifiedAt !== undefined) payment.verifiedAt = args.data.verifiedAt;
          if (args.data.providerRef !== undefined) payment.providerRef = args.data.providerRef;
          if (args.data.paymentChannel !== undefined)
            payment.paymentChannel = args.data.paymentChannel;
          count += 1;
        }
        return { count };
      },
    },

    paymentEvent: {
      async create() {
        return { id: randomUUID() };
      },
      async update() {
        return {};
      },
    },

    entitlement: {
      async findFirst(args: {
        where: { sourceOrderId?: string; sourceType?: EntitlementSourceType };
      }) {
        return (
          entitlements.find(
            (e) =>
              (args.where.sourceOrderId === undefined ||
                e.sourceOrderId === args.where.sourceOrderId) &&
              (args.where.sourceType === undefined || e.sourceType === args.where.sourceType),
          ) ?? null
        );
      },

      async create(args: { data: Omit<StoredEntitlement, 'id'> }) {
        const created: StoredEntitlement = { id: randomUUID(), ...args.data };
        entitlements.push(created);
        return created;
      },
    },
  };

  const typedPrisma = prisma as unknown as PrismaClient;
  const paymentRepository = createPrismaPaymentRepository(typedPrisma);
  const paymentService = createPaymentService({
    repository: paymentRepository,
    chapaGateway: options.chapaGateway,
    allowedReturnOrigins: [],
    now: () => options.now,
    logger,
  });
  const reconciliationRepository = createPrismaReconciliationRepository(typedPrisma);
  const reconciliationService = createPaymentReconciliationService({
    repository: reconciliationRepository,
    paymentService,
    logger,
    now: () => options.now,
  });

  return {
    orders,
    payments,
    entitlements,
    logLines,
    reconciliationService,
  };
}

function makeOrder(id: string, createdAt: Date, expiresAt: Date): StoredOrder {
  return {
    id,
    userId: USER_ID,
    productId: PRODUCT_ID,
    currency: CURRENCY_ETB,
    totalAmountMinor: 29900,
    status: 'PENDING',
    paidAt: null,
    createdAt,
    expiresAt,
  };
}

function makePayment(id: string, orderId: string, txRef: string, createdAt: Date): StoredPayment {
  return {
    id,
    orderId,
    provider: 'CHAPA',
    txRef,
    providerRef: null,
    checkoutUrl: `https://checkout.chapa.co/checkout/payment/${txRef}`,
    currency: CURRENCY_ETB,
    expectedAmountMinor: 29900,
    verifiedAmountMinor: null,
    paymentChannel: null,
    status: 'INITIATED',
    verifiedAt: null,
    createdAt,
  };
}

test('Pass 1 recovers missed-webhook orders > 5 min old and ignores fresh orders <= 5 min old', async () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
  const twoMinAgo = new Date(now.getTime() - 2 * 60 * 1000);
  const futureExpiry = new Date(now.getTime() + 23 * 60 * 60 * 1000);

  const staleOrder = makeOrder('order-stale-1', tenMinAgo, futureExpiry);
  const freshOrder = makeOrder('order-fresh-1', twoMinAgo, futureExpiry);
  const stalePayment = makePayment('pay-stale-1', staleOrder.id, 'EXITPASS-STALE-1', tenMinAgo);
  const freshPayment = makePayment('pay-fresh-1', freshOrder.id, 'EXITPASS-FRESH-1', twoMinAgo);

  const verifiedRefs: string[] = [];
  const chapaGateway = createMockChapaGateway({
    onVerify: async (txRef) => {
      verifiedRefs.push(txRef);
      return {
        status: 'success',
        txRef,
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        providerRef: 'CHAPA-REC-001',
        paymentChannel: 'telebirr',
      };
    },
  });

  const harness = createReconciliationTestHarness({
    now,
    chapaGateway,
    initialOrders: [staleOrder, freshOrder],
    initialPayments: [stalePayment, freshPayment],
  });

  const summary = await harness.reconciliationService.runOnce();

  assert.deepEqual(verifiedRefs, ['EXITPASS-STALE-1']);
  assert.equal(summary.staleChecked, 1);
  assert.equal(summary.activated, 1);
  assert.equal(harness.orders.get(staleOrder.id)?.status, 'PAID');
  assert.equal(harness.payments.get(stalePayment.id)?.status, 'VERIFIED_PAID');
  assert.equal(harness.entitlements.length, 1);
  assert.equal(harness.entitlements[0]?.status, 'ACTIVE');
  assert.equal(harness.entitlements[0]?.sourceOrderId, staleOrder.id);

  assert.equal(harness.orders.get(freshOrder.id)?.status, 'PENDING');
  assert.equal(harness.payments.get(freshPayment.id)?.status, 'INITIATED');
});

test('Pass 1 flags amount, currency, and tx_ref mismatches as DISPUTED without granting access', async () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
  const futureExpiry = new Date(now.getTime() + 20 * 60 * 60 * 1000);

  const amountOrder = makeOrder('order-amt', tenMinAgo, futureExpiry);
  const currencyOrder = makeOrder('order-cur', tenMinAgo, futureExpiry);
  const txRefOrder = makeOrder('order-ref', tenMinAgo, futureExpiry);

  const amountPayment = makePayment('pay-amt', amountOrder.id, 'EXITPASS-AMT-1', tenMinAgo);
  const currencyPayment = makePayment('pay-cur', currencyOrder.id, 'EXITPASS-CUR-1', tenMinAgo);
  const txRefPayment = makePayment('pay-ref', txRefOrder.id, 'EXITPASS-REF-1', tenMinAgo);

  const chapaGateway = createMockChapaGateway({
    onVerify: async (txRef) => {
      if (txRef === 'EXITPASS-AMT-1') {
        return { status: 'success', txRef, amountMinor: 1000, currency: CURRENCY_ETB };
      }
      if (txRef === 'EXITPASS-CUR-1') {
        return { status: 'success', txRef, amountMinor: 29900, currency: 'USD' };
      }
      return {
        status: 'success',
        txRef: 'EXITPASS-WRONG-999',
        amountMinor: 29900,
        currency: CURRENCY_ETB,
      };
    },
  });

  const harness = createReconciliationTestHarness({
    now,
    chapaGateway,
    initialOrders: [amountOrder, currencyOrder, txRefOrder],
    initialPayments: [amountPayment, currencyPayment, txRefPayment],
  });

  const summary = await harness.reconciliationService.runOnce();

  assert.equal(summary.staleChecked, 3);
  assert.equal(summary.disputed, 3);
  assert.equal(summary.activated, 0);
  assert.equal(harness.entitlements.length, 0);
  assert.equal(harness.orders.get(amountOrder.id)?.status, 'DISPUTED');
  assert.equal(harness.orders.get(currencyOrder.id)?.status, 'DISPUTED');
  assert.equal(harness.orders.get(txRefOrder.id)?.status, 'DISPUTED');
  assert.equal(harness.payments.get(amountPayment.id)?.status, 'FAILED');
  assert.equal(harness.payments.get(currencyPayment.id)?.status, 'FAILED');
  assert.equal(harness.payments.get(txRefPayment.id)?.status, 'FAILED');

  const mismatchLogs = harness.logLines.filter(
    (entry) => entry['event'] === 'payment_amount_mismatch_total',
  );
  assert.equal(mismatchLogs.length, 3);
});

test('Pass 1 transitions gateway failures to FAILED and defers transient timeouts/pending', async () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
  const futureExpiry = new Date(now.getTime() + 20 * 60 * 60 * 1000);

  const failedOrder = makeOrder('order-fail', tenMinAgo, futureExpiry);
  const timeoutOrder = makeOrder('order-timeout', tenMinAgo, futureExpiry);
  const pendingOrder = makeOrder('order-pend', tenMinAgo, futureExpiry);

  const failedPayment = makePayment('pay-fail', failedOrder.id, 'EXITPASS-FAIL-1', tenMinAgo);
  const timeoutPayment = makePayment('pay-timeout', timeoutOrder.id, 'EXITPASS-TO-1', tenMinAgo);
  const pendingPayment = makePayment('pay-pend', pendingOrder.id, 'EXITPASS-PEND-1', tenMinAgo);

  const chapaGateway = createMockChapaGateway({
    onVerify: async (txRef) => {
      if (txRef === 'EXITPASS-FAIL-1') {
        return { status: 'failed', txRef, amountMinor: 29900, currency: CURRENCY_ETB };
      }
      if (txRef === 'EXITPASS-TO-1') {
        throw new AppError('GATEWAY_TIMEOUT', 'Chapa timeout');
      }
      return { status: 'pending', txRef, amountMinor: 29900, currency: CURRENCY_ETB };
    },
  });

  const harness = createReconciliationTestHarness({
    now,
    chapaGateway,
    initialOrders: [failedOrder, timeoutOrder, pendingOrder],
    initialPayments: [failedPayment, timeoutPayment, pendingPayment],
  });

  const summary = await harness.reconciliationService.runOnce();

  assert.equal(summary.failed, 1);
  assert.equal(summary.deferred, 2);
  assert.equal(harness.orders.get(failedOrder.id)?.status, 'FAILED');
  assert.equal(harness.payments.get(failedPayment.id)?.status, 'FAILED');
  assert.equal(harness.orders.get(timeoutOrder.id)?.status, 'PENDING');
  assert.equal(harness.payments.get(timeoutPayment.id)?.status, 'INITIATED');
  assert.equal(harness.orders.get(pendingOrder.id)?.status, 'PENDING');
  assert.equal(harness.payments.get(pendingPayment.id)?.status, 'INITIATED');
});

test('Pass 2 expires stale > 24h unpaid/not-found orders and defers on 5xx outage', async () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const dayAgo = new Date(now.getTime() - 25 * 60 * 60 * 1000);
  const expiredAt = new Date(now.getTime() - 60 * 1000);

  const noPaymentOrder = makeOrder('order-exp-nopay', dayAgo, expiredAt);
  const pendingExpOrder = makeOrder('order-exp-pend', dayAgo, expiredAt);
  const notFoundExpOrder = makeOrder('order-exp-404', dayAgo, expiredAt);
  const outageExpOrder = makeOrder('order-exp-503', dayAgo, expiredAt);
  const recoveredExpOrder = makeOrder('order-exp-paid', dayAgo, expiredAt);

  const pendingExpPayment = makePayment(
    'pay-exp-pend',
    pendingExpOrder.id,
    'EXITPASS-EXP-PEND',
    dayAgo,
  );
  const notFoundExpPayment = makePayment(
    'pay-exp-404',
    notFoundExpOrder.id,
    'EXITPASS-EXP-404',
    dayAgo,
  );
  const outageExpPayment = makePayment(
    'pay-exp-503',
    outageExpOrder.id,
    'EXITPASS-EXP-503',
    dayAgo,
  );
  const recoveredExpPayment = makePayment(
    'pay-exp-paid',
    recoveredExpOrder.id,
    'EXITPASS-EXP-PAID',
    dayAgo,
  );

  const chapaGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST_mock_key',
    fetchImpl: (async (url: string | URL | Request): Promise<Response> => {
      const urlStr = typeof url === 'string' ? url : url.toString();
      if (urlStr.endsWith('/EXITPASS-EXP-PEND')) {
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              status: 'pending',
              tx_ref: 'EXITPASS-EXP-PEND',
              amount: '299.00',
              currency: 'ETB',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (urlStr.endsWith('/EXITPASS-EXP-404')) {
        return new Response(
          JSON.stringify({ message: 'Transaction not found', status: 'failed' }),
          {
            status: 404,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      if (urlStr.endsWith('/EXITPASS-EXP-503')) {
        return new Response(JSON.stringify({ message: 'Upstream error' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.endsWith('/EXITPASS-EXP-PAID')) {
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              status: 'success',
              tx_ref: 'EXITPASS-EXP-PAID',
              amount: '299.00',
              currency: 'ETB',
              reference: 'CHAPA-LATE-1',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected URL: ${urlStr}`);
    }) as typeof fetch,
  });

  const harness = createReconciliationTestHarness({
    now,
    chapaGateway,
    initialOrders: [
      noPaymentOrder,
      pendingExpOrder,
      notFoundExpOrder,
      outageExpOrder,
      recoveredExpOrder,
    ],
    initialPayments: [pendingExpPayment, notFoundExpPayment, outageExpPayment, recoveredExpPayment],
  });

  const summary = await harness.reconciliationService.runOnce();

  assert.equal(summary.staleChecked, 0);
  assert.equal(summary.expiredChecked, 5);
  assert.equal(summary.expired, 3);
  assert.equal(summary.activated, 1);
  assert.equal(summary.deferred, 1);

  assert.equal(harness.orders.get(noPaymentOrder.id)?.status, 'EXPIRED');
  assert.equal(harness.orders.get(pendingExpOrder.id)?.status, 'EXPIRED');
  assert.equal(harness.payments.get(pendingExpPayment.id)?.status, 'EXPIRED');
  assert.equal(harness.orders.get(notFoundExpOrder.id)?.status, 'EXPIRED');
  assert.equal(harness.payments.get(notFoundExpPayment.id)?.status, 'EXPIRED');

  assert.equal(harness.orders.get(outageExpOrder.id)?.status, 'PENDING');
  assert.equal(harness.payments.get(outageExpPayment.id)?.status, 'INITIATED');

  assert.equal(harness.orders.get(recoveredExpOrder.id)?.status, 'PAID');
  assert.equal(harness.payments.get(recoveredExpPayment.id)?.status, 'VERIFIED_PAID');
  assert.equal(harness.entitlements.length, 1);
  assert.equal(harness.entitlements[0]?.sourceOrderId, recoveredExpOrder.id);
});

test('Pass 2 expirePendingOrder is a safe no-op if a concurrent webhook already activated the order', async () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const dayAgo = new Date(now.getTime() - 25 * 60 * 60 * 1000);
  const expiredAt = new Date(now.getTime() - 60 * 1000);

  const raceOrder = makeOrder('order-race', dayAgo, expiredAt);
  const racePayment = makePayment('pay-race', raceOrder.id, 'EXITPASS-RACE-1', dayAgo);

  const chapaGateway = createMockChapaGateway({
    onVerify: async (txRef) => ({
      status: 'pending',
      txRef,
      amountMinor: 29900,
      currency: CURRENCY_ETB,
    }),
  });

  let simulatedConcurrentWebhook = false;
  const harness = createReconciliationTestHarness({
    now,
    chapaGateway,
    initialOrders: [raceOrder],
    initialPayments: [racePayment],
    onBeforeExpireOrder: (orderId) => {
      if (!simulatedConcurrentWebhook && orderId === raceOrder.id) {
        simulatedConcurrentWebhook = true;
        const storedOrder = harness.orders.get(raceOrder.id);
        const storedPayment = harness.payments.get(racePayment.id);
        if (storedOrder !== undefined && storedPayment !== undefined) {
          storedOrder.status = 'PAID';
          storedOrder.paidAt = now;
          storedPayment.status = 'VERIFIED_PAID';
        }
      }
    },
  });

  const summary = await harness.reconciliationService.runOnce();

  assert.equal(simulatedConcurrentWebhook, true);
  assert.equal(summary.expired, 0);
  assert.equal(harness.orders.get(raceOrder.id)?.status, 'PAID');
  assert.equal(harness.payments.get(racePayment.id)?.status, 'VERIFIED_PAID');
});
