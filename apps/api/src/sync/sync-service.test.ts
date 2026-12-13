import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttemptMode,
  AttemptStatus,
  AttemptVerificationStatus,
  EntitlementStatus,
  LicenceStatus,
  PrismaClient,
  ReviewStatus,
  UserStatus,
} from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createPrismaExamRepository } from '../exams/exam-repository.ts';
import { createExamService } from '../exams/exam-service.ts';
import { createPrismaSyncRepository } from './sync-repository.ts';
import { createSyncService, DEFAULT_SYNC_RATE_LIMIT_PER_HR } from './sync-service.ts';

export const SYNC_PAID_USER_ID = '11111111-1111-4111-8111-111111111111';
export const SYNC_FREE_USER_ID = '22222222-2222-4222-8222-222222222222';
export const SYNC_DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
export const SYNC_MODULE_ID = '55555555-5555-4555-8555-555555555555';
export const SYNC_MOCK_EXAM_ID = '66666666-6666-4666-8666-666666666666';
export const SYNC_PAID_DEVICE_ID = '77777777-7777-4777-8777-777777777771';
export const SYNC_REVOKED_DEVICE_ID = '77777777-7777-4777-8777-777777777772';
export const SYNC_FREE_DEVICE_ID = '77777777-7777-4777-8777-777777777773';
export const SYNC_ENTITLEMENT_ID = '88888888-8888-4888-8888-888888888888';
export const SYNC_Q1_ID = '99999999-9999-4999-8999-999999999991';
export const SYNC_Q1_OPT_A_ID = '99999999-9999-4999-8999-9999999999a1';
export const SYNC_Q1_OPT_B_ID = '99999999-9999-4999-8999-9999999999b1';
export const SYNC_Q2_ID = '99999999-9999-4999-8999-999999999992';
export const SYNC_Q2_OPT_A_ID = '99999999-9999-4999-8999-9999999999a2';
export const SYNC_Q2_OPT_B_ID = '99999999-9999-4999-8999-9999999999b2';

interface StoredAttemptRow {
  id: string;
  userId: string;
  disciplineId: string;
  mockExamId: string | null;
  mode: AttemptMode;
  status: AttemptStatus;
  verificationStatus: AttemptVerificationStatus;
  isFreeQuotaCounted: boolean;
  startedAt: Date;
  expiresAt: Date | null;
  submittedAt: Date | null;
  scoreCorrect: number | null;
  scoreTotal: number | null;
  scorePercent: number | null;
}

interface StoredAttemptResponseRow {
  id: string;
  attemptId: string;
  questionId: string;
  questionVersion: number;
  selectedOptionId: string | null;
  isFlagged: boolean;
  isCorrect: boolean | null;
  timeSpentSeconds: number;
}

interface StoredAttemptEventRow {
  id: string;
  attemptId: string;
  deviceId: string;
  clientEventId: string;
  eventType: string;
  payloadJson: unknown;
  clientOccurredAt: Date;
  receivedAt: Date;
}

