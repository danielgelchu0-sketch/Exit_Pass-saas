import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { GetMyEntitlementsRepoResult } from './entitlement-repository.ts';
import type { EntitlementService } from './entitlement-service.ts';

const ENTITLEMENT_ITEM_SCHEMA = {
  type: 'object',
  required: [
    'id',
    'examSittingId',
    'examSittingCode',
    'examSittingLabel',
    'passMarkPercent',
    'sourceType',
    'sourceOrderId',
    'status',
    'validFrom',
    'validUntil',
  ],
  properties: {
    id: { type: 'string' },
    examSittingId: { type: 'string' },
    examSittingCode: { type: 'string' },
    examSittingLabel: { type: 'string' },
    passMarkPercent: { type: 'integer' },
    sourceType: { type: 'string', enum: ['DIRECT_ORDER', 'SEAT_REDEMPTION', 'ADMIN_GRANT'] },
    sourceOrderId: { type: ['string', 'null'] },
    status: { type: 'string', enum: ['PENDING', 'ACTIVE', 'EXPIRED', 'REFUNDED', 'REVOKED'] },
    validFrom: { type: 'string' },
    validUntil: { type: 'string' },
  },
} as const;

const ENTITLEMENTS_ME_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['active', 'expired', 'freeMocksRemaining', 'freeTutorRemaining'],
  properties: {
    active: { type: 'array', items: ENTITLEMENT_ITEM_SCHEMA },
    expired: { type: 'array', items: ENTITLEMENT_ITEM_SCHEMA },
    freeMocksRemaining: { type: 'integer' },
    freeTutorRemaining: { type: 'integer' },
  },
} as const;

/** Register authenticated entitlement inspection route (`GET /v1/entitlements/me`). */
export function registerEntitlementRoutes(
  app: ApiAppInstance,
  entitlementService: EntitlementService,
  tokenService: TokenService,
): void {
  app.get(
    '/v1/entitlements/me',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        response: {
          200: ENTITLEMENTS_ME_RESPONSE_SCHEMA,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply): Promise<GetMyEntitlementsRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await entitlementService.getMyEntitlements(claims.sub);
      void reply.code(200);
      return result;
    },
  );
}
