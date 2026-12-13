import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import type { AdminQuestionRecord, QuestionRepository } from '../content/question-repository.ts';
import { createQuestionService } from '../content/question-service.ts';
import type { AdminContentRepository, AdminMockExamRecord } from './admin-content-repository.ts';
import { createAdminContentService } from './admin-content-service.ts';
import { AppError } from '@exit-pass/shared';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';
const DISCIPLINE_ID = '11111111-1111-4111-8111-111111111111';
const BLUEPRINT_ID = '22222222-2222-4222-8222-222222222222';
const MODULE_ID = '33333333-3333-4333-8333-333333333333';

function testConfig() {
  return loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
}

function createFakeContentStores() {
  const questions = new Map<string, AdminQuestionRecord>();
  const mocks = new Map<string, AdminMockExamRecord>();

  const questionRepository: QuestionRepository = {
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
        stemRenderedHtml: `<p>${input.stemMarkdown}</p>`,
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
          bodyRenderedHtml: opt.bodyMarkdown,
          isCorrect: opt.isCorrect,
        })),
        explanation: {
          id: randomUUID(),
          rationaleMarkdown: input.explanation.rationaleMarkdown,
          rationaleHtml: `<p>${input.explanation.rationaleMarkdown}</p>`,
          amharicConceptNotes: input.explanation.amharicConceptNotes,
          amharicReviewStatus:
            input.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
          reviewStatus,
        },
      };
      questions.set(id, rec);
      return rec;
    },
    async updateQuestion(input) {
      const existing = questions.get(input.questionId);
      if (existing === undefined) throw new AppError('NOT_FOUND', 'Question not found');
      const next: AdminQuestionRecord = {
        ...existing,
        versionNumber: existing.versionNumber + 1,
        ...(input.stemMarkdown !== undefined ? { stemMarkdown: input.stemMarkdown } : {}),
        ...(input.licenceStatus !== undefined ? { licenceStatus: input.licenceStatus } : {}),
        updatedAt: input.now,
      };
      questions.set(existing.id, next);
      return next;
    },
    async publishQuestion(input) {
      const existing = questions.get(input.questionId);
      if (existing === undefined) throw new AppError('NOT_FOUND', 'Question not found');
      const next: AdminQuestionRecord = {
        ...existing,
        reviewStatus: 'PUBLISHED',
        publishedAt: input.now,
        updatedAt: input.now,
      };
      questions.set(existing.id, next);
      return next;
    },
    async getQuestionByIdForAdmin(questionId) {
      return questions.get(questionId) ?? null;
    },
    async listQuestionsForAdmin(filter) {
      return Array.from(questions.values()).filter(
        (q) =>
          (filter.disciplineId === undefined || q.disciplineId === filter.disciplineId) &&
          (filter.reviewStatus === undefined || q.reviewStatus === filter.reviewStatus),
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
          stemRenderedHtml: `<p>${item.stemMarkdown}</p>`,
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
            bodyRenderedHtml: opt.bodyMarkdown,
            isCorrect: opt.isCorrect,
          })),
          explanation: {
            id: randomUUID(),
            rationaleMarkdown: item.explanation.rationaleMarkdown,
            rationaleHtml: `<p>${item.explanation.rationaleMarkdown}</p>`,
            amharicConceptNotes: item.explanation.amharicConceptNotes,
            amharicReviewStatus:
              item.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
            reviewStatus,
          },
        };
        questions.set(rec.id, rec);
        created.push(rec);
      }
      return {
        importedCount: created.length,
        publishedCount,
        draftCount,
        questions: created,
      };
    },
    async listPublishedQuestionsForLearners() {
      return [];
    },
  };

  const adminContentRepository: AdminContentRepository = {
    async listMocks(disciplineId) {
      return Array.from(mocks.values()).filter(
        (m) => disciplineId === undefined || m.disciplineId === disciplineId,
      );
    },
    async createMock(input) {
      const id = randomUUID();
      const rec: AdminMockExamRecord = {
        id,
        disciplineId: input.disciplineId,
        disciplineCode: 'CS',
        disciplineName: 'Computer Science',
        blueprintId: input.blueprintId,
        blueprintVersion: 1,
        title: input.title,
        isFreeEligible: input.isFreeEligible,
        durationMinutes: input.durationMinutes,
        questionCount: input.questionIds.length,
        reviewStatus: input.publishNow ? 'PUBLISHED' : 'DRAFT',
        createdAt: '2026-12-13T10:00:00.000Z',
        items: input.questionIds.map((qId, idx) => {
          const q = questions.get(qId);
          if (q === undefined) throw new AppError('NOT_FOUND', `Question ${qId} not found`);
          return {
            id: randomUUID(),
            questionId: qId,
            sortOrder: idx + 1,
            stemMarkdown: q.stemMarkdown,
            blueprintModuleId: q.blueprintModuleId,
            licenceStatus: q.licenceStatus,
            reviewStatus: q.reviewStatus,
            versionNumber: q.versionNumber,
          };
        }),
      };
      mocks.set(id, rec);
      return rec;
    },
    async updateMock(input) {
      const existing = mocks.get(input.mockId);
      if (existing === undefined) throw new AppError('NOT_FOUND', 'Mock exam not found');
      const next: AdminMockExamRecord = {
        ...existing,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.isFreeEligible !== undefined ? { isFreeEligible: input.isFreeEligible } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.questionIds !== undefined
          ? {
              questionCount: input.questionIds.length,
              items: input.questionIds.map((qId, idx) => {
                const q = questions.get(qId);
                if (q === undefined) throw new AppError('NOT_FOUND', `Question ${qId} not found`);
                return {
                  id: randomUUID(),
                  questionId: qId,
                  sortOrder: idx + 1,
                  stemMarkdown: q.stemMarkdown,
                  blueprintModuleId: q.blueprintModuleId,
                  licenceStatus: q.licenceStatus,
                  reviewStatus: q.reviewStatus,
                  versionNumber: q.versionNumber,
                };
              }),
            }
          : {}),
      };
      mocks.set(existing.id, next);
      return next;
    },
    async publishMock(input) {
      const existing = mocks.get(input.mockId);
      if (existing === undefined) throw new AppError('NOT_FOUND', 'Mock exam not found');
      const next: AdminMockExamRecord = {
        ...existing,
        reviewStatus: 'PUBLISHED',
      };
      mocks.set(existing.id, next);
      return next;
    },
  };

  return { questionRepository, adminContentRepository };
}

