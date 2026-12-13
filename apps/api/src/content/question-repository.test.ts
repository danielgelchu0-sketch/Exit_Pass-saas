import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LicenceStatus, PrismaClient, ReviewStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createPrismaQuestionRepository } from './question-repository.ts';

const DISCIPLINE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_DISCIPLINE_ID = '99999999-9999-4999-8999-999999999999';
const MODULE_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';

interface StoredOption {
  id: string;
  questionId: string;
  optionIndex: number;
  label: string;
  bodyMarkdown: string;
  bodyRenderedHtml: string | null;
  isCorrect: boolean;
}

interface StoredExplanation {
  id: string;
  questionId: string;
  rationaleMarkdown: string;
  rationaleHtml: string | null;
  amharicConceptNotes: string | null;
  amharicReviewStatus: ReviewStatus;
  reviewStatus: ReviewStatus;
  updatedAt: Date;
}

interface StoredQuestion {
  id: string;
  disciplineId: string;
  blueprintModuleId: string;
  authorId: string;
  versionNumber: number;
  stemMarkdown: string;
  stemRenderedHtml: string | null;
  mediaObjectKey: string | null;
  mediaAltText: string | null;
  provenanceNote: string;
  licenceStatus: LicenceStatus;
  reviewStatus: ReviewStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredAttemptResponse {
  id: string;
  attemptId: string;
  questionId: string;
  questionVersion: number;
  selectedOptionId: string | null;
  isCorrect: boolean | null;
}

function createInMemoryQuestionDb() {
  const BLUEPRINT_ID = '44444444-4444-4444-8444-444444444444';
  const disciplines = new Map<string, { id: string }>([
    [DISCIPLINE_ID, { id: DISCIPLINE_ID }],
    [OTHER_DISCIPLINE_ID, { id: OTHER_DISCIPLINE_ID }],
  ]);
  const blueprints = new Map<string, { id: string; disciplineId: string; versionNumber: number }>([
    [BLUEPRINT_ID, { id: BLUEPRINT_ID, disciplineId: DISCIPLINE_ID, versionNumber: 1 }],
  ]);
  const modules = new Map<
    string,
    { id: string; blueprintId: string; disciplineId: string; code: string; sortOrder: number }
  >([
    [
      MODULE_ID,
      {
        id: MODULE_ID,
        blueprintId: BLUEPRINT_ID,
        disciplineId: DISCIPLINE_ID,
        code: 'ALG',
        sortOrder: 1,
      },
    ],
  ]);
  const questions = new Map<string, StoredQuestion>();
  const options: StoredOption[] = [];
  const explanations = new Map<string, StoredExplanation>();
  const attemptResponses: StoredAttemptResponse[] = [];
  const auditLogs: Array<{
    actorUserId: string;
    action: string;
    targetType: string;
    targetId: string;
  }> = [];

  function hydrate(q: StoredQuestion) {
    return {
      ...q,
      options: options
        .filter((o) => o.questionId === q.id)
        .sort((a, b) => a.optionIndex - b.optionIndex),
      explanation: explanations.get(q.id) ?? null,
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
      async findMany(args: { where: { id?: string; disciplineId?: string } }) {
        return Array.from(blueprints.values())
          .filter(
            (bp) =>
              (args.where.id === undefined || bp.id === args.where.id) &&
              (args.where.disciplineId === undefined ||
                bp.disciplineId === args.where.disciplineId),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((bp) => ({
            ...bp,
            modules: Array.from(modules.values())
              .filter((m) => m.blueprintId === bp.id)
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((m) => ({ id: m.id, code: m.code })),
          }));
      },
    },
    blueprintModule: {
      async findUnique(args: { where: { id: string } }) {
        const mod = modules.get(args.where.id);
        return mod === undefined
          ? null
          : { id: mod.id, blueprint: { disciplineId: mod.disciplineId } };
      },
    },
    question: {
      async create(args: {
        data: {
          disciplineId: string;
          blueprintModuleId: string;
          authorId: string;
          versionNumber: number;
          stemMarkdown: string;
          stemRenderedHtml?: string | null;
          mediaObjectKey: string | null;
          mediaAltText: string | null;
          provenanceNote: string;
          licenceStatus: LicenceStatus;
          reviewStatus: ReviewStatus;
          publishedAt: Date | null;
          options: {
            create: Array<{
              optionIndex: number;
              label: string;
              bodyMarkdown: string;
              bodyRenderedHtml?: string | null;
              isCorrect: boolean;
            }>;
          };
          explanation: {
            create: {
              rationaleMarkdown: string;
              rationaleHtml?: string | null;
              amharicConceptNotes: string | null;
              reviewStatus: ReviewStatus;
              amharicReviewStatus: ReviewStatus;
            };
          };
        };
      }) {
        const now = new Date();
        const id = randomUUID();
        const stored: StoredQuestion = {
          id,
          disciplineId: args.data.disciplineId,
          blueprintModuleId: args.data.blueprintModuleId,
          authorId: args.data.authorId,
          versionNumber: args.data.versionNumber,
          stemMarkdown: args.data.stemMarkdown,
          stemRenderedHtml: args.data.stemRenderedHtml ?? null,
          mediaObjectKey: args.data.mediaObjectKey,
          mediaAltText: args.data.mediaAltText,
          provenanceNote: args.data.provenanceNote,
          licenceStatus: args.data.licenceStatus,
          reviewStatus: args.data.reviewStatus,
          publishedAt: args.data.publishedAt,
          createdAt: now,
          updatedAt: now,
        };
        questions.set(id, stored);
        for (const opt of args.data.options.create) {
          options.push({
            id: randomUUID(),
            questionId: id,
            optionIndex: opt.optionIndex,
            label: opt.label,
            bodyMarkdown: opt.bodyMarkdown,
            bodyRenderedHtml: opt.bodyRenderedHtml ?? null,
            isCorrect: opt.isCorrect,
          });
        }
        explanations.set(id, {
          id: randomUUID(),
          questionId: id,
          rationaleMarkdown: args.data.explanation.create.rationaleMarkdown,
          rationaleHtml: args.data.explanation.create.rationaleHtml ?? null,
          amharicConceptNotes: args.data.explanation.create.amharicConceptNotes,
          reviewStatus: args.data.explanation.create.reviewStatus,
          amharicReviewStatus: args.data.explanation.create.amharicReviewStatus,
          updatedAt: now,
        });
        return hydrate(stored);
      },
      async findUnique(args: { where: { id: string } }) {
        const q = questions.get(args.where.id);
        return q === undefined ? null : hydrate(q);
      },
      async update(args: { where: { id: string }; data: Partial<StoredQuestion> }) {
        const q = questions.get(args.where.id);
        if (q === undefined) throw new Error('Missing question');
        const next: StoredQuestion = { ...q, ...args.data, updatedAt: new Date() };
        questions.set(q.id, next);
        return hydrate(next);
      },
    },
    questionOption: {
      async update(args: {
        where: { id: string };
        data: {
          label: string;
          bodyMarkdown: string;
          bodyRenderedHtml?: string | null;
          isCorrect: boolean;
        };
      }) {
        const idx = options.findIndex((o) => o.id === args.where.id);
        const cur = options[idx];
        if (cur === undefined) throw new Error('Missing option');
        options[idx] = { ...cur, ...args.data };
        return options[idx];
      },
      async create(args: {
        data: {
          questionId: string;
          optionIndex: number;
          label: string;
          bodyMarkdown: string;
          bodyRenderedHtml?: string | null;
          isCorrect: boolean;
        };
      }) {
        const created: StoredOption = {
          id: randomUUID(),
          bodyRenderedHtml: args.data.bodyRenderedHtml ?? null,
          ...args.data,
        };
        options.push(created);
        return created;
      },
      async deleteMany(args: { where: { id: { in: string[] } } }) {
        const toDelete = new Set(args.where.id.in);
        for (let i = options.length - 1; i >= 0; i -= 1) {
          const item = options[i];
          if (item !== undefined && toDelete.has(item.id)) {
            options.splice(i, 1);
          }
        }
        return { count: toDelete.size };
      },
    },
    explanation: {
      async update(args: { where: { id: string }; data: Partial<StoredExplanation> }) {
        for (const [qId, exp] of explanations.entries()) {
          if (exp.id === args.where.id) {
            const next = { ...exp, ...args.data, updatedAt: new Date() };
            explanations.set(qId, next);
            return next;
          }
        }
        throw new Error('Missing explanation');
      },
      async create(args: {
        data: {
          questionId: string;
          rationaleMarkdown: string;
          amharicConceptNotes: string | null;
          reviewStatus: ReviewStatus;
          amharicReviewStatus: ReviewStatus;
        };
      }) {
        const created: StoredExplanation = {
          id: randomUUID(),
          rationaleHtml: null,
          updatedAt: new Date(),
          ...args.data,
        };
        explanations.set(args.data.questionId, created);
        return created;
      },
    },
    attemptResponse: {
      async count(args: { where: { selectedOptionId: { in: string[] } } }) {
        const ids = new Set(args.where.selectedOptionId.in);
        return attemptResponses.filter(
          (r) => r.selectedOptionId !== null && ids.has(r.selectedOptionId),
        ).length;
      },
    },
    auditLog: {
      async create(args: {
        data: {
          actorUserId: string;
          action: string;
          targetType: string;
          targetId: string;
        };
      }) {
        auditLogs.push(args.data);
        return args.data;
      },
    },
  };

  const prisma = {
    async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
    question: {
      async findUnique(args: { where: { id: string } }) {
        return txClient.question.findUnique(args);
      },
      async findMany(args: {
        where: {
          disciplineId?: string;
          blueprintModuleId?: string;
          reviewStatus?: ReviewStatus;
          licenceStatus?: LicenceStatus | { in: LicenceStatus[] };
        };
        take?: number;
      }) {
        const allowedLicences =
          args.where.licenceStatus !== undefined &&
          typeof args.where.licenceStatus === 'object' &&
          'in' in args.where.licenceStatus
            ? new Set(args.where.licenceStatus.in)
            : null;
        const exactLicence =
          typeof args.where.licenceStatus === 'string' ? args.where.licenceStatus : null;
        const matching = Array.from(questions.values())
          .filter(
            (q) =>
              (args.where.disciplineId === undefined ||
                q.disciplineId === args.where.disciplineId) &&
              (args.where.blueprintModuleId === undefined ||
                q.blueprintModuleId === args.where.blueprintModuleId) &&
              (args.where.reviewStatus === undefined ||
                q.reviewStatus === args.where.reviewStatus) &&
              (allowedLicences === null || allowedLicences.has(q.licenceStatus)) &&
              (exactLicence === null || q.licenceStatus === exactLicence),
          )
          .map(hydrate);
        return args.take !== undefined ? matching.slice(0, args.take) : matching;
      },
    },
  } as unknown as Pick<PrismaClient, '$transaction' | 'question'>;

  return { prisma, attemptResponses, auditLogs };
}

test('QuestionRepository blocks DRAFT/UNVERIFIED items from learners and supports direct ADMIN publish', async () => {
  const db = createInMemoryQuestionDb();
  const repo = createPrismaQuestionRepository(db.prisma);
  const t0 = new Date('2026-12-11T10:00:00Z');

  // Create DRAFT item with UNVERIFIED licence
  const draftUnverified = await repo.createQuestion({
    authorId: ADMIN_ID,
    disciplineId: DISCIPLINE_ID,
    blueprintModuleId: MODULE_ID,
    stemMarkdown: 'Draft stem',
    mediaObjectKey: null,
    mediaAltText: null,
    provenanceNote: 'Pending source verification',
    licenceStatus: 'UNVERIFIED',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: 'Opt A', isCorrect: true },
      { optionIndex: 1, label: 'B', bodyMarkdown: 'Opt B', isCorrect: false },
    ],
    explanation: { rationaleMarkdown: 'Because A.', amharicConceptNotes: null },
    publishNow: false,
    now: t0,
  });

  // Cannot publish while UNVERIFIED
  await assert.rejects(
    async () =>
      repo.publishQuestion({
        questionId: draftUnverified.id,
        actorUserId: ADMIN_ID,
        now: t0,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  // Learner list returns 0 items while DRAFT/UNVERIFIED
  assert.equal(
    (
      await repo.listPublishedQuestionsForLearners({
        disciplineId: DISCIPLINE_ID,
        includeAnswers: false,
      })
    ).length,
    0,
  );

  // Update licenceStatus to ORIGINAL_OWNED (increments versionNumber to 2), then direct ADMIN publish
  const updated = await repo.updateQuestion({
    questionId: draftUnverified.id,
    actorUserId: ADMIN_ID,
    licenceStatus: 'ORIGINAL_OWNED',
    provenanceNote: 'Verified original SME item',
    now: new Date('2026-12-11T10:05:00Z'),
  });
  assert.equal(updated.versionNumber, 2);

  const published = await repo.publishQuestion({
    questionId: draftUnverified.id,
    actorUserId: ADMIN_ID,
    now: new Date('2026-12-11T10:06:00Z'),
  });
  assert.equal(published.reviewStatus, 'PUBLISHED');
  assert.ok(published.publishedAt !== null);

  // TIMED mode query omits isCorrect and explanation
  const timedItems = await repo.listPublishedQuestionsForLearners({
    disciplineId: DISCIPLINE_ID,
    includeAnswers: false,
  });
  assert.equal(timedItems.length, 1);
  assert.equal(timedItems[0]?.options[0]?.isCorrect, undefined);
  assert.equal(timedItems[0]?.explanation, undefined);

  // TUTOR/review mode query includes isCorrect and explanation
  const tutorItems = await repo.listPublishedQuestionsForLearners({
    disciplineId: DISCIPLINE_ID,
    includeAnswers: true,
  });
  assert.equal(tutorItems[0]?.options[0]?.isCorrect, true);
  assert.equal(tutorItems[0]?.explanation?.rationaleMarkdown, 'Because A.');
});

test('QuestionRepository increments versionNumber on edit without mutating historical AttemptResponse snapshots', async () => {
  const db = createInMemoryQuestionDb();
  const repo = createPrismaQuestionRepository(db.prisma);
  const t0 = new Date('2026-12-11T10:00:00Z');

  const q = await repo.createQuestion({
    authorId: ADMIN_ID,
    disciplineId: DISCIPLINE_ID,
    blueprintModuleId: MODULE_ID,
    stemMarkdown: 'Original v1 stem',
    mediaObjectKey: null,
    mediaAltText: null,
    provenanceNote: 'Original SME item',
    licenceStatus: 'ORIGINAL_OWNED',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: 'Old A', isCorrect: true },
      { optionIndex: 1, label: 'B', bodyMarkdown: 'Old B', isCorrect: false },
    ],
    explanation: {
      rationaleMarkdown: 'Original rationale',
      amharicConceptNotes: 'ማብራሪያ',
    },
    publishNow: true,
    now: t0,
  });

  const optAId = q.options[0]?.id ?? null;
  assert.ok(optAId !== null);

  // Simulate historical AttemptResponse snapshot recorded at questionVersion = 1
  db.attemptResponses.push({
    id: randomUUID(),
    attemptId: randomUUID(),
    questionId: q.id,
    questionVersion: 1,
    selectedOptionId: optAId,
    isCorrect: true,
  });

  // Admin edits stem, options, and explanation -> versionNumber increments to 2
  const edited = await repo.updateQuestion({
    questionId: q.id,
    actorUserId: ADMIN_ID,
    stemMarkdown: 'Updated v2 stem',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: 'New A', isCorrect: false },
      { optionIndex: 1, label: 'B', bodyMarkdown: 'New B', isCorrect: true },
    ],
    explanation: {
      rationaleMarkdown: 'Updated rationale',
      amharicConceptNotes: null,
    },
    now: new Date('2026-12-11T11:00:00Z'),
  });

