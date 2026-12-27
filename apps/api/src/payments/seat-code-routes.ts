import type { FastifyRequest } from 'fastify';
import { AppError } from '@exit-pass/shared';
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
        throw new AppError('NOT_FOUND', 'Seat code was not found.');
      }
      if (seatCode.status !== 'ACTIVE') {
        throw new AppError('CONFLICT', 'This seat code has already been used or revoked.');
      }
      const result = await seatCodeRepository.redeemSeatCodeAndGrantEntitlement({
        userId: claims.sub,
        rawCode: request.body.code,
      });
      return { unlocked: true, entitlement: result.entitlement };
    },
  );
}