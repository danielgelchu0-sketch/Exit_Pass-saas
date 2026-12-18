import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient, ReadinessBand, ReviewStatus, UserStatus } from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { createPrismaReadinessRepository } from './readiness-repository.ts';
import {
  createReadinessService,
  DEFAULT_READINESS_RATE_LIMIT_PER_MIN,
} from './readiness-service.ts';

const USER_ID = randomUUID();
const DEVICE_ID = randomUUID();
const DISCIPLINE_ID = randomUUID();
const UNLAUNCHED_DISCIPLINE_ID = randomUUID();
const NO_BLUEPRINT_DISCIPLINE_ID = randomUUID();
const BLUEPRINT_V1_ID = randomUUID();
const BLUEPRINT_V2_ID = randomUUID();
const MOD_1_ID = randomUUID();
const MOD_2_ID = randomUUID();
const MOD_3_ID = randomUUID();
const MOD_4_ID = randomUUID();

interface StoredReadinessReport {
  readonly id: string;
  readonly userId: string;
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly band: ReadinessBand;
  readonly weightedScoreBand: number;
  readonly weakModulesJson: unknown;
  readonly includesOffline: boolean;
  readonly computedAt: Date;
}

function createReadinessTestSetup(options?: {
  readonly rateLimitPerMin?: number;
  readonly userDisciplineId?: string | null;
}) {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });
  const now = new Date('2026-12-12T10:00:00.000Z');

  const user = {
    id: USER_ID,
    status: 'ACTIVE' as UserStatus,
    disciplineId:
      options?.userDisciplineId !== undefined ? options.userDisciplineId : DISCIPLINE_ID,
  };

  const disciplines = new Map<string, { id: string; isLaunched: boolean }>([
    [DISCIPLINE_ID, { id: DISCIPLINE_ID, isLaunched: true }],
    [UNLAUNCHED_DISCIPLINE_ID, { id: UNLAUNCHED_DISCIPLINE_ID, isLaunched: false }],
    [NO_BLUEPRINT_DISCIPLINE_ID, { id: NO_BLUEPRINT_DISCIPLINE_ID, isLaunched: true }],
  ]);

  const blueprints = [
    {
      id: BLUEPRINT_V1_ID,
      disciplineId: DISCIPLINE_ID,
      versionNumber: 1,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      modules: [
        {
          id: randomUUID(),
          code: 'OLD_MOD',
          title: 'Old Module',
          amharicTitle: null,
          weightPercent: 100,
          sortOrder: 1,
        },
      ],
    },
    {
      id: BLUEPRINT_V2_ID,
      disciplineId: DISCIPLINE_ID,
      versionNumber: 2,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
      modules: [
        {
          id: MOD_1_ID,
          code: 'MOD_1',
          title: 'Operating Systems',
          amharicTitle: null,
          weightPercent: 40,
          sortOrder: 1,
        },
        {
          id: MOD_2_ID,
          code: 'MOD_2',
          title: 'Databases',
          amharicTitle: null,
          weightPercent: 30,
          sortOrder: 2,
        },
        {
          id: MOD_3_ID,
          code: 'MOD_3',
          title: 'Computer Networks',
          amharicTitle: null,
          weightPercent: 20,
          sortOrder: 3,
        },
        {
          id: MOD_4_ID,
          code: 'MOD_4',
          title: 'Algorithms',
          amharicTitle: null,
          weightPercent: 10,
          sortOrder: 4,
        },
      ],
    },
  ];

  const snapshots: Array<{
    userId: string;
    blueprintModuleId: string;
    answeredCount: number;
    correctCount: number;
    includesOffline: boolean;
  }> = [];

  const attempts: Array<{
    userId: string;
    disciplineId: string;
    mockExamId: string | null;
    status: string;
  }> = [];

  const entitlements: Array<{
    userId: string;
    status: string;
    validUntil: Date;
    examSitting: { passMarkPercent: number };
  }> = [];

  const readinessReports: StoredReadinessReport[] = [];

  const txClient = {
    user: {
      findUnique: async (args: { where: { id: string } }) =>
        args.where.id === user.id ? { ...user } : null,
    },
    discipline: {
      findUnique: async (args: { where: { id: string } }) => disciplines.get(args.where.id) ?? null,
    },
    blueprint: {
      findFirst: async (args: { where: { disciplineId: string; reviewStatus: ReviewStatus } }) => {
        const matching = blueprints
          .filter(
            (bp) =>
              bp.disciplineId === args.where.disciplineId &&
              bp.reviewStatus === args.where.reviewStatus &&
              (bp.effectiveFrom === null || bp.effectiveFrom.getTime() <= now.getTime()),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber);
        return matching[0] ?? null;
      },
    },
    masterySnapshot: {
      findMany: async (args: { where: { userId: string; blueprintModuleId: { in: string[] } } }) =>
        snapshots.filter(
          (s) =>
            s.userId === args.where.userId &&
            args.where.blueprintModuleId.in.includes(s.blueprintModuleId),
        ),
    },
    attempt: {
      count: async (args: {
        where: {
          userId: string;
          disciplineId: string;
          mockExamId: { not: null };
          status: { in: string[] };
        };
      }) =>
        attempts.filter(
          (a) =>
            a.userId === args.where.userId &&
            a.disciplineId === args.where.disciplineId &&
            a.mockExamId !== null &&
            args.where.status.in.includes(a.status),
        ).length,
    },
    entitlement: {
      findFirst: async (args: { where: { userId: string; status: string } }) => {
        const matching = entitlements
          .filter((e) => e.userId === args.where.userId && e.status === args.where.status)
          .sort((a, b) => b.validUntil.getTime() - a.validUntil.getTime());
        return matching[0] ?? null;
      },
    },
    readinessReport: {
      create: async (args: {
        data: {
          userId: string;
          disciplineId: string;
          blueprintId: string;
          band: ReadinessBand;
          weightedScoreBand: number;
          weakModulesJson: unknown;
          includesOffline: boolean;
          computedAt: Date;
        };
      }) => {
        const saved: StoredReadinessReport = {
          id: randomUUID(),
          ...args.data,
        };
        readinessReports.push(saved);
        return { computedAt: saved.computedAt };
      },
    },
  };

  const prisma = {
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> => fn(txClient),
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const repository = createPrismaReadinessRepository(prisma);
  const readinessService = createReadinessService({
    repository,
    now: () => now,
    rateLimiter: createSlidingWindowRateLimiter({
      maxRequests: options?.rateLimitPerMin ?? DEFAULT_READINESS_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    }),
  });

  const accessToken = tokenService.signAccessToken({
    userId: USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });

  return {
    accessToken,
    snapshots,
    attempts,
    entitlements,
    readinessReports,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      tokenService,
      readinessService,
    }),
  };
}

