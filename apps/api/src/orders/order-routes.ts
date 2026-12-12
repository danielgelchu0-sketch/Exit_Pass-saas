import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import {
  MAX_LIST_ORDERS_LIMIT,
  type ListMyOrdersRepoResult,
  type OrderStatusDetailResult,
  type OrderSummaryResult,
} from './order-repository.ts';
import type { OrderService } from './order-service.ts';

interface CreateOrderBody {
  readonly productId: string;
  readonly quantity?: number | undefined;
}

interface OrderParams {
  readonly orderId: string;
}

interface ListOrdersQuery {
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}

const ORDER_STATUS_ENUM = ['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'DISPUTED'] as const;
const PAYMENT_STATUS_ENUM = [
  'INITIATED',
  'VERIFIED_PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDED',
] as const;
const ENTITLEMENT_STATUS_ENUM = ['PENDING', 'ACTIVE', 'EXPIRED', 'REFUNDED', 'REVOKED'] as const;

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
      enum: ORDER_STATUS_ENUM,
    },
    totalAmountMinor: { type: 'integer' },
    taxAmountMinor: { type: 'integer' },
    currency: { type: 'string' },
    expiresAt: { type: 'string' },
    createdAt: { type: 'string' },
  },
} as const;

const ORDER_PARAMS_SCHEMA = {
  type: 'object',
  required: ['orderId'],
  properties: {
    orderId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const GET_ORDER_STATUS_RESPONSE_SCHEMA = {
  type: 'object',
  required: [
    'orderId',
    'productId',
    'productName',
    'status',
    'totalAmountMinor',
    'currency',
    'txRef',
    'paymentStatus',
    'entitlementStatus',
    'entitlementValidUntil',
    'paidAt',
    'expiresAt',
    'createdAt',
  ],
  properties: {
    orderId: { type: 'string' },
    productId: { type: 'string' },
    productName: { type: 'string' },
    status: { type: 'string', enum: ORDER_STATUS_ENUM },
    totalAmountMinor: { type: 'integer' },
    currency: { type: 'string' },
    txRef: { type: ['string', 'null'] },
    paymentStatus: { type: ['string', 'null'], enum: [...PAYMENT_STATUS_ENUM, null] },
    entitlementStatus: { type: ['string', 'null'], enum: [...ENTITLEMENT_STATUS_ENUM, null] },
    entitlementValidUntil: { type: ['string', 'null'] },
    paidAt: { type: ['string', 'null'] },
    expiresAt: { type: 'string' },
    createdAt: { type: 'string' },
  },
} as const;

const LIST_MY_ORDERS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: MAX_LIST_ORDERS_LIMIT },
    cursor: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const LIST_MY_ORDERS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['orders', 'nextCursor'],
  properties: {
    orders: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'orderId',
          'productId',
          'productName',
          'status',
          'totalAmountMinor',
          'currency',
          'txRef',
          'paymentStatus',
          'paidAt',
          'expiresAt',
          'createdAt',
        ],
        properties: {
          orderId: { type: 'string' },
          productId: { type: 'string' },
          productName: { type: 'string' },
          status: { type: 'string', enum: ORDER_STATUS_ENUM },
          totalAmountMinor: { type: 'integer' },
          currency: { type: 'string' },
          txRef: { type: ['string', 'null'] },
          paymentStatus: { type: ['string', 'null'], enum: [...PAYMENT_STATUS_ENUM, null] },
          paidAt: { type: ['string', 'null'] },
          expiresAt: { type: 'string' },
          createdAt: { type: 'string' },
        },
      },
    },
    nextCursor: { type: ['string', 'null'] },
  },
} as const;

/** Register authenticated order creation, status polling, and order history routes. */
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

  app.get<{ Querystring: ListOrdersQuery }>(
    '/v1/orders/me',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        querystring: LIST_MY_ORDERS_QUERY_SCHEMA,
        response: {
          200: LIST_MY_ORDERS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: ListOrdersQuery }>,
      reply: FastifyReply,
    ): Promise<ListMyOrdersRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await orderService.listMyOrders({
        userId: claims.sub,
        ...(request.query.limit !== undefined ? { limit: request.query.limit } : {}),
        ...(request.query.cursor !== undefined ? { cursor: request.query.cursor } : {}),
      });

      void reply.code(200);
      return result;
    },
  );

  app.get<{ Params: OrderParams }>(
    '/v1/orders/:orderId',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: ORDER_PARAMS_SCHEMA,
        response: {
          200: GET_ORDER_STATUS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: OrderParams }>,
      reply: FastifyReply,
    ): Promise<OrderStatusDetailResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await orderService.getOrderById({
        userId: claims.sub,
        orderId: request.params.orderId,
      });

      void reply.code(200);
      return result;
    },
  );
}
