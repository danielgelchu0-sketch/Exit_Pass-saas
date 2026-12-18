import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  EntitlementSourceType,
  EntitlementStatus,
  PrismaClient,
  UserStatus,
} from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createPrismaEntitlementRepository } from './entitlement-repository.ts';
import { createEntitlementService } from './entitlement-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SUSPENDED_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const SITTING_CURRENT_ID = '33333333-3333-4333-8333-333333333331';
const SITTING_OLD_ID = '33333333-3333-4333-8333-333333333332';
const ORDER_ID = '44444444-4444-4444-8444-444444444441';

interface StoredEntitlement {
  id: string;
  userId: string;
  examSittingId: string;
  sourceType: EntitlementSourceType;
  sourceOrderId: string | null;
  status: EntitlementStatus;
  validFrom: Date;
  validUntil: Date;
  createdAt: Date;
}

function createEntitlementTestSetup(options?: {
  readonly now?: () => Date;
  readonly rateLimitPerMin?: number;
}) {
  const users = new Map<
    string,
    { id: string; status: UserStatus; freeMocksUsed: number; freeTutorUsed: number }
  >([
    [USER_ID, { id: USER_ID, status: 'ACTIVE', freeMocksUsed: 1, freeTutorUsed: 0 }],
    [
      SUSPENDED_USER_ID,
      { id: SUSPENDED_USER_ID, status: 'SUSPENDED', freeMocksUsed: 0, freeTutorUsed: 0 },
    ],
  ]);

  const sittings = new Map<
    string,
    { id: string; code: string; label: string; passMarkPercent: number }
  >([
    [
      SITTING_CURRENT_ID,
      {
        id: SITTING_CURRENT_ID,
        code: '2026-JUNE',
        label: '2026 June Exit Exam Sitting',
        passMarkPercent: 50,
      },
    ],
    [
      SITTING_OLD_ID,
      {
        id: SITTING_OLD_ID,
        code: '2026-JAN',
        label: '2026 January Exit Exam Sitting',
        passMarkPercent: 50,
      },
    ],
  ]);

  const entitlements: StoredEntitlement[] = [];

  const txStub = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return users.get(args.where.id) ?? null;
      },
    },
    entitlement: {
      async updateMany(args: {
        where: { userId: string; status: EntitlementStatus; validUntil: { lte: Date } };
        data: { status: EntitlementStatus };
      }) {
        let count = 0;
        for (const ent of entitlements) {
          if (
            ent.userId === args.where.userId &&
            ent.status === args.where.status &&
            ent.validUntil.getTime() <= args.where.validUntil.lte.getTime()
          ) {
            ent.status = args.data.status;
            count += 1;
          }
        }
        return { count };
      },
      async findMany(args: { where: { userId: string; status: { in: EntitlementStatus[] } } }) {
        const allowed = new Set(args.where.status.in);
        return entitlements
          .filter((ent) => ent.userId === args.where.userId && allowed.has(ent.status))
          .sort(
            (a, b) =>
              b.validUntil.getTime() - a.validUntil.getTime() ||
              b.createdAt.getTime() - a.createdAt.getTime(),
          )
          .map((ent) => {
            const sitting = sittings.get(ent.examSittingId);
            if (sitting === undefined) {
              throw new Error(`Missing sitting ${ent.examSittingId}`);
            }
            return {
              ...ent,
              examSitting: {
                code: sitting.code,
                label: sitting.label,
                passMarkPercent: sitting.passMarkPercent,
              },
            };
          });
      },
    },
  };

  const prisma = {
    async $transaction<T>(fn: (tx: typeof txStub) => Promise<T>): Promise<T> {
      return fn(txStub);
    },
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });

  const repository = createPrismaEntitlementRepository(prisma);
  const entitlementService = createEntitlementService({
    repository,
    now: options?.now,
    ...(options?.rateLimitPerMin !== undefined
      ? {
          rateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.rateLimitPerMin,
            windowSec: 60,
          }),
        }
      : {}),
  });

  const userToken = tokenService.signAccessToken({
    userId: USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });
  const suspendedToken = tokenService.signAccessToken({
    userId: SUSPENDED_USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });

  return {
    users,
    entitlements,
    userToken,
    suspendedToken,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      tokenService,
      entitlementService,
    }),
  };
}

