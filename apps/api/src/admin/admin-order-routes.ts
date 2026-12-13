import type { FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateAdminRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { AdminOrderDetailRecord, AdminOrderSummaryRecord } from './admin-order-repository.ts';
import {
  MAX_ADMIN_ORDER_LIST_LIMIT,
  type AdminOrderReverifyResult,
  type AdminOrderService,
} from './admin-order-service.ts';

interface OrdersQuery {
  readonly q?: string | undefined;
  readonly status?: string | undefined;
  readonly limit?: number | undefined;
}

interface OrderParams {
  readonly orderId: string;
}

const ORDER_STATUS_ENUM = ['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'DISPUTED'] as const;

const UUID_PARAM_SCHEMA = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
} as const;

const ORDERS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 80 },
    status: { type: 'string', enum: ORDER_STATUS_ENUM },
    limit: { type: 'integer', minimum: 1, maximum: MAX_ADMIN_ORDER_LIST_LIMIT },
  },
} as const;

const ORDER_PARAMS_SCHEMA = {
  type: 'object',
  required: ['orderId'],
  additionalProperties: false,
  properties: {
    orderId: UUID_PARAM_SCHEMA,
  },
} as const;

const REVERIFY_BODY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
} as const;

/**
 * Register single-operator `/v1/admin/orders*` endpoints (`SUPER_ADMIN` / `OPS_ADMIN` only,
 * `FR-023`, `P7-03`).
 */
export function registerAdminOrderRoutes(
  app: ApiAppInstance,
  adminOrderService: AdminOrderService,
  tokenService: TokenService,
): void {
  const adminGuard = async (request: FastifyRequest): Promise<void> => {
    authenticateAdminRequest(request, tokenService);
  };

  app.get<{ Querystring: OrdersQuery }>(
    '/v1/admin/orders',
    {
      preValidation: adminGuard,
      schema: {
        querystring: ORDERS_QUERY_SCHEMA,
      },
    },
    async (
      request: FastifyRequest<{ Querystring: OrdersQuery }>,
    ): Promise<{ readonly orders: readonly AdminOrderSummaryRecord[] }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const orders = await adminOrderService.listOrders(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.query,
      );
      return { orders };
    },
  );

  app.get<{ Params: OrderParams }>(
    '/v1/admin/orders/:orderId',
    {
      preValidation: adminGuard,
      schema: {
        params: ORDER_PARAMS_SCHEMA,
      },
    },
    async (request: FastifyRequest<{ Params: OrderParams }>): Promise<AdminOrderDetailRecord> => {
      const claims = authenticateAdminRequest(request, tokenService);
      return adminOrderService.getOrderDetail(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.orderId,
      );
    },
  );

  app.post<{ Params: OrderParams }>(
    '/v1/admin/orders/:orderId/reverify',
    {
      preValidation: adminGuard,
      schema: {
        params: ORDER_PARAMS_SCHEMA,
        body: REVERIFY_BODY_SCHEMA,
      },
    },
    async (request: FastifyRequest<{ Params: OrderParams }>): Promise<AdminOrderReverifyResult> => {
      const claims = authenticateAdminRequest(request, tokenService);
      return adminOrderService.reverifyOrder(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.orderId,
      );
    },
  );
}
