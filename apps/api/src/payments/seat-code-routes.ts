import type { FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { SeatCodeRepository } from './seat-code-repository.ts';
import { hashSeatCode } from './seat-code-hash.ts';

interface RedeemCodeBody {
  readonly code: string;
}

const REDEEM_CODE_BODY_SCHEMA = {
  type: 'object',
  required: ['code'],
  additionalProperties: false,
  properties: {
    code: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

export async function registerSeatCodeRoutes(
  app: ApiAppInstance,
  seatCodeRepository: SeatCodeRepository,
  tokenService: TokenService,
): Promise<void> {
  app.post<{ Body: RedeemCodeBody }>(
    '/v1/payments/redeem-code',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: REDEEM_CODE_BODY_SCHEMA,
      },
    },
    async (request: FastifyRequest<{ Body: RedeemCodeBody }>) => {
      const claims = authenticateRequest(request, tokenService);
      const seatCode = await seatCodeRepository.findSeatCodeByHash(hashSeatCode(request.body.code));
      if (!seatCode) {
        throw new Error('SEAT_CODE_NOT_FOUND');
      }
      if (seatCode.status !== 'ACTIVE') {
        throw new Error('SEAT_CODE_ALREADY_USED');
      }
      const result = await seatCodeRepository.redeemSeatCodeAndGrantEntitlement({
        userId: claims.sub,
        rawCode: request.body.code,
      });
      return { unlocked: true, entitlement: result.entitlement };
    },
  );
}