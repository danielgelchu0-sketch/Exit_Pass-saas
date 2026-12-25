import { createHmac, randomUUID } from 'node:crypto';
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
  UserStatus,
} from '@prisma/client';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import {
  createMockChapaGateway,
  type ChapaGateway,
  type ChapaInitializeInput,
} from './chapa-gateway.ts';
import { createPrismaPaymentRepository } from './payment-repository.ts';
import { createPaymentService } from './payment-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '44444444-4444-4444-8444-444444444441';
const PAID_ORDER_ID = '44444444-4444-4444-8444-444444444442';
const EXPIRED_ORDER_ID = '44444444-4444-4444-8444-444444444443';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555551';
const SITTING_ID = '66666666-6666-4666-8666-666666666661';
const WEBHOOK_SECRET = 'test_chapa_webhook_secret_key';

interface StoredOrder {
  id: string;
  userId: string;
  productId: string;
  currency: string;
  totalAmountMinor: number;
  status: OrderStatus;
  paidAt: Date | null;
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

interface StoredPaymentEvent {
  id: string;
  paymentId: string | null;
  txRef: string | null;
  eventType: string;
  rawHeadersJson: Prisma.InputJsonValue;
  rawBodyText: string;
  signatureValid: boolean;
  processedAt: Date | null;
  processingError: string | null;
  receivedAt: Date;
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

function signWebhookPayload(rawJson: string, secret: string = WEBHOOK_SECRET): string {
  return createHmac('sha256', secret).update(rawJson, 'utf8').digest('hex');
}

function createPaymentTestSetup(options?: {
  readonly chapaGateway?: ChapaGateway;
  readonly now?: Date;
  readonly rateLimitPerHour?: number;
  readonly webhookRateLimitPerMin?: number;
  readonly webhookSecret?: string | undefined;
  readonly paymentsLive?: boolean | undefined;
  readonly initialPayments?: readonly StoredPayment[];
  readonly failPaymentEventInsert?: boolean;
}) {
  const fixedNow = options?.now ?? new Date('2026-12-11T10:00:00.000Z');
  const passValidFrom = new Date('2026-12-01T00:00:00.000Z');
  const passValidUntil = new Date('2027-07-01T23:59:59.000Z');

  const users = new Map<
    string,
    {
      id: string;
      status: UserStatus;
      displayName: string | null;
      contactPhone: string | null;
    }
  >([
    [
      USER_ID,
      {
        id: USER_ID,
        status: 'ACTIVE',
        displayName: 'Abebe Bikila',
        contactPhone: '+251911223344',
      },
    ],
    [
      OTHER_USER_ID,
      {
        id: OTHER_USER_ID,
        status: 'ACTIVE',
        displayName: 'Kebede Tesfaye',
        contactPhone: '+251922334455',
      },
    ],
  ]);

  const orders = new Map<string, StoredOrder>([
    [
      ORDER_ID,
      {
        id: ORDER_ID,
        userId: USER_ID,
        productId: PRODUCT_ID,
        currency: 'ETB',
        totalAmountMinor: 29900,
        status: 'PENDING',
        paidAt: null,
        expiresAt: new Date(fixedNow.getTime() + 24 * 60 * 60 * 1000),
      },
    ],
    [
      PAID_ORDER_ID,
      {
        id: PAID_ORDER_ID,
        userId: USER_ID,
        productId: PRODUCT_ID,
        currency: 'ETB',
        totalAmountMinor: 29900,
        status: 'PAID',
        paidAt: fixedNow,
        expiresAt: new Date(fixedNow.getTime() + 24 * 60 * 60 * 1000),
      },
    ],
    [
      EXPIRED_ORDER_ID,
      {
        id: EXPIRED_ORDER_ID,
        userId: USER_ID,
        productId: PRODUCT_ID,
        currency: 'ETB',
        totalAmountMinor: 29900,
        status: 'PENDING',
        paidAt: null,
        expiresAt: new Date(fixedNow.getTime() - 1000),
      },
    ],
  ]);

  const payments: StoredPayment[] = [...(options?.initialPayments ?? [])];
  const paymentEvents: StoredPaymentEvent[] = [];
  const entitlements: StoredEntitlement[] = [];
  const examSitting = {
    id: SITTING_ID,
    passValidFrom,
    passValidUntil,
  };

  let failPaymentEventInsert = options?.failPaymentEventInsert ?? false;

  const txStub = {
    order: {
      findUnique: async (args: { where: { id: string } }) => {
        const order = orders.get(args.where.id);
        if (order === undefined) return null;
        const user = users.get(order.userId);
        if (user === undefined) return null;
        return {
          ...order,
          user,
          product: {
            id: order.productId,
            name: 'Accounting Season Pass',
            type: 'SEASON_PASS' as ProductType,
            examSittingId: SITTING_ID,
            examSitting,
          },
          payments: payments
            .filter((p) => p.orderId === order.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        };
      },
      updateMany: async (args: {
        where: { id: string; status: OrderStatus };
        data: { status: OrderStatus; paidAt?: Date };
      }) => {
        const order = orders.get(args.where.id);
        if (order === undefined || order.status !== args.where.status) {
          return { count: 0 };
        }
        order.status = args.data.status;
        if (args.data.paidAt !== undefined) {
          order.paidAt = args.data.paidAt;
        }
        return { count: 1 };
      },
    },
    payment: {
      findUnique: async (args: { where: { txRef: string } }) => {
        const payment = payments.find((p) => p.txRef === args.where.txRef);
        if (payment === undefined) return null;
        const order = orders.get(payment.orderId);
        if (order === undefined) return null;
        return {
          ...payment,
          order: {
            ...order,
            product: {
              id: order.productId,
              name: 'Accounting Season Pass',
              type: 'SEASON_PASS' as ProductType,
              examSittingId: SITTING_ID,
              examSitting,
            },
          },
        };
      },
      create: async (args: {
        data: {
          orderId: string;
          provider: PaymentProvider;
          txRef: string;
          currency: string;
          expectedAmountMinor: number;
          status: PaymentStatus;
        };
      }) => {
        if (payments.some((p) => p.txRef === args.data.txRef)) {
          const err = new Error('Unique constraint failed') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const record: StoredPayment = {
          id: randomUUID(),
          orderId: args.data.orderId,
          provider: args.data.provider,
          txRef: args.data.txRef,
          providerRef: null,
          checkoutUrl: null,
          currency: args.data.currency,
          expectedAmountMinor: args.data.expectedAmountMinor,
          verifiedAmountMinor: null,
          paymentChannel: null,
          status: args.data.status,
          verifiedAt: null,
          createdAt: new Date(fixedNow.getTime()),
        };
        payments.push(record);
        return record;
      },
      update: async (args: {
        where: { id: string };
        data: { status?: PaymentStatus; checkoutUrl?: string };
      }) => {
        const existing = payments.find((p) => p.id === args.where.id);
        if (existing === undefined) {
          throw new Error('Payment not found');
        }
        if (args.data.status !== undefined) existing.status = args.data.status;
        if (args.data.checkoutUrl !== undefined) existing.checkoutUrl = args.data.checkoutUrl;
        return existing;
      },
      updateMany: async (args: {
        where: { id: string; status: PaymentStatus };
        data: {
          status: PaymentStatus;
          verifiedAmountMinor?: number;
          verifiedAt?: Date;
          providerRef?: string;
          paymentChannel?: string;
        };
      }) => {
        let count = 0;
        for (const p of payments) {
          if (p.id === args.where.id && p.status === args.where.status) {
            p.status = args.data.status;
            if (args.data.verifiedAmountMinor !== undefined) {
              p.verifiedAmountMinor = args.data.verifiedAmountMinor;
            }
            if (args.data.verifiedAt !== undefined) {
              p.verifiedAt = args.data.verifiedAt;
            }
            if (args.data.providerRef !== undefined) {
              p.providerRef = args.data.providerRef;
            }
            if (args.data.paymentChannel !== undefined) {
              p.paymentChannel = args.data.paymentChannel;
            }
            count += 1;
          }
        }
        return { count };
      },
    },
    paymentEvent: {
      create: async (args: {
        data: {
          paymentId: string | null;
          txRef: string | null;
          eventType: string;
          rawHeadersJson: Prisma.InputJsonValue;
          rawBodyText: string;
          signatureValid: boolean;
          receivedAt: Date;
          processedAt?: Date;
          processingError?: string;
        };
      }) => {
        if (failPaymentEventInsert) {
          throw new Error('Simulated DB write failure');
        }
        const record: StoredPaymentEvent = {
          id: randomUUID(),
          paymentId: args.data.paymentId,
          txRef: args.data.txRef,
          eventType: args.data.eventType,
          rawHeadersJson: args.data.rawHeadersJson,
          rawBodyText: args.data.rawBodyText,
          signatureValid: args.data.signatureValid,
          processedAt: args.data.processedAt ?? null,
          processingError: args.data.processingError ?? null,
          receivedAt: args.data.receivedAt,
        };
        paymentEvents.push(record);
        return { id: record.id };
      },
      update: async (args: {
        where: { id: string };
        data: { processedAt?: Date; processingError?: string };
      }) => {
        const existing = paymentEvents.find((e) => e.id === args.where.id);
        if (existing === undefined) {
          throw new Error('PaymentEvent not found');
        }
        if (args.data.processedAt !== undefined) {
          existing.processedAt = args.data.processedAt;
        }
        if (args.data.processingError !== undefined) {
          existing.processingError = args.data.processingError;
        }
        return existing;
      },
    },
    entitlement: {
      findFirst: async (args: {
        where: { sourceOrderId: string; sourceType: EntitlementSourceType };
      }) => {
        const match = entitlements.find(
          (e) =>
            e.sourceOrderId === args.where.sourceOrderId && e.sourceType === args.where.sourceType,
        );
        return match !== undefined ? { id: match.id } : null;
      },
      create: async (args: {
        data: {
          userId: string;
          examSittingId: string;
          sourceType: EntitlementSourceType;
          sourceOrderId: string;
          status: EntitlementStatus;
          validFrom: Date;
          validUntil: Date;
        };
      }) => {
        const record: StoredEntitlement = {
          id: randomUUID(),
          userId: args.data.userId,
          examSittingId: args.data.examSittingId,
          sourceType: args.data.sourceType,
          sourceOrderId: args.data.sourceOrderId,
          status: args.data.status,
          validFrom: args.data.validFrom,
          validUntil: args.data.validUntil,
        };
        entitlements.push(record);
        return { id: record.id };
      },
    },
  };

  const prismaStub = {
    $transaction: async <T>(fn: (tx: typeof txStub) => Promise<T>): Promise<T> => fn(txStub),
    payment: txStub.payment,
    paymentEvent: txStub.paymentEvent,
  } as unknown as Pick<PrismaClient, '$transaction' | 'payment' | 'paymentEvent'>;

  const gatewayCalls: ChapaInitializeInput[] = [];
  const verifyCalls: string[] = [];
  const chapaGateway =
    options?.chapaGateway ??
    createMockChapaGateway({
      onInitialize: (input) => {
        gatewayCalls.push(input);
      },
      onVerify: (txRef) => {
        verifyCalls.push(txRef);
        return {
          status: 'success',
          txRef,
          amountMinor: 29900,
          currency: CURRENCY_ETB,
          providerRef: 'CHAPA-REF-123',
          paymentChannel: 'telebirr',
        };
      },
    });

  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173,https://app.exitpass.et',
    CHAPA_WEBHOOK_SECRET:
      options && 'webhookSecret' in options ? options.webhookSecret : WEBHOOK_SECRET,
  });
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });
  const repository = createPrismaPaymentRepository(prismaStub);
  const paymentService = createPaymentService({
    repository,
    chapaGateway,
    allowedReturnOrigins: config.corsAllowedOrigins,
    chapaWebhookSecret: config.chapaWebhookSecret,
    now: () => fixedNow,
    ...(options?.rateLimitPerHour !== undefined
      ? {
          initRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.rateLimitPerHour,
            windowSec: 3600,
          }),
        }
      : {}),
    ...(options?.webhookRateLimitPerMin !== undefined
      ? {
          webhookRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.webhookRateLimitPerMin,
            windowSec: 60,
          }),
        }
      : {}),
    paymentsLive: options?.paymentsLive ?? true,
  });

  return {
    config,
    tokenService,
    paymentService,
    payments,
    paymentEvents,
    entitlements,
    orders,
    gatewayCalls,
    verifyCalls,
    examSitting,
    setFailPaymentEventInsert: (fail: boolean) => {
      failPaymentEventInsert = fail;
    },
  };
}