export function createSyncTestHarness(options?: {
  readonly initialNow?: Date;
  readonly entitlementValidUntil?: Date;
  readonly entitlementStatus?: EntitlementStatus;
}) {
  let currentNow = options?.initialNow ?? new Date('2026-12-12T10:00:00.000Z');
  const nowFn = (): Date => currentNow;

  const users = new Map<string, { id: string; status: UserStatus; disciplineId: string | null }>([
    [
      SYNC_PAID_USER_ID,
      { id: SYNC_PAID_USER_ID, status: 'ACTIVE', disciplineId: SYNC_DISCIPLINE_ID },
    ],
    [
      SYNC_FREE_USER_ID,
      { id: SYNC_FREE_USER_ID, status: 'ACTIVE', disciplineId: SYNC_DISCIPLINE_ID },
    ],
  ]);

  const devices = new Map<string, { id: string; userId: string; revokedAt: Date | null }>([
    [SYNC_PAID_DEVICE_ID, { id: SYNC_PAID_DEVICE_ID, userId: SYNC_PAID_USER_ID, revokedAt: null }],
    [
      SYNC_REVOKED_DEVICE_ID,
      {
        id: SYNC_REVOKED_DEVICE_ID,
        userId: SYNC_PAID_USER_ID,
        revokedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ],
    [SYNC_FREE_DEVICE_ID, { id: SYNC_FREE_DEVICE_ID, userId: SYNC_FREE_USER_ID, revokedAt: null }],
  ]);

  const entitlements: Array<{
    id: string;
    userId: string;
    status: EntitlementStatus;
    validFrom: Date;
    validUntil: Date;
    createdAt: Date;
    examSitting: { passMarkPercent: number };
  }> = [
    {
      id: SYNC_ENTITLEMENT_ID,
      userId: SYNC_PAID_USER_ID,
      status: options?.entitlementStatus ?? 'ACTIVE',
      validFrom: new Date('2026-12-01T00:00:00.000Z'),
      validUntil: options?.entitlementValidUntil ?? new Date('2027-01-15T00:00:00.000Z'),
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      examSitting: { passMarkPercent: 50 },
    },
  ];

  const disciplines = new Map<string, { id: string; isLaunched: boolean }>([
    [SYNC_DISCIPLINE_ID, { id: SYNC_DISCIPLINE_ID, isLaunched: true }],
  ]);

  const blueprintModule = {
    id: SYNC_MODULE_ID,
    code: 'OS',
    title: 'Operating Systems',
    amharicTitle: null,
    sortOrder: 1,
  };

  const questions = [
    {
      id: SYNC_Q1_ID,
      disciplineId: SYNC_DISCIPLINE_ID,
      blueprintModuleId: SYNC_MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'What prevents starvation in priority scheduling?',
      stemRenderedHtml: '<p>What prevents starvation in priority scheduling?</p>',
      mediaObjectKey: null,
      mediaAltText: null,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      blueprintModule,
      options: [
        {
          id: SYNC_Q1_OPT_A_ID,
          questionId: SYNC_Q1_ID,
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Aging',
          bodyRenderedHtml: '<p>Aging</p>',
          isCorrect: true,
        },
        {
          id: SYNC_Q1_OPT_B_ID,
          questionId: SYNC_Q1_ID,
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'Thrashing',
          bodyRenderedHtml: '<p>Thrashing</p>',
          isCorrect: false,
        },
      ],
      explanation: {
        rationaleMarkdown: 'Aging gradually increases priority.',
        rationaleHtml: '<p>Aging gradually increases priority.</p>',
        amharicConceptNotes: null,
        reviewStatus: 'PUBLISHED' as ReviewStatus,
        amharicReviewStatus: 'DRAFT' as ReviewStatus,
      },
    },
    {
      id: SYNC_Q2_ID,
      disciplineId: SYNC_DISCIPLINE_ID,
      blueprintModuleId: SYNC_MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Which memory mechanism allows virtual address translation?',
      stemRenderedHtml: '<p>Which memory mechanism allows virtual address translation?</p>',
      mediaObjectKey: null,
      mediaAltText: null,
      reviewStatus: 'PUBLISHED' as ReviewStatus,
      licenceStatus: 'ORIGINAL_OWNED' as LicenceStatus,
      createdAt: new Date('2026-12-01T01:00:00.000Z'),
      blueprintModule,
      options: [
        {
          id: SYNC_Q2_OPT_A_ID,
          questionId: SYNC_Q2_ID,
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Spooling',
          bodyRenderedHtml: '<p>Spooling</p>',
          isCorrect: false,
        },
        {
          id: SYNC_Q2_OPT_B_ID,
          questionId: SYNC_Q2_ID,
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'Paging',
          bodyRenderedHtml: '<p>Paging</p>',
          isCorrect: true,
        },
      ],
      explanation: {
        rationaleMarkdown: 'Paging maps virtual pages to physical frames.',
        rationaleHtml: '<p>Paging maps virtual pages to physical frames.</p>',
        amharicConceptNotes: null,
        reviewStatus: 'PUBLISHED' as ReviewStatus,
        amharicReviewStatus: 'DRAFT' as ReviewStatus,
      },
    },
  ];

  const mockExams = new Map<
    string,
    { id: string; disciplineId: string; reviewStatus: ReviewStatus }
  >([
    [
      SYNC_MOCK_EXAM_ID,
      { id: SYNC_MOCK_EXAM_ID, disciplineId: SYNC_DISCIPLINE_ID, reviewStatus: 'PUBLISHED' },
    ],
  ]);

  const [q1, q2] = questions;
  if (q1 === undefined || q2 === undefined) {
    throw new Error('Test fixture questions missing');
  }
  const mockExamItems = [
    { mockExamId: SYNC_MOCK_EXAM_ID, questionId: SYNC_Q1_ID, sortOrder: 1, question: q1 },
    { mockExamId: SYNC_MOCK_EXAM_ID, questionId: SYNC_Q2_ID, sortOrder: 2, question: q2 },
  ];

  const attempts = new Map<string, StoredAttemptRow>();
  const attemptResponses: StoredAttemptResponseRow[] = [];
  const attemptEvents: StoredAttemptEventRow[] = [];
  const masterySnapshots: Array<{
    id: string;
    userId: string;
    blueprintModuleId: string;
    answeredCount: number;
    correctCount: number;
    accuracyPercent: number;
    includesOffline: boolean;
  }> = [];

  const txClient = {
    user: {
      findUnique: async (args: { where: { id: string } }) => users.get(args.where.id) ?? null,
    },
    device: {
      findUnique: async (args: { where: { id: string } }) => devices.get(args.where.id) ?? null,
    },
    entitlement: {
      updateMany: async (args: {
        where: { userId: string; status: EntitlementStatus; validUntil: { lte: Date } };
        data: { status: EntitlementStatus };
      }) => {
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
      findMany: async (args: { where: { userId: string; status: { in: EntitlementStatus[] } } }) =>
        entitlements
          .filter((e) => e.userId === args.where.userId && args.where.status.in.includes(e.status))
          .sort((a, b) => b.validUntil.getTime() - a.validUntil.getTime()),
      findFirst: async (args: { where: { userId: string; status: EntitlementStatus } }) =>
        entitlements.find(
          (e) => e.userId === args.where.userId && e.status === args.where.status,
        ) ?? null,
    },
    examSitting: {
      findFirst: async () => ({ passMarkPercent: 50 }),
    },
    discipline: {
      findUnique: async (args: { where: { id: string } }) => disciplines.get(args.where.id) ?? null,
    },
    mockExam: {
      findUnique: async (args: { where: { id: string } }) => mockExams.get(args.where.id) ?? null,
    },
    mockExamItem: {
      count: async (args: { where: { mockExamId: string } }) =>
        mockExamItems.filter((item) => item.mockExamId === args.where.mockExamId).length,
      findMany: async (args: { where: { mockExamId: string } }) =>
        mockExamItems.filter((item) => item.mockExamId === args.where.mockExamId),
    },
    question: {
      findUnique: async (args: { where: { id: string } }) =>
        questions.find((q) => q.id === args.where.id) ?? null,
      findMany: async (args: { where: { id: { in: string[] } } }) =>
        questions.filter((q) => args.where.id.in.includes(q.id)),
    },
    questionOption: {
      findUnique: async (args: { where: { id: string } }) => {
        for (const q of questions) {
          const found = q.options.find((o) => o.id === args.where.id);
          if (found !== undefined) return found;
        }
        return null;
      },
      findMany: async (args: { where: { id: { in: string[] } } }) => {
        const allOptions = questions.flatMap((q) => q.options);
        return allOptions.filter((o) => args.where.id.in.includes(o.id));
      },
    },
    attempt: {
      findUnique: async (args: { where: { id: string } }) => attempts.get(args.where.id) ?? null,
      findMany: async (args: { where: { id: { in: string[] } } }) =>
        Array.from(attempts.values()).filter((a) => args.where.id.in.includes(a.id)),
      createMany: async (args: {
        data: Array<{
          id: string;
          userId: string;
          disciplineId: string;
          mockExamId: string | null;
          mode: AttemptMode;
          status: AttemptStatus;
          verificationStatus: AttemptVerificationStatus;
          isFreeQuotaCounted: boolean;
          startedAt: Date;
          expiresAt: Date | null;
        }>;
      }) => {
        let count = 0;
        for (const row of args.data) {
          if (!attempts.has(row.id)) {
            attempts.set(row.id, {
              ...row,
              submittedAt: null,
              scoreCorrect: null,
              scoreTotal: null,
              scorePercent: null,
            });
            count += 1;
          }
        }
        return { count };
      },
      update: async (args: { where: { id: string }; data: Partial<StoredAttemptRow> }) => {
        const existing = attempts.get(args.where.id);
        if (existing === undefined) {
          throw new Error(`Attempt not found: ${args.where.id}`);
        }
        const updated: StoredAttemptRow = { ...existing, ...args.data };
        attempts.set(args.where.id, updated);
        return updated;
      },
    },
    attemptResponse: {
      count: async (args: { where: { attemptId: string } }) =>
        attemptResponses.filter((r) => r.attemptId === args.where.attemptId).length,
      findMany: async (args: {
        where: {
          attemptId?: string;
          selectedOptionId?: { not: null };
          isCorrect?: { not: null };
          attempt?: { userId: string; status: { in: AttemptStatus[] } };
          question?: { blueprintModuleId?: { in: string[] } };
        };
      }) =>
        attemptResponses
          .filter((r) => {
            if (args.where.attemptId !== undefined && r.attemptId !== args.where.attemptId) {
              return false;
            }
            if (args.where.selectedOptionId?.not === null && r.selectedOptionId === null) {
              return false;
            }
            if (args.where.isCorrect?.not === null && r.isCorrect === null) {
              return false;
            }
            if (args.where.attempt !== undefined) {
              const att = attempts.get(r.attemptId);
              if (
                att === undefined ||
                att.userId !== args.where.attempt.userId ||
                !args.where.attempt.status.in.includes(att.status)
              ) {
                return false;
              }
            }
            if (args.where.question?.blueprintModuleId !== undefined) {
              const q = questions.find((item) => item.id === r.questionId);
              if (
                q === undefined ||
                !args.where.question.blueprintModuleId.in.includes(q.blueprintModuleId)
              ) {
                return false;
              }
            }
            return true;
          })
          .map((r) => {
            const q = questions.find((item) => item.id === r.questionId);
            if (q === undefined) {
              throw new Error(`Missing question ${r.questionId}`);
            }
            const att = attempts.get(r.attemptId);
            return {
              ...r,
              question: q,
              ...(att !== undefined ? { attempt: att } : {}),
            };
          }),
      createMany: async (args: {
        data: Array<{
          attemptId: string;
          questionId: string;
          questionVersion: number;
          selectedOptionId: string | null;
          isFlagged: boolean;
          timeSpentSeconds: number;
        }>;
      }) => {
        let count = 0;
        for (const row of args.data) {
          const exists = attemptResponses.some(
            (r) => r.attemptId === row.attemptId && r.questionId === row.questionId,
          );
          if (!exists) {
            attemptResponses.push({
              id: randomUUID(),
              attemptId: row.attemptId,
              questionId: row.questionId,
              questionVersion: row.questionVersion,
              selectedOptionId: row.selectedOptionId,
              isFlagged: row.isFlagged,
              isCorrect: null,
              timeSpentSeconds: row.timeSpentSeconds,
            });
            count += 1;
          }
        }
        return { count };
      },
      upsert: async (args: {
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
          questionVersion: number;
          selectedOptionId: string | null;
          isFlagged: boolean;
          timeSpentSeconds: number;
        };
      }) => {
        const existing = attemptResponses.find(
          (r) =>
            r.attemptId === args.where.attemptId_questionId.attemptId &&
            r.questionId === args.where.attemptId_questionId.questionId,
        );
        if (existing !== undefined) {
          existing.questionVersion = args.update.questionVersion;
          existing.selectedOptionId = args.update.selectedOptionId;
          existing.isFlagged = args.update.isFlagged;
          existing.timeSpentSeconds = args.update.timeSpentSeconds;
          return existing;
        }
        const created: StoredAttemptResponseRow = {
          id: randomUUID(),
          attemptId: args.create.attemptId,
          questionId: args.create.questionId,
          questionVersion: args.create.questionVersion,
          selectedOptionId: args.create.selectedOptionId,
          isFlagged: args.create.isFlagged,
          isCorrect: null,
          timeSpentSeconds: args.create.timeSpentSeconds,
        };
        attemptResponses.push(created);
        return created;
      },
      updateMany: async (args: {
        where: { id: { in: string[] } };
        data: { isCorrect: boolean };
      }) => {
        let count = 0;
        for (const row of attemptResponses) {
          if (args.where.id.in.includes(row.id)) {
            row.isCorrect = args.data.isCorrect;
            count += 1;
          }
        }
        return { count };
      },
    },
    attemptEvent: {
      findMany: async (args: {
        where: {
          deviceId?: string;
          clientEventId?: { in: string[] };
          attemptId?: string;
          eventType?: string;
        };
      }) =>
        attemptEvents.filter((ev) => {
          if (args.where.deviceId !== undefined && ev.deviceId !== args.where.deviceId) {
            return false;
          }
          if (
            args.where.clientEventId !== undefined &&
            !args.where.clientEventId.in.includes(ev.clientEventId)
          ) {
            return false;
          }
          if (args.where.attemptId !== undefined && ev.attemptId !== args.where.attemptId) {
            return false;
          }
          if (args.where.eventType !== undefined && ev.eventType !== args.where.eventType) {
            return false;
          }
          return true;
        }),
      createMany: async (args: {
        data: Array<{
          attemptId: string;
          deviceId: string;
          clientEventId: string;
          eventType: string;
          payloadJson: unknown;
          clientOccurredAt: Date;
        }>;
      }) => {
        let count = 0;
        for (const row of args.data) {
          const exists = attemptEvents.some(
            (ev) => ev.deviceId === row.deviceId && ev.clientEventId === row.clientEventId,
          );
          if (!exists) {
            attemptEvents.push({
              id: randomUUID(),
              attemptId: row.attemptId,
              deviceId: row.deviceId,
              clientEventId: row.clientEventId,
              eventType: row.eventType,
              payloadJson: row.payloadJson,
              clientOccurredAt: row.clientOccurredAt,
              receivedAt: nowFn(),
            });
            count += 1;
          }
        }
        return { count };
      },
    },
    masterySnapshot: {
      upsert: async (args: {
        where: { userId_blueprintModuleId: { userId: string; blueprintModuleId: string } };
        create: {
          userId: string;
          blueprintModuleId: string;
          answeredCount: number;
          correctCount: number;
          accuracyPercent: number;
          includesOffline: boolean;
        };
        update: {
          answeredCount: number;
          correctCount: number;
          accuracyPercent: number;
          includesOffline: boolean;
        };
      }) => {
        const existing = masterySnapshots.find(
          (row) =>
            row.userId === args.where.userId_blueprintModuleId.userId &&
            row.blueprintModuleId === args.where.userId_blueprintModuleId.blueprintModuleId,
        );
        if (existing !== undefined) {
          existing.answeredCount = args.update.answeredCount;
          existing.correctCount = args.update.correctCount;
          existing.accuracyPercent = args.update.accuracyPercent;
          existing.includesOffline = args.update.includesOffline;
          return existing;
        }
        const created = {
          id: randomUUID(),
          ...args.create,
        };
        masterySnapshots.push(created);
        return created;
      },
    },
  };

  const prismaStub = {
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> => fn(txClient),
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const repository = createPrismaSyncRepository(prismaStub);
  const service = createSyncService({
    repository,
    now: nowFn,
  });
  const examRepository = createPrismaExamRepository(prismaStub);
  const examService = createExamService({
    repository: examRepository,
    now: nowFn,
  });

  return {
    service,
    examService,
    attempts,
    attemptResponses,
    attemptEvents,
    masterySnapshots,
    entitlements,
    setNow(next: Date): void {
      currentNow = next;
    },
  };
}

test('syncAttempts persists offline attempt idempotently across duplicate replays and tags UNVERIFIED_OFFLINE', async () => {
  const harness = createSyncTestHarness();
  const attemptId = randomUUID();
  const evStartId = randomUUID();
  const evResp1Id = randomUUID();
  const evResp2Id = randomUUID();
  const evSubmitId = randomUUID();

  const events = [
    {
      clientEventId: evStartId,
      attemptId,
      eventType: 'ATTEMPT_STARTED',
      payload: {
        disciplineId: SYNC_DISCIPLINE_ID,
        mockExamId: SYNC_MOCK_EXAM_ID,
        mode: 'TIMED',
        questionIds: [SYNC_Q1_ID, SYNC_Q2_ID],
        startedAt: '2026-12-12T09:00:00.000Z',
        expiresAt: '2026-12-12T10:00:00.000Z',
      },
      clientOccurredAt: '2026-12-12T09:00:00.000Z',
    },
    {
      clientEventId: evResp1Id,
      attemptId,
      eventType: 'RESPONSE_SAVED',
      payload: {
        questionId: SYNC_Q1_ID,
        questionVersion: 1,
        selectedOptionId: SYNC_Q1_OPT_A_ID,
        isFlagged: false,
        timeSpentSeconds: 20,
      },
      clientOccurredAt: '2026-12-12T09:05:00.000Z',
    },
    {
      clientEventId: evResp2Id,
      attemptId,
      eventType: 'RESPONSE_SAVED',
      payload: {
        questionId: SYNC_Q2_ID,
        questionVersion: 1,
        selectedOptionId: SYNC_Q2_OPT_A_ID, // Wrong option
        isFlagged: true,
        timeSpentSeconds: 30,
      },
      clientOccurredAt: '2026-12-12T09:10:00.000Z',
    },
    {
      clientEventId: evSubmitId,
      attemptId,
      eventType: 'ATTEMPT_SUBMITTED',
      payload: {
        status: 'SUBMITTED',
        submittedAt: '2026-12-12T09:15:00.000Z',
      },
      clientOccurredAt: '2026-12-12T09:15:00.000Z',
    },
  ];

  const first = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events,
  });

  assert.deepEqual(first.rejected, []);
  assert.equal(first.ackedIds.length, 4);

  // Replay the exact same batch (plus an intra-batch duplicate) -> zero duplicate rows
  const firstEvent = events[0];
  assert.ok(firstEvent !== undefined);
  const replay = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [...events, firstEvent],
  });

  assert.deepEqual(replay.rejected, []);
  assert.equal(replay.ackedIds.length, 4);
  assert.equal(harness.attempts.size, 1);
  assert.equal(harness.attemptResponses.length, 2);
  assert.equal(harness.attemptEvents.length, 4);

  const savedAttempt = harness.attempts.get(attemptId);
  assert.ok(savedAttempt !== undefined);
  assert.equal(savedAttempt.verificationStatus, 'UNVERIFIED_OFFLINE');
  assert.equal(savedAttempt.status, 'SUBMITTED');
  assert.equal(savedAttempt.scoreCorrect, 1);
  assert.equal(savedAttempt.scoreTotal, 2);
  assert.equal(savedAttempt.scorePercent, 50);

  // Verify GET /v1/exams/attempts/:attemptId/result returns UNVERIFIED_OFFLINE
  const reviewResult = await harness.examService.getAttemptResult({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    attemptId,
  });
  assert.equal(reviewResult.attempt.verificationStatus, 'UNVERIFIED_OFFLINE');
  assert.equal(reviewResult.passed, true);

  assert.equal(harness.masterySnapshots.length, 1);
  assert.deepEqual(harness.masterySnapshots[0]?.answeredCount, 2);
  assert.deepEqual(harness.masterySnapshots[0]?.correctCount, 1);
  assert.deepEqual(harness.masterySnapshots[0]?.accuracyPercent, 50);
  assert.deepEqual(harness.masterySnapshots[0]?.includesOffline, true);
});

