import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { OrderRepository, OrderSummaryResult } from './order-repository.ts';

export const DEFAULT_ORDERS_RATE_LIMIT_PER_HOUR = 10;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CreateOrderInput {
  readonly userId: string;
  readonly productId: string;
  readonly quantity?: number | undefined;
  readonly idempotencyKey: string | undefined;
}

export interface OrderService {
  createOrder(input: CreateOrderInput): Promise<OrderSummaryResult>;
}

export interface OrderServiceDeps {
  readonly repository: OrderRepository;
  readonly createRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

export function createOrderService(deps: OrderServiceDeps): OrderService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const createRateLimiter =
    deps.createRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ORDERS_RATE_LIMIT_PER_HOUR,
      windowSec: 3600,
    });

  return {
    async createOrder(input: CreateOrderInput): Promise<OrderSummaryResult> {
      const now = nowFn();
      const rateCheck = createRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many order attempts; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const rawIdempotencyKey = input.idempotencyKey?.trim() ?? '';
      if (rawIdempotencyKey.length === 0 || rawIdempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Idempotency-Key header is required (1-${MAX_IDEMPOTENCY_KEY_LENGTH} characters)`,
        );
      }

      const productId = input.productId.trim();
      if (!UUID_PATTERN.test(productId)) {
        throw new AppError('VALIDATION_ERROR', 'Invalid productId format');
      }

      const quantity = input.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity !== 1) {
        throw new AppError('VALIDATION_ERROR', 'quantity must be 1 for a Season Pass order');
      }

      const order = await deps.repository.createOrder({
        userId: input.userId,
        productId,
        quantity,
        idempotencyKey: rawIdempotencyKey,
        now,
      });

      deps.logger?.info(
        {
          event: 'order_created',
          orderId: order.orderId,
          userId: input.userId,
          productId: order.productId,
          priceVersionId: order.priceVersionId,
          totalAmountMinor: order.totalAmountMinor,
          currency: order.currency,
          status: order.status,
        },
        'order_created',
      );

      return order;
    },
  };
}
