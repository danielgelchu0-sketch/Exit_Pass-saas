import type { FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { InitializeCheckoutResult } from './payment-repository.ts';
import type { PaymentService } from './payment-service.ts';

interface InitializeChapaBody {
  readonly orderId: string;
  readonly returnUrl: string;
}

const INITIALIZE_CHAPA_BODY_SCHEMA = {
  type: 'object',
  required: ['orderId', 'returnUrl'],
  additionalProperties: false,
  properties: {
    orderId: { type: 'string', minLength: 1, maxLength: 64 },
    returnUrl: { type: 'string', minLength: 1, maxLength: 512 },
  },
} as const;

const INITIALIZE_CHAPA_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['txRef', 'checkoutUrl', 'paymentStatus'],
  properties: {
    txRef: { type: 'string' },
    checkoutUrl: { type: 'string' },
    paymentStatus: {
      type: 'string',
      enum: ['INITIATED', 'VERIFIED_PAID', 'FAILED', 'EXPIRED', 'REFUNDED'],
    },
  },
} as const;

/** Register Chapa checkout initialization route (`POST /v1/payments/chapa/initialize`). */
export function registerPaymentRoutes(
  app: ApiAppInstance,
  paymentService: PaymentService,
  tokenService: TokenService,
): void {
  app.post<{ Body: InitializeChapaBody }>(
    '/v1/payments/chapa/initialize',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: INITIALIZE_CHAPA_BODY_SCHEMA,
        response: {
          200: INITIALIZE_CHAPA_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: InitializeChapaBody }>,
    ): Promise<InitializeCheckoutResult> => {
      const claims = authenticateRequest(request, tokenService);

      return paymentService.initializeChapaCheckout({
        userId: claims.sub,
        orderId: request.body.orderId,
        returnUrl: request.body.returnUrl,
      });
    },
  );
}