test('out-of-order cross-batch events and stale RESPONSE_SAVED converge to deterministic final score', async () => {
  const harness = createSyncTestHarness();
  const attemptId = randomUUID();

  // Batch 1 arrives out-of-order: latest Q1 response (correct optA at 09:08) + ATTEMPT_SUBMITTED (09:15)
  const batch1 = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [
      {
        clientEventId: randomUUID(),
        attemptId,
        eventType: 'RESPONSE_SAVED',
        payload: {
          questionId: SYNC_Q1_ID,
          questionVersion: 1,
          selectedOptionId: SYNC_Q1_OPT_A_ID,
          isFlagged: false,
          timeSpentSeconds: 25,
        },
        clientOccurredAt: '2026-12-12T09:08:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId,
        eventType: 'ATTEMPT_SUBMITTED',
        payload: {
          status: 'SUBMITTED',
          submittedAt: '2026-12-12T09:15:00.000Z',
        },
        clientOccurredAt: '2026-12-12T09:15:00.000Z',
      },
    ],
  });
  assert.equal(batch1.ackedIds.length, 2);

  // Batch 2 arrives out-of-order: stale Q1 response (wrong optB at 09:02) + Q2 (correct optB at 09:11) + ATTEMPT_STARTED (09:00)
  const batch2 = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [
      {
        clientEventId: randomUUID(),
        attemptId,
        eventType: 'RESPONSE_SAVED',
        payload: {
          questionId: SYNC_Q1_ID,
          questionVersion: 1,
          selectedOptionId: SYNC_Q1_OPT_B_ID,
          isFlagged: true,
          timeSpentSeconds: 10,
        },
        clientOccurredAt: '2026-12-12T09:02:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId,
        eventType: 'RESPONSE_SAVED',
        payload: {
          questionId: SYNC_Q2_ID,
          questionVersion: 1,
          selectedOptionId: SYNC_Q2_OPT_B_ID,
          isFlagged: false,
          timeSpentSeconds: 30,
        },
        clientOccurredAt: '2026-12-12T09:11:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId,
        eventType: 'ATTEMPT_STARTED',
        payload: {
          disciplineId: SYNC_DISCIPLINE_ID,
          mockExamId: SYNC_MOCK_EXAM_ID,
          mode: 'TIMED',
          questionIds: [SYNC_Q1_ID, SYNC_Q2_ID],
          startedAt: '2026-12-12T09:00:00.000Z',
          expiresAt: '2026-12-12T10:00:00.000Z',
        },
        clientOccurredAt: '2026-12-12T09:00:00.000Z',
      },
    ],
  });
  assert.equal(batch2.ackedIds.length, 3);
  assert.equal(harness.attempts.size, 1);
  assert.equal(harness.attemptResponses.length, 2);
  assert.equal(harness.attemptEvents.length, 5);

  const attempt = harness.attempts.get(attemptId);
  assert.ok(attempt !== undefined);
  // Q1 must still have optA (09:08 > 09:02), Q2 has optB (09:11 <= 09:15) -> 2/2 = 100%
  assert.equal(attempt.mockExamId, SYNC_MOCK_EXAM_ID);
  assert.equal(attempt.scoreCorrect, 2);
  assert.equal(attempt.scoreTotal, 2);
  assert.equal(attempt.scorePercent, 100);
  assert.equal(attempt.verificationStatus, 'UNVERIFIED_OFFLINE');
});

