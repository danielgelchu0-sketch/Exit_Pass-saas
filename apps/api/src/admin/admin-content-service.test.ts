import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LicenceStatus, PrismaClient, ReviewStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createPrismaAdminContentRepository } from './admin-content-repository.ts';
import { createAdminContentService } from './admin-content-service.ts';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const DISCIPLINE_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const BLUEPRINT_ID = '44444444-4444-4444-8444-444444444444';
const MODULE_ID = '55555555-5555-4555-8555-555555555555';
const Q_PUBLISHED_1 = '66666666-6666-4666-8666-666666666661';
const Q_PUBLISHED_2 = '66666666-6666-4666-8666-666666666662';
const Q_DRAFT = '66666666-6666-4666-8666-666666666663';
const Q_OTHER_DISC = '66666666-6666-4666-8666-666666666664';

interface StoredMockExam {
  id: string;
  disciplineId: string;
  blueprintId: string;
  title: string;
  isFreeEligible: boolean;
  durationMinutes: number;
  questionCount: number;
  reviewStatus: ReviewStatus;
  createdAt: Date;
}

interface StoredMockExamItem {
  id: string;
  mockExamId: string;
  questionId: string;
  sortOrder: number;
}

interface StoredQuestionMeta {
  id: string;
  disciplineId: string;
  blueprintModuleId: string;
  stemMarkdown: string;
  licenceStatus: LicenceStatus;
  reviewStatus: ReviewStatus;
  versionNumber: number;
}

function createInMemoryContentDb() {
  const disciplines = new Map<string, { id: string; code: string; name: string }>([
    [DISCIPLINE_ID, { id: DISCIPLINE_ID, code: 'CS', name: 'Computer Science' }],
    [OTHER_DISCIPLINE_ID, { id: OTHER_DISCIPLINE_ID, code: 'LAW', name: 'Law' }],
  ]);
  const blueprints = new Map<string, { id: string; disciplineId: string; versionNumber: number }>([
    [BLUEPRINT_ID, { id: BLUEPRINT_ID, disciplineId: DISCIPLINE_ID, versionNumber: 1 }],
  ]);
  const questions = new Map<string, StoredQuestionMeta>([
    [
      Q_PUBLISHED_1,
      {
        id: Q_PUBLISHED_1,
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Published Q1',
        licenceStatus: 'ORIGINAL_OWNED',
        reviewStatus: 'PUBLISHED',
        versionNumber: 1,
      },
    ],
    [
      Q_PUBLISHED_2,
      {
        id: Q_PUBLISHED_2,
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Published Q2',
        licenceStatus: 'LICENSED_PARTNER',
        reviewStatus: 'PUBLISHED',
        versionNumber: 1,
      },
    ],
    [
      Q_DRAFT,
      {
        id: Q_DRAFT,
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Draft Q3',
        licenceStatus: 'ORIGINAL_OWNED',
        reviewStatus: 'DRAFT',
        versionNumber: 1,
      },
    ],
    [
      Q_OTHER_DISC,
      {
        id: Q_OTHER_DISC,
        disciplineId: OTHER_DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Law Q',
        licenceStatus: 'ORIGINAL_OWNED',
        reviewStatus: 'PUBLISHED',
        versionNumber: 1,
      },
    ],
  ]);

  const mocks = new Map<string, StoredMockExam>();
  const mockItems: StoredMockExamItem[] = [];
  const auditLogs: Array<{ action: string; targetType: string; targetId: string }> = [];

  function hydrateMock(row: StoredMockExam) {
    const disc = disciplines.get(row.disciplineId) ?? { code: 'UNK', name: 'Unknown' };
    const bp = blueprints.get(row.blueprintId) ?? { versionNumber: 1 };
    const items = mockItems
      .filter((item) => item.mockExamId === row.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => {
        const q = questions.get(item.questionId);
        if (q === undefined) throw new Error('Missing question');
        return {
          ...item,
          question: {
            stemMarkdown: q.stemMarkdown,
            blueprintModuleId: q.blueprintModuleId,
            licenceStatus: q.licenceStatus,
            reviewStatus: q.reviewStatus,
            versionNumber: q.versionNumber,
          },
        };
      });
    return {
      ...row,
      discipline: { code: disc.code, name: disc.name },
      blueprint: { versionNumber: bp.versionNumber },
      items,
    };
  }

  const txClient = {
    discipline: {
      async findUnique(args: { where: { id: string } }) {
        return disciplines.get(args.where.id) ?? null;
      },
    },
    blueprint: {
      async findUnique(args: { where: { id: string } }) {
        return blueprints.get(args.where.id) ?? null;
      },
    },
    question: {
      async findMany(args: { where: { id: { in: string[] } } }) {
        const ids = new Set(args.where.id.in);
        return Array.from(questions.values()).filter((q) => ids.has(q.id));
      },
    },
    mockExam: {
      async findUnique(args: { where: { id: string } }) {
        const row = mocks.get(args.where.id);
        return row === undefined ? null : hydrateMock(row);
      },
      async create(args: {
        data: {
          disciplineId: string;
          blueprintId: string;
          title: string;
          isFreeEligible: boolean;
          durationMinutes: number;
          questionCount: number;
          reviewStatus: ReviewStatus;
          items: { create: Array<{ questionId: string; sortOrder: number }> };
        };
      }) {
        const id = randomUUID();
        const stored: StoredMockExam = {
          id,
          disciplineId: args.data.disciplineId,
          blueprintId: args.data.blueprintId,
          title: args.data.title,
          isFreeEligible: args.data.isFreeEligible,
          durationMinutes: args.data.durationMinutes,
          questionCount: args.data.questionCount,
          reviewStatus: args.data.reviewStatus,
          createdAt: new Date('2026-12-13T10:00:00Z'),
        };
        mocks.set(id, stored);
        for (const item of args.data.items.create) {
          mockItems.push({
            id: randomUUID(),
            mockExamId: id,
            questionId: item.questionId,
            sortOrder: item.sortOrder,
          });
        }
        return hydrateMock(stored);
      },
      async update(args: { where: { id: string }; data: Partial<StoredMockExam> }) {
        const existing = mocks.get(args.where.id);
        if (existing === undefined) throw new Error('Missing mock');
        const next: StoredMockExam = { ...existing, ...args.data };
        mocks.set(existing.id, next);
        return hydrateMock(next);
      },
    },
    mockExamItem: {
      async deleteMany(args: { where: { mockExamId: string } }) {
        for (let i = mockItems.length - 1; i >= 0; i -= 1) {
          if (mockItems[i]?.mockExamId === args.where.mockExamId) {
            mockItems.splice(i, 1);
          }
        }
        return { count: 1 };
      },
      async createMany(args: {
        data: Array<{ mockExamId: string; questionId: string; sortOrder: number }>;
      }) {
        for (const item of args.data) {
          mockItems.push({
            id: randomUUID(),
            mockExamId: item.mockExamId,
            questionId: item.questionId,
            sortOrder: item.sortOrder,
          });
        }
        return { count: args.data.length };
      },
    },
    auditLog: {
      async create(args: { data: { action: string; targetType: string; targetId: string } }) {
        auditLogs.push(args.data);
        return args.data;
      },
    },
  };

  const prisma = {
    async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
    mockExam: {
      async findMany(args: { where?: { disciplineId?: string } }) {
        return Array.from(mocks.values())
          .filter(
            (m) =>
              args.where?.disciplineId === undefined || m.disciplineId === args.where.disciplineId,
          )
          .map(hydrateMock);
      },
    },
  } as unknown as Pick<PrismaClient, '$transaction' | 'mockExam'>;

  return { prisma, auditLogs, questions };
}

