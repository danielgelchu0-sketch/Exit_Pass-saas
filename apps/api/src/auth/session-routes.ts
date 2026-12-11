import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from './auth-guard.ts';
import type { AuthSessionService, RefreshSessionOutput } from './session-service.ts';
import type { TokenService } from './token-service.ts';

interface RefreshBody {
  readonly refreshToken: string;
  readonly deviceFingerprint: string;
}

interface LogoutBody {
  readonly refreshToken: string;
}

const REFRESH_BODY_SCHEMA = {
  type: 'object',
  required: ['refreshToken', 'deviceFingerprint'],
  additionalProperties: false,
  properties: {
    refreshToken: { type: 'string', minLength: 1, maxLength: 256 },
    deviceFingerprint: { type: 'string', minLength: 1, maxLength: 128 },
  },
} as const;

const REFRESH_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['accessToken', 'refreshToken'],
  properties: {
    accessToken: { type: 'string' },
    refreshToken: { type: 'string' },
  },
} as const;

const LOGOUT_BODY_SCHEMA = {
  type: 'object',
  required: ['refreshToken'],
  additionalProperties: false,
  properties: {
    refreshToken: { type: 'string', minLength: 1, maxLength: 256 },
  },
} as const;

/** Register `POST /v1/auth/refresh` and `POST /v1/auth/logout` routes. */
export function registerSessionRoutes(
  app: ApiAppInstance,
  sessionService: AuthSessionService,
  tokenService: TokenService,
): void {
  app.post<{ Body: RefreshBody }>(
    '/v1/auth/refresh',
    {
      schema: {
        body: REFRESH_BODY_SCHEMA,
        response: {
          200: REFRESH_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: RefreshBody }>,
      reply: FastifyReply,
    ): Promise<RefreshSessionOutput> => {
      const result = await sessionService.refreshSession({
        refreshToken: request.body.refreshToken,
        deviceFingerprint: request.body.deviceFingerprint,
        clientIp: request.ip,
      });
      void reply.code(200);
      return result;
    },
  );

  app.post<{ Body: LogoutBody }>(
    '/v1/auth/logout',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: LOGOUT_BODY_SCHEMA,
      },
    },
    async (request: FastifyRequest<{ Body: LogoutBody }>, reply: FastifyReply): Promise<void> => {
      const claims = authenticateRequest(request, tokenService);
      await sessionService.logoutSession({
        userId: claims.sub,
        deviceId: claims.deviceId,
        refreshToken: request.body.refreshToken,
      });
      await reply.code(204).send();
    },
  );
}
