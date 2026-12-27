import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createMockChapaGateway } from './chapa-gateway.ts';
import { createPaymentService } from './payment-service.ts';
import { SeatCodeRepository } from './seat-code-repository.ts';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const LEARNER_ID = '00000000-0000-4000-8000-000000000002';
const DEVICE_ID = '00000000-0000-4000-8000-000000000003';
const DISCIPLINE_ID = '11111111-1111-4111-8111-111111111111';
const SITTING_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const PRICE_VERSION_ID = '44444444-4444-4444-8444-444444444444';

interface InMemorySeatCodeRow {
  id: string;
  groupPurchaseId: string;
  examSittingId: string;
  codeHash: string;
  codeHint: string;
  status: 'ACTIVE' | 'REDEEMED' | 'REVOKED' | 'EXPIRED';
}

function createFakePrisma(options?: {
  readonly productActive?: boolean;
  readonly sittingActive?: boolean;
  readonly disciplineLaunched?: boolean;
  readonly productDisciplineId?: string | null;
}) {
  const orders: Array<Record<string, unknown>> = [];
  const groupPurchases: Array<Record<string, unknown>> = [];
  const seatCodes: InMemorySeatCodeRow[] = [];
  const entitlements: Array<Record<string, unknown>> = [];
  const seatRedemptions: Array<Record<string, unknown>> = [];

  const sittingRow = {
    id: SITTING_ID,
    isActive: options?.sittingActive ?? true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const productRow = {
    id: PRODUCT_ID,
    disciplineId: options?.productDisciplineId ?? null,
    examSittingId: SITTING_ID,
    isActive: options?.productActive ?? true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const priceVersionRow = {
    id: PRICE_VERSION_ID,
    productId: PRODUCT_ID,
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
  };
  const disciplineRow = {
    id: DISCIPLINE_ID,
    isLaunched: options?.disciplineLaunched ?? true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const tx = {
    order: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        orders.push(row);
        return row;
      },
    },
    groupPurchase: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        groupPurchases.push(row);
        return row;
      },
    },
    seatCode: {
      createMany: async ({ data }: { data: Array<Omit<InMemorySeatCodeRow, 'id'>> }) => {
        for (const item of data) {
          seatCodes.push({ id: randomUUID(), ...item });
        }
        return { count: data.length };
      },
      findUnique: async ({ where }: { where: { codeHash: string } }) => {
        return seatCodes.find((s) => s.codeHash === where.codeHash) ?? null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<InMemorySeatCodeRow>;
      }) => {
        const row = seatCodes.find((s) => s.id === where.id);
        if (!row) throw new Error('Not found');
        Object.assign(row, data);
        return row;
      },
    },
    seatRedemption: {
      findUnique: async ({ where }: { where: { seatCodeId: string } }) => {
        return seatRedemptions.find((r) => r['seatCodeId'] === where.seatCodeId) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        seatRedemptions.push(row);
        return row;
      },
    },
    entitlement: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        entitlements.push(row);
        return { id: row.id as string };
      },
    },
  };

  const prisma = {
    examSitting: {
      findFirst: async (args?: { where?: { isActive?: boolean } }) => {
        if (args?.where?.isActive !== undefined && sittingRow.isActive !== args.where.isActive) {
          return null;
        }
        return sittingRow;
      },
    },
    product: {
      findFirst: async (args?: { where?: { isActive?: boolean } }) => {
        if (args?.where?.isActive !== undefined && productRow.isActive !== args.where.isActive) {
          return null;
        }
        return productRow;
      },
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === productRow.id ? productRow : null,
    },
    priceVersion: {
      findFirst: async (args?: { where?: { productId?: string } }) => {
        if (
          args?.where?.productId !== undefined &&
          priceVersionRow.productId !== args.where.productId
        ) {
          return null;
        }
        return priceVersionRow;
      },
    },
    discipline: {
      findFirst: async (args?: { where?: { isLaunched?: boolean } }) => {
        if (
          args?.where?.isLaunched !== undefined &&
          disciplineRow.isLaunched !== args.where.isLaunched
        ) {
          return null;
        }
        return disciplineRow;
      },
    },
    seatCode: tx.seatCode,
    $transaction: async <T>(fn: (client: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  } as unknown as PrismaClient;

  return { prisma, orders, groupPurchases, seatCodes, entitlements, seatRedemptions };
}

test('createGroupPurchaseWithSeatCodes resolves valid disciplineId without using product.id and tolerates inactive flags', async () => {
  const { prisma, groupPurchases, seatCodes } = createFakePrisma({
    productActive: false,
    sittingActive: false,
    disciplineLaunched: false,
    productDisciplineId: null,
  });
  const repo = new SeatCodeRepository(prisma);

  const result = await repo.createGroupPurchaseWithSeatCodes({
    adminUserId: ADMIN_ID,
    count: 3,
  });

  assert.equal(result.codes.length, 3);
  assert.equal(groupPurchases.length, 1);
  assert.equal(groupPurchases[0]?.['disciplineId'], DISCIPLINE_ID);
  assert.notEqual(groupPurchases[0]?.['disciplineId'], PRODUCT_ID);
  assert.equal(groupPurchases[0]?.['examSittingId'], SITTING_ID);
  assert.equal(seatCodes.length, 3);
});

test('POST /v1/admin/seat-codes/generate and POST /v1/payments/redeem-code work end-to-end', async () => {
  const { prisma, entitlements } = createFakePrisma();
  const repo = new SeatCodeRepository(prisma);
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const paymentService = createPaymentService({
    repository: {
      reservePaymentAttempt: async () => {
        throw new Error('unused');
      },
      saveCheckoutUrl: async () => {
        throw new Error('unused');
      },
      markPaymentInitFailed: async () => {},
      findPaymentForVerification: async () => null,
      recordPaymentEvent: async () => ({ eventId: 'evt-1' }),
      markPaymentEventProcessed: async () => {},
      activateVerifiedPayment: async () => ({ outcome: 'already_processed' }),
      markVerificationFailed: async () => false,
      markOrderDisputed: async () => false,
    },
    chapaGateway: createMockChapaGateway(),
    allowedReturnOrigins: ['http://localhost:5173'],
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    tokenService,
    paymentService,
    seatCodeRepository: repo,
  });

  try {
    const adminToken = tokenService.signAccessToken({
      userId: ADMIN_ID,
      deviceId: DEVICE_ID,
      role: 'OPS_ADMIN',
    });
    const learnerToken = tokenService.signAccessToken({
      userId: LEARNER_ID,
      deviceId: DEVICE_ID,
      role: 'LEARNER',
    });

    const forbiddenRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/seat-codes/generate',
      headers: { authorization: `Bearer ${learnerToken}` },
      payload: { count: 1 },
    });
    assert.equal(forbiddenRes.statusCode, 403);

    const genRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/seat-codes/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { count: 2 },
    });
    assert.equal(genRes.statusCode, 200);
    const genBody = genRes.json() as { groupPurchaseId: string; codes: string[] };
    assert.equal(genBody.codes.length, 2);

    const redeemRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/redeem-code',
      headers: { authorization: `Bearer ${learnerToken}` },
      payload: { code: genBody.codes[0] },
    });
    assert.equal(redeemRes.statusCode, 200);
    const redeemBody = redeemRes.json() as { unlocked: boolean; entitlement: { id: string } };
    assert.equal(redeemBody.unlocked, true);
    assert.equal(entitlements.length, 1);
    assert.equal(entitlements[0]?.['sourceType'], 'SEAT_REDEMPTION');

    const duplicateRedeemRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/redeem-code',
      headers: { authorization: `Bearer ${learnerToken}` },
      payload: { code: genBody.codes[0] },
    });
    assert.equal(duplicateRedeemRes.statusCode, 409);
  } finally {
    await app.close();
  }
});
