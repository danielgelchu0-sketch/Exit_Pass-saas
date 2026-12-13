import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { GetMyReadinessRepoResult } from './readiness-repository.ts';
import type { ReadinessService } from './readiness-service.ts';

interface ReadinessMeQuery {
  readonly disciplineId?: string | undefined;
}

const READINESS_ME_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const READINESS_MODULE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'blueprintModuleId',
    'code',
    'title',
    'amharicTitle',
    'weightPercent',
    'sortOrder',
    'answeredCount',
    'correctCount',
    'accuracyPercent',
    'includesOffline',
  ],
  properties: {
    blueprintModuleId: { type: 'string' },
    code: { type: 'string' },
    title: { type: 'string' },
    amharicTitle: { type: ['string', 'null'] },
    weightPercent: { type: 'integer' },
    sortOrder: { type: 'integer' },
    answeredCount: { type: 'integer' },
    correctCount: { type: 'integer' },
    accuracyPercent: { type: 'integer' },
    includesOffline: { type: 'boolean' },
  },
} as const;

const WEAK_MODULE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'blueprintModuleId',
    'code',
    'title',
    'amharicTitle',
    'weightPercent',
    'sortOrder',
    'answeredCount',
    'correctCount',
    'accuracyPercent',
    'includesOffline',
    'weightedGapPoints',
  ],
  properties: {
    ...READINESS_MODULE_SCHEMA.properties,
    weightedGapPoints: { type: 'number' },
  },
} as const;

const READINESS_ME_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'disciplineId',
    'blueprintId',
    'band',
    'minimumSampleMet',
    'completedMocksCount',
    'totalAnsweredCount',
    'passMarkPercent',
    'topWeakModules',
    'modules',
    'methodSummary',
    'includesOffline',
    'computedAt',
  ],
  properties: {
    disciplineId: { type: 'string' },
    blueprintId: { type: 'string' },
    band: { type: 'string', enum: ['NOT_YET', 'BORDERLINE', 'ON_TRACK'] },
    minimumSampleMet: { type: 'boolean' },
    completedMocksCount: { type: 'integer' },
    totalAnsweredCount: { type: 'integer' },
    passMarkPercent: { type: 'integer' },
    topWeakModules: { type: 'array', maxItems: 3, items: WEAK_MODULE_SCHEMA },
    modules: { type: 'array', items: READINESS_MODULE_SCHEMA },
    methodSummary: { type: 'string' },
    includesOffline: { type: 'boolean' },
    computedAt: { type: 'string' },
  },
} as const;

/** Register authenticated Pass Readiness route (`GET /v1/readiness/me`). */
export function registerReadinessRoutes(
  app: ApiAppInstance,
  readinessService: ReadinessService,
  tokenService: TokenService,
): void {
  app.get<{ Querystring: ReadinessMeQuery }>(
    '/v1/readiness/me',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        querystring: READINESS_ME_QUERY_SCHEMA,
        response: {
          200: READINESS_ME_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: ReadinessMeQuery }>,
      reply: FastifyReply,
    ): Promise<GetMyReadinessRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await readinessService.getMyReadiness({
        userId: claims.sub,
        ...(request.query.disciplineId !== undefined
          ? { disciplineId: request.query.disciplineId }
          : {}),
      });
      void reply.code(200);
      return result;
    },
  );
}
