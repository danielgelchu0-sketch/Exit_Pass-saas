import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  EntitlementStatus,
  OrderStatus,
  PaymentStatus,
  PrismaClient,
  ProductType,
  UserStatus,
} from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createPrismaOrderRepository } from './order-repository.ts';
import { createOrderService } from './order-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const DISCIPLINE_ID = '66666666-6666-4666-8666-666666666666';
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
  paidAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

interface StoredPayment {
  id: string;
  orderId: string;
  txRef: string;
  status: PaymentStatus;
  createdAt: Date;
}

interface StoredEntitlement {
  id: string;
  sourceOrderId: string | null;
  status: EntitlementStatus;
  validUntil: Date;
  createdAt: Date;
}

interface StoredProduct {
  id: string;
  name: string;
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
  readonly now?: () => Date;
  readonly availableMockCount?: number;
}) {
  const fixedNow = new Date('2026-12-11T10:00:00.000Z');
  const nowFn = options?.now ?? ((): Date => fixedNow);
  const users = new Map<string, { id: string; status: UserStatus; disciplineId: string | null }>([
    [USER_ID, { id: USER_ID, status: 'ACTIVE', disciplineId: DISCIPLINE_ID }],
    [OTHER_USER_ID, { id: OTHER_USER_ID, status: 'ACTIVE', disciplineId: DISCIPLINE_ID }],
  ]);
  const availableMockCount = options?.availableMockCount ?? 1;

  const products = new Map<string, StoredProduct>([
    [
      PRODUCT_ID,
      {
        id: PRODUCT_ID,
        name: 'Season Pass — Computer Science',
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
        name: 'Season Pass — Accounting',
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
        name: 'Inactive Pass',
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
        name: 'Group Seat Pack',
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
        name: 'Closed Sitting Pass',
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
        name: 'No Price Pass',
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
  const payments: StoredPayment[] = [];
  const entitlements: StoredEntitlement[] = [];

  const txStub = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return users.get(args.where.id) ?? null;
      },
    },
    mockExam: {
      async count() {
        return availableMockCount;
      },
    },
    product: {
      async findUnique(args: { where: { id: string } }) {
        return products.get(args.where.id) ?? null;
      },
    },
    priceVersion: {
      async findFirst(args: { where: { productId: string } }) {
        const now = nowFn();
        const matches = priceVersions.filter(
          (pv) =>
            pv.productId === args.where.productId &&
            pv.effectiveFrom.getTime() <= now.getTime() &&
            (pv.effectiveUntil === null || pv.effectiveUntil.getTime() > now.getTime()),
        );
        matches.sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
        return matches[0] ?? null;
      },
    },
    entitlement: {
      async updateMany(args: {
        where: { id: string; status: EntitlementStatus; validUntil: { lte: Date } };
        data: { status: EntitlementStatus };
      }) {
        let count = 0;
        for (const ent of entitlements) {
          if (
            ent.id === args.where.id &&
            ent.status === args.where.status &&
            ent.validUntil.getTime() <= args.where.validUntil.lte.getTime()
          ) {
            ent.status = args.data.status;
            count += 1;
          }
        }
        return { count };
      },
    },
    order: {
      async findUnique(args: {
        where: { id?: string; idempotencyKey?: string };
        include?: { product?: unknown; payments?: unknown; entitlements?: unknown };
      }) {
        const found =
          args.where.id !== undefined
            ? (orders.find((o) => o.id === args.where.id) ?? null)
            : args.where.idempotencyKey !== undefined
              ? (orders.find((o) => o.idempotencyKey === args.where.idempotencyKey) ?? null)
              : null;
        if (found === null) return null;
        if (args.include === undefined) return found;
        const prod = products.get(found.productId);
        const orderPayments = payments
          .filter((p) => p.orderId === found.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const orderEntitlements = entitlements
          .filter((e) => e.sourceOrderId === found.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return {
          ...found,
          product: { name: prod?.name ?? 'Season Pass' },
          payments: orderPayments.slice(0, 1),
          entitlements: orderEntitlements.slice(0, 1),
        };
      },
      async findFirst(args: { where: { id: string; userId: string } }) {
        return orders.find((o) => o.id === args.where.id && o.userId === args.where.userId) ?? null;
      },
      async findMany(args: {
        where: {
          userId: string;
          OR?: Array<{ createdAt: { lt?: Date } | Date; id?: { lt: string } }>;
        };
        take: number;
      }) {
        let filtered = orders.filter((o) => o.userId === args.where.userId);
        if (args.where.OR !== undefined && args.where.OR.length === 2) {
          const ltDate = (args.where.OR[0]?.createdAt as { lt: Date }).lt;
          const eqDate = args.where.OR[1]?.createdAt as Date;
          const ltId = args.where.OR[1]?.id?.lt ?? '';
          filtered = filtered.filter(
            (o) =>
              o.createdAt.getTime() < ltDate.getTime() ||
              (o.createdAt.getTime() === eqDate.getTime() && o.id < ltId),
          );
        }
        filtered.sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
        );
        return filtered.slice(0, args.take).map((o) => {
          const prod = products.get(o.productId);
          const orderPayments = payments
            .filter((p) => p.orderId === o.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          return {
            ...o,
            product: { name: prod?.name ?? 'Season Pass' },
            payments: orderPayments.slice(0, 1),
          };
        });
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
          paidAt: null,
          expiresAt: args.data.expiresAt,
          createdAt: nowFn(),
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
    now: nowFn,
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

  return {
    config,
    orderService,
    tokenService,
    orders,
    payments,
    entitlements,
    userToken,
    otherUserToken,
  };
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

test('POST /v1/orders rejects payment when the user department has no published practice exams', async () => {
  const setup = createOrderTestSetup({ availableMockCount: 0 });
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
        'idempotency-key': 'idem-no-exams',
      },
      payload: { productId: PRODUCT_ID },
    });

    assert.equal(res.statusCode, 403);
    assert.equal(
      res.json<{ error: { details: { reason: string } } }>().error.details.reason,
      'NO_EXAMS_AVAILABLE',
    );
    assert.equal(setup.orders.length, 0);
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

test('GET /v1/orders/:orderId enforces ownership, returns polling state, and evaluates entitlement expiry at validUntil', async () => {
  let now = new Date('2026-12-11T10:00:00.000Z');
  const setup = createOrderTestSetup({ now: () => now });
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    orderService: setup.orderService,
    tokenService: setup.tokenService,
  });

  const orderId = randomUUID();
  setup.orders.push({
    id: orderId,
    userId: USER_ID,
    productId: PRODUCT_ID,
    priceVersionId: PRICE_VERSION_1_ID,
    quantity: 1,
    currency: 'ETB',
    totalAmountMinor: 29900,
    taxAmountMinor: 3900,
    status: 'PENDING',
    idempotencyKey: 'poll-1',
    paidAt: null,
    expiresAt: new Date('2026-12-12T10:00:00.000Z'),
    createdAt: new Date('2026-12-11T10:00:00.000Z'),
  });
  setup.payments.push({
    id: randomUUID(),
    orderId,
    txRef: 'EXITPASS-POLL-1',
    status: 'INITIATED',
    createdAt: new Date('2026-12-11T10:00:05.000Z'),
  });

  try {
    const unauth = await app.inject({ method: 'GET', url: `/v1/orders/${orderId}` });
    assert.equal(unauth.statusCode, 401);

    const nonOwner = await app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { authorization: `Bearer ${setup.otherUserToken}` },
    });
    assert.equal(nonOwner.statusCode, 403);

    const missing = await app.inject({
      method: 'GET',
      url: `/v1/orders/${randomUUID()}`,
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(missing.statusCode, 404);

    // Pending order shows PENDING & INITIATED & no entitlement
    const pendingRes = await app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(pendingRes.statusCode, 200);
    assert.deepEqual(pendingRes.json(), {
      orderId,
      productId: PRODUCT_ID,
      productName: 'Season Pass — Computer Science',
      status: 'PENDING',
      totalAmountMinor: 29900,
      currency: 'ETB',
      txRef: 'EXITPASS-POLL-1',
      paymentStatus: 'INITIATED',
      entitlementStatus: null,
      entitlementValidUntil: null,
      paidAt: null,
      expiresAt: '2026-12-12T10:00:00.000Z',
      createdAt: '2026-12-11T10:00:00.000Z',
    });

    // Server verifies and activates order + entitlement
    const order = setup.orders[0];
    const payment = setup.payments[0];
    assert.ok(order !== undefined && payment !== undefined);
    order.status = 'PAID';
    order.paidAt = new Date('2026-12-11T10:02:00.000Z');
    payment.status = 'VERIFIED_PAID';
    setup.entitlements.push({
      id: randomUUID(),
      sourceOrderId: orderId,
      status: 'ACTIVE',
      validUntil: new Date('2026-12-20T00:00:00.000Z'),
      createdAt: new Date('2026-12-11T10:02:00.000Z'),
    });

    const paidRes = await app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(paidRes.statusCode, 200);
    assert.equal(paidRes.json<{ status: string }>().status, 'PAID');
    assert.equal(paidRes.json<{ entitlementStatus: string }>().entitlementStatus, 'ACTIVE');

    // Past validUntil -> entitlementStatus automatically transitions to EXPIRED
    now = new Date('2026-12-20T00:00:01.000Z');
    const expiredRes = await app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(expiredRes.statusCode, 200);
    assert.equal(expiredRes.json<{ entitlementStatus: string }>().entitlementStatus, 'EXPIRED');
  } finally {
    await app.close();
  }
});

test('GET /v1/orders/me returns cursor-paginated orders scoped to authenticated user', async () => {
  const setup = createOrderTestSetup();
  const app = await buildApp({
    config: setup.config,
    checkDbHealth: async () => true,
    orderService: setup.orderService,
    tokenService: setup.tokenService,
  });

  const o1 = randomUUID();
  const o2 = randomUUID();
  const o3 = randomUUID();
  const otherUserOrder = randomUUID();

  setup.orders.push(
    {
      id: o1,
      userId: USER_ID,
      productId: PRODUCT_ID,
      priceVersionId: PRICE_VERSION_1_ID,
      quantity: 1,
      currency: 'ETB',
      totalAmountMinor: 29900,
      taxAmountMinor: 3900,
      status: 'PAID',
      idempotencyKey: 'me-1',
      paidAt: new Date('2026-12-09T10:05:00.000Z'),
      expiresAt: new Date('2026-12-10T10:00:00.000Z'),
      createdAt: new Date('2026-12-09T10:00:00.000Z'),
    },
    {
      id: o2,
      userId: USER_ID,
      productId: SECOND_PRODUCT_ID,
      priceVersionId: PRICE_VERSION_2_ID,
      quantity: 1,
      currency: 'ETB',
      totalAmountMinor: 24900,
      taxAmountMinor: 3248,
      status: 'FAILED',
      idempotencyKey: 'me-2',
      paidAt: null,
      expiresAt: new Date('2026-12-11T10:00:00.000Z'),
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    },
    {
      id: o3,
      userId: USER_ID,
      productId: PRODUCT_ID,
      priceVersionId: PRICE_VERSION_1_ID,
      quantity: 1,
      currency: 'ETB',
      totalAmountMinor: 29900,
      taxAmountMinor: 3900,
      status: 'PENDING',
      idempotencyKey: 'me-3',
      paidAt: null,
      expiresAt: new Date('2026-12-12T10:00:00.000Z'),
      createdAt: new Date('2026-12-11T10:00:00.000Z'),
    },
    {
      id: otherUserOrder,
      userId: OTHER_USER_ID,
      productId: PRODUCT_ID,
      priceVersionId: PRICE_VERSION_1_ID,
      quantity: 1,
      currency: 'ETB',
      totalAmountMinor: 29900,
      taxAmountMinor: 3900,
      status: 'PAID',
      idempotencyKey: 'me-other',
      paidAt: new Date('2026-12-11T11:05:00.000Z'),
      expiresAt: new Date('2026-12-12T11:00:00.000Z'),
      createdAt: new Date('2026-12-11T11:00:00.000Z'),
    },
  );

  try {
    const unauth = await app.inject({ method: 'GET', url: '/v1/orders/me' });
    assert.equal(unauth.statusCode, 401);

    const page1 = await app.inject({
      method: 'GET',
      url: '/v1/orders/me?limit=2',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(page1.statusCode, 200);
    const body1 = page1.json<{ orders: Array<{ orderId: string }>; nextCursor: string | null }>();
    assert.deepEqual(
      body1.orders.map((o) => o.orderId),
      [o3, o2],
    );
    assert.equal(body1.nextCursor, o2);

    const page2 = await app.inject({
      method: 'GET',
      url: `/v1/orders/me?limit=2&cursor=${encodeURIComponent(body1.nextCursor ?? '')}`,
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(page2.statusCode, 200);
    const body2 = page2.json<{ orders: Array<{ orderId: string }>; nextCursor: string | null }>();
    assert.deepEqual(
      body2.orders.map((o) => o.orderId),
      [o1],
    );
    assert.equal(body2.nextCursor, null);
  } finally {
    await app.close();
  }
});
