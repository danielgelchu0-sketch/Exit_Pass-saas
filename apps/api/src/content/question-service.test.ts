import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import type { AdminQuestionRecord, QuestionRepository } from './question-repository.ts';
import { createQuestionService } from './question-service.ts';

const DISCIPLINE_ID = '11111111-1111-4111-8111-111111111111';
const MODULE_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';

function createStubRepository() {
  const store = new Map<string, AdminQuestionRecord>();

  const repository: QuestionRepository = {
    async createQuestion(input) {
      const id = randomUUID();
      const reviewStatus = input.publishNow ? 'PUBLISHED' : 'DRAFT';
      const rec: AdminQuestionRecord = {
        id,
        disciplineId: input.disciplineId,
        blueprintModuleId: input.blueprintModuleId,
        authorId: input.authorId,
        versionNumber: 1,
        stemMarkdown: input.stemMarkdown,
        stemRenderedHtml: null,
        mediaObjectKey: input.mediaObjectKey,
        mediaAltText: input.mediaAltText,
        provenanceNote: input.provenanceNote,
        licenceStatus: input.licenceStatus,
        reviewStatus,
        publishedAt: input.publishNow ? input.now : null,
        createdAt: input.now,
        updatedAt: input.now,
        options: input.options.map((opt) => ({
          id: randomUUID(),
          optionIndex: opt.optionIndex,
          label: opt.label,
          bodyMarkdown: opt.bodyMarkdown,
          bodyRenderedHtml: null,
          isCorrect: opt.isCorrect,
        })),
        explanation: {
          id: randomUUID(),
          rationaleMarkdown: input.explanation.rationaleMarkdown,
          rationaleHtml: null,
          amharicConceptNotes: input.explanation.amharicConceptNotes,
          amharicReviewStatus:
            input.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
          reviewStatus,
        },
      };
      store.set(id, rec);
      return rec;
    },
    async updateQuestion(input) {
      const existing = store.get(input.questionId);
      if (existing === undefined) {
        throw new AppError('NOT_FOUND', 'Question not found');
      }
      const next: AdminQuestionRecord = {
        ...existing,
        versionNumber: existing.versionNumber + 1,
        ...(input.stemMarkdown !== undefined ? { stemMarkdown: input.stemMarkdown } : {}),
      };
      store.set(existing.id, next);
      return next;
    },
    async publishQuestion(input) {
      const existing = store.get(input.questionId);
      if (existing === undefined) {
        throw new AppError('NOT_FOUND', 'Question not found');
      }
      const next: AdminQuestionRecord = {
        ...existing,
        reviewStatus: 'PUBLISHED',
        publishedAt: input.now,
      };
      store.set(existing.id, next);
      return next;
    },
    async getQuestionByIdForAdmin(questionId) {
      return store.get(questionId) ?? null;
    },
    async listQuestionsForAdmin(filter) {
      return Array.from(store.values()).filter(
        (q) =>
          (filter.disciplineId === undefined || q.disciplineId === filter.disciplineId) &&
          (filter.blueprintModuleId === undefined ||
            q.blueprintModuleId === filter.blueprintModuleId) &&
          (filter.reviewStatus === undefined || q.reviewStatus === filter.reviewStatus) &&
          (filter.licenceStatus === undefined || q.licenceStatus === filter.licenceStatus),
      );
    },
    async bulkImportQuestions(input) {
      const created: AdminQuestionRecord[] = [];
      let publishedCount = 0;
      let draftCount = 0;
      for (const item of input.questions) {
        const reviewStatus = item.publishNow ? 'PUBLISHED' : 'DRAFT';
        if (item.publishNow) publishedCount += 1;
        else draftCount += 1;
        const rec: AdminQuestionRecord = {
          id: randomUUID(),
          disciplineId: input.disciplineId,
          blueprintModuleId: item.blueprintModuleId ?? MODULE_ID,
          authorId: input.authorId,
          versionNumber: 1,
          stemMarkdown: item.stemMarkdown,
          stemRenderedHtml: null,
          mediaObjectKey: item.mediaObjectKey,
          mediaAltText: item.mediaAltText,
          provenanceNote: item.provenanceNote,
          licenceStatus: item.licenceStatus,
          reviewStatus,
          publishedAt: item.publishNow ? input.now : null,
          createdAt: input.now,
          updatedAt: input.now,
          options: item.options.map((opt) => ({
            id: randomUUID(),
            optionIndex: opt.optionIndex,
            label: opt.label,
            bodyMarkdown: opt.bodyMarkdown,
            bodyRenderedHtml: null,
            isCorrect: opt.isCorrect,
          })),
          explanation: {
            id: randomUUID(),
            rationaleMarkdown: item.explanation.rationaleMarkdown,
            rationaleHtml: null,
            amharicConceptNotes: item.explanation.amharicConceptNotes,
            amharicReviewStatus:
              item.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
            reviewStatus,
          },
        };
        store.set(rec.id, rec);
        created.push(rec);
      }
      return {
        importedCount: created.length,
        publishedCount,
        draftCount,
        questions: created,
      };
    },
    async listPublishedQuestionsForLearners(filter) {
      return Array.from(store.values())
        .filter(
          (q) =>
            q.disciplineId === filter.disciplineId &&
            q.reviewStatus === 'PUBLISHED' &&
            (q.licenceStatus === 'ORIGINAL_OWNED' || q.licenceStatus === 'LICENSED_PARTNER'),
        )
        .map((q) => ({
          id: q.id,
          disciplineId: q.disciplineId,
          blueprintModuleId: q.blueprintModuleId,
          versionNumber: q.versionNumber,
          stemMarkdown: q.stemMarkdown,
          stemRenderedHtml: q.stemRenderedHtml,
          mediaObjectKey: q.mediaObjectKey,
          mediaAltText: q.mediaAltText,
          options: q.options.map((opt) => ({
            id: opt.id,
            optionIndex: opt.optionIndex,
            label: opt.label,
            bodyMarkdown: opt.bodyMarkdown,
            bodyRenderedHtml: opt.bodyRenderedHtml,
            ...(filter.includeAnswers ? { isCorrect: opt.isCorrect } : {}),
          })),
          ...(filter.includeAnswers ? { explanation: q.explanation } : {}),
        }));
    },
  };

  return repository;
}

