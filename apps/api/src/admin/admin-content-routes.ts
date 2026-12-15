import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateAdminRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type {
  AdminQuestionRecord,
  BulkImportQuestionsResult,
} from '../content/question-repository.ts';
import type { PreviewKatexResult, QuestionService } from '../content/question-service.ts';
import type { AdminMockExamRecord } from './admin-content-repository.ts';
import type { AdminContentService } from './admin-content-service.ts';

interface QuestionParams {
  readonly questionId: string;
}

interface QuestionsQuery {
  readonly disciplineId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
  readonly reviewStatus?: string | undefined;
  readonly licenceStatus?: string | undefined;
  readonly limit?: number | undefined;
}

interface MockParams {
  readonly mockId: string;
}

interface MocksQuery {
  readonly disciplineId?: string | undefined;
}

const UUID_PARAM_SCHEMA = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
} as const;

const QUESTION_PARAMS_SCHEMA = {
  type: 'object',
  required: ['questionId'],
  additionalProperties: false,
  properties: { questionId: UUID_PARAM_SCHEMA },
} as const;

const QUESTIONS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    disciplineId: UUID_PARAM_SCHEMA,
    blueprintModuleId: UUID_PARAM_SCHEMA,
    reviewStatus: { type: 'string', minLength: 1, maxLength: 32 },
    licenceStatus: { type: 'string', minLength: 1, maxLength: 32 },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
} as const;

const QUESTION_OPTION_SCHEMA = {
  type: 'object',
  required: ['optionIndex', 'label', 'bodyMarkdown', 'isCorrect'],
  additionalProperties: false,
  properties: {
    optionIndex: { type: 'integer', minimum: 0, maximum: 10 },
    label: { type: 'string', minLength: 1, maxLength: 8 },
    bodyMarkdown: { type: 'string', minLength: 1, maxLength: 2000 },
    isCorrect: { type: 'boolean' },
  },
} as const;

const QUESTION_EXPLANATION_SCHEMA = {
  type: 'object',
  required: ['rationaleMarkdown'],
  additionalProperties: false,
  properties: {
    rationaleMarkdown: { type: 'string', minLength: 1, maxLength: 5000 },
    amharicConceptNotes: { type: ['string', 'null'], maxLength: 5000 },
  },
} as const;

const CREATE_QUESTION_BODY_SCHEMA = {
  type: 'object',
  required: [
    'disciplineId',
    'blueprintModuleId',
    'stemMarkdown',
    'provenanceNote',
    'licenceStatus',
    'options',
    'explanation',
  ],
  additionalProperties: false,
  properties: {
    disciplineId: UUID_PARAM_SCHEMA,
    blueprintModuleId: UUID_PARAM_SCHEMA,
    stemMarkdown: { type: 'string', minLength: 1, maxLength: 5000 },
    mediaObjectKey: { type: ['string', 'null'], maxLength: 255 },
    mediaAltText: { type: ['string', 'null'], maxLength: 255 },
    provenanceNote: { type: 'string', minLength: 1, maxLength: 2000 },
    licenceStatus: {
      type: 'string',
      enum: ['UNVERIFIED', 'ORIGINAL_OWNED', 'LICENSED_PARTNER', 'REJECTED'],
    },
    options: { type: 'array', minItems: 2, maxItems: 10, items: QUESTION_OPTION_SCHEMA },
    explanation: QUESTION_EXPLANATION_SCHEMA,
    publishNow: { type: 'boolean' },
  },
} as const;

const UPDATE_QUESTION_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    blueprintModuleId: UUID_PARAM_SCHEMA,
    stemMarkdown: { type: 'string', minLength: 1, maxLength: 5000 },
    mediaObjectKey: { type: ['string', 'null'], maxLength: 255 },
    mediaAltText: { type: ['string', 'null'], maxLength: 255 },
    provenanceNote: { type: 'string', minLength: 1, maxLength: 2000 },
    licenceStatus: {
      type: 'string',
      enum: ['UNVERIFIED', 'ORIGINAL_OWNED', 'LICENSED_PARTNER', 'REJECTED'],
    },
    options: { type: 'array', minItems: 2, maxItems: 10, items: QUESTION_OPTION_SCHEMA },
    explanation: QUESTION_EXPLANATION_SCHEMA,
  },
} as const;