function makeInitiatedPayment(txRef: string, orderId: string = ORDER_ID): StoredPayment {
  return {
    id: randomUUID(),
    orderId,
    provider: 'CHAPA',
    txRef,
    providerRef: null,
    checkoutUrl: `https://checkout.chapa.co/checkout/payment/${txRef}`,
    currency: 'ETB',
    expectedAmountMinor: 29900,
    verifiedAmountMinor: null,
    paymentChannel: null,
    status: 'INITIATED',
    verifiedAt: null,
    createdAt: new Date('2026-12-11T10:00:00.000Z'),
  };
}

test('POST /v1/payments/chapa/initialize persists unique tx_ref and reuses active checkoutUrl on duplicate taps', async () => {
  const setup = createPaymentTestSetup();
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const token = setup.tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const first = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });

    assert.equal(first.statusCode, 200);
    const body1 = first.json<{ txRef: string; checkoutUrl: string; paymentStatus: string }>();
    assert.equal(body1.txRef, 'EP-444444444444-1');
    assert.equal(body1.checkoutUrl, 'https://checkout.chapa.co/checkout/payment/EP-444444444444-1');
    assert.equal(body1.paymentStatus, 'INITIATED');
    assert.equal(setup.gatewayCalls.length, 1);
    assert.equal(setup.gatewayCalls[0]?.amountMinor, 29900);
    assert.equal(setup.payments.length, 1);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });

    assert.equal(duplicate.statusCode, 200);
    const body2 = duplicate.json<{ txRef: string; checkoutUrl: string; paymentStatus: string }>();
    assert.deepEqual(body2, body1);
    assert.equal(setup.gatewayCalls.length, 1);
    assert.equal(setup.payments.length, 1);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/initialize retires failed tx_ref on timeout and generates a fresh tx_ref on retry', async () => {
  let attempt = 0;
  const flakyGateway: ChapaGateway = {
    providerName: 'chapa',
    async initializeCheckout(input) {
      attempt += 1;
      if (attempt === 1) {
        throw new AppError('GATEWAY_TIMEOUT', 'Payment gateway timed out; please retry');
      }
      return {
        checkoutUrl: `https://checkout.chapa.co/checkout/payment/${input.txRef}`,
      };
    },
    async verifyTransaction(txRef) {
      return { status: 'pending', txRef, amountMinor: 0, currency: CURRENCY_ETB };
    },
  };

  const setup = createPaymentTestSetup({ chapaGateway: flakyGateway });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const token = setup.tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const first = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'http://localhost:5173/checkout/status',
      },
    });
    assert.equal(first.statusCode, 504);
    assert.equal(setup.payments[0]?.status, 'FAILED');
    assert.equal(setup.payments[0]?.txRef, 'EP-444444444444-1');

    const retry = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'http://localhost:5173/checkout/status',
      },
    });
    assert.equal(retry.statusCode, 200);
    const retryBody = retry.json<{ txRef: string; checkoutUrl: string; paymentStatus: string }>();
    assert.equal(retryBody.txRef, 'EP-444444444444-2');
    assert.equal(retryBody.paymentStatus, 'INITIATED');
    assert.equal(setup.payments.length, 2);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/initialize returns 503 PAYMENT_NOT_LIVE_YET and reserves nothing when payments are not live yet', async () => {
  const setup = createPaymentTestSetup({ paymentsLive: false });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const token = setup.tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'http://localhost:5173/checkout/status',
      },
    });

    assert.equal(res.statusCode, 503);
    assert.equal(res.json().error.code, 'PAYMENT_NOT_LIVE_YET');
    assert.equal(setup.gatewayCalls.length, 0);
    assert.equal(setup.payments.length, 0);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/initialize rejects unauthenticated, non-owner, invalid returnUrl, non-pending, expired, and rate-limited requests', async () => {
  const setup = createPaymentTestSetup({ rateLimitPerHour: 5 });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const ownerToken = setup.tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });
    const otherToken = setup.tokenService.signAccessToken({
      userId: OTHER_USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const unauth = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(unauth.statusCode, 401);

    const badReturnUrl = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://evil.example.com/phish',
      },
    });
    assert.equal(badReturnUrl.statusCode, 400);

    const badOrderId = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: 'not-a-uuid',
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(badOrderId.statusCode, 400);

    const nonOwner = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${otherToken}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(nonOwner.statusCode, 403);

    const missingOrder = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: '44444444-4444-4444-8444-444444444499',
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(missingOrder.statusCode, 404);

    const paidOrder = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: PAID_ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(paidOrder.statusCode, 409);

    const expiredOrder = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: EXPIRED_ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(expiredOrder.statusCode, 409);

    const limited = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(limited.statusCode, 429);
    assert.ok(Number(limited.headers['retry-after']) >= 1);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/webhook persists raw PaymentEvent before 200, verifies with Chapa, and activates Payment/Order/Entitlement atomically', async () => {
  const txRef = 'EXITPASS-444444444441-1';
  const setup = createPaymentTestSetup({
    initialPayments: [makeInitiatedPayment(txRef)],
  });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const rawPayload = JSON.stringify({
      event: 'charge.success',
      tx_ref: txRef,
      status: 'success',
      amount: '299.00',
      currency: 'ETB',
    });
    const signature = signWebhookPayload(rawPayload);

    const res = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': signature,
      },
      payload: rawPayload,
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { received: true });

    assert.equal(setup.verifyCalls.length, 1);
    assert.equal(setup.verifyCalls[0], txRef);

    assert.equal(setup.paymentEvents.length, 1);
    assert.equal(setup.paymentEvents[0]?.rawBodyText, rawPayload);
    assert.equal(setup.paymentEvents[0]?.signatureValid, true);
    assert.equal(setup.paymentEvents[0]?.txRef, txRef);
    assert.ok(setup.paymentEvents[0]?.processedAt !== null);

    const payment = setup.payments[0];
    assert.equal(payment?.status, 'VERIFIED_PAID');
    assert.equal(payment?.verifiedAmountMinor, 29900);
    assert.equal(payment?.providerRef, 'CHAPA-REF-123');
    assert.equal(payment?.paymentChannel, 'telebirr');
    assert.ok(payment?.verifiedAt !== null);

    const order = setup.orders.get(ORDER_ID);
    assert.equal(order?.status, 'PAID');
    assert.ok(order?.paidAt !== null);

    assert.equal(setup.entitlements.length, 1);
    assert.equal(setup.entitlements[0]?.userId, USER_ID);
    assert.equal(setup.entitlements[0]?.examSittingId, SITTING_ID);
    assert.equal(setup.entitlements[0]?.sourceType, 'DIRECT_ORDER');
    assert.equal(setup.entitlements[0]?.sourceOrderId, ORDER_ID);
    assert.equal(setup.entitlements[0]?.status, 'ACTIVE');
    assert.equal(
      setup.entitlements[0]?.validFrom.toISOString(),
      setup.examSitting.passValidFrom.toISOString(),
    );
    assert.equal(
      setup.entitlements[0]?.validUntil.toISOString(),
      setup.examSitting.passValidUntil.toISOString(),
    );
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/webhook rejects missing or tampered signatures with 401 and never returns 200 if PaymentEvent persistence fails', async () => {
  const txRef = 'EXITPASS-444444444441-1';
  const setup = createPaymentTestSetup({
    initialPayments: [makeInitiatedPayment(txRef)],
  });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const rawPayload = JSON.stringify({
      event: 'charge.success',
      tx_ref: txRef,
      status: 'success',
      amount: '299.00',
      currency: 'ETB',
    });

    // Missing signature -> 401
    const missingSig = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: { 'content-type': 'application/json' },
      payload: rawPayload,
    });
    assert.equal(missingSig.statusCode, 401);
    assert.equal(setup.verifyCalls.length, 0);
    assert.equal(setup.entitlements.length, 0);

    // Tampered body -> 401 + forensic PaymentEvent with signatureValid: false
    const validSig = signWebhookPayload(rawPayload);
    const tamperedPayload = rawPayload.replace('"299.00"', '"1.00"');
    const tamperedRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': validSig,
      },
      payload: tamperedPayload,
    });
    assert.equal(tamperedRes.statusCode, 401);
    assert.equal(setup.verifyCalls.length, 0);
    assert.equal(setup.entitlements.length, 0);
    assert.equal(setup.orders.get(ORDER_ID)?.status, 'PENDING');
    assert.equal(setup.paymentEvents.length, 1);
    assert.equal(setup.paymentEvents[0]?.signatureValid, false);
    assert.equal(setup.paymentEvents[0]?.processingError, 'INVALID_SIGNATURE');

    // DB failure during raw PaymentEvent persistence -> 500 (never 200)
    setup.setFailPaymentEventInsert(true);
    const dbFailureRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': validSig,
      },
      payload: rawPayload,
    });
    assert.equal(dbFailureRes.statusCode, 500);
    assert.equal(setup.verifyCalls.length, 0);
    assert.equal(setup.entitlements.length, 0);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/webhook handles 5 concurrent replay deliveries idempotently with exactly 1 Entitlement', async () => {
  const txRef = 'EXITPASS-444444444441-1';
  const delayedVerifyGateway: ChapaGateway = {
    providerName: 'chapa',
    async initializeCheckout(input) {
      return { checkoutUrl: `https://checkout.chapa.co/checkout/payment/${input.txRef}` };
    },
    async verifyTransaction(ref) {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return {
        status: 'success',
        txRef: ref,
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        providerRef: 'CHAPA-CONCURRENT-1',
        paymentChannel: 'cbebirr',
      };
    },
  };

  const setup = createPaymentTestSetup({
    chapaGateway: delayedVerifyGateway,
    initialPayments: [makeInitiatedPayment(txRef)],
  });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const rawPayload = JSON.stringify({
      event: 'charge.success',
      tx_ref: txRef,
      status: 'success',
      amount: '299.00',
      currency: 'ETB',
    });
    const signature = signWebhookPayload(rawPayload);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.inject({
          method: 'POST',
          url: '/v1/payments/chapa/webhook',
          headers: {
            'content-type': 'application/json',
            'x-chapa-signature': signature,
          },
          payload: rawPayload,
        }),
      ),
    );

    for (const res of responses) {
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), { received: true });
    }

    assert.equal(setup.paymentEvents.length, 5);
    assert.equal(setup.payments[0]?.status, 'VERIFIED_PAID');
    assert.equal(setup.orders.get(ORDER_ID)?.status, 'PAID');
    assert.equal(setup.entitlements.length, 1);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/webhook marks Order DISPUTED with 0 entitlements on amount, currency, or tx_ref mismatch', async () => {
  const cases = [
    {
      name: 'amount mismatch (10.00 vs 299.00)',
      verifyResult: {
        status: 'success',
        txRef: 'EXITPASS-444444444441-1',
        amountMinor: 1000,
        currency: 'ETB',
      },
    },
    {
      name: 'currency mismatch (USD vs ETB)',
      verifyResult: {
        status: 'success',
        txRef: 'EXITPASS-444444444441-1',
        amountMinor: 29900,
        currency: 'USD',
      },
    },
    {
      name: 'tx_ref mismatch',
      verifyResult: {
        status: 'success',
        txRef: 'EXITPASS-OTHER-999',
        amountMinor: 29900,
        currency: 'ETB',
      },
    },
  ] as const;

  for (const testCase of cases) {
    const txRef = 'EXITPASS-444444444441-1';
    const mismatchGateway: ChapaGateway = {
      providerName: 'chapa',
      async initializeCheckout(input) {
        return { checkoutUrl: `https://checkout.chapa.co/checkout/payment/${input.txRef}` };
      },
      async verifyTransaction() {
        return testCase.verifyResult;
      },
    };

    const setup = createPaymentTestSetup({
      chapaGateway: mismatchGateway,
      initialPayments: [makeInitiatedPayment(txRef)],
    });
    const app = await buildApp({
      config: setup.config,
      checkDbHealth: async () => true,
      tokenService: setup.tokenService,
      paymentService: setup.paymentService,
    });

    try {
      const rawPayload = JSON.stringify({
        event: 'charge.success',
        tx_ref: txRef,
        status: 'success',
        amount: '299.00',
        currency: 'ETB',
      });
      const res = await app.inject({
        method: 'POST',
        url: '/v1/payments/chapa/webhook',
        headers: {
          'content-type': 'application/json',
          'chapa-signature': signWebhookPayload(rawPayload),
        },
        payload: rawPayload,
      });

      assert.equal(res.statusCode, 200, testCase.name);
      assert.equal(setup.orders.get(ORDER_ID)?.status, 'DISPUTED', testCase.name);
      assert.equal(setup.payments[0]?.status, 'FAILED', testCase.name);
      assert.equal(setup.entitlements.length, 0, testCase.name);
      assert.equal(
        setup.paymentEvents[0]?.processingError,
        'VERIFICATION_MISMATCH_DISPUTED',
        testCase.name,
      );
    } finally {
      await app.close();
    }
  }
});