test('GET /v1/readiness/me enforces auth, validation, not-found, and persists ReadinessReport with zero numeric probability', async () => {
  const setup = createReadinessTestSetup();
  const app = await setup.appPromise;

  try {
    // 1. Unauthenticated -> 401
    const unauthRes = await app.inject({ method: 'GET', url: '/v1/readiness/me' });
    assert.equal(unauthRes.statusCode, 401);

    // 2. Invalid disciplineId UUID -> 400
    const badUuidRes = await app.inject({
      method: 'GET',
      url: '/v1/readiness/me?disciplineId=not-a-uuid',
      headers: { authorization: `Bearer ${setup.accessToken}` },
    });
    assert.equal(badUuidRes.statusCode, 400);

    // 3. Unlaunched or missing blueprint -> 404
    const unlaunchedRes = await app.inject({
      method: 'GET',
      url: `/v1/readiness/me?disciplineId=${UNLAUNCHED_DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${setup.accessToken}` },
    });
    assert.equal(unlaunchedRes.statusCode, 404);

    const noBpRes = await app.inject({
      method: 'GET',
      url: `/v1/readiness/me?disciplineId=${NO_BLUEPRINT_DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${setup.accessToken}` },
    });
    assert.equal(noBpRes.statusCode, 404);

    // 4. Below minimum sample threshold (0 mocks, 15 items at 100%) -> NOT_YET
    setup.snapshots.push(
      {
        userId: USER_ID,
        blueprintModuleId: MOD_1_ID,
        answeredCount: 5,
        correctCount: 5,
        includesOffline: false,
      },
      {
        userId: USER_ID,
        blueprintModuleId: MOD_2_ID,
        answeredCount: 5,
        correctCount: 5,
        includesOffline: false,
      },
      {
        userId: USER_ID,
        blueprintModuleId: MOD_3_ID,
        answeredCount: 5,
        correctCount: 5,
        includesOffline: false,
      },
    );

    const belowThresholdRes = await app.inject({
      method: 'GET',
      url: '/v1/readiness/me',
      headers: { authorization: `Bearer ${setup.accessToken}` },
    });
    assert.equal(belowThresholdRes.statusCode, 200);
    const belowBody = belowThresholdRes.json<Record<string, unknown>>();
    assert.equal(belowBody['band'], 'NOT_YET');
    assert.equal(belowBody['minimumSampleMet'], false);
    assert.equal(belowBody['blueprintId'], BLUEPRINT_V2_ID);
    assert.equal(belowBody['includesOffline'], false);
    assert.equal(Object.hasOwn(belowBody, 'weightedScoreBand'), false);
    assert.equal(Object.hasOwn(belowBody, 'passProbability'), false);

    // 5. Completed mock + offline snapshot -> ON_TRACK with includesOffline = true
    setup.attempts.push({
      userId: USER_ID,
      disciplineId: DISCIPLINE_ID,
      mockExamId: randomUUID(),
      status: 'SUBMITTED',
    });
    setup.snapshots.push({
      userId: USER_ID,
      blueprintModuleId: MOD_4_ID,
      answeredCount: 10,
      correctCount: 3, // 30% -> weak module
      includesOffline: true,
    });

    const readyRes = await app.inject({
      method: 'GET',
      url: `/v1/readiness/me?disciplineId=${DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${setup.accessToken}` },
    });
    assert.equal(readyRes.statusCode, 200);
    const readyBody = readyRes.json<{
      band: string;
      minimumSampleMet: boolean;
      completedMocksCount: number;
      totalAnsweredCount: number;
      passMarkPercent: number;
      topWeakModules: Array<{ code: string; weightedGapPoints: number }>;
      modules: Array<{ code: string; accuracyPercent: number }>;
      methodSummary: string;
      includesOffline: boolean;
      computedAt: string;
    }>();
    assert.equal(readyBody.band, 'ON_TRACK');
    assert.equal(readyBody.minimumSampleMet, true);
    assert.equal(readyBody.completedMocksCount, 1);
    assert.equal(readyBody.totalAnsweredCount, 25);
    assert.equal(readyBody.passMarkPercent, 50);
    assert.equal(readyBody.includesOffline, true);
    assert.equal(readyBody.modules.length, 4);
    assert.equal(readyBody.topWeakModules.length, 1);
    assert.equal(readyBody.topWeakModules[0]?.code, 'MOD_4');
    assert.equal(readyBody.topWeakModules[0]?.weightedGapPoints, 2);
    assert.ok(readyBody.methodSummary.includes('practice you completed offline'));
    assert.ok(readyBody.methodSummary.includes('not a promise that you will pass'));
    assert.equal(setup.readinessReports.length, 2);
  } finally {
    await app.close();
  }
});

test('GET /v1/readiness/me returns 400 when user has no disciplineId and none is passed, and enforces 30/min rate limit', async () => {
  const noDiscSetup = createReadinessTestSetup({ userDisciplineId: null });
  const app1 = await noDiscSetup.appPromise;
  try {
    const res = await app1.inject({
      method: 'GET',
      url: '/v1/readiness/me',
      headers: { authorization: `Bearer ${noDiscSetup.accessToken}` },
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await app1.close();
  }

  const rateSetup = createReadinessTestSetup({ rateLimitPerMin: 2 });
  const app2 = await rateSetup.appPromise;
  try {
    for (let i = 0; i < 2; i += 1) {
      const ok = await app2.inject({
        method: 'GET',
        url: '/v1/readiness/me',
        headers: { authorization: `Bearer ${rateSetup.accessToken}` },
      });
      assert.equal(ok.statusCode, 200);
    }
    const limited = await app2.inject({
      method: 'GET',
      url: '/v1/readiness/me',
      headers: { authorization: `Bearer ${rateSetup.accessToken}` },
    });
    assert.equal(limited.statusCode, 429);
  } finally {
    await app2.close();
  }
});
