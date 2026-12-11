import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrderStatus, PrismaClient, ProductType, UserStatus } from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createPrismaOrderRepository } from './order-repository.ts';
import { createOrderService } from './order-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const SITTING_ID = '33333333-3333-4333-8333-333333333333';
const CLOSED_SITTING_ID = '33333333-3333-4333-8333-333333333334';
const PRODUCT_ID = '44444444-4444-4444-8444-444444444441';
const SECOND_PRODUCT_ID = '44444444-4444-4444-8444-444444444442';
const INACTIVE_PRODUCT_ID = '44444444-4444-4444-8444-444444444443';
const GROUP_PRODUCT_ID = '44444444-4444-4444-8444-444444444444';
const CLOSED_SITTING_PRODUCT_ID = '44444444-4444-4444-8444-444444444445';
const NO_PRICE_PRODUCT_ID = '44444444-4444-4444-8444-444444444446';
const PRICE_VERSION_1_ID = '55555555-5555-4555-8555-555555555551';
const PRICE_VERSION_2_ID = '55555555-5555-4555-8555-555555555552';

interface StoredOrder {
  id: string;
  userId: string;
  productId: string;
  priceVersionId: string;
  quantity: number;
  currency: string;
  totalAmountMinor: number;
  taxAmountMinor: number;
  status: OrderStatus;
  idempotencyKey: string | null;
  expiresAt: Date;
  createdAt: Date;
}

interface StoredProduct {
  id: string;
  type: ProductType;
  isActive: boolean;
  examSitting: {
    id: string;
    isActive: boolean;
    passValidUntil: Date;
  };
}

interface StoredPriceVersion {
  id: string;
  productId: string;
  currency: string;
  amountMinor: number;
  taxMinor: number;
  isTaxInclusive: boolean;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
}

