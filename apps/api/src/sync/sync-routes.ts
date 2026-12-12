import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { SyncAttemptsRepoResult } from './sync-repository.ts';
import type { SyncService } from './sync-service.ts';

interface SyncAttemptsBody {
  readonly deviceId: string;
  readonly events: readonly {
    readonly clientEventId: string;
    readonly attemptId: string;
    readonly eventType: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly clientOccurredAt: string;
  }[];
}

const SYNC_ATTEMPTS_BODY_SCHEMA = {
  type: 'object',
  required: ['deviceId', 'events'],
  additionalProperties: false,
  properties: {
    deviceId: { type: 'string', minLength: 1, maxLength: 64 },
    events: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['clientEventId', 'attemptId', 'eventType', 'payload', 'clientOccurredAt'],
        additionalProperties: false,
        properties: {
          clientEventId: { type: 'string', minLength: 1, maxLength: 64 },
          attemptId: { type: 'string', minLength: 1, maxLength: 64 },
          eventType: {
            type: 'string',
            enum: ['ATTEMPT_STARTED', 'RESPONSE_SAVED', 'ATTEMPT_SUBMITTED'],
          },
          payload: { type: 'object' },
          clientOccurredAt: { type: 'string', minLength: 1, maxLength: 64 },
        },
      },
    },
  },
} as const;

const SYNC_ATTEMPTS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['ackedIds', 'rejected'],
  properties: {
    ackedIds: {
      type: 'array',
      items: { type: 'string' },
    },
    rejected: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'reason'],
        properties: {
          id: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
  },
} as const;

/** Register `POST /v1/sync/attempts` for idempotent offline AttemptEvent syncing. */
export function registerSyncRoutes(
  app: ApiAppInstance,
  syncService: SyncService,
  tokenService: TokenService,
): void {
  app.post<{ Body: SyncAttemptsBody }>(
    '/v1/sync/attempts',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: SYNC_ATTEMPTS_BODY_SCHEMA,
        response: {
          200: SYNC_ATTEMPTS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: SyncAttemptsBody }>,
      reply: FastifyReply,
    ): Promise<SyncAttemptsRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await syncService.syncAttempts({
        userId: claims.sub,
        deviceId: request.body.deviceId,
        events: request.body.events,
      });
      void reply.code(200);
      return result;
    },
  );
}