test('24h post-expiry sync grace window accepts legitimate offline attempts and rejects expired > 24h or post-expiry starts', async () => {
  const validUntil = new Date('2026-12-12T12:00:00.000Z');
  const harness = createSyncTestHarness({
    initialNow: new Date('2026-12-12T20:00:00.000Z'), // 8 hours after validUntil (within 24h grace)
    entitlementValidUntil: validUntil,
  });

  // 1. Started before validUntil (11:30Z), synced 8h after validUntil -> ACCEPTED
  const validGraceAttemptId = randomUUID();
  const validGraceRes = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [
      {
        clientEventId: randomUUID(),
        attemptId: validGraceAttemptId,
        eventType: 'ATTEMPT_STARTED',
        payload: {
          disciplineId: SYNC_DISCIPLINE_ID,
          mockExamId: SYNC_MOCK_EXAM_ID,
          mode: 'TIMED',
          startedAt: '2026-12-12T11:30:00.000Z',
        },
        clientOccurredAt: '2026-12-12T11:30:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId: validGraceAttemptId,
        eventType: 'ATTEMPT_SUBMITTED',
        payload: {
          status: 'SUBMITTED',
          submittedAt: '2026-12-12T12:15:00.000Z',
        },
        clientOccurredAt: '2026-12-12T12:15:00.000Z',
      },
    ],
  });
  assert.equal(validGraceRes.ackedIds.length, 2);
  assert.equal(validGraceRes.rejected.length, 0);
  assert.equal(harness.attempts.get(validGraceAttemptId)?.verificationStatus, 'UNVERIFIED_OFFLINE');

  // 2. Attempt started AFTER validUntil (12:05Z), even though synced within 24h -> REJECTED
  const lateStartAttemptId = randomUUID();
  const lateStartEventId = randomUUID();
  const lateStartRes = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [
      {
        clientEventId: lateStartEventId,
        attemptId: lateStartAttemptId,
        eventType: 'ATTEMPT_STARTED',
        payload: {
          disciplineId: SYNC_DISCIPLINE_ID,
          mode: 'TIMED',
          startedAt: '2026-12-12T12:05:00.000Z',
        },
        clientOccurredAt: '2026-12-12T12:05:00.000Z',
      },
    ],
  });
  assert.equal(lateStartRes.ackedIds.length, 0);
  assert.deepEqual(lateStartRes.rejected, [
    { id: lateStartEventId, reason: 'OUTSIDE_ENTITLEMENT_WINDOW' },
  ]);

  // 3. Reconnect 25 hours after validUntil -> past 24h grace -> REJECTED with SYNC_GRACE_EXPIRED
  harness.setNow(new Date('2026-12-13T13:00:00.000Z'));
  const expiredGraceEventId = randomUUID();
  const expiredGraceRes = await harness.service.syncAttempts({
    userId: SYNC_PAID_USER_ID,
    deviceId: SYNC_PAID_DEVICE_ID,
    events: [
      {
        clientEventId: expiredGraceEventId,
        attemptId: randomUUID(),
        eventType: 'ATTEMPT_STARTED',
        payload: {
          disciplineId: SYNC_DISCIPLINE_ID,
          mode: 'TIMED',
          startedAt: '2026-12-12T11:00:00.000Z',
        },
        clientOccurredAt: '2026-12-12T11:00:00.000Z',
      },
    ],
  });
  assert.equal(expiredGraceRes.ackedIds.length, 0);
  assert.deepEqual(expiredGraceRes.rejected, [
    { id: expiredGraceEventId, reason: 'SYNC_GRACE_EXPIRED' },
  ]);
});

