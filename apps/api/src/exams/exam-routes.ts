import type { AttemptMode } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type {
  CreateAttemptRepoResult,
  GetAttemptItemsRepoResult,
  GetAttemptResultRepoResult,
  ListMocksRepoResult,
  SaveAttemptResponsesRepoResult,
  SubmitAttemptRepoResult,
} from './exam-repository.ts';
import type { ExamService } from './exam-service.ts';

interface MocksQuery {
  readonly disciplineId?: string | undefined;
}

interface CreateAttemptBody {
  readonly mockExamId?: string | undefined;
  readonly mode: AttemptMode;
  readonly blueprintModuleId?: string | undefined;
  readonly questionLimit?: number | undefined;
}

interface AttemptParams {
  readonly attemptId: string;
}

interface AttemptItemsQuery {
  readonly offset?: number | undefined;
  readonly limit?: number | undefined;
}

interface SaveResponsesBody {
  readonly responses: readonly {
    readonly questionId: string;
    readonly selectedOptionId?: string | null | undefined;
    readonly isFlagged?: boolean | undefined;
    readonly timeSpentSeconds?: number | undefined;
  }[];
}

const MOCKS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const MOCKS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['mocks', 'freeMocksRemaining', 'hasActivePass'],
  properties: {
    mocks: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'disciplineId',
          'blueprintId',
          'title',
          'isFreeEligible',
          'durationMinutes',
          'questionCount',
        ],
        properties: {
          id: { type: 'string' },
          disciplineId: { type: 'string' },
          blueprintId: { type: 'string' },
          title: { type: 'string' },
          examYear: { type: ['number', 'null'] },
          isFreeEligible: { type: 'boolean' },
          isFreeExit: { type: 'boolean' },
          durationMinutes: { type: 'number' },
          questionCount: { type: 'number' },
        },
      },
    },
    freeMocksRemaining: { type: 'number' },
    hasActivePass: { type: 'boolean' },
  },
} as const;