test('/v1/admin/questions* and /v1/admin/mocks* enforce admin role and support end-to-end authoring, KaTeX preview, bulk import, and mock publish', async () => {
  const tokenService = createTokenService({
    jwtSecret: TEST_JWT_SECRET,
    accessTokenTtlSec: 900,
    refreshTokenTtlSec: 2592000,
  });
  const stores = createFakeContentStores();
  const questionService = createQuestionService({ repository: stores.questionRepository });
  const adminContentService = createAdminContentService({
    repository: stores.adminContentRepository,
  });

  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    tokenService,
    questionService,
    adminContentService,
  });

  const now = new Date();
  const learnerToken = tokenService.signAccessToken({
    userId: '10000000-0000-4000-8000-000000000001',
    deviceId: '20000000-0000-4000-8000-000000000001',
    role: 'LEARNER',
    now,
  });
  const adminToken = tokenService.signAccessToken({
    userId: '10000000-0000-4000-8000-000000000002',
    deviceId: '20000000-0000-4000-8000-000000000002',
    role: 'SUPER_ADMIN',
    now,
  });

  // Unauthenticated -> 401
  const unauthRes = await app.inject({ method: 'GET', url: '/v1/admin/questions' });
  assert.equal(unauthRes.statusCode, 401);

  // Learner -> 403
  const learnerQRes = await app.inject({
    method: 'GET',
    url: '/v1/admin/questions',
    headers: { authorization: `Bearer ${learnerToken}` },
  });
  assert.equal(learnerQRes.statusCode, 403);

  const learnerMockRes = await app.inject({
    method: 'GET',
    url: '/v1/admin/mocks',
    headers: { authorization: `Bearer ${learnerToken}` },
  });
  assert.equal(learnerMockRes.statusCode, 403);

  // Admin KaTeX preview
  const previewRes = await app.inject({
    method: 'POST',
    url: '/v1/admin/questions/preview-katex',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      stemMarkdown: 'Compute $\\frac{4}{2}$.',
      options: [{ optionIndex: 0, bodyMarkdown: '$2$' }],
      rationaleMarkdown: '$4/2 = 2$.',
    },
  });
  assert.equal(previewRes.statusCode, 200);
  const previewBody = previewRes.json() as {
    stemRenderedHtml: string;
    options: Array<{ bodyRenderedHtml: string }>;
  };
  assert.ok(previewBody.stemRenderedHtml.includes('katex'));
  assert.ok(previewBody.options[0]?.bodyRenderedHtml.includes('katex'));

  // Create draft question then publish
  const createQRes = await app.inject({
    method: 'POST',
    url: '/v1/admin/questions',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      stemMarkdown: 'What is $2+2$?',
      provenanceNote: 'Original SME item',
      licenceStatus: 'ORIGINAL_OWNED',
      options: [
        { optionIndex: 0, label: 'A', bodyMarkdown: '4', isCorrect: true },
        { optionIndex: 1, label: 'B', bodyMarkdown: '5', isCorrect: false },
      ],
      explanation: { rationaleMarkdown: '$2+2=4$.', amharicConceptNotes: null },
      publishNow: false,
    },
  });
  assert.equal(createQRes.statusCode, 201);
  const createdQ = createQRes.json() as { questionId: string; reviewStatus: string };
  assert.equal(createdQ.reviewStatus, 'DRAFT');

  const patchQRes = await app.inject({
    method: 'PATCH',
    url: `/v1/admin/questions/${createdQ.questionId}`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { stemMarkdown: 'What is $2+3$?' },
  });
  assert.equal(patchQRes.statusCode, 200);
  assert.equal(
    (patchQRes.json() as { question: { versionNumber: number } }).question.versionNumber,
    2,
  );

  const publishQRes = await app.inject({
    method: 'POST',
    url: `/v1/admin/questions/${createdQ.questionId}/publish`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {},
  });
  assert.equal(publishQRes.statusCode, 200);
  assert.equal((publishQRes.json() as { reviewStatus: string }).reviewStatus, 'PUBLISHED');

  // Bulk import
  const importRes = await app.inject({
    method: 'POST',
    url: '/v1/admin/questions/import',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      disciplineId: DISCIPLINE_ID,
      publishNow: true,
      questions: [
        {
          moduleCode: 'ALG',
          stemMarkdown: 'Imported $O(1)$ lookup?',
          provenanceNote: 'Original SME batch',
          licenceStatus: 'ORIGINAL_OWNED',
          options: [
            { optionIndex: 0, label: 'A', bodyMarkdown: 'Hash map', isCorrect: true },
            { optionIndex: 1, label: 'B', bodyMarkdown: 'Linked list', isCorrect: false },
          ],
          explanation: { rationaleMarkdown: 'Hash map average lookup is $O(1)$.' },
        },
      ],
    },
  });
  assert.equal(importRes.statusCode, 201);
  const importBody = importRes.json() as {
    importedCount: number;
    questions: Array<{ id: string }>;
  };
  assert.equal(importBody.importedCount, 1);
  const importedQId = importBody.questions[0]?.id ?? '';

  // Create mock exam & publish
  const createMockRes = await app.inject({
    method: 'POST',
    url: '/v1/admin/mocks',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'CS Diagnostic Mock 1',
      isFreeEligible: true,
      durationMinutes: 90,
      questionIds: [createdQ.questionId, importedQId],
      publishNow: false,
    },
  });
  assert.equal(createMockRes.statusCode, 201);
  const createdMock = createMockRes.json() as { mockId: string; reviewStatus: string };
  assert.equal(createdMock.reviewStatus, 'DRAFT');

  const publishMockRes = await app.inject({
    method: 'POST',
    url: `/v1/admin/mocks/${createdMock.mockId}/publish`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {},
  });
  assert.equal(publishMockRes.statusCode, 200);
  assert.equal((publishMockRes.json() as { reviewStatus: string }).reviewStatus, 'PUBLISHED');

  const listMocksRes = await app.inject({
    method: 'GET',
    url: `/v1/admin/mocks?disciplineId=${DISCIPLINE_ID}`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(listMocksRes.statusCode, 200);
  assert.equal((listMocksRes.json() as { mocks: unknown[] }).mocks.length, 1);

  await app.close();
});