test('syncAttempts denies free-tier users (403 ENTITLEMENT_REQUIRED) and revoked devices (403 FORBIDDEN)', async () => {
  const harness = createSyncTestHarness();

  await assert.rejects(
    () =>
      harness.service.syncAttempts({
        userId: SYNC_FREE_USER_ID,
        deviceId: SYNC_FREE_DEVICE_ID,
        events: [
          {
            clientEventId: randomUUID(),
            attemptId: randomUUID(),
            eventType: 'ATTEMPT_STARTED',
            payload: { disciplineId: SYNC_DISCIPLINE_ID, mode: 'TIMED' },
            clientOccurredAt: '2026-12-12T09:00:00.000Z',
          },
        ],
      }),
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'ENTITLEMENT_REQUIRED');
      assert.equal(err.statusCode, 403);
      return true;
    },
  );

  await assert.rejects(
    () =>
      harness.service.syncAttempts({
        userId: SYNC_PAID_USER_ID,
        deviceId: SYNC_REVOKED_DEVICE_ID,
        events: [],
      }),
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'FORBIDDEN');
      assert.equal(err.statusCode, 403);
      return true;
    },
  );
});

test('syncAttempts enforces 30/hr per-device rate limit', async () => {
  const now = new Date('2026-12-12T10:00:00.000Z');
  const harness = createSyncTestHarness({ initialNow: now });
  const rateLimiter = createSlidingWindowRateLimiter({
    maxRequests: DEFAULT_SYNC_RATE_LIMIT_PER_HR,
    windowSec: 3600,
  });
  const prismaRateStub = {
    $transaction: async <T>(
      fn: (tx: {
        user: {
          findUnique: () => Promise<{
            id: string;
            status: UserStatus;
            disciplineId: string | null;
          }>;
        };
        device: {
          findUnique: () => Promise<{ id: string; userId: string; revokedAt: Date | null }>;
        };
      }) => Promise<T>,
    ): Promise<T> =>
      fn({
        user: {
          findUnique: async () => ({
            id: SYNC_PAID_USER_ID,
            status: 'ACTIVE',
            disciplineId: SYNC_DISCIPLINE_ID,
          }),
        },
        device: {
          findUnique: async () => ({
            id: SYNC_PAID_DEVICE_ID,
            userId: SYNC_PAID_USER_ID,
            revokedAt: null,
          }),
        },
      }),
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const service = createSyncService({
    repository: createPrismaSyncRepository(prismaRateStub),
    rateLimiter,
    now: () => now,
  });

  for (let i = 0; i < DEFAULT_SYNC_RATE_LIMIT_PER_HR; i += 1) {
    const res = await service.syncAttempts({
      userId: SYNC_PAID_USER_ID,
      deviceId: SYNC_PAID_DEVICE_ID,
      events: [],
    });
    assert.deepEqual(res, { ackedIds: [], rejected: [] });
  }

  await assert.rejects(
    () =>
      service.syncAttempts({
        userId: SYNC_PAID_USER_ID,
        deviceId: SYNC_PAID_DEVICE_ID,
        events: [],
      }),
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'RATE_LIMITED');
      assert.equal(err.statusCode, 429);
      return true;
    },
  );
  void harness;
});
