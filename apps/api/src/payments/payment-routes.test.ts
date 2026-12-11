import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  PrismaClient,
  UserStatus,
} from '@prisma/client';
import { AppError } from '@exit-pass/shared';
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

interface StoredOrder {
  id: string;
  userId: string;
  productId: string;
  currency: string;
  totalAmountMinor: number;
  status: OrderStatus;
  expiresAt: Date;
}

interface StoredPayment {
  id: string;
  orderId: string;
  provider: PaymentProvider;
  txRef: string;
  checkoutUrl: string | null;
  currency: string;
  expectedAmountMinor: number;
  status: PaymentStatus;
  createdAt: Date;
}

function createPaymentTestSetup(options?: {
  readonly chapaGateway?: ChapaGateway;
  readonly now?: Date;
  readonly rateLimitPerHour?: number;
}) {
  const fixedNow = options?.now ?? new Date('2026-12-11T10:00:00.000Z');
  const users = new Map<
    string,
    {
      id: string;
      status: UserStatus;
      displayName: string | null;
      phoneIdentity: { e164Phone: string } | null;
    }
  >([
    [
      USER_ID,
      {
        id: USER_ID,
        status: 'ACTIVE',
        displayName: 'Abebe Bikila',
        phoneIdentity: { e164Phone: '+251911223344' },
      },
    ],
    [
      OTHER_USER_ID,
      {
        id: OTHER_USER_ID,
        status: 'ACTIVE',
        displayName: 'Kebede Tesfaye',
        phoneIdentity: { e164Phone: '+251922334455' },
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
        expiresAt: new Date(fixedNow.getTime() - 1000),
      },
    ],
  ]);

  const payments: StoredPayment[] = [];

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
          },
          payments: payments
            .filter((p) => p.orderId === order.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        };
      },
    },
    payment: {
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
          checkoutUrl: null,
          currency: args.data.currency,
          expectedAmountMinor: args.data.expectedAmountMinor,
          status: args.data.status,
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
        data: { status: PaymentStatus };
      }) => {
        let count = 0;
        for (const p of payments) {
          if (p.id === args.where.id && p.status === args.where.status) {
            p.status = args.data.status;
            count += 1;
          }
        }
        return { count };
      },
    },
  };

  const prismaStub = {
    $transaction: async <T>(fn: (tx: typeof txStub) => Promise<T>): Promise<T> => fn(txStub),
    payment: txStub.payment,
  } as unknown as Pick<PrismaClient, '$transaction' | 'payment'>;

  const gatewayCalls: ChapaInitializeInput[] = [];
  const chapaGateway =
    options?.chapaGateway ??
    createMockChapaGateway({
      onInitialize: (input) => {
        gatewayCalls.push(input);
      },
    });

  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173,https://app.exitpass.et',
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
    now: () => fixedNow,
    ...(options?.rateLimitPerHour !== undefined
      ? {
          initRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.rateLimitPerHour,
            windowSec: 3600,
          }),
        }
      : {}),
  });

  return {
    config,
    tokenService,
    paymentService,
    payments,
    orders,
    gatewayCalls,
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
    assert.equal(body1.txRef, 'EXITPASS-444444444444-1');
    assert.equal(
      body1.checkoutUrl,
      'https://checkout.chapa.co/checkout/payment/EXITPASS-444444444444-1',
    );
    assert.equal(body1.paymentStatus, 'INITIATED');
    assert.equal(setup.gatewayCalls.length, 1);
    assert.equal(setup.gatewayCalls[0]?.amountMinor, 29900);
    assert.equal(setup.payments.length, 1);

    // Duplicate tap reuses active checkoutUrl without calling Chapa again or creating a 2nd Payment row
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
    assert.equal(setup.payments[0]?.txRef, 'EXITPASS-444444444444-1');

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
    assert.equal(retryBody.txRef, 'EXITPASS-444444444444-2');
    assert.equal(retryBody.paymentStatus, 'INITIATED');
    assert.equal(setup.payments.length, 2);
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

    // 401 unauthenticated
    const unauth = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      payload: {
        orderId: ORDER_ID,
        returnUrl: 'https://app.exitpass.et/checkout/status',
      },
    });
    assert.equal(unauth.statusCode, 401);

    // 400 invalid returnUrl origin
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

    // 400 invalid orderId UUID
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

    // 403 non-owner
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

    // 404 unknown order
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

    // 409 already PAID order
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

    // 409 expired order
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

    // 429 rate limit on 6th request for owner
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