test('createQuestionService restricts authoring/publishing to SUPER_ADMIN or OPS_ADMIN without peer-review gates', async () => {
  const service = createQuestionService({ repository: createStubRepository() });

  await assert.rejects(
    async () =>
      service.createQuestion({
        actorUserId: ADMIN_ID,
        actorRole: 'LEARNER',
        payload: {},
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  const created = await service.createQuestion({
    actorUserId: ADMIN_ID,
    actorRole: 'OPS_ADMIN',
    payload: {
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      stemMarkdown: 'What is ACID?',
      provenanceNote: 'Original SME question',
      licenceStatus: 'ORIGINAL_OWNED',
      options: [
        { optionIndex: 0, label: 'A', bodyMarkdown: 'Atomicity...', isCorrect: true },
        { optionIndex: 1, label: 'B', bodyMarkdown: 'None of these', isCorrect: false },
      ],
      explanation: {
        rationaleMarkdown: 'ACID stands for Atomicity, Consistency, Isolation, Durability.',
      },
    },
  });
  assert.equal(created.reviewStatus, 'DRAFT');

  // Same single operator can publish directly (no SELF_REVIEW_FORBIDDEN in v1.0)
  const published = await service.publishQuestion({
    questionId: created.id,
    actorUserId: ADMIN_ID,
    actorRole: 'OPS_ADMIN',
  });
  assert.equal(published.reviewStatus, 'PUBLISHED');

  const updated = await service.updateQuestion({
    questionId: created.id,
    actorUserId: ADMIN_ID,
    actorRole: 'SUPER_ADMIN',
    payload: { stemMarkdown: 'Which properties define ACID transactions?' },
  });
  assert.equal(updated.versionNumber, 2);

  const learnerList = await service.listPublishedForLearners({
    disciplineId: DISCIPLINE_ID,
    includeAnswers: false,
  });
  assert.equal(learnerList.length, 1);
  assert.equal(learnerList[0]?.versionNumber, 2);
});

test('createQuestionService supports admin listing, KaTeX preview, and bulkImportQuestions', async () => {
  const service = createQuestionService({ repository: createStubRepository() });

  const preview = service.previewQuestionKatex({
    actorRole: 'SUPER_ADMIN',
    payload: {
      stemMarkdown: 'Solve $x^2 = 9$.',
      options: [{ optionIndex: 0, bodyMarkdown: '$x = \\pm 3$' }],
      rationaleMarkdown: 'Square root of 9 is 3.',
    },
  });
  assert.ok(preview.stemRenderedHtml?.includes('katex'));
  assert.ok(preview.options[0]?.bodyRenderedHtml.includes('katex'));
  assert.ok(preview.rationaleHtml?.includes('Square root'));

  assert.throws(
    () =>
      service.previewQuestionKatex({
        actorRole: 'OPS_ADMIN',
        payload: { stemMarkdown: 'Unclosed $x^2' },
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  const imported = await service.bulkImportQuestions({
    actorUserId: ADMIN_ID,
    actorRole: 'OPS_ADMIN',
    payload: {
      disciplineId: DISCIPLINE_ID,
      publishNow: true,
      questions: [
        {
          moduleCode: 'ALG',
          stemMarkdown: 'What is $1 + 1$?',
          provenanceNote: 'Original SME batch',
          licenceStatus: 'ORIGINAL_OWNED',
          options: [
            { optionIndex: 0, label: 'A', bodyMarkdown: '2', isCorrect: true },
            { optionIndex: 1, label: 'B', bodyMarkdown: '3', isCorrect: false },
          ],
          explanation: { rationaleMarkdown: '$1+1=2$.' },
        },
      ],
    },
  });
  assert.equal(imported.importedCount, 1);
  assert.equal(imported.publishedCount, 1);

  const listed = await service.listQuestionsForAdmin({
    actorRole: 'OPS_ADMIN',
    disciplineId: DISCIPLINE_ID,
    reviewStatus: 'PUBLISHED',
  });
  assert.equal(listed.length, 1);
});
