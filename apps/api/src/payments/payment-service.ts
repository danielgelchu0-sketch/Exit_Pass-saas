import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { ChapaGateway } from './chapa-gateway.ts';
import type { InitializeCheckoutResult, PaymentRepository } from './payment-repository.ts';

export const DEFAULT_PAYMENT_INIT_RATE_LIMIT_PER_HOUR = 10;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface InitializeChapaInput {
  readonly userId: string;
  readonly orderId: string;
  readonly returnUrl: string;
}

export interface PaymentService {
  initializeChapaCheckout(input: InitializeChapaInput): Promise<InitializeCheckoutResult>;
}

export interface PaymentServiceDeps {
  readonly repository: PaymentRepository;
  readonly chapaGateway: ChapaGateway;
  readonly allowedReturnOrigins: readonly string[];
  readonly initRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function validateReturnUrl(rawUrl: string, allowedOrigins: ReadonlySet<string>): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Invalid returnUrl format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('VALIDATION_ERROR', 'returnUrl must use http:// or https://');
  }

  if (!allowedOrigins.has(parsed.origin)) {
    throw new AppError('VALIDATION_ERROR', 'returnUrl origin is not allowed');
  }

  return parsed.toString();
}

export function createPaymentService(deps: PaymentServiceDeps): PaymentService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const allowedOrigins = new Set(deps.allowedReturnOrigins);
  const initRateLimiter =
    deps.initRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_PAYMENT_INIT_RATE_LIMIT_PER_HOUR,
      windowSec: 3600,
    });

  return {
    async initializeChapaCheckout(input: InitializeChapaInput): Promise<InitializeCheckoutResult> {
      const now = nowFn();
      const rateCheck = initRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many checkout attempts; please wait and try again',
          { retryAfterSec: rateCheck.retryAfterSec },
        );
      }

      const orderId = input.orderId.trim();
      if (!UUID_PATTERN.test(orderId)) {
        throw new AppError('VALIDATION_ERROR', 'Invalid orderId format');
      }

      const returnUrl = validateReturnUrl(input.returnUrl, allowedOrigins);

      const reserved = await deps.repository.reservePaymentAttempt({
        userId: input.userId,
        orderId,
        now,
      });

      if (reserved.kind === 'reused') {
        deps.logger?.info(
          {
            event: 'chapa_checkout_reused',
            orderId,
            userId: input.userId,
            txRef: reserved.result.txRef,
          },
          'chapa_checkout_reused',
        );
        return reserved.result;
      }

      try {
        const gatewayResult = await deps.chapaGateway.initializeCheckout({
          txRef: reserved.txRef,
          amountMinor: reserved.expectedAmountMinor,
          currency: reserved.currency,
          returnUrl,
          firstName: reserved.customerFirstName,
          lastName: reserved.customerLastName,
          ...(reserved.phoneNumber !== undefined ? { phoneNumber: reserved.phoneNumber } : {}),
          productTitle: reserved.productName,
        });

        const saved = await deps.repository.saveCheckoutUrl(
          reserved.paymentId,
          gatewayResult.checkoutUrl,
        );

        deps.logger?.info(
          {
            event: 'chapa_checkout_initialized',
            orderId,
            userId: input.userId,
            txRef: saved.txRef,
            amountMinor: reserved.expectedAmountMinor,
            currency: reserved.currency,
            provider: deps.chapaGateway.providerName,
          },
          'chapa_checkout_initialized',
        );

        return saved;
      } catch (err: unknown) {
        try {
          await deps.repository.markPaymentInitFailed(reserved.paymentId);
        } catch (cleanupErr: unknown) {
          deps.logger?.error(
            {
              event: 'chapa_payment_init_cleanup_failed',
              paymentId: reserved.paymentId,
              txRef: reserved.txRef,
              message: cleanupErr instanceof Error ? cleanupErr.message : 'Unknown error',
            },
            'chapa_payment_init_cleanup_failed',
          );
        }
        throw err;
      }
    },
  };
}