const CREATE_ATTEMPT_BODY_SCHEMA = {
  type: 'object',
  required: ['mode'],
  additionalProperties: false,
  properties: {
    mockExamId: { type: 'string', minLength: 1, maxLength: 64 },
    mode: { type: 'string', enum: ['TIMED', 'TUTOR'] },
    blueprintModuleId: { type: 'string', minLength: 1, maxLength: 64 },
    questionLimit: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

const CREATE_ATTEMPT_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['attemptId', 'startedAt', 'expiresAt', 'mode'],
  properties: {
    attemptId: { type: 'string' },
    startedAt: { type: 'string' },
    expiresAt: { type: ['string', 'null'] },
    mode: { type: 'string', enum: ['TIMED', 'TUTOR'] },
  },
} as const;

const ATTEMPT_PARAMS_SCHEMA = {
  type: 'object',
  required: ['attemptId'],
  additionalProperties: false,
  properties: {
    attemptId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const ATTEMPT_ITEMS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    offset: { type: 'integer', minimum: 0 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

const ATTEMPT_ITEMS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['attemptId', 'mode', 'status', 'totalCount', 'offset', 'limit', 'items'],
  properties: {
    attemptId: { type: 'string' },
    mode: { type: 'string', enum: ['TIMED', 'TUTOR'] },
    status: {
      type: 'string',
      enum: ['IN_PROGRESS', 'SUBMITTED', 'EXPIRED_SUBMITTED', 'CANCELLED'],
    },
    totalCount: { type: 'integer' },
    offset: { type: 'integer' },
    limit: { type: 'integer' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'questionId',
          'sortOrder',
          'blueprintModuleId',
          'versionNumber',
          'stemMarkdown',
          'stemRenderedHtml',
          'mediaObjectKey',
          'mediaAltText',
          'selectedOptionId',
          'isFlagged',
          'options',
        ],
        properties: {
          questionId: { type: 'string' },
          sortOrder: { type: 'integer' },
          blueprintModuleId: { type: 'string' },
          versionNumber: { type: 'integer' },
          stemMarkdown: { type: 'string' },
          stemRenderedHtml: { type: ['string', 'null'] },
          mediaObjectKey: { type: ['string', 'null'] },
          mediaAltText: { type: ['string', 'null'] },
          selectedOptionId: { type: ['string', 'null'] },
          isFlagged: { type: 'boolean' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'optionIndex', 'label', 'bodyMarkdown', 'bodyRenderedHtml'],
              properties: {
                id: { type: 'string' },
                optionIndex: { type: 'integer' },
                label: { type: 'string' },
                bodyMarkdown: { type: 'string' },
                bodyRenderedHtml: { type: ['string', 'null'] },
                isCorrect: { type: 'boolean' },
              },
            },
          },
          explanation: {
            type: ['object', 'null'],
            required: ['rationaleMarkdown', 'rationaleHtml', 'amharicConceptNotes'],
            properties: {
              rationaleMarkdown: { type: 'string' },
              rationaleHtml: { type: ['string', 'null'] },
              amharicConceptNotes: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
  },
} as const;

const SAVE_RESPONSES_BODY_SCHEMA = {
  type: 'object',
  required: ['responses'],
  additionalProperties: false,
  properties: {
    responses: {
      type: 'array',
      maxItems: 100,
      items: {
        type: 'object',
        required: ['questionId'],
        additionalProperties: false,
        properties: {
          questionId: { type: 'string', minLength: 1, maxLength: 64 },
          selectedOptionId: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
          isFlagged: { type: 'boolean' },
          timeSpentSeconds: { type: 'integer', minimum: 0, maximum: 86_400 },
        },
      },
    },
  },
} as const;

const SAVE_RESPONSES_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['savedCount', 'serverTime'],
  properties: {
    savedCount: { type: 'integer' },
    serverTime: { type: 'string' },
    feedback: {
      type: 'array',
      items: {
        type: 'object',
        required: ['questionId', 'selectedOptionId', 'isCorrect', 'correctOptionId', 'explanation'],
        properties: {
          questionId: { type: 'string' },
          selectedOptionId: { type: ['string', 'null'] },
          isCorrect: { type: ['boolean', 'null'] },
          correctOptionId: { type: ['string', 'null'] },
          explanation: {
            type: ['object', 'null'],
            required: ['rationaleMarkdown', 'rationaleHtml', 'amharicConceptNotes'],
            properties: {
              rationaleMarkdown: { type: 'string' },
              rationaleHtml: { type: ['string', 'null'] },
              amharicConceptNotes: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
  },
} as const;

const SUBMIT_ATTEMPT_RESPONSE_SCHEMA = {
  type: 'object',
  required: [
    'attemptId',
    'status',
    'scoreCorrect',
    'scoreTotal',
    'scorePercent',
    'passMarkPercent',
    'passed',
  ],
  properties: {
    attemptId: { type: 'string' },
    status: {
      type: 'string',
      enum: ['IN_PROGRESS', 'SUBMITTED', 'EXPIRED_SUBMITTED', 'CANCELLED'],
    },
    scoreCorrect: { type: 'integer' },
    scoreTotal: { type: 'integer' },
    scorePercent: { type: 'integer' },
    passMarkPercent: { type: 'integer' },
    passed: { type: 'boolean' },
  },
} as const;

const ATTEMPT_RESULT_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['attempt', 'passed', 'passMarkPercent', 'moduleBreakdown', 'itemsWithRationales'],
  properties: {
    attempt: {
      type: 'object',
      required: [
        'id',
        'mode',
        'status',
        'verificationStatus',
        'startedAt',
        'expiresAt',
        'submittedAt',
        'scoreCorrect',
        'scoreTotal',
        'scorePercent',
      ],
      properties: {
        id: { type: 'string' },
        mode: { type: 'string', enum: ['TIMED', 'TUTOR'] },
        status: {
          type: 'string',
          enum: ['IN_PROGRESS', 'SUBMITTED', 'EXPIRED_SUBMITTED', 'CANCELLED'],
        },
        verificationStatus: { type: 'string' },
        startedAt: { type: 'string' },
        expiresAt: { type: ['string', 'null'] },
        submittedAt: { type: ['string', 'null'] },
        scoreCorrect: { type: 'integer' },
        scoreTotal: { type: 'integer' },
        scorePercent: { type: 'integer' },
      },
    },
    passed: { type: 'boolean' },
    passMarkPercent: { type: 'integer' },
    moduleBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'blueprintModuleId',
          'code',
          'title',
          'amharicTitle',
          'totalCount',
          'correctCount',
          'accuracyPercent',
        ],
        properties: {
          blueprintModuleId: { type: 'string' },
          code: { type: 'string' },
          title: { type: 'string' },
          amharicTitle: { type: ['string', 'null'] },
          totalCount: { type: 'integer' },
          correctCount: { type: 'integer' },
          accuracyPercent: { type: 'integer' },
        },
      },
    },
    itemsWithRationales: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'questionId',
          'sortOrder',
          'blueprintModuleId',
          'versionNumber',
          'stemMarkdown',
          'stemRenderedHtml',
          'mediaObjectKey',
          'mediaAltText',
          'selectedOptionId',
          'correctOptionId',
          'isCorrect',
          'isFlagged',
          'timeSpentSeconds',
          'options',
          'explanation',
        ],
        properties: {
          questionId: { type: 'string' },
          sortOrder: { type: 'integer' },
          blueprintModuleId: { type: 'string' },
          versionNumber: { type: 'integer' },
          stemMarkdown: { type: 'string' },
          stemRenderedHtml: { type: ['string', 'null'] },
          mediaObjectKey: { type: ['string', 'null'] },
          mediaAltText: { type: ['string', 'null'] },
          selectedOptionId: { type: ['string', 'null'] },
          correctOptionId: { type: ['string', 'null'] },
          isCorrect: { type: 'boolean' },
          isFlagged: { type: 'boolean' },
          timeSpentSeconds: { type: 'integer' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'id',
                'optionIndex',
                'label',
                'bodyMarkdown',
                'bodyRenderedHtml',
                'isCorrect',
              ],
              properties: {
                id: { type: 'string' },
                optionIndex: { type: 'integer' },
                label: { type: 'string' },
                bodyMarkdown: { type: 'string' },
                bodyRenderedHtml: { type: ['string', 'null'] },
                isCorrect: { type: 'boolean' },
              },
            },
          },
          explanation: {
            type: ['object', 'null'],
            required: ['rationaleMarkdown', 'rationaleHtml', 'amharicConceptNotes'],
            properties: {
              rationaleMarkdown: { type: 'string' },
              rationaleHtml: { type: ['string', 'null'] },
              amharicConceptNotes: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
  },
} as const;

/** Register authenticated exam catalog, attempt launch, and per-session item delivery routes. */
export function registerExamRoutes(
  app: ApiAppInstance,
  examService: ExamService,
  tokenService: TokenService,
): void {
  app.get<{ Querystring: MocksQuery }>(
    '/v1/exams/mocks',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        querystring: MOCKS_QUERY_SCHEMA,
        response: {
          200: MOCKS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: MocksQuery }>,
      reply: FastifyReply,
    ): Promise<ListMocksRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.listMocks({
        userId: claims.sub,
        ...(request.query.disciplineId !== undefined
          ? { disciplineId: request.query.disciplineId }
          : {}),
      });
      void reply.code(200);
      return result;
    },
  );

  app.post<{ Body: CreateAttemptBody }>(
    '/v1/exams/attempts',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: CREATE_ATTEMPT_BODY_SCHEMA,
        response: {
          201: CREATE_ATTEMPT_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: CreateAttemptBody }>,
      reply: FastifyReply,
    ): Promise<CreateAttemptRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.createAttempt({
        userId: claims.sub,
        mode: request.body.mode,
        ...(request.body.mockExamId !== undefined ? { mockExamId: request.body.mockExamId } : {}),
        ...(request.body.blueprintModuleId !== undefined
          ? { blueprintModuleId: request.body.blueprintModuleId }
          : {}),
        ...(request.body.questionLimit !== undefined
          ? { questionLimit: request.body.questionLimit }
          : {}),
      });
      void reply.code(201);
      return result;
    },
  );

  app.get<{ Params: AttemptParams; Querystring: AttemptItemsQuery }>(
    '/v1/exams/attempts/:attemptId/items',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: ATTEMPT_PARAMS_SCHEMA,
        querystring: ATTEMPT_ITEMS_QUERY_SCHEMA,
        response: {
          200: ATTEMPT_ITEMS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: AttemptParams; Querystring: AttemptItemsQuery }>,
      reply: FastifyReply,
    ): Promise<GetAttemptItemsRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.getAttemptItems({
        userId: claims.sub,
        deviceId: claims.deviceId,
        attemptId: request.params.attemptId,
        ...(request.query.offset !== undefined ? { offset: request.query.offset } : {}),
        ...(request.query.limit !== undefined ? { limit: request.query.limit } : {}),
      });
      void reply.code(200);
      return result;
    },
  );

  app.put<{ Params: AttemptParams; Body: SaveResponsesBody }>(
    '/v1/exams/attempts/:attemptId/responses',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: ATTEMPT_PARAMS_SCHEMA,
        body: SAVE_RESPONSES_BODY_SCHEMA,
        response: {
          200: SAVE_RESPONSES_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: AttemptParams; Body: SaveResponsesBody }>,
      reply: FastifyReply,
    ): Promise<SaveAttemptResponsesRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.saveAttemptResponses({
        userId: claims.sub,
        attemptId: request.params.attemptId,
        responses: request.body.responses,
      });
      void reply.code(200);
      return result;
    },
  );

  app.post<{ Params: AttemptParams }>(
    '/v1/exams/attempts/:attemptId/submit',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: ATTEMPT_PARAMS_SCHEMA,
        response: {
          200: SUBMIT_ATTEMPT_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: AttemptParams }>,
      reply: FastifyReply,
    ): Promise<SubmitAttemptRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.submitAttempt({
        userId: claims.sub,
        attemptId: request.params.attemptId,
      });
      void reply.code(200);
      return result;
    },
  );

  app.get<{ Params: AttemptParams }>(
    '/v1/exams/attempts/:attemptId/result',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: ATTEMPT_PARAMS_SCHEMA,
        response: {
          200: ATTEMPT_RESULT_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: AttemptParams }>,
      reply: FastifyReply,
    ): Promise<GetAttemptResultRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await examService.getAttemptResult({
        userId: claims.sub,
        deviceId: claims.deviceId,
        attemptId: request.params.attemptId,
      });
      void reply.code(200);
      return result;
    },
  );
}