function createOrderTestSetup(options?: {
  readonly rateLimitPerHour?: number;
  readonly now?: Date;
}) {
  const fixedNow = options?.now ?? new Date('2026-12-11T10:00:00.000Z');
  const users = new Map<string, { id: string; status: UserStatus }>([
    [USER_ID, { id: USER_ID, status: 'ACTIVE' }],
    [OTHER_USER_ID, { id: OTHER_USER_ID, status: 'ACTIVE' }],
  ]);

  const products = new Map<string, StoredProduct>([
    [
      PRODUCT_ID,
      {
        id: PRODUCT_ID,
        type: 'SEASON_PASS',
        isActive: true,
        examSitting: {
          id: SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
        },
      },
    ],
    [
      SECOND_PRODUCT_ID,
      {
        id: SECOND_PRODUCT_ID,
        type: 'SEASON_PASS',
        isActive: true,
        examSitting: {
          id: SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
        },
      },
    ],
    [
      INACTIVE_PRODUCT_ID,
      {
        id: INACTIVE_PRODUCT_ID,
        type: 'SEASON_PASS',
        isActive: false,
        examSitting: {
          id: SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
        },
      },
    ],
    [
      GROUP_PRODUCT_ID,
      {
        id: GROUP_PRODUCT_ID,
        type: 'GROUP_SEAT_PACK',
        isActive: true,
        examSitting: {
          id: SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
        },
      },
    ],
    [
      CLOSED_SITTING_PRODUCT_ID,
      {
        id: CLOSED_SITTING_PRODUCT_ID,
        type: 'SEASON_PASS',
        isActive: true,
        examSitting: {
          id: CLOSED_SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2026-12-01T00:00:00.000Z'),
        },
      },
    ],
    [
      NO_PRICE_PRODUCT_ID,
      {
        id: NO_PRICE_PRODUCT_ID,
        type: 'SEASON_PASS',
        isActive: true,
        examSitting: {
          id: SITTING_ID,
          isActive: true,
          passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
        },
      },
    ],
  ]);

  const priceVersions: StoredPriceVersion[] = [
    {
      id: PRICE_VERSION_1_ID,
      productId: PRODUCT_ID,
      currency: 'ETB',
      amountMinor: 29900,
      taxMinor: 3900,
      isTaxInclusive: true,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      effectiveUntil: null,
    },
    {
      id: PRICE_VERSION_2_ID,
      productId: SECOND_PRODUCT_ID,
      currency: 'ETB',
      amountMinor: 24900,
      taxMinor: 3248,
      isTaxInclusive: true,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      effectiveUntil: null,
    },
  ];

  const orders: StoredOrder[] = [];

  const txStub = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return users.get(args.where.id) ?? null;
      },
    },
    product: {
      async findUnique(args: { where: { id: string } }) {
        return products.get(args.where.id) ?? null;
      },
    },
    priceVersion: {
      async findFirst(args: { where: { productId: string } }) {
        const matches = priceVersions.filter(
          (pv) =>
            pv.productId === args.where.productId &&
            pv.effectiveFrom.getTime() <= fixedNow.getTime() &&
            (pv.effectiveUntil === null || pv.effectiveUntil.getTime() > fixedNow.getTime()),
        );
        matches.sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
        return matches[0] ?? null;
      },
    },
    order: {
      async findUnique(args: { where: { idempotencyKey?: string } }) {
        if (args.where.idempotencyKey === undefined) return null;
        return orders.find((o) => o.idempotencyKey === args.where.idempotencyKey) ?? null;
      },
      async create(args: {
        data: {
          userId: string;
          productId: string;
          priceVersionId: string;
          quantity: number;
          currency: string;
          totalAmountMinor: number;
          taxAmountMinor: number;
          status: OrderStatus;
          idempotencyKey: string;
          expiresAt: Date;
        };
      }) {
        if (orders.some((o) => o.idempotencyKey === args.data.idempotencyKey)) {
          const dupErr = Object.assign(new Error('Unique violation'), { code: 'P2002' });
          throw dupErr;
        }
        const created: StoredOrder = {
          id: randomUUID(),
          userId: args.data.userId,
          productId: args.data.productId,
          priceVersionId: args.data.priceVersionId,
          quantity: args.data.quantity,
          currency: args.data.currency,
          totalAmountMinor: args.data.totalAmountMinor,
          taxAmountMinor: args.data.taxAmountMinor,
          status: args.data.status,
          idempotencyKey: args.data.idempotencyKey,
          expiresAt: args.data.expiresAt,
          createdAt: fixedNow,
        };
        orders.push(created);
        return created;
      },
    },
  };

  const prismaStub = {
    order: txStub.order,
    async $transaction<T>(fn: (tx: typeof txStub) => Promise<T>): Promise<T> {
      return fn(txStub);
    },
  } as unknown as Pick<PrismaClient, '$transaction' | 'order'>;

  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });
  const orderRepository = createPrismaOrderRepository(prismaStub);
  const orderService = createOrderService({
    repository: orderRepository,
    createRateLimiter: createSlidingWindowRateLimiter({
      maxRequests: options?.rateLimitPerHour ?? 10,
      windowSec: 3600,
    }),
    now: () => fixedNow,
  });

  const userToken = tokenService.signAccessToken({
    userId: USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });
  const otherUserToken = tokenService.signAccessToken({
    userId: OTHER_USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });

  return { config, orderService, tokenService, orders, userToken, otherUserToken };
}

test('POST /v1/orders ignores client-supplied price fields and creates PENDING order from PriceVersion.amountMinor', async () => {
  const setup = createOrderTestSetup();
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    orderService: setup.orderService,
    tokenService: setup.tokenService,
  });

  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'idem-order-1',
      },
      payload: {
        productId: PRODUCT_ID,
        quantity: 1,
        // Client-supplied tampering fields must be ignored:
        totalAmountMinor: 100,
        amountMinor: 1,
        taxAmountMinor: 0,
        currency: 'USD',
        status: 'PAID',
      },
    });

    assert.equal(res.statusCode, 201);
    const body = res.json<{
      orderId: string;
      productId: string;
      priceVersionId: string;
      quantity: number;
      status: string;
      totalAmountMinor: number;
      taxAmountMinor: number;
      currency: string;
      expiresAt: string;
    }>();
    assert.equal(body.productId, PRODUCT_ID);
    assert.equal(body.priceVersionId, PRICE_VERSION_1_ID);
    assert.equal(body.quantity, 1);
    assert.equal(body.status, 'PENDING');
    assert.equal(body.totalAmountMinor, 29900);
    assert.equal(body.taxAmountMinor, 3900);
    assert.equal(body.currency, 'ETB');
    assert.equal(body.expiresAt, '2026-12-12T10:00:00.000Z');
    assert.equal(setup.orders.length, 1);
  } finally {
    await app.close();
  }
});