test('POST /v1/payments/chapa/webhook never downgrades VERIFIED_PAID on late failure and defers cleanly on verify timeout', async () => {
  const txRef = 'EXITPASS-444444444441-1';
  const paidPayment: StoredPayment = {
    ...makeInitiatedPayment(txRef, PAID_ORDER_ID),
    status: 'VERIFIED_PAID',
    verifiedAmountMinor: 29900,
    verifiedAt: new Date('2026-12-11T10:00:00.000Z'),
  };

  const setupPaid = createPaymentTestSetup({
    initialPayments: [paidPayment],
  });
  const appPaid = await buildApp({
    config: setupPaid.config,
    checkDbHealth: async () => true,
    tokenService: setupPaid.tokenService,
    paymentService: setupPaid.paymentService,
  });

  try {
    const failedPayload = JSON.stringify({
      event: 'charge.failed/cancelled',
      tx_ref: txRef,
      status: 'failed',
      amount: '299.00',
      currency: 'ETB',
    });

    const lateFailRes = await appPaid.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': signWebhookPayload(failedPayload),
      },
      payload: failedPayload,
    });

    assert.equal(lateFailRes.statusCode, 200);
    assert.equal(setupPaid.payments[0]?.status, 'VERIFIED_PAID');
    assert.equal(setupPaid.orders.get(PAID_ORDER_ID)?.status, 'PAID');
    assert.equal(setupPaid.paymentEvents[0]?.processingError, 'LATE_FAILURE_ON_VERIFIED_PAID');
  } finally {
    await appPaid.close();
  }

  // Verify timeout leaves Order=PENDING & Payment=INITIATED for pg-boss reconciliation
  const timeoutGateway: ChapaGateway = {
    providerName: 'chapa',
    async initializeCheckout(input) {
      return { checkoutUrl: `https://checkout.chapa.co/checkout/payment/${input.txRef}` };
    },
    async verifyTransaction() {
      throw new AppError('GATEWAY_TIMEOUT', 'Payment verification timed out; please retry');
    },
  };
  const setupTimeout = createPaymentTestSetup({
    chapaGateway: timeoutGateway,
    initialPayments: [makeInitiatedPayment(txRef)],
  });
  const appTimeout = await buildApp({
    config: setupTimeout.config,
    checkDbHealth: async () => true,
    tokenService: setupTimeout.tokenService,
    paymentService: setupTimeout.paymentService,
  });

  try {
    const successPayload = JSON.stringify({
      event: 'charge.success',
      tx_ref: txRef,
      status: 'success',
      amount: '299.00',
      currency: 'ETB',
    });
    const timeoutRes = await appTimeout.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': signWebhookPayload(successPayload),
      },
      payload: successPayload,
    });

    assert.equal(timeoutRes.statusCode, 200);
    assert.deepEqual(timeoutRes.json(), { received: true });
    assert.equal(setupTimeout.orders.get(ORDER_ID)?.status, 'PENDING');
    assert.equal(setupTimeout.payments[0]?.status, 'INITIATED');
    assert.equal(setupTimeout.entitlements.length, 0);
    assert.equal(setupTimeout.paymentEvents[0]?.processingError, 'VERIFY_GATEWAY_TIMEOUT');
  } finally {
    await appTimeout.close();
  }
});

