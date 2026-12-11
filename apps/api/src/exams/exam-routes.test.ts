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
import { createWatermarkTag, extractWatermarkTagFromText } from './watermark.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const UNLAUNCHED_DISCIPLINE_ID = '44444444-4444-4444-8444-444444444444';
const BLUEPRINT_ID = '55555555-5555-4555-8555-555555555555';
const MODULE_ID = '66666666-6666-4666-8666-666666666666';
const OTHER_MODULE_ID = '66666666-6666-4666-8666-666666666667';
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
  submittedAt: Date | null;
  scoreCorrect: number | null;
  scoreTotal: number | null;
  scorePercent: number | null;
}

interface StoredAttemptResponse {
  id: string;
  attemptId: string;
  questionId: string;
  questionVersion: number;
  selectedOptionId: string | null;
  isFlagged: boolean;
  timeSpentSeconds: number;
  isCorrect: boolean | null;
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
  readonly itemsPerMin?: number;
  readonly responsesPerMin?: number;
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
    [OTHER_MODULE_ID, { id: OTHER_MODULE_ID, disciplineId: DISCIPLINE_ID }],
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

  const q1Id = randomUUID();
  const q2Id = randomUUID();
  const q3DraftId = randomUUID();
  const q4OtherBankId = randomUUID();

  const questions = [
    {
      id: q1Id,
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Question 1: Compute $x^2$ when $x = 3$.',
      stemRenderedHtml: '<p>Question 1: Compute <span class="ep-math-inline">x^2</span>.</p>',
      mediaObjectKey: null as string | null,
      mediaAltText: null as string | null,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      options: [
        {
          id: randomUUID(),
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: '6',
          bodyRenderedHtml: '6',
          isCorrect: false,
        },
        {
          id: randomUUID(),
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: '9',
          bodyRenderedHtml: '9',
          isCorrect: true,
        },
      ],
      explanation: {
        rationaleMarkdown: '3 squared equals 9.',
        rationaleHtml: '<p>3 squared equals 9.</p>',
        amharicConceptNotes: '3 በራሱ ሲባዛ 9 ይሆናል።',
        reviewStatus: 'PUBLISHED' as ReviewStatus,
        amharicReviewStatus: 'PUBLISHED' as ReviewStatus,
      },
    },
    {
      id: q2Id,
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 2,
      stemMarkdown: 'Question 2: Which gate outputs 1 only when all inputs are 1?',
      stemRenderedHtml: '<p>Question 2: Which gate outputs 1 only when all inputs are 1?</p>',
      mediaObjectKey: null as string | null,
      mediaAltText: null as string | null,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'LICENSED_PARTNER' as LicenceStatus,
      createdAt: new Date('2026-12-02T00:00:00Z'),
      options: [
        {
          id: randomUUID(),
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'AND',
          bodyRenderedHtml: 'AND',
          isCorrect: true,
        },
        {
          id: randomUUID(),
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'OR',
          bodyRenderedHtml: 'OR',
          isCorrect: false,
        },
      ],
      explanation: {
        rationaleMarkdown: 'AND requires every input to be 1.',
        rationaleHtml: '<p>AND requires every input to be 1.</p>',
        amharicConceptNotes: null,
        reviewStatus: 'PUBLISHED' as ReviewStatus,
        amharicReviewStatus: 'DRAFT' as ReviewStatus,
      },
    },
    {
      id: q3DraftId,
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Draft Question 3 should never be delivered',
      stemRenderedHtml: '<p>Draft Question 3</p>',
      mediaObjectKey: null as string | null,
      mediaAltText: null as string | null,
      reviewStatus: 'DRAFT' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-03T00:00:00Z'),
      options: [
        {
          id: randomUUID(),
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Draft A',
          bodyRenderedHtml: 'Draft A',
          isCorrect: true,
        },
      ],
      explanation: {
        rationaleMarkdown: 'Draft rationale',
        rationaleHtml: '<p>Draft rationale</p>',
        amharicConceptNotes: null,
        reviewStatus: 'DRAFT' as ReviewStatus,
        amharicReviewStatus: 'DRAFT' as ReviewStatus,
      },
    },
    {
      id: q4OtherBankId,
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: OTHER_MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Question 4 belongs to another mock only',
      stemRenderedHtml: '<p>Question 4</p>',
      mediaObjectKey: null as string | null,
      mediaAltText: null as string | null,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-04T00:00:00Z'),
      options: [
        {
          id: randomUUID(),
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Other',
          bodyRenderedHtml: 'Other',
          isCorrect: true,
        },
      ],
      explanation: {
        rationaleMarkdown: 'Other rationale',
        rationaleHtml: '<p>Other rationale</p>',
        amharicConceptNotes: null,
        reviewStatus: 'PUBLISHED' as ReviewStatus,
        amharicReviewStatus: 'DRAFT' as ReviewStatus,
      },
    },
  ];

