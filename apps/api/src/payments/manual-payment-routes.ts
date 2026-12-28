import type { FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import { authenticateAdminRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { ManualPaymentRepository } from './manual-payment-repository.ts';

interface SubmitBody {
  readonly disciplineId?: string;
  readonly method: 'TELEBIRR' | 'CBE';
  readonly transactionRef: string;
  readonly amountEtb: number;
}

interface RejectBody {
  readonly reason?: string;
}

interface PaymentParams {
  readonly paymentId: string;
}

export async function registerManualPaymentRoutes(
  app: ApiAppInstance,
  manualPaymentRepository: ManualPaymentRepository,
  tokenService: TokenService,
): Promise<void> {
  app.post<{ Body: SubmitBody }>(
    '/v1/payments/manual-submit',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
    },
    async (request: FastifyRequest<{ Body: SubmitBody }>) => {
      const claims = authenticateRequest(request, tokenService);
      const result = await manualPaymentRepository.submitManualPayment({
        userId: claims.sub,
        disciplineId: request.body.disciplineId as never,
        method: request.body.method,
        transactionRef: request.body.transactionRef,
        amountEtb: request.body.amountEtb,
      });
      return { submitted: true, payment: result };
    },
  );

  const adminGuard = async (request: FastifyRequest): Promise<void> => {
    authenticateAdminRequest(request, tokenService);
  };

  app.get(
    '/v1/admin/payments/stats',
    {
      preValidation: adminGuard,
    },
    async () => manualPaymentRepository.getAdminStats(),
  );

  app.get(
    '/v1/admin/payments/pending',
    {
      preValidation: adminGuard,
    },
    async () => {
      const payments = await manualPaymentRepository.listPendingManualPayments();
      return { payments };
    },
  );

  app.post<{ Params: PaymentParams }>(
    '/v1/admin/payments/:paymentId/approve',
    {
      preValidation: adminGuard,
    },
    async (request: FastifyRequest<{ Params: PaymentParams }>) => {
      const claims = authenticateAdminRequest(request, tokenService);
      const result = await manualPaymentRepository.approveManualPayment({
        paymentId: request.params.paymentId,
        adminUserId: claims.sub,
      });
      return { approved: true, entitlement: result.entitlementId };
    },
  );

  app.post<{ Params: PaymentParams; Body: RejectBody }>(
    '/v1/admin/payments/:paymentId/reject',
    {
      preValidation: adminGuard,
    },
    async (request: FastifyRequest<{ Params: PaymentParams; Body: RejectBody }>) => {
      const claims = authenticateAdminRequest(request, tokenService);
      await manualPaymentRepository.rejectManualPayment({
        paymentId: request.params.paymentId,
        adminUserId: claims.sub,
        reason: request.body?.reason as never,
      });
      return { rejected: true };
    },
  );
}
