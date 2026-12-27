import type { FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateAdminRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { SeatCodeRepository } from '../payments/seat-code-repository.ts';

interface GenerateBody {
  readonly count: number;
  readonly disciplineId?: string;
  readonly examSittingId?: string;
  readonly expiresInDays?: number;
}

const GENERATE_BODY_SCHEMA = {
  type: 'object',
  required: ['count'],
  additionalProperties: false,
  properties: {
    count: { type: 'integer', minimum: 1, maximum: 100 },
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
    examSittingId: { type: 'string', minLength: 1, maxLength: 64 },
    expiresInDays: { type: 'integer', minimum: 1, maximum: 365 },
  },
} as const;

export async function registerAdminSeatCodeRoutes(
  app: ApiAppInstance,
  seatCodeRepository: SeatCodeRepository,
  tokenService: TokenService,
): Promise<void> {
  const adminGuard = async (request: FastifyRequest): Promise<void> => {
    authenticateAdminRequest(request, tokenService);
  };

  app.post<{ Body: GenerateBody }>(
    '/v1/admin/seat-codes/generate',
    {
      preValidation: adminGuard,
      schema: {
        body: GENERATE_BODY_SCHEMA,
      },
    },
    async (request: FastifyRequest<{ Body: GenerateBody }>) => {
      const claims = authenticateAdminRequest(request, tokenService);
      const result = await seatCodeRepository.createGroupPurchaseWithSeatCodes({
        adminUserId: claims.sub,
        count: request.body.count,
        ...(request.body.disciplineId !== undefined
          ? { disciplineId: request.body.disciplineId }
          : {}),
        ...(request.body.examSittingId !== undefined
          ? { examSittingId: request.body.examSittingId }
          : {}),
        ...(request.body.expiresInDays !== undefined
          ? { expiresInDays: request.body.expiresInDays }
          : {}),
      });
      return { groupPurchaseId: result.groupPurchaseId, codes: result.codes };
    },
  );
}