  const mockExamItems = [
    { mockExamId: FREE_MOCK_1_ID, questionId: q1Id, sortOrder: 1 },
    { mockExamId: FREE_MOCK_1_ID, questionId: q2Id, sortOrder: 2 },
    { mockExamId: FREE_MOCK_1_ID, questionId: q3DraftId, sortOrder: 3 },
    { mockExamId: FREE_MOCK_2_ID, questionId: q4OtherBankId, sortOrder: 1 },
  ];

  const entitlements: StoredEntitlement[] = [];
  const attempts: StoredAttempt[] = [];
  const attemptResponses: StoredAttemptResponse[] = [];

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
    mockExamItem: {
      async count(args: {
        where: {
          mockExamId: string;
          question: { reviewStatus: ReviewStatus; licenceStatus: { in: LicenceStatus[] } };
        };
      }) {
        const allowed = new Set(args.where.question.licenceStatus.in);
        return mockExamItems.filter((item) => {
          if (item.mockExamId !== args.where.mockExamId) return false;
          const q = questions.find((cand) => cand.id === item.questionId);
          return (
            q !== undefined &&
            q.reviewStatus === args.where.question.reviewStatus &&
            allowed.has(q.licenceStatus)
          );
        }).length;
      },
      async findMany(args: {
        where: {
          mockExamId: string;
          questionId?: { in: string[] };
          question: { reviewStatus: ReviewStatus; licenceStatus: { in: LicenceStatus[] } };
        };
        skip?: number;
        take?: number;
        include?: { question: { include: { explanation?: boolean } } };
      }) {
        const allowed = new Set(args.where.question.licenceStatus.in);
        const filtered = mockExamItems
          .filter((item) => {
            if (item.mockExamId !== args.where.mockExamId) return false;
            if (
              args.where.questionId !== undefined &&
              !args.where.questionId.in.includes(item.questionId)
            ) {
              return false;
            }
            const q = questions.find((cand) => cand.id === item.questionId);
            return (
              q !== undefined &&
              q.reviewStatus === args.where.question.reviewStatus &&
              allowed.has(q.licenceStatus)
            );
          })
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const start = args.skip ?? 0;
        const sliced =
          args.take !== undefined
            ? filtered.slice(start, start + args.take)
            : filtered.slice(start);
        return sliced.map((item) => {
          const q = questions.find((cand) => cand.id === item.questionId);
          if (q === undefined) {
            throw new Error(`Missing question ${item.questionId}`);
          }
          return {
            ...item,
            question: {
              ...q,
              ...(args.include?.question.include.explanation === true
                ? { explanation: q.explanation }
                : {}),
            },
          };
        });
      },
    },
    questionOption: {
      async findMany(args: { where: { id: { in: string[] } } }) {
        const allowed = new Set(args.where.id.in);
        const matched: Array<{ id: string; questionId: string; isCorrect: boolean }> = [];
        for (const q of questions) {
          for (const opt of q.options) {
            if (allowed.has(opt.id)) {
              matched.push({ id: opt.id, questionId: q.id, isCorrect: opt.isCorrect });
            }
          }
        }
        return matched;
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
      async findUnique(args: { where: { id: string } }) {
        return attempts.find((a) => a.id === args.where.id) ?? null;
      },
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
          submittedAt: null,
          scoreCorrect: null,
          scoreTotal: null,
          scorePercent: null,
        };
        attempts.push(created);
        return created;
      },
      async updateMany(args: {
        where: { id: string; status: AttemptStatus };
        data: {
          status: AttemptStatus;
          submittedAt: Date;
          scoreCorrect: number;
          scoreTotal: number;
          scorePercent: number;
        };
      }) {
        let count = 0;
        for (const attempt of attempts) {
          if (attempt.id === args.where.id && attempt.status === args.where.status) {
            attempt.status = args.data.status;
            attempt.submittedAt = args.data.submittedAt;
            attempt.scoreCorrect = args.data.scoreCorrect;
            attempt.scoreTotal = args.data.scoreTotal;
            attempt.scorePercent = args.data.scorePercent;
            count += 1;
          }
        }
        return { count };
      },
    },
    attemptResponse: {
      async createMany(args: {
        data: Array<{
          attemptId: string;
          questionId: string;
          questionVersion: number;
          selectedOptionId: string | null;
          isFlagged: boolean;
          timeSpentSeconds?: number;
        }>;
      }) {
        for (const item of args.data) {
          attemptResponses.push({
            id: randomUUID(),
            attemptId: item.attemptId,
            questionId: item.questionId,
            questionVersion: item.questionVersion,
            selectedOptionId: item.selectedOptionId,
            isFlagged: item.isFlagged,
            timeSpentSeconds: item.timeSpentSeconds ?? 0,
            isCorrect: null,
          });
        }
        return { count: args.data.length };
      },
      async count(args: {
        where: {
          attemptId: string;
          question?: { reviewStatus: ReviewStatus; licenceStatus: { in: LicenceStatus[] } };
        };
      }) {
        return attemptResponses.filter((resp) => {
          if (resp.attemptId !== args.where.attemptId) return false;
          if (args.where.question === undefined) return true;
          const allowed = new Set(args.where.question.licenceStatus.in);
          const q = questions.find((cand) => cand.id === resp.questionId);
          return (
            q !== undefined &&
            q.reviewStatus === args.where.question.reviewStatus &&
            allowed.has(q.licenceStatus)
          );
        }).length;
      },
      async upsert(args: {
        where: { attemptId_questionId: { attemptId: string; questionId: string } };
        create: {
          attemptId: string;
          questionId: string;
          questionVersion: number;
          selectedOptionId: string | null;
          isFlagged: boolean;
          timeSpentSeconds: number;
        };
        update: {
          selectedOptionId: string | null;
          isFlagged: boolean;
          timeSpentSeconds: number;
        };
      }) {
        const existing = attemptResponses.find(
          (r) =>
            r.attemptId === args.where.attemptId_questionId.attemptId &&
            r.questionId === args.where.attemptId_questionId.questionId,
        );
        if (existing !== undefined) {
          existing.selectedOptionId = args.update.selectedOptionId;
          existing.isFlagged = args.update.isFlagged;
          existing.timeSpentSeconds = args.update.timeSpentSeconds;
          return existing;
        }
        const created: StoredAttemptResponse = {
          id: randomUUID(),
          attemptId: args.create.attemptId,
          questionId: args.create.questionId,
          questionVersion: args.create.questionVersion,
          selectedOptionId: args.create.selectedOptionId,
          isFlagged: args.create.isFlagged,
          timeSpentSeconds: args.create.timeSpentSeconds,
          isCorrect: null,
        };
        attemptResponses.push(created);
        return created;
      },
      async updateMany(args: { where: { id: { in: string[] } }; data: { isCorrect: boolean } }) {
        const idSet = new Set(args.where.id.in);
        let count = 0;
        for (const resp of attemptResponses) {
          if (idSet.has(resp.id)) {
            resp.isCorrect = args.data.isCorrect;
            count += 1;
          }
        }
        return { count };
      },
      async findMany(args: {
        where: {
          attemptId: string;
          questionId?: { in: string[] };
          question?: { reviewStatus: ReviewStatus; licenceStatus: { in: LicenceStatus[] } };
        };
        skip?: number;
        take?: number;
        include?: { question: { include: { explanation?: boolean } } };
      }) {
        const filtered = attemptResponses.filter((resp) => {
          if (resp.attemptId !== args.where.attemptId) return false;
          if (args.where.questionId !== undefined) {
            return args.where.questionId.in.includes(resp.questionId);
          }
          if (args.where.question !== undefined) {
            const allowed = new Set(args.where.question.licenceStatus.in);
            const q = questions.find((cand) => cand.id === resp.questionId);
            return (
              q !== undefined &&
              q.reviewStatus === args.where.question.reviewStatus &&
              allowed.has(q.licenceStatus)
            );
          }
          return true;
        });
        const start = args.skip ?? 0;
        const sliced =
          args.take !== undefined
            ? filtered.slice(start, start + args.take)
            : filtered.slice(start);
        if (args.include === undefined) {
          return sliced;
        }
        return sliced.map((resp) => {
          const q = questions.find((cand) => cand.id === resp.questionId);
          if (q === undefined) {
            throw new Error(`Missing question ${resp.questionId}`);
          }
          return {
            ...resp,
            question: {
              ...q,
              ...(args.include?.question.include.explanation === true
                ? { explanation: q.explanation }
                : {}),
            },
          };
        });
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
    ...(options?.itemsPerMin !== undefined
      ? {
          itemsRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.itemsPerMin,
            windowSec: 60,
          }),
        }
      : {}),
    ...(options?.responsesPerMin !== undefined
      ? {
          responsesRateLimiter: createSlidingWindowRateLimiter({
            maxRequests: options.responsesPerMin,
            windowSec: 60,
          }),
        }
      : {}),
  });

  const accessToken = tokenService.signAccessToken({
    userId: USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });
  const otherUserAccessToken = tokenService.signAccessToken({
    userId: OTHER_USER_ID,
    role: 'LEARNER',
    deviceId: DEVICE_ID,
  });

  return {
    accessToken,
    otherUserAccessToken,
    entitlements,
    attempts,
    attemptResponses,
    questions,
    q1Id,
    q2Id,
    q3DraftId,
    q4OtherBankId,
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

test('GET /v1/exams/attempts/:attemptId/items delivers watermarked session items without answer keys in TIMED mode', async () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const {
    appPromise,
    accessToken,
    otherUserAccessToken,
    attemptResponses,
    questions,
    q1Id,
    q2Id,
    q3DraftId,
    q4OtherBankId,
  } = createExamTestSetup({ now: () => now });
  const app = await appPromise;

  try {
    const startRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(startRes.statusCode, 201);
    const { attemptId } = startRes.json<{ attemptId: string }>();

    // Seed an existing saved response to verify resume hydration
    attemptResponses.push({
      id: randomUUID(),
      attemptId,
      questionId: q1Id,
      questionVersion: 1,
      selectedOptionId: questions[0]?.options[1]?.id ?? null,
      isFlagged: true,
      timeSpentSeconds: 12,
      isCorrect: null,
    });

    // Unauthenticated -> 401
    const unauthRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
    });
    assert.equal(unauthRes.statusCode, 401);

    // Non-owner -> 403 FORBIDDEN
    const otherOwnerRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${otherUserAccessToken}` },
    });
    assert.equal(otherOwnerRes.statusCode, 403);
    assert.equal(otherOwnerRes.json<{ error: { code: string } }>().error.code, 'FORBIDDEN');

    // Missing attempt -> 404 NOT_FOUND
    const missingRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${randomUUID()}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(missingRes.statusCode, 404);

    // Invalid attemptId format -> 400 VALIDATION_ERROR
    const invalidIdRes = await app.inject({
      method: 'GET',
      url: '/v1/exams/attempts/not-a-uuid/items',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(invalidIdRes.statusCode, 400);

    // Valid TIMED delivery with pagination (offset=0, limit=1)
    const page1Res = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items?offset=0&limit=1`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(page1Res.statusCode, 200);
    // Strict acceptance check: raw network JSON payload must contain zero answer keys or rationales
    assert.equal(page1Res.body.includes('isCorrect'), false);
    assert.equal(page1Res.body.includes('explanation'), false);
    assert.equal(page1Res.body.includes('rationale'), false);

    const page1 = page1Res.json<{
      attemptId: string;
      mode: string;
      totalCount: number;
      offset: number;
      limit: number;
      items: Array<{
        questionId: string;
        sortOrder: number;
        stemMarkdown: string;
        stemRenderedHtml: string | null;
        selectedOptionId: string | null;
        isFlagged: boolean;
        options: Array<{ id: string; bodyMarkdown: string; bodyRenderedHtml: string | null }>;
      }>;
    }>();

    assert.equal(page1.attemptId, attemptId);
    assert.equal(page1.mode, 'TIMED');
    assert.equal(page1.totalCount, 2); // Excludes DRAFT q3DraftId and other-mock q4OtherBankId
    assert.equal(page1.items.length, 1);
    assert.equal(page1.items[0]?.questionId, q1Id);
    assert.equal(page1.items[0]?.sortOrder, 1);
    assert.equal(page1.items[0]?.selectedOptionId, questions[0]?.options[1]?.id ?? null);
    assert.equal(page1.items[0]?.isFlagged, true);

    const expectedTag = createWatermarkTag(USER_ID, DEVICE_ID);
    assert.equal(extractWatermarkTagFromText(page1.items[0]?.stemMarkdown ?? ''), expectedTag);
    assert.ok(page1.items[0]?.stemRenderedHtml?.includes(`data-wm="${expectedTag}"`) ?? false);
    assert.equal(
      extractWatermarkTagFromText(page1.items[0]?.options[0]?.bodyMarkdown ?? ''),
      expectedTag,
    );

    // Page 2 returns q2Id only (never q3DraftId or q4OtherBankId)
    const page2Res = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items?offset=1&limit=10`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(page2Res.statusCode, 200);
    assert.equal(page2Res.body.includes('isCorrect'), false);
    assert.equal(page2Res.body.includes('explanation'), false);
    const page2 = page2Res.json<{ items: Array<{ questionId: string; sortOrder: number }> }>();
    assert.equal(page2.items.length, 1);
    assert.equal(page2.items[0]?.questionId, q2Id);
    assert.equal(
      page2.items.some((i) => i.questionId === q3DraftId || i.questionId === q4OtherBankId),
      false,
    );
  } finally {
    await app.close();
  }
});

test('GET /v1/exams/attempts/:attemptId/items delivers answers in TUTOR mode only while pass is ACTIVE and enforces rate limit & cancelled lock', async () => {
  let now = new Date('2026-12-11T10:00:00Z');
  const { appPromise, accessToken, entitlements, attempts, q1Id, q2Id } = createExamTestSetup({
    itemsPerMin: 1,
    now: () => now,
  });
  const app = await appPromise;

  try {
    entitlements.push({
      id: randomUUID(),
      userId: USER_ID,
      status: 'ACTIVE',
      validFrom: new Date('2026-12-01T00:00:00Z'),
      validUntil: new Date('2026-12-11T12:00:00Z'),
    });

    // Start Topic Practice (TUTOR mode with AttemptResponse-backed questions)
    const startTopicRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TUTOR', blueprintModuleId: MODULE_ID, questionLimit: 5 },
    });
    assert.equal(startTopicRes.statusCode, 201);
    const { attemptId } = startTopicRes.json<{ attemptId: string }>();

    // Active Season Pass in TUTOR mode -> includes isCorrect and published explanation
    const tutorItemsRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(tutorItemsRes.statusCode, 200);
    const tutorBody = tutorItemsRes.json<{
      mode: string;
      totalCount: number;
      items: Array<{
        questionId: string;
        options: Array<{ isCorrect?: boolean }>;
        explanation?: { rationaleMarkdown: string; amharicConceptNotes: string | null } | null;
      }>;
    }>();
    assert.equal(tutorBody.mode, 'TUTOR');
    assert.equal(tutorBody.totalCount, 2);
    assert.deepEqual(
      tutorBody.items.map((i) => i.questionId),
      [q1Id, q2Id],
    );
    assert.equal(tutorBody.items[0]?.options[1]?.isCorrect, true);
    assert.equal(tutorBody.items[0]?.explanation?.rationaleMarkdown, '3 squared equals 9.');
    assert.equal(tutorBody.items[0]?.explanation?.amharicConceptNotes, '3 በራሱ ሲባዛ 9 ይሆናል።');

    // Advance time past pass validUntil -> answers & explanations must be omitted
    now = new Date('2026-12-11T12:05:00Z');
    const expiredPassRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(expiredPassRes.statusCode, 200);
    assert.equal(expiredPassRes.body.includes('isCorrect'), false);
    assert.equal(expiredPassRes.body.includes('explanation'), false);

    // 2nd call within the 1-minute window hits 429 RATE_LIMITED
    const rateLimitedRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(rateLimitedRes.statusCode, 429);
    assert.equal(rateLimitedRes.json<{ error: { code: string } }>().error.code, 'RATE_LIMITED');

    // Advance window and mark attempt CANCELLED -> 409 ATTEMPT_LOCKED
    now = new Date('2026-12-11T12:07:00Z');
    const storedAttempt = attempts.find((a) => a.id === attemptId);
    if (storedAttempt !== undefined) {
      storedAttempt.status = 'CANCELLED';
    }
    const cancelledRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(cancelledRes.statusCode, 409);
    assert.equal(cancelledRes.json<{ error: { code: string } }>().error.code, 'ATTEMPT_LOCKED');
  } finally {
    await app.close();
  }
});

test('PUT /v1/exams/attempts/:attemptId/responses upserts atomically within expiresAt + 30s and rejects invalid inputs/ownership', async () => {
  let now = new Date('2026-12-11T10:00:00Z');
  const {
    appPromise,
    accessToken,
    otherUserAccessToken,
    attemptResponses,
    questions,
    q1Id,
    q2Id,
    q4OtherBankId,
  } = createExamTestSetup({ now: () => now });
  const app = await appPromise;

  try {
    const startRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    assert.equal(startRes.statusCode, 201);
    const { attemptId, expiresAt } = startRes.json<{ attemptId: string; expiresAt: string }>();
    const expiresMs = Date.parse(expiresAt);

    const q1CorrectOptionId = questions[0]?.options[1]?.id ?? '';
    const q1WrongOptionId = questions[0]?.options[0]?.id ?? '';
    const q2CorrectOptionId = questions[1]?.options[0]?.id ?? '';

    // Unauthenticated -> 401
    const unauth = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      payload: { responses: [{ questionId: q1Id, selectedOptionId: q1CorrectOptionId }] },
    });
    assert.equal(unauth.statusCode, 401);

    // Non-owner -> 403
    const forbidden = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${otherUserAccessToken}` },
      payload: { responses: [{ questionId: q1Id, selectedOptionId: q1CorrectOptionId }] },
    });
    assert.equal(forbidden.statusCode, 403);

    // Missing attempt -> 404
    const missing = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${randomUUID()}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { responses: [{ questionId: q1Id, selectedOptionId: q1CorrectOptionId }] },
    });
    assert.equal(missing.statusCode, 404);

    // Question belonging to another mock -> 400 VALIDATION_ERROR
    const wrongQuestion = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { responses: [{ questionId: q4OtherBankId, selectedOptionId: null }] },
    });
    assert.equal(wrongQuestion.statusCode, 400);

    // Option belonging to a different question -> 400 VALIDATION_ERROR
    const mismatchedOption = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { responses: [{ questionId: q1Id, selectedOptionId: q2CorrectOptionId }] },
    });
    assert.equal(mismatchedOption.statusCode, 400);

    // Initial save (also tests deduplication when same questionId appears twice in batch)
    const save1Res = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [
          {
            questionId: q1Id,
            selectedOptionId: q1WrongOptionId,
            isFlagged: false,
            timeSpentSeconds: 10,
          },
          {
            questionId: q1Id,
            selectedOptionId: q1CorrectOptionId,
            isFlagged: true,
            timeSpentSeconds: 25,
          },
        ],
      },
    });
    assert.equal(save1Res.statusCode, 200);
    assert.deepEqual(save1Res.json(), {
      savedCount: 1,
      serverTime: now.toISOString(),
    });
    assert.equal(attemptResponses.filter((r) => r.attemptId === attemptId).length, 1);

    // Exact boundary: expiresAt + 30s inclusive must still succeed (200)
    now = new Date(expiresMs + 30_000);
    const boundarySaveRes = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [
          {
            questionId: q1Id,
            selectedOptionId: q1CorrectOptionId,
            isFlagged: false,
            timeSpentSeconds: 40,
          },
          {
            questionId: q2Id,
            selectedOptionId: null,
            isFlagged: true,
            timeSpentSeconds: 15,
          },
        ],
      },
    });
    assert.equal(boundarySaveRes.statusCode, 200);
    assert.equal(boundarySaveRes.json<{ savedCount: number }>().savedCount, 2);

    // Verify GET /items reflects persisted selection and flag state
    const itemsRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/items`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(itemsRes.statusCode, 200);
    const itemsBody = itemsRes.json<{
      items: Array<{ questionId: string; selectedOptionId: string | null; isFlagged: boolean }>;
    }>();
    assert.equal(itemsBody.items[0]?.selectedOptionId, q1CorrectOptionId);
    assert.equal(itemsBody.items[0]?.isFlagged, false);
    assert.equal(itemsBody.items[1]?.selectedOptionId, null);
    assert.equal(itemsBody.items[1]?.isFlagged, true);
  } finally {
    await app.close();
  }
});

test('PUT /v1/exams/attempts/:attemptId/responses past expiresAt + 30s returns 409 ATTEMPT_LOCKED, auto-finalizes EXPIRED_SUBMITTED, and enforces rate limit', async () => {
  let now = new Date('2026-12-11T10:00:00Z');
  const { appPromise, accessToken, attempts, attemptResponses, questions, q1Id, q2Id } =
    createExamTestSetup({ responsesPerMin: 2, now: () => now });
  const app = await appPromise;

  try {
    const startRes = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { mode: 'TIMED', mockExamId: FREE_MOCK_1_ID },
    });
    const { attemptId, expiresAt } = startRes.json<{ attemptId: string; expiresAt: string }>();
    const expiresMs = Date.parse(expiresAt);

    const q1CorrectOptionId = questions[0]?.options[1]?.id ?? '';
    const q2WrongOptionId = questions[1]?.options[1]?.id ?? '';

    // Save 1 right, 1 wrong before expiry
    const preExpirySave = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [
          {
            questionId: q1Id,
            selectedOptionId: q1CorrectOptionId,
            isFlagged: false,
            timeSpentSeconds: 30,
          },
          {
            questionId: q2Id,
            selectedOptionId: q2WrongOptionId,
            isFlagged: false,
            timeSpentSeconds: 20,
          },
        ],
      },
    });
    assert.equal(preExpirySave.statusCode, 200);

    // 1ms past expiresAt + 30s -> 409 ATTEMPT_LOCKED and auto-finalizes EXPIRED_SUBMITTED
    now = new Date(expiresMs + 30_001);
    const lateSave = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [
          {
            questionId: q2Id,
            selectedOptionId: questions[1]?.options[0]?.id ?? '',
            isFlagged: false,
            timeSpentSeconds: 45,
          },
        ],
      },
    });
    assert.equal(lateSave.statusCode, 409);
    assert.equal(lateSave.json<{ error: { code: string } }>().error.code, 'ATTEMPT_LOCKED');

    const finalizedAttempt = attempts.find((a) => a.id === attemptId);
    assert.equal(finalizedAttempt?.status, 'EXPIRED_SUBMITTED');
    assert.equal(finalizedAttempt?.submittedAt?.toISOString(), now.toISOString());
    assert.equal(finalizedAttempt?.scoreCorrect, 1);
    assert.equal(finalizedAttempt?.scoreTotal, 2);
    assert.equal(finalizedAttempt?.scorePercent, 50);

    const q1Resp = attemptResponses.find((r) => r.attemptId === attemptId && r.questionId === q1Id);
    const q2Resp = attemptResponses.find((r) => r.attemptId === attemptId && r.questionId === q2Id);
    assert.equal(q1Resp?.isCorrect, true);
    assert.equal(q2Resp?.isCorrect, false);
    // Late submission must NOT overwrite the pre-expiry selection
    assert.equal(q2Resp?.selectedOptionId, q2WrongOptionId);

    // Subsequent edit on already finalized attempt -> 409 ATTEMPT_LOCKED (2nd call in 1-min window)
    const repeatLateSave = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [{ questionId: q1Id, selectedOptionId: null }],
      },
    });
    assert.equal(repeatLateSave.statusCode, 409);

    // 3rd call in the same 1-min window -> 429 RATE_LIMITED
    const rateLimited = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attemptId}/responses`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        responses: [{ questionId: q1Id, selectedOptionId: null }],
      },
    });
    assert.equal(rateLimited.statusCode, 429);
    assert.equal(rateLimited.json<{ error: { code: string } }>().error.code, 'RATE_LIMITED');
  } finally {
    await app.close();
  }
});
