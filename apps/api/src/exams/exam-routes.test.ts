import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttemptMode,
  AttemptStatus,
  EntitlementStatus,
  LicenceStatus,
  PrismaClient,
  ReviewStatus,
  UserStatus,
} from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createPrismaExamRepository } from './exam-repository.ts';
import { createExamService } from './exam-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const UNLAUNCHED_DISCIPLINE_ID = '44444444-4444-4444-8444-444444444444';
const BLUEPRINT_ID = '55555555-5555-4555-8555-555555555555';
const MODULE_ID = '66666666-6666-4666-8666-666666666666';
const FREE_MOCK_1_ID = '77777777-7777-4777-8777-777777777771';
const FREE_MOCK_2_ID = '77777777-7777-4777-8777-777777777772';
const FREE_MOCK_3_ID = '77777777-7777-4777-8777-777777777773';
const PAID_ONLY_MOCK_ID = '77777777-7777-4777-8777-777777777774';
const DRAFT_MOCK_ID = '77777777-7777-4777-8777-777777777775';

interface StoredAttempt {
  id: string;
  userId: string;
  disciplineId: string;
  mockExamId: string | null;
  mode: AttemptMode;
  status: AttemptStatus;
  startedAt: Date;
  expiresAt: Date | null;
}

interface StoredEntitlement {
  id: string;
  userId: string;
  status: EntitlementStatus;
  validFrom: Date;
  validUntil: Date;
}

function createExamTestSetup(options?: {
  readonly attemptsPerHour?: number;
  readonly now?: () => Date;
}) {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });

  const user = {
    id: USER_ID,
    status: 'ACTIVE' as UserStatus,
    disciplineId: DISCIPLINE_ID as string | null,
    freeMocksUsed: 0,
  };

  const disciplines = new Map<string, { id: string; isLaunched: boolean }>([
    [DISCIPLINE_ID, { id: DISCIPLINE_ID, isLaunched: true }],
    [UNLAUNCHED_DISCIPLINE_ID, { id: UNLAUNCHED_DISCIPLINE_ID, isLaunched: false }],
  ]);

  const modules = new Map<string, { id: string; disciplineId: string }>([
    [MODULE_ID, { id: MODULE_ID, disciplineId: DISCIPLINE_ID }],
  ]);

  const mockExams = [
    {
      id: FREE_MOCK_1_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Mock Exam 1 (Free)',
      isFreeEligible: true,
      durationMinutes: 120,
      questionCount: 100,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    },
    {
      id: FREE_MOCK_2_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Mock Exam 2 (Free)',
      isFreeEligible: true,
      durationMinutes: 120,
      questionCount: 100,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      createdAt: new Date('2026-12-02T00:00:00Z'),
    },
    {
      id: FREE_MOCK_3_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Mock Exam 3',
      isFreeEligible: true,
      durationMinutes: 120,
      questionCount: 100,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      createdAt: new Date('2026-12-03T00:00:00Z'),
    },
    {
      id: PAID_ONLY_MOCK_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Season Pass Comprehensive Mock',
      isFreeEligible: false,
      durationMinutes: 120,
      questionCount: 100,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      createdAt: new Date('2026-12-04T00:00:00Z'),
    },
    {
      id: DRAFT_MOCK_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Unpublished Draft Mock',
      isFreeEligible: true,
      durationMinutes: 120,
      questionCount: 100,
      reviewStatus: 'DRAFT' as ReviewStatus,
      createdAt: new Date('2026-12-05T00:00:00Z'),
    },
  ];

  const questions = [
    {
      id: randomUUID(),
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    },
    {
      id: randomUUID(),
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 2,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'LICENSED_PARTNER' as LicenceStatus,
      createdAt: new Date('2026-12-02T00:00:00Z'),
    },
    {
      id: randomUUID(),
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      reviewStatus: 'DRAFT' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-03T00:00:00Z'),
    },
  ];

  const entitlements: StoredEntitlement[] = [];
  const attempts: StoredAttempt[] = [];
  const attemptResponses: Array<{
    attemptId: string;
    questionId: string;
    questionVersion: number;
  }> = [];

  const txClient = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return args.where.id === user.id ? { ...user } : null;
      },
      async updateMany(args: {
        where: { id: string; status: UserStatus; freeMocksUsed: { lt: number } };
      }) {
        if (
          args.where.id === user.id &&
          user.status === args.where.status &&
          user.freeMocksUsed < args.where.freeMocksUsed.lt
        ) {
          user.freeMocksUsed += 1;
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
    discipline: {
      async findUnique(args: { where: { id: string } }) {
        return disciplines.get(args.where.id) ?? null;
      },
    },
    blueprintModule: {
      async findUnique(args: { where: { id: string } }) {
        const mod = modules.get(args.where.id);
        if (mod === undefined) return null;
        const disc = disciplines.get(mod.disciplineId);
        return disc === undefined ? null : { id: mod.id, blueprint: { discipline: disc } };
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
      async count(args: {
        where: {
          userId: string;
          status: EntitlementStatus;
          validFrom: { lte: Date };
          validUntil: { gt: Date };
        };
      }) {
        return entitlements.filter(
          (e) =>
            e.userId === args.where.userId &&
            e.status === args.where.status &&
            e.validFrom.getTime() <= args.where.validFrom.lte.getTime() &&
            e.validUntil.getTime() > args.where.validUntil.gt.getTime(),
        ).length;
      },
    },
    mockExam: {
      async findMany(args: { where: { disciplineId: string; reviewStatus: ReviewStatus } }) {
        return mockExams.filter(
          (m) =>
            m.disciplineId === args.where.disciplineId &&
            m.reviewStatus === args.where.reviewStatus,
        );
      },
      async findUnique(args: { where: { id: string } }) {
        const found = mockExams.find((m) => m.id === args.where.id);
        if (found === undefined) return null;
        const disc = disciplines.get(found.disciplineId);
        return disc === undefined ? null : { ...found, discipline: disc };
      },
    },
    question: {
      async findMany(args: {
        where: {
          disciplineId: string;
          blueprintModuleId?: string;
          reviewStatus: ReviewStatus;
          licenceStatus: { in: LicenceStatus[] };
        };
        take?: number;
      }) {
        const allowed = new Set(args.where.licenceStatus.in);
        const filtered = questions.filter(
          (q) =>
            q.disciplineId === args.where.disciplineId &&
            (args.where.blueprintModuleId === undefined ||
              q.blueprintModuleId === args.where.blueprintModuleId) &&
            q.reviewStatus === args.where.reviewStatus &&
            allowed.has(q.licenceStatus),
        );
        return args.take !== undefined ? filtered.slice(0, args.take) : filtered;
      },
    },
    attempt: {
      async findFirst(args: {
        where: {
          userId: string;
          mockExamId: string;
          mode: AttemptMode;
          status: AttemptStatus;
          expiresAt?: { gt: Date };
        };
      }) {
        return (
          attempts.find(
            (a) =>
              a.userId === args.where.userId &&
              a.mockExamId === args.where.mockExamId &&
              a.mode === args.where.mode &&
              a.status === args.where.status &&
              (args.where.expiresAt === undefined ||
                (a.expiresAt !== null &&
                  a.expiresAt.getTime() > args.where.expiresAt.gt.getTime())),
          ) ?? null
        );
      },
      async create(args: {
        data: {
          userId: string;
          disciplineId: string;
          mockExamId: string | null;
          mode: AttemptMode;
          status: AttemptStatus;
          startedAt: Date;
          expiresAt: Date | null;
        };
      }) {
        const created: StoredAttempt = {
          id: randomUUID(),
          ...args.data,
        };
        attempts.push(created);
        return created;
      },
    },
    attemptResponse: {
      async createMany(args: {
        data: Array<{ attemptId: string; questionId: string; questionVersion: number }>;
      }) {
        attemptResponses.push(...args.data);
        return { count: args.data.length };
      },
    },
  };

  const prisma = {
    async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const examRepository = createPrismaExamRepository(prisma);
  const examService = createExamService({
    repository: examRepository,
    now: options?.now,
    ...(options?.attemptsPerHour !== undefined
      ? {
          attemptsRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.attemptsPerHour,
            windowSec: 3600,
          }),
        }
      : {}),
  });

  const accessToken = tokenService.signAccessToken({
    userId: USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });

  return {
    accessToken,
    entitlements,
    attempts,
    attemptResponses,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      tokenService,
      examService,
    }),
  };
}