test('createAdminContentService enforces admin role and rejects draft/cross-discipline questions on publish', async () => {
  const db = createInMemoryContentDb();
  const repo = createPrismaAdminContentRepository(db.prisma);
  const service = createAdminContentService({ repository: repo });

  await assert.rejects(
    async () =>
      service.listMocks({
        actorUserId: ADMIN_ID,
        actorRole: 'LEARNER',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  // Reject cross-discipline question
  await assert.rejects(
    async () =>
      service.createMock(
        { actorUserId: ADMIN_ID, actorRole: 'OPS_ADMIN' },
        {
          disciplineId: DISCIPLINE_ID,
          blueprintId: BLUEPRINT_ID,
          title: 'Invalid Cross-Discipline Mock',
          durationMinutes: 60,
          questionIds: [Q_PUBLISHED_1, Q_OTHER_DISC],
        },
      ),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  // Create DRAFT mock containing a DRAFT question
  const draftMock = await service.createMock(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    {
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'Mock Exam 1',
      isFreeEligible: true,
      durationMinutes: 120,
      questionIds: [Q_PUBLISHED_1, Q_DRAFT],
      publishNow: false,
    },
  );
  assert.equal(draftMock.reviewStatus, 'DRAFT');
  assert.equal(draftMock.questionCount, 2);

  // Publishing while Q_DRAFT is still DRAFT must fail
  await assert.rejects(
    async () =>
      service.publishMock({ actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' }, draftMock.id),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  // Replace items with only PUBLISHED + verified questions and publish
  const updated = await service.updateMock(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    draftMock.id,
    {
      title: 'Mock Exam 1 (Final)',
      questionIds: [Q_PUBLISHED_2, Q_PUBLISHED_1],
    },
  );
  assert.equal(updated.items[0]?.questionId, Q_PUBLISHED_2);
  assert.equal(updated.items[0]?.sortOrder, 1);

  const published = await service.publishMock(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    draftMock.id,
  );
  assert.equal(published.reviewStatus, 'PUBLISHED');

  // Idempotent re-publish does not append duplicate audit log
  const logCountBefore = db.auditLogs.length;
  const republished = await service.publishMock(
    { actorUserId: ADMIN_ID, actorRole: 'SUPER_ADMIN' },
    draftMock.id,
  );
  assert.equal(republished.reviewStatus, 'PUBLISHED');
  assert.equal(db.auditLogs.length, logCountBefore);
});
