import type { AttemptMode } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { CreateAttemptRepoResult, ListMocksRepoResult } from './exam-repository.ts';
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
          isFreeEligible: { type: 'boolean' },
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

/** Register authenticated `GET /v1/exams/mocks` and `POST /v1/exams/attempts` routes. */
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
}