test('GET /v1/exams/mocks enforces auth, returns published mocks and freeMocksRemaining', async () => {
  const { appPromise, accessToken } = createExamTestSetup();
  const app = await appPromise;

  try {
    const unauth = await app.inject({ method: 'GET', url: '/v1/exams/mocks' });
    assert.equal(unauth.statusCode, 401);

    const res = await app.inject({
      method: 'GET',
      url: `/v1/exams/mocks?disciplineId=${DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{
      mocks: Array<{ id: string }>;
      freeMocksRemaining: number;
      hasActivePass: boolean;
    }>();
    assert.equal(body.mocks.length, 4); // Excludes DRAFT_MOCK_ID
    assert.equal(
      body.mocks.some((m) => m.id === DRAFT_MOCK_ID),
      false,
    );
    assert.equal(body.freeMocksRemaining, 2);
    assert.equal(body.hasActivePass, false);

    const missingDisc = await app.inject({
      method: 'GET',
      url: `/v1/exams/mocks?disciplineId=${UNLAUNCHED_DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(missingDisc.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('POST /v1/exams/attempts enforces BR-004 2-free-mock lifetime quota and blocks unpaid Practice Mode with 403 ENTITLEMENT_REQUIRED', async () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const { appPromise, accessToken, attempts } = createExamTestSetup({ now: () => now });
  const app = await appPromise;

  try {
    // Unpaid Practice Mode (mock or topic practice) -> 403 ENTITLEMENT_REQUIRED
    const unpaidTutorMock = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TUTOR', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(unpaidTutorMock.statusCode, 403);
    assert.equal(
      unpaidTutorMock.json<{ error: { code: string } }>().error.code,
      'ENTITLEMENT_REQUIRED',
    );

    const unpaidTopicPractice = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TUTOR', blueprintModuleId: MODULE_ID, questionLimit: 10 },
    });
    assert.equal(unpaidTopicPractice.statusCode, 403);
    assert.equal(
      unpaidTopicPractice.json<{ error: { code: string } }>().error.code,
      'ENTITLEMENT_REQUIRED',
    );

    // Unpaid user cannot take a paid-only mock even with 2 free mocks left
    const paidOnlyRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: PAID_ONLY_MOCK_ID },
    });
    assert.equal(paidOnlyRes.statusCode, 403);
    assert.equal(
      paidOnlyRes.json<{ error: { code: string } }>().error.code,
      'ENTITLEMENT_REQUIRED',
    );

    // Free timed mock #1 -> 201
    const mock1Res = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(mock1Res.statusCode, 201);
    const attempt1 = mock1Res.json<{ attemptId: string; mode: string; expiresAt: string }>();
    assert.equal(attempt1.mode, 'TIMED');
    assert.ok(Date.parse(attempt1.expiresAt) > now.getTime());

    // Re-calling while in progress resumes attempt1 without consuming 2nd free mock
    const resume1Res = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(resume1Res.statusCode, 201);
    assert.equal(resume1Res.json<{ attemptId: string }>().attemptId, attempt1.attemptId);

    // Mark attempt1 submitted, then start free timed mock #2 -> 201
    if (attempts[0] !== undefined) attempts[0].status = 'SUBMITTED';
    const mock2Res = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_2_ID },
    });
    assert.equal(mock2Res.statusCode, 201);

    // Mark attempt2 submitted, then 3rd free timed mock -> 403 ENTITLEMENT_REQUIRED
    if (attempts[1] !== undefined) attempts[1].status = 'SUBMITTED';
    const mock3Res = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_3_ID },
    });
    assert.equal(mock3Res.statusCode, 403);
    assert.equal(mock3Res.json<{ error: { code: string } }>().error.code, 'ENTITLEMENT_REQUIRED');

    const mocksAfterQuota = await app.inject({
      method: 'GET',
      url: `/v1/exams/mocks?disciplineId=${DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(mocksAfterQuota.json<{ freeMocksRemaining: number }>().freeMocksRemaining, 0);
  } finally {
    await app.close();
  }
});

test('Active Season Pass unlocks 3rd+ timed mock and Topic Practice while expired pass blocks access', async () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const { appPromise, accessToken, entitlements, attemptResponses } = createExamTestSetup({
    now: () => now,
  });
  const app = await appPromise;

  try {
    // Expired ACTIVE row -> auto-expired and rejected with 403 ENTITLEMENT_REQUIRED
    entitlements.push({
      id: randomUUID(),
      userId: USER_ID,
      status: 'ACTIVE',
      validFrom: new Date('2026-11-01T00:00:00Z'),
      validUntil: new Date('2026-12-10T23:59:59Z'),
    });

    const expiredAttempt = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TUTOR', blueprintModuleId: MODULE_ID },
    });
    assert.equal(expiredAttempt.statusCode, 403);
    assert.equal(entitlements[0]?.status, 'EXPIRED');

    // Add valid ACTIVE entitlement -> unlocks paid mock & Topic Practice
    entitlements.push({
      id: randomUUID(),
      userId: USER_ID,
      status: 'ACTIVE',
      validFrom: new Date('2026-12-01T00:00:00Z'),
      validUntil: new Date('2027-07-01T00:00:00Z'),
    });

    const paidMockRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: PAID_ONLY_MOCK_ID },
    });
    assert.equal(paidMockRes.statusCode, 201);

    const topicPracticeRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TUTOR', blueprintModuleId: MODULE_ID, questionLimit: 5 },
    });
    assert.equal(topicPracticeRes.statusCode, 201);
    const topicBody = topicPracticeRes.json<{
      attemptId: string;
      expiresAt: string | null;
      mode: string;
    }>();
    assert.equal(topicBody.mode, 'TUTOR');
    assert.equal(topicBody.expiresAt, null);
    // Only the 2 PUBLISHED + verified questions in MODULE_ID are locked into AttemptResponse
    assert.equal(attemptResponses.filter((r) => r.attemptId === topicBody.attemptId).length, 2);
  } finally {
    await app.close();
  }
});

test('POST /v1/exams/attempts validates payloads (400) and enforces 15/hr rate limit (429)', async () => {
  const { appPromise, accessToken } = createExamTestSetup({ attemptsPerHour: 1 });
  const app = await appPromise;

  try {
    const missingMockId = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED' },
    });
    assert.equal(missingMockId.statusCode, 400);

    const limited = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.json<{ error: { code: string } }>().error.code, 'RATE_LIMITED');
  } finally {
    await app.close();
  }
});
