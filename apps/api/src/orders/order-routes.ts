import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { OrderSummaryResult } from './order-repository.ts';
import type { OrderService } from './order-service.ts';

interface CreateOrderBody {
  readonly productId: string;
  readonly quantity?: number | undefined;
}

const CREATE_ORDER_BODY_SCHEMA = {
  type: 'object',
  required: ['productId'],
  // Deliberately allow unknown client-supplied fields (e.g. price/amount/currency) so the
  // server ignores them and computes totals strictly from DB PriceVersion.amountMinor (FR-008).
  additionalProperties: true,
  properties: {
    productId: { type: 'string', minLength: 1, maxLength: 64 },
    quantity: { type: 'integer', minimum: 1, maximum: 10 },
  },
} as const;

const CREATE_ORDER_RESPONSE_SCHEMA = {
  type: 'object',
  required: [
    'orderId',
    'productId',
    'priceVersionId',
    'quantity',
    'status',
    'totalAmountMinor',
    'taxAmountMinor',
    'currency',
    'expiresAt',
    'createdAt',
  ],
  properties: {
    orderId: { type: 'string' },
    productId: { type: 'string' },
    priceVersionId: { type: 'string' },
    quantity: { type: 'integer' },
    status: {
      type: 'string',
      enum: ['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'DISPUTED'],
    },
    totalAmountMinor: { type: 'integer' },
    taxAmountMinor: { type: 'integer' },
    currency: { type: 'string' },
    expiresAt: { type: 'string' },
    createdAt: { type: 'string' },
  },
} as const;

/** Register authenticated order creation route (`POST /v1/orders`). */
export function registerOrderRoutes(
  app: ApiAppInstance,
  orderService: OrderService,
  tokenService: TokenService,
): void {
  app.post<{ Body: CreateOrderBody }>(
    '/v1/orders',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: CREATE_ORDER_BODY_SCHEMA,
        response: {
          201: CREATE_ORDER_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: CreateOrderBody }>,
      reply: FastifyReply,
    ): Promise<OrderSummaryResult> => {
      const claims = authenticateRequest(request, tokenService);
      const rawHeader = request.headers['idempotency-key'];
      const idempotencyKey = typeof rawHeader === 'string' ? rawHeader : undefined;

      const result = await orderService.createOrder({
        userId: claims.sub,
        productId: request.body.productId,
        ...(request.body.quantity !== undefined ? { quantity: request.body.quantity } : {}),
        idempotencyKey,
      });

      void reply.code(201);
      return result;
    },
  );
}
