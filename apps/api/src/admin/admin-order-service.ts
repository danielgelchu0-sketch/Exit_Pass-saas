import type { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import type { Logger } from 'pino';
import { UUID_PATTERN } from '@exit-pass/content-schema';
import { AppError, normalizeEthiopianPhone } from '@exit-pass/shared';
import { assertSingleOperatorAdmin } from '../auth/auth-guard.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { PaymentService, VerifyPaymentOutcome } from '../payments/payment-service.ts';
import {
  DEFAULT_ADMIN_READ_RATE_LIMIT_PER_MIN,
  DEFAULT_ADMIN_WRITE_RATE_LIMIT_PER_MIN,
  type AdminContext,
} from './admin-catalog-service.ts';
import type {
  AdminOrderDetailRecord,
  AdminOrderRepository,
  AdminOrderSummaryRecord,
} from './admin-order-repository.ts';

export const DEFAULT_ADMIN_ORDER_LIST_LIMIT = 25;
export const MAX_ADMIN_ORDER_LIST_LIMIT = 100;

const VALID_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDED',
  'DISPUTED',
]);

export interface ListAdminOrdersInput {
  readonly q?: string | undefined;
  readonly status?: string | undefined;
  readonly limit?: number | undefined;
}

export type AdminOrderReverifyOutcome =
  VerifyPaymentOutcome | 'already_settled' | 'no_payment_attempts' | 'no_initiated_payment';

export interface AdminOrderReverifyResult {
  readonly orderStatus: OrderStatus;
  readonly paymentStatus: PaymentStatus | null;
  readonly verifiedAt: string | null;
  readonly outcome: AdminOrderReverifyOutcome;
  readonly txRef: string | null;
}

export interface AdminOrderService {
  listOrders(
    ctx: AdminContext,
    input?: ListAdminOrdersInput,
  ): Promise<readonly AdminOrderSummaryRecord[]>;
  getOrderDetail(ctx: AdminContext, orderId: string): Promise<AdminOrderDetailRecord>;
  reverifyOrder(ctx: AdminContext, orderId: string): Promise<AdminOrderReverifyResult>;
}