test('GET /v1/entitlements/me requires auth, evaluates server-UTC valid_until expiry, and returns free quotas', async () => {
  let now = new Date('2026-12-11T23:55:00.000Z');
  const setup = createEntitlementTestSetup({ now: () => now });

  const activeEntId = randomUUID();
  const pastEntId = randomUUID();
  const refundedEntId = randomUUID();

  setup.entitlements.push(
    {
      id: activeEntId,
      userId: USER_ID,
      examSittingId: SITTING_CURRENT_ID,
      sourceType: 'DIRECT_ORDER',
      sourceOrderId: ORDER_ID,
      status: 'ACTIVE',
      validFrom: new Date('2026-12-01T00:00:00.000Z'),
      validUntil: new Date('2026-12-11T23:59:00.000Z'),
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    },
    {
      id: pastEntId,
      userId: USER_ID,
      examSittingId: SITTING_OLD_ID,
      sourceType: 'SEAT_REDEMPTION',
      sourceOrderId: null,
      status: 'EXPIRED',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-02-01T00:00:00.000Z'),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: refundedEntId,
      userId: USER_ID,
      examSittingId: SITTING_OLD_ID,
      sourceType: 'DIRECT_ORDER',
      sourceOrderId: randomUUID(),
      status: 'REFUNDED',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2027-01-01T00:00:00.000Z'),
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    },
  );

  const app = await setup.appPromise;
  try {
    const unauth = await app.inject({ method: 'GET', url: '/v1/entitlements/me' });
    assert.equal(unauth.statusCode, 401);

    const suspended = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.suspendedToken}` },
    });
    assert.equal(suspended.statusCode, 403);

    // Before validUntil: 1 active, 1 expired, no timed mocks, and 1 full-practice trial remaining
    const beforeExpiry = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(beforeExpiry.statusCode, 200);
    const beforeBody = beforeExpiry.json<{
      active: Array<{ id: string; status: string; examSittingCode: string }>;
      expired: Array<{ id: string; status: string }>;
      freeMocksRemaining: number;
      freeTutorRemaining: number;
    }>();
    assert.equal(beforeBody.active.length, 1);
    assert.equal(beforeBody.active[0]?.id, activeEntId);
    assert.equal(beforeBody.active[0]?.status, 'ACTIVE');
    assert.equal(beforeBody.active[0]?.examSittingCode, '2026-JUNE');
    assert.equal(beforeBody.expired.length, 1);
    assert.equal(beforeBody.expired[0]?.id, pastEntId);
    assert.equal(beforeBody.freeMocksRemaining, 0);
    assert.equal(beforeBody.freeTutorRemaining, 1);

    // Advance server UTC clock to exact validUntil boundary -> automatic ACTIVE -> EXPIRED transition
    now = new Date('2026-12-11T23:59:00.000Z');
    const atExpiry = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    assert.equal(atExpiry.statusCode, 200);
    const afterBody = atExpiry.json<{
      active: Array<{ id: string }>;
      expired: Array<{ id: string; status: string }>;
    }>();
    assert.equal(afterBody.active.length, 0);
    assert.equal(afterBody.expired.length, 2);
    assert.equal(afterBody.expired[0]?.id, activeEntId);
    assert.equal(afterBody.expired[0]?.status, 'EXPIRED');
    assert.equal(setup.entitlements[0]?.status, 'EXPIRED');
  } finally {
    await app.close();
  }
});

test('GET /v1/entitlements/me enforces per-user rate limit', async () => {
  const setup = createEntitlementTestSetup({ rateLimitPerMin: 2 });
  const app = await setup.appPromise;

  try {
    const r1 = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    const r2 = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });
    const r3 = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/me',
      headers: { authorization: `Bearer ${setup.userToken}` },
    });

    assert.equal(r1.statusCode, 200);
    assert.equal(r2.statusCode, 200);
    assert.equal(r3.statusCode, 429);
  } finally {
    await app.close();
  }
});
