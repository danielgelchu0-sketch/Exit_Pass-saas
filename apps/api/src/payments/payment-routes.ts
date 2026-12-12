import type { FastifyRequest } from 'fastify';
import { AppError } from '@exit-pass/shared';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import { hasChapaSignatureHeader } from './chapa-webhook-signature.ts';
import type { InitializeCheckoutResult } from './payment-repository.ts';
import type { HandleChapaWebhookResult, PaymentService } from './payment-service.ts';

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

const WEBHOOK_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['received'],
  properties: {
    received: { type: 'boolean' },
  },
} as const;

/**
 * Register Chapa checkout initialization (`POST /v1/payments/chapa/initialize`) and
 * hardened webhook (`POST /v1/payments/chapa/webhook`) routes.
 */
export async function registerPaymentRoutes(
  app: ApiAppInstance,
  paymentService: PaymentService,
  tokenService?: TokenService,
): Promise<void> {
  if (tokenService !== undefined) {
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

  await app.register(async (webhookApp: ApiAppInstance): Promise<void> => {
    const rawBodyByRequest = new WeakMap<FastifyRequest, Buffer>();

    webhookApp.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (
        request: FastifyRequest,
        body: Buffer,
        done: (err: Error | null, parsed?: unknown) => void,
      ): void => {
        rawBodyByRequest.set(request, body);
        if (body.length === 0) {
          if (!hasChapaSignatureHeader(request.headers)) {
            done(new AppError('UNAUTHORIZED', 'Missing webhook signature'));
            return;
          }
          done(new AppError('VALIDATION_ERROR', 'Webhook payload must not be empty'));
          return;
        }

        try {
          const parsed: unknown = JSON.parse(body.toString('utf8'));
          done(null, parsed);
        } catch {
          if (!hasChapaSignatureHeader(request.headers)) {
            done(new AppError('UNAUTHORIZED', 'Missing webhook signature'));
            return;
          }
          done(new AppError('VALIDATION_ERROR', 'Invalid JSON webhook payload'));
        }
      },
    );

    webhookApp.post(
      '/v1/payments/chapa/webhook',
      {
        schema: {
          response: {
            200: WEBHOOK_RESPONSE_SCHEMA,
          },
        },
      },
      async (request: FastifyRequest): Promise<HandleChapaWebhookResult> => {
        const rawBody = rawBodyByRequest.get(request);
        if (rawBody === undefined) {
          throw new AppError('VALIDATION_ERROR', 'Raw JSON webhook payload is required');
        }

        return paymentService.handleChapaWebhook({
          rawBody,
          parsedBody: request.body,
          headers: request.headers,
        });
      },
    );
  });
}