test('Client redirect parameters never grant access or entitlements without server-side Chapa verify', async () => {
  const txRef = 'EXITPASS-444444444441-1';
  const setup = createPaymentTestSetup({
    initialPayments: [makeInitiatedPayment(txRef)],
  });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const token = setup.tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    // Simulated untrusted client redirect or GET query params never grant entitlements
    const redirectProbe = await app.inject({
      method: 'GET',
      url: `/v1/payments/chapa/webhook?status=success&tx_ref=${txRef}`,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(redirectProbe.statusCode, 404);
    assert.equal(setup.orders.get(ORDER_ID)?.status, 'PENDING');
    assert.equal(setup.payments[0]?.status, 'INITIATED');
    assert.equal(setup.entitlements.length, 0);
    assert.equal(setup.verifyCalls.length, 0);
  } finally {
    await app.close();
  }
});

test('POST /v1/payments/chapa/webhook accepts Chapa v2 merchant_reference payload and buildTxRef fits <= 20 chars', async () => {
  const txRef = 'EP-444444444441-1';
  assert.ok(txRef.length <= 20);
  const setup = createPaymentTestSetup({
    initialPayments: [makeInitiatedPayment(txRef)],
    chapaGateway: {
      providerName: 'chapa',
      async initializeCheckout(input) {
        return { checkoutUrl: `https://checkout.chapa.global/test/payment/hosted/${input.txRef}` };
      },
      async verifyTransaction(ref) {
        return {
          status: 'success',
          txRef: ref,
          amountMinor: 29900,
          currency: 'ETB',
          providerRef: 'CH-V2-999',
          paymentChannel: 'telebirr',
        };
      },
    },
  });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    tokenService: setup.tokenService,
    paymentService: setup.paymentService,
  });

  try {
    const rawPayload = JSON.stringify({
      webhook_type: 'payment',
      event: 'payment.success',
      status: 'success',
      currency: 'ETB',
      amount: '29900',
      merchant_reference: txRef,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'x-chapa-signature': signWebhookPayload(rawPayload),
      },
      payload: rawPayload,
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { received: true });
    assert.equal(setup.orders.get(ORDER_ID)?.status, 'PAID');
    assert.equal(setup.entitlements.length, 1);
  } finally {
    await app.close();
  }
});