const PREVIEW_KATEX_BODY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    stemMarkdown: { type: 'string', maxLength: 5000 },
    options: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        required: ['optionIndex', 'bodyMarkdown'],
        additionalProperties: false,
        properties: {
          optionIndex: { type: 'integer', minimum: 0, maximum: 10 },
          bodyMarkdown: { type: 'string', maxLength: 2000 },
        },
      },
    },
    rationaleMarkdown: { type: 'string', maxLength: 5000 },
  },
} as const;

const BULK_IMPORT_QUESTION_ITEM_SCHEMA = {
  type: 'object',
  required: ['stemMarkdown', 'provenanceNote', 'licenceStatus', 'options', 'explanation'],
  additionalProperties: false,
  properties: {
    blueprintModuleId: { type: ['string', 'null'], maxLength: 64 },
    moduleCode: { type: ['string', 'null'], maxLength: 40 },
    stemMarkdown: { type: 'string', minLength: 1, maxLength: 5000 },
    mediaObjectKey: { type: ['string', 'null'], maxLength: 255 },
    mediaAltText: { type: ['string', 'null'], maxLength: 255 },
    provenanceNote: { type: 'string', minLength: 1, maxLength: 2000 },
    licenceStatus: {
      type: 'string',
      enum: ['UNVERIFIED', 'ORIGINAL_OWNED', 'LICENSED_PARTNER', 'REJECTED'],
    },
    options: { type: 'array', minItems: 2, maxItems: 10, items: QUESTION_OPTION_SCHEMA },
    explanation: QUESTION_EXPLANATION_SCHEMA,
    publishNow: { type: 'boolean' },
  },
} as const;

const BULK_IMPORT_BODY_SCHEMA = {
  type: 'object',
  required: ['disciplineId', 'questions'],
  additionalProperties: false,
  properties: {
    disciplineId: UUID_PARAM_SCHEMA,
    blueprintId: { type: ['string', 'null'], maxLength: 64 },
    publishNow: { type: 'boolean' },
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 200,
      items: BULK_IMPORT_QUESTION_ITEM_SCHEMA,
    },
  },
} as const;

const MOCK_PARAMS_SCHEMA = {
  type: 'object',
  required: ['mockId'],
  additionalProperties: false,
  properties: { mockId: UUID_PARAM_SCHEMA },
} as const;

const MOCKS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { disciplineId: UUID_PARAM_SCHEMA },
} as const;

const CREATE_MOCK_BODY_SCHEMA = {
  type: 'object',
  required: ['disciplineId', 'blueprintId', 'title', 'durationMinutes', 'questionIds'],
  additionalProperties: false,
  properties: {
    disciplineId: UUID_PARAM_SCHEMA,
    blueprintId: UUID_PARAM_SCHEMA,
    title: { type: 'string', minLength: 1, maxLength: 160 },
    examYear: { type: ['integer', 'null'], minimum: 2020, maximum: 2035 },
    isFreeEligible: { type: 'boolean' },
    durationMinutes: { type: 'integer', minimum: 5, maximum: 480 },
    questionIds: {
      type: 'array',
      minItems: 1,
      maxItems: 300,
      items: UUID_PARAM_SCHEMA,
    },
    publishNow: { type: 'boolean' },
  },
} as const;

const UPDATE_MOCK_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    blueprintId: UUID_PARAM_SCHEMA,
    title: { type: 'string', minLength: 1, maxLength: 160 },
    examYear: { type: ['integer', 'null'], minimum: 2020, maximum: 2035 },
    isFreeEligible: { type: 'boolean' },
    durationMinutes: { type: 'integer', minimum: 5, maximum: 480 },
    questionIds: {
      type: 'array',
      minItems: 1,
      maxItems: 300,
      items: UUID_PARAM_SCHEMA,
    },
  },
} as const;