export interface AdminOrderServiceDeps {
  readonly repository: AdminOrderRepository;
  readonly paymentService: Pick<PaymentService, 'verifyAndProcessPayment'>;
  readonly readRateLimiter?: VerifyRateLimiter | undefined;
  readonly writeRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function assertUuid(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a UUID string`);
  }
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function parseOrderStatusFilter(rawStatus: string | undefined): OrderStatus | undefined {
  if (rawStatus === undefined || rawStatus.trim().length === 0) {
    return undefined;
  }
  const normalized = rawStatus.trim().toUpperCase() as OrderStatus;
  if (!VALID_ORDER_STATUSES.has(normalized)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid order status filter');
  }
  return normalized;
}

function parseLimit(rawLimit: number | undefined): number {
  if (rawLimit === undefined) {
    return DEFAULT_ADMIN_ORDER_LIST_LIMIT;
  }
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_ADMIN_ORDER_LIST_LIMIT) {
    throw new AppError(
      'VALIDATION_ERROR',
      `limit must be an integer between 1 and ${MAX_ADMIN_ORDER_LIST_LIMIT}`,
    );
  }
  return rawLimit;
}

function summarizeOrderState(detail: AdminOrderDetailRecord): Prisma.InputJsonValue {
  return {
    orderStatus: detail.order.status,
    paidAt: detail.order.paidAt,
    payments: detail.payments.map((p) => ({
      txRef: p.txRef,
      status: p.status,
      verifiedAt: p.verifiedAt,
    })),
    entitlementStatuses: detail.entitlements.map((e) => e.status),
  };
}

/**
 * Single-operator Admin Order Lookup & Manual Chapa Re-Verification service (`FR-023`).
 */
export function createAdminOrderService(deps: AdminOrderServiceDeps): AdminOrderService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const readRateLimiter =
    deps.readRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_READ_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const writeRateLimiter =
    deps.writeRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_WRITE_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  function enforceReadAccess(ctx: AdminContext): Date {
    assertSingleOperatorAdmin(ctx.actorRole);
    const now = nowFn();
    const limit = readRateLimiter.consume(ctx.actorUserId, now);
    if (!limit.allowed) {
      throw new AppError('RATE_LIMITED', 'Admin read rate limit exceeded; retry shortly', {
        retryAfterSec: limit.retryAfterSec,
      });
    }
    return now;
  }

  function enforceWriteAccess(ctx: AdminContext): Date {
    assertSingleOperatorAdmin(ctx.actorRole);
    const now = nowFn();
    const limit = writeRateLimiter.consume(ctx.actorUserId, now);
    if (!limit.allowed) {
      throw new AppError('RATE_LIMITED', 'Admin write rate limit exceeded; retry shortly', {
        retryAfterSec: limit.retryAfterSec,
      });
    }
    return now;
  }

  return {
    async listOrders(
      ctx: AdminContext,
      input: ListAdminOrdersInput = {},
    ): Promise<readonly AdminOrderSummaryRecord[]> {
      enforceReadAccess(ctx);

      const trimmedQuery = input.q?.trim();
      if (trimmedQuery !== undefined && trimmedQuery.length > 80) {
        throw new AppError('VALIDATION_ERROR', 'Search query must be 80 characters or fewer');
      }

      const normalizedPhone =
        trimmedQuery !== undefined && trimmedQuery.length > 0
          ? (normalizeEthiopianPhone(trimmedQuery) ?? undefined)
          : undefined;
      const isUuidQuery =
        trimmedQuery !== undefined && trimmedQuery.length > 0
          ? UUID_PATTERN.test(trimmedQuery)
          : false;
      const status = parseOrderStatusFilter(input.status);
      const limit = parseLimit(input.limit);

      return deps.repository.listOrders({
        ...(trimmedQuery !== undefined && trimmedQuery.length > 0 ? { query: trimmedQuery } : {}),
        ...(normalizedPhone !== undefined ? { normalizedPhone } : {}),
        ...(isUuidQuery ? { isUuidQuery } : {}),
        ...(status !== undefined ? { status } : {}),
        limit,
      });
    },

    async getOrderDetail(ctx: AdminContext, orderId: string): Promise<AdminOrderDetailRecord> {
      enforceReadAccess(ctx);
      const validOrderId = assertUuid(orderId, 'orderId');
      const detail = await deps.repository.getOrderDetail(validOrderId);
      if (detail === null) {
        throw new AppError('NOT_FOUND', 'Order not found');
      }
      return detail;
    },

    async reverifyOrder(ctx: AdminContext, orderId: string): Promise<AdminOrderReverifyResult> {
      enforceWriteAccess(ctx);
      const validOrderId = assertUuid(orderId, 'orderId');

      const before = await deps.repository.getOrderDetail(validOrderId);
      if (before === null) {
        throw new AppError('NOT_FOUND', 'Order not found');
      }

      const beforeSnapshot = summarizeOrderState(before);
      const initiatedPayments = before.payments.filter((p) => p.status === 'INITIATED');

      let outcome: AdminOrderReverifyOutcome;
      let checkedTxRef: string | null = null;

      if (before.payments.length === 0) {
        outcome = 'no_payment_attempts';
      } else if (before.order.status !== 'PENDING') {
        outcome = 'already_settled';
        const verified = before.payments.find((p) => p.status === 'VERIFIED_PAID');
        checkedTxRef = (verified ?? before.payments[0])?.txRef ?? null;
      } else if (initiatedPayments.length === 0) {
        outcome = 'no_initiated_payment';
        checkedTxRef = before.payments[0]?.txRef ?? null;
      } else {
        outcome = 'pending';
        for (const payment of initiatedPayments) {
          checkedTxRef = payment.txRef;
          const verifyResult = await deps.paymentService.verifyAndProcessPayment(payment.txRef);

          if (verifyResult.outcome === 'verification_deferred') {
            if (verifyResult.deferredReason === 'GATEWAY_TIMEOUT') {
              await deps.repository.recordOrderReverifyAudit({
                actorUserId: ctx.actorUserId,
                orderId: validOrderId,
                action: 'ADMIN_ORDER_REVERIFY_TIMEOUT',
                beforeJson: beforeSnapshot,
                afterJson: {
                  txRef: payment.txRef,
                  deferredReason: 'GATEWAY_TIMEOUT',
                },
              });
              throw new AppError('GATEWAY_TIMEOUT', 'Chapa verification timed out; please retry');
            }
            if (verifyResult.deferredReason === 'SERVICE_UNAVAILABLE') {
              await deps.repository.recordOrderReverifyAudit({
                actorUserId: ctx.actorUserId,
                orderId: validOrderId,
                action: 'ADMIN_ORDER_REVERIFY_UNAVAILABLE',
                beforeJson: beforeSnapshot,
                afterJson: {
                  txRef: payment.txRef,
                  deferredReason: 'SERVICE_UNAVAILABLE',
                },
              });
              throw new AppError(
                'SERVICE_UNAVAILABLE',
                'Chapa verification is temporarily unavailable',
              );
            }
            outcome = 'verification_deferred';
            continue;
          }

          outcome = verifyResult.outcome;
          if (
            verifyResult.outcome === 'activated' ||
            verifyResult.outcome === 'failed' ||
            verifyResult.outcome === 'disputed' ||
            verifyResult.outcome === 'already_processed'
          ) {
            break;
          }
        }
      }

      const after = await deps.repository.getOrderDetail(validOrderId);
      if (after === null) {
        throw new AppError('NOT_FOUND', 'Order not found');
      }

      const primaryPayment =
        after.payments.find((p) => p.status === 'VERIFIED_PAID') ?? after.payments[0] ?? null;

      await deps.repository.recordOrderReverifyAudit({
        actorUserId: ctx.actorUserId,
        orderId: validOrderId,
        action: 'ADMIN_ORDER_REVERIFIED',
        beforeJson: beforeSnapshot,
        afterJson: {
          outcome,
          checkedTxRef,
          after: summarizeOrderState(after),
        },
      });

      deps.logger?.info(
        {
          event: 'admin_order_reverified',
          actorUserId: ctx.actorUserId,
          orderId: validOrderId,
          txRef: checkedTxRef,
          outcome,
          orderStatus: after.order.status,
        },
        'admin_order_reverified',
      );

      return {
        orderStatus: after.order.status,
        paymentStatus: primaryPayment?.status ?? null,
        verifiedAt: primaryPayment?.verifiedAt ?? null,
        outcome,
        txRef: checkedTxRef ?? primaryPayment?.txRef ?? null,
      };
    },
  };
}
