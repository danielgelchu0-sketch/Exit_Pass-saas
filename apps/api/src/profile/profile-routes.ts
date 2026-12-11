import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { ProfileService, UpdateProfileResult } from './profile-service.ts';

interface UpdateProfileBody {
  readonly displayName?: string | null | undefined;
  readonly disciplineId?: string | undefined;
  readonly institutionId?: string | undefined;
  readonly dataSaverPref?: boolean | undefined;
}

const UPDATE_PROFILE_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    displayName: { type: ['string', 'null'], maxLength: 120 },
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
    institutionId: { type: 'string', minLength: 1, maxLength: 64 },
    dataSaverPref: { type: 'boolean' },
  },
} as const;

const UPDATE_PROFILE_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['user'],
  properties: {
    user: {
      type: 'object',
      required: [
        'id',
        'role',
        'status',
        'displayName',
        'disciplineId',
        'institutionId',
        'freeMocksUsed',
        'dataSaverPref',
        'phone',
      ],
      properties: {
        id: { type: 'string' },
        role: { type: 'string' },
        status: { type: 'string' },
        displayName: { type: ['string', 'null'] },
        disciplineId: { type: ['string', 'null'] },
        institutionId: { type: ['string', 'null'] },
        freeMocksUsed: { type: 'number' },
        dataSaverPref: { type: 'boolean' },
        phone: { type: 'string' },
      },
    },
  },
} as const;

/** Register authenticated `PATCH /v1/me/profile` route. */
export function registerProfileRoutes(
  app: ApiAppInstance,
  profileService: ProfileService,
  tokenService: TokenService,
): void {
  app.patch<{ Body: UpdateProfileBody }>(
    '/v1/me/profile',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: UPDATE_PROFILE_BODY_SCHEMA,
        response: {
          200: UPDATE_PROFILE_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: UpdateProfileBody }>,
      reply: FastifyReply,
    ): Promise<UpdateProfileResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await profileService.updateProfile({
        userId: claims.sub,
        ...(request.body.displayName !== undefined
          ? { displayName: request.body.displayName }
          : {}),
        ...(request.body.disciplineId !== undefined
          ? { disciplineId: request.body.disciplineId }
          : {}),
        ...(request.body.institutionId !== undefined
          ? { institutionId: request.body.institutionId }
          : {}),
        ...(request.body.dataSaverPref !== undefined
          ? { dataSaverPref: request.body.dataSaverPref }
          : {}),
      });
      void reply.code(200);
      return result;
    },
  );
}