/**
 * Register single-operator `/v1/admin/questions*` and `/v1/admin/mocks*` endpoints
 * (`SUPER_ADMIN` / `OPS_ADMIN` only, `FR-024`, `P7-02`).
 */
export function registerAdminContentRoutes(
  app: ApiAppInstance,
  deps: {
    readonly questionService?: QuestionService | undefined;
    readonly adminContentService?: AdminContentService | undefined;
    readonly tokenService: TokenService;
  },
): void {
  const adminGuard = async (request: FastifyRequest): Promise<void> => {
    authenticateAdminRequest(request, deps.tokenService);
  };

  if (deps.questionService !== undefined) {
    const questionService = deps.questionService;

    app.get<{ Querystring: QuestionsQuery }>(
      '/v1/admin/questions',
      {
        preValidation: adminGuard,
        schema: { querystring: QUESTIONS_QUERY_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Querystring: QuestionsQuery }>,
        reply: FastifyReply,
      ): Promise<{ readonly questions: readonly AdminQuestionRecord[] }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const questions = await questionService.listQuestionsForAdmin({
          actorRole: claims.role,
          disciplineId: request.query.disciplineId,
          blueprintModuleId: request.query.blueprintModuleId,
          reviewStatus: request.query.reviewStatus,
          licenceStatus: request.query.licenceStatus,
          limit: request.query.limit,
        });
        void reply.code(200);
        return { questions };
      },
    );

    app.get<{ Params: QuestionParams }>(
      '/v1/admin/questions/:questionId',
      {
        preValidation: adminGuard,
        schema: { params: QUESTION_PARAMS_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Params: QuestionParams }>,
        reply: FastifyReply,
      ): Promise<{ readonly question: AdminQuestionRecord }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const question = await questionService.getQuestionForAdmin({
          questionId: request.params.questionId,
          actorRole: claims.role,
        });
        void reply.code(200);
        return { question };
      },
    );

    app.post(
      '/v1/admin/questions',
      {
        preValidation: adminGuard,
        schema: { body: CREATE_QUESTION_BODY_SCHEMA },
      },
      async (
        request: FastifyRequest,
        reply: FastifyReply,
      ): Promise<{
        readonly questionId: string;
        readonly reviewStatus: string;
        readonly question: AdminQuestionRecord;
      }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const question = await questionService.createQuestion({
          actorUserId: claims.sub,
          actorRole: claims.role,
          payload: request.body,
        });
        void reply.code(201);
        return {
          questionId: question.id,
          reviewStatus: question.reviewStatus,
          question,
        };
      },
    );

    app.patch<{ Params: QuestionParams }>(
      '/v1/admin/questions/:questionId',
      {
        preValidation: adminGuard,
        schema: { params: QUESTION_PARAMS_SCHEMA, body: UPDATE_QUESTION_BODY_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Params: QuestionParams }>,
        reply: FastifyReply,
      ): Promise<{ readonly question: AdminQuestionRecord }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const question = await questionService.updateQuestion({
          questionId: request.params.questionId,
          actorUserId: claims.sub,
          actorRole: claims.role,
          payload: request.body,
        });
        void reply.code(200);
        return { question };
      },
    );

    app.post<{ Params: QuestionParams }>(
      '/v1/admin/questions/:questionId/publish',
      {
        preValidation: adminGuard,
        schema: { params: QUESTION_PARAMS_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Params: QuestionParams }>,
        reply: FastifyReply,
      ): Promise<{
        readonly questionId: string;
        readonly reviewStatus: string;
        readonly publishedAt: string | null;
        readonly question: AdminQuestionRecord;
      }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const question = await questionService.publishQuestion({
          questionId: request.params.questionId,
          actorUserId: claims.sub,
          actorRole: claims.role,
        });
        void reply.code(200);
        return {
          questionId: question.id,
          reviewStatus: question.reviewStatus,
          publishedAt: question.publishedAt?.toISOString() ?? null,
          question,
        };
      },
    );

    app.post(
      '/v1/admin/questions/preview-katex',
      {
        preValidation: adminGuard,
        schema: { body: PREVIEW_KATEX_BODY_SCHEMA },
      },
      async (request: FastifyRequest, reply: FastifyReply): Promise<PreviewKatexResult> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const preview = questionService.previewQuestionKatex({
          actorRole: claims.role,
          payload: request.body,
        });
        void reply.code(200);
        return preview;
      },
    );

    app.post(
      '/v1/admin/questions/import',
      {
        preValidation: adminGuard,
        schema: { body: BULK_IMPORT_BODY_SCHEMA },
      },
      async (request: FastifyRequest, reply: FastifyReply): Promise<BulkImportQuestionsResult> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const result = await questionService.bulkImportQuestions({
          actorUserId: claims.sub,
          actorRole: claims.role,
          payload: request.body,
        });
        void reply.code(201);
        return result;
      },
    );
  }

  if (deps.adminContentService !== undefined) {
    const adminContentService = deps.adminContentService;

    app.get<{ Querystring: MocksQuery }>(
      '/v1/admin/mocks',
      {
        preValidation: adminGuard,
        schema: { querystring: MOCKS_QUERY_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Querystring: MocksQuery }>,
        reply: FastifyReply,
      ): Promise<{ readonly mocks: readonly AdminMockExamRecord[] }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const mocks = await adminContentService.listMocks(
          { actorUserId: claims.sub, actorRole: claims.role },
          request.query.disciplineId,
        );
        void reply.code(200);
        return { mocks };
      },
    );

    app.post(
      '/v1/admin/mocks',
      {
        preValidation: adminGuard,
        schema: { body: CREATE_MOCK_BODY_SCHEMA },
      },
      async (
        request: FastifyRequest,
        reply: FastifyReply,
      ): Promise<{
        readonly mockId: string;
        readonly reviewStatus: string;
        readonly mock: AdminMockExamRecord;
      }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const mock = await adminContentService.createMock(
          { actorUserId: claims.sub, actorRole: claims.role },
          request.body,
        );
        void reply.code(201);
        return {
          mockId: mock.id,
          reviewStatus: mock.reviewStatus,
          mock,
        };
      },
    );

    app.patch<{ Params: MockParams }>(
      '/v1/admin/mocks/:mockId',
      {
        preValidation: adminGuard,
        schema: { params: MOCK_PARAMS_SCHEMA, body: UPDATE_MOCK_BODY_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Params: MockParams }>,
        reply: FastifyReply,
      ): Promise<{ readonly mock: AdminMockExamRecord }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const mock = await adminContentService.updateMock(
          { actorUserId: claims.sub, actorRole: claims.role },
          request.params.mockId,
          request.body,
        );
        void reply.code(200);
        return { mock };
      },
    );

    app.post<{ Params: MockParams }>(
      '/v1/admin/mocks/:mockId/publish',
      {
        preValidation: adminGuard,
        schema: { params: MOCK_PARAMS_SCHEMA },
      },
      async (
        request: FastifyRequest<{ Params: MockParams }>,
        reply: FastifyReply,
      ): Promise<{
        readonly mockId: string;
        readonly reviewStatus: string;
        readonly mock: AdminMockExamRecord;
      }> => {
        const claims = authenticateAdminRequest(request, deps.tokenService);
        const mock = await adminContentService.publishMock(
          { actorUserId: claims.sub, actorRole: claims.role },
          request.params.mockId,
        );
        void reply.code(200);
        return {
          mockId: mock.id,
          reviewStatus: mock.reviewStatus,
          mock,
        };
      },
    );
  }
}