  assert.equal(edited.versionNumber, 2);
  assert.equal(edited.options[0]?.id, optAId); // Preserves Option PK for FK integrity

  // Historical AttemptResponse snapshot stays completely intact (v1, selectedOptionId, isCorrect: true)
  assert.equal(db.attemptResponses[0]?.questionVersion, 1);
  assert.equal(db.attemptResponses[0]?.selectedOptionId, optAId);
  assert.equal(db.attemptResponses[0]?.isCorrect, true);

  // Demotes PUBLISHED question back to DRAFT if licenceStatus becomes REJECTED
  const demoted = await repo.updateQuestion({
    questionId: q.id,
    actorUserId: ADMIN_ID,
    licenceStatus: 'REJECTED',
    now: new Date('2026-12-11T12:00:00Z'),
  });
  assert.equal(demoted.versionNumber, 3);
  assert.equal(demoted.reviewStatus, 'DRAFT');
  assert.equal(demoted.publishedAt, null);
  assert.equal(
    (
      await repo.listPublishedQuestionsForLearners({
        disciplineId: DISCIPLINE_ID,
        includeAnswers: true,
      })
    ).length,
    0,
  );
  assert.ok(db.auditLogs.length >= 3);
});

test('QuestionRepository pre-renders KaTeX HTML on create/update and rejects malformed TeX', async () => {
  const db = createInMemoryQuestionDb();
  const repo = createPrismaQuestionRepository(db.prisma);
  const t0 = new Date('2026-12-11T10:00:00Z');

  const created = await repo.createQuestion({
    authorId: ADMIN_ID,
    disciplineId: DISCIPLINE_ID,
    blueprintModuleId: MODULE_ID,
    stemMarkdown: 'Evaluate $$\\int_0^1 x^2\\,dx$$.',
    mediaObjectKey: null,
    mediaAltText: null,
    provenanceNote: 'Original SME math item',
    licenceStatus: 'ORIGINAL_OWNED',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: '$\\frac{1}{3}$', isCorrect: true },
      { optionIndex: 1, label: 'B', bodyMarkdown: '$\\frac{1}{2}$', isCorrect: false },
    ],
    explanation: {
      rationaleMarkdown: 'The antiderivative is $\\frac{x^3}{3}$.',
      amharicConceptNotes: null,
    },
    publishNow: true,
    now: t0,
  });

  assert.ok(created.stemRenderedHtml?.includes('<div class="ep-math-block">'));
  assert.ok(created.stemRenderedHtml?.includes('class="katex"'));
  assert.ok(created.options[0]?.bodyRenderedHtml?.includes('<span class="ep-math-inline">'));
  assert.ok(created.explanation?.rationaleHtml?.includes('class="katex"'));

  const updated = await repo.updateQuestion({
    questionId: created.id,
    actorUserId: ADMIN_ID,
    stemMarkdown: 'Evaluate $2x$ at $x=3$.',
    now: new Date('2026-12-11T10:05:00Z'),
  });
  assert.equal(updated.versionNumber, 2);
  assert.ok(updated.stemRenderedHtml?.includes('<span class="ep-math-inline">'));
  assert.equal(updated.stemRenderedHtml?.includes('ep-math-block'), false);

  await assert.rejects(
    async () =>
      repo.updateQuestion({
        questionId: created.id,
        actorUserId: ADMIN_ID,
        stemMarkdown: 'Broken $x + \\frac{1$',
        now: new Date('2026-12-11T10:10:00Z'),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
});

test('QuestionRepository rejects module from different discipline', async () => {
  const db = createInMemoryQuestionDb();
  const repo = createPrismaQuestionRepository(db.prisma);

  await assert.rejects(
    async () =>
      repo.createQuestion({
        authorId: ADMIN_ID,
        disciplineId: OTHER_DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Mismatched discipline',
        mediaObjectKey: null,
        mediaAltText: null,
        provenanceNote: 'Original SME item',
        licenceStatus: 'ORIGINAL_OWNED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: '1', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: '2', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Explanation', amharicConceptNotes: null },
        publishNow: false,
        now: new Date(),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
});

test('QuestionRepository bulkImportQuestions resolves moduleCode, pre-renders KaTeX, audits, and rejects unknown moduleCode atomically', async () => {
  const db = createInMemoryQuestionDb();
  const repo = createPrismaQuestionRepository(db.prisma);
  const t0 = new Date('2026-12-13T10:00:00Z');

  await assert.rejects(
    async () =>
      repo.bulkImportQuestions({
        authorId: ADMIN_ID,
        disciplineId: DISCIPLINE_ID,
        blueprintId: null,
        now: t0,
        questions: [
          {
            blueprintModuleId: null,
            moduleCode: 'UNKNOWN_MOD',
            stemMarkdown: 'Question 1',
            mediaObjectKey: null,
            mediaAltText: null,
            provenanceNote: 'Original',
            licenceStatus: 'ORIGINAL_OWNED',
            options: [
              { optionIndex: 0, label: 'A', bodyMarkdown: 'Yes', isCorrect: true },
              { optionIndex: 1, label: 'B', bodyMarkdown: 'No', isCorrect: false },
            ],
            explanation: { rationaleMarkdown: 'Yes.', amharicConceptNotes: null },
            publishNow: false,
          },
        ],
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
  assert.equal((await repo.listQuestionsForAdmin({ disciplineId: DISCIPLINE_ID })).length, 0);

  const imported = await repo.bulkImportQuestions({
    authorId: ADMIN_ID,
    disciplineId: DISCIPLINE_ID,
    blueprintId: null,
    now: t0,
    questions: [
      {
        blueprintModuleId: null,
        moduleCode: 'ALG',
        stemMarkdown: 'Compute $2^3$.',
        mediaObjectKey: null,
        mediaAltText: null,
        provenanceNote: 'Original SME batch',
        licenceStatus: 'ORIGINAL_OWNED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: '$8$', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: '$6$', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: '$2^3 = 8$.', amharicConceptNotes: null },
        publishNow: true,
      },
      {
        blueprintModuleId: MODULE_ID,
        moduleCode: null,
        stemMarkdown: 'Draft item',
        mediaObjectKey: null,
        mediaAltText: null,
        provenanceNote: 'Pending verification',
        licenceStatus: 'UNVERIFIED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: 'True', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: 'False', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Draft.', amharicConceptNotes: null },
        publishNow: false,
      },
    ],
  });

  assert.equal(imported.importedCount, 2);
  assert.equal(imported.publishedCount, 1);
  assert.equal(imported.draftCount, 1);
  assert.ok(imported.questions[0]?.stemRenderedHtml?.includes('katex'));
  assert.ok(db.auditLogs.some((log) => log.action === 'QUESTION_BULK_IMPORTED'));

  const publishedList = await repo.listQuestionsForAdmin({
    disciplineId: DISCIPLINE_ID,
    reviewStatus: 'PUBLISHED',
  });
  assert.equal(publishedList.length, 1);
});