test('POST /v1/orders returns original PENDING order on duplicate Idempotency-Key and 409 on conflict', async () => {
  const setup = createOrderTestSetup();
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    orderService: setup.orderService,
    tokenService: setup.tokenService,
  });

  try {
    const first = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'idem-replay-1',
      },
      payload: { productId: PRODUCT_ID, quantity: 1 },
    });
    assert.equal(first.statusCode, 201);
    const firstBody = first.json<{ orderId: string; totalAmountMinor: number; status: string }>();

    // Duplicate retry with same key and payload returns exact original order without creating a 2nd row.
    const replay = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'idem-replay-1',
      },
      payload: { productId: PRODUCT_ID },
    });
    assert.equal(replay.statusCode, 201);
    const replayBody = replay.json<{ orderId: string; totalAmountMinor: number; status: string }>();
    assert.equal(replayBody.orderId, firstBody.orderId);
    assert.equal(replayBody.status, 'PENDING');
    assert.equal(replayBody.totalAmountMinor, 29900);
    assert.equal(setup.orders.length, 1);

    // Same key with different productId returns 409 CONFLICT.
    const mismatchProduct = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'idem-replay-1',
      },
      payload: { productId: SECOND_PRODUCT_ID },
    });
    assert.equal(mismatchProduct.statusCode, 409);

    // Same key used by another user returns 409 CONFLICT.
    const crossUser = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.otherUserToken}`,
        'idempotency-key': 'idem-replay-1',
      },
      payload: { productId: PRODUCT_ID },
    });
    assert.equal(crossUser.statusCode, 409);
  } finally {
    await app.close();
  }
});

test('POST /v1/orders validates auth, Idempotency-Key, product status, sitting expiry, and rate limit', async () => {
  const setup = createOrderTestSetup({ rateLimitPerHour: 6 });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    orderService: setup.orderService,
    tokenService: setup.tokenService,
  });

  try {
    // Missing auth -> 401
    const unauth = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { 'idempotency-key': 'k-0' },
      payload: { productId: PRODUCT_ID },
    });
    assert.equal(unauth.statusCode, 401);

    // Missing Idempotency-Key -> 400
    const missingKey = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { authorization: `Bearer ${setup.userToken}` },
      payload: { productId: PRODUCT_ID },
    });
    assert.equal(missingKey.statusCode, 400);

    // Quantity != 1 -> 400
    const badQty = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-qty',
      },
      payload: { productId: PRODUCT_ID, quantity: 2 },
    });
    assert.equal(badQty.statusCode, 400);

    // Inactive product -> 404
    const inactiveProd = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-inactive',
      },
      payload: { productId: INACTIVE_PRODUCT_ID },
    });
    assert.equal(inactiveProd.statusCode, 404);

    // Group pack (v2.0) -> 400
    const groupProd = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-group',
      },
      payload: { productId: GROUP_PRODUCT_ID },
    });
    assert.equal(groupProd.statusCode, 400);

    // Expired sitting -> 409
    const closedSitting = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-closed',
      },
      payload: { productId: CLOSED_SITTING_PRODUCT_ID },
    });
    assert.equal(closedSitting.statusCode, 409);

    // No active PriceVersion -> 404
    const noPrice = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-noprice',
      },
      payload: { productId: NO_PRICE_PRODUCT_ID },
    });
    assert.equal(noPrice.statusCode, 404);

    // 7th request hits rate limit -> 429
    const rateLimited = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        authorization: `Bearer ${setup.userToken}`,
        'idempotency-key': 'k-limit',
      },
      payload: { productId: PRODUCT_ID },
    });
    assert.equal(rateLimited.statusCode, 429);
  } finally {
    await app.close();
  }
});
