import type { IncomingHttpHeaders } from 'node:http';
import type { Logger } from 'pino';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import { PAYMENT_NOT_LIVE_YET_MESSAGE } from './payments-liveness.ts';
import type { ChapaGateway, ChapaVerifyResult } from './chapa-gateway.ts';
import { sanitizeWebhookHeaders, verifyChapaWebhookSignature } from './chapa-webhook-signature.ts';
import type {
  InitializeCheckoutResult,
  PaymentRepository,
  PaymentVerificationTarget,
} from './payment-repository.ts';

export const DEFAULT_PAYMENT_INIT_RATE_LIMIT_PER_HOUR = 10;
export const DEFAULT_PAYMENT_WEBHOOK_RATE_LIMIT_PER_MIN = 120;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TX_REF_LENGTH = 80;

export interface InitializeChapaInput {
  readonly userId: string;
  readonly orderId: string;
  readonly returnUrl: string;
}

export interface HandleChapaWebhookInput {
  readonly rawBody: Buffer;
  readonly parsedBody: unknown;
  readonly headers: IncomingHttpHeaders;
}

export interface HandleChapaWebhookResult {
  readonly received: true;
}

export type VerifyPaymentOutcome =
  | 'activated'
  | 'already_processed'
  | 'pending'
  | 'failed'
  | 'disputed'
  | 'not_found'
  | 'verification_deferred'
  | 'not_live';

export type VerifyDeferredReason = 'GATEWAY_TIMEOUT' | 'SERVICE_UNAVAILABLE' | 'NOT_FOUND';

export interface VerifyPaymentOptions {
  readonly existingTarget?: PaymentVerificationTarget | undefined;
  readonly eventId?: string | undefined;
}

export interface VerifyPaymentResult {
  readonly outcome: VerifyPaymentOutcome;
  readonly txRef: string;
  readonly deferredReason?: VerifyDeferredReason | undefined;
}

export interface PaymentService {
  initializeChapaCheckout(input: InitializeChapaInput): Promise<InitializeCheckoutResult>;
  handleChapaWebhook(input: HandleChapaWebhookInput): Promise<HandleChapaWebhookResult>;
  verifyAndProcessPayment(
    txRef: string,
    options?: VerifyPaymentOptions,
  ): Promise<VerifyPaymentResult>;
}

export interface PaymentServiceDeps {
  readonly repository: PaymentRepository;
  readonly chapaGateway: ChapaGateway;
  readonly allowedReturnOrigins: readonly string[];
  readonly chapaWebhookSecret?: string | undefined;
  readonly paymentsLive?: boolean | undefined;
  readonly initRateLimiter?: VerifyRateLimiter | undefined;
  readonly webhookRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractWebhookFields(parsedBody: unknown): {
  readonly txRef: string | undefined;
  readonly eventType: string;
  readonly webhookStatus: string | undefined;
} {
  if (!isRecord(parsedBody)) {
    return { txRef: undefined, eventType: 'unknown', webhookStatus: undefined };
  }

  const nestedData = isRecord(parsedBody['data']) ? parsedBody['data'] : undefined;
  const rawTxRef =
    typeof parsedBody['tx_ref'] === 'string'
      ? parsedBody['tx_ref']
      : typeof parsedBody['merchant_reference'] === 'string'
        ? parsedBody['merchant_reference']
        : typeof nestedData?.['tx_ref'] === 'string'
          ? nestedData['tx_ref']
          : typeof nestedData?.['merchant_reference'] === 'string'
            ? nestedData['merchant_reference']
            : undefined;
  const txRef = rawTxRef !== undefined && rawTxRef.trim().length > 0 ? rawTxRef.trim() : undefined;

  const rawEvent =
    typeof parsedBody['event'] === 'string'
      ? parsedBody['event']
      : typeof parsedBody['status'] === 'string'
        ? parsedBody['status']
        : typeof nestedData?.['status'] === 'string'
          ? nestedData['status']
          : 'unknown';
  const eventType = rawEvent.trim().length > 0 ? rawEvent.trim() : 'unknown';

  const rawStatus =
    typeof parsedBody['status'] === 'string'
      ? parsedBody['status']
      : typeof nestedData?.['status'] === 'string'
        ? nestedData['status']
        : undefined;
  const webhookStatus =
    rawStatus !== undefined && rawStatus.trim().length > 0
      ? rawStatus.trim().toLowerCase()
      : undefined;

  return { txRef, eventType, webhookStatus };
}

function isFailureWebhookEvent(eventType: string, webhookStatus: string | undefined): boolean {
  const normalizedEvent = eventType.toLowerCase();
  return (
    webhookStatus === 'failed' ||
    webhookStatus === 'cancelled' ||
    normalizedEvent.includes('fail') ||
    normalizedEvent.includes('cancel')
  );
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

function isDeferrableVerifyError(err: unknown): err is AppError & { code: VerifyDeferredReason } {
  return (
    err instanceof AppError &&
    (err.code === 'GATEWAY_TIMEOUT' ||
      err.code === 'SERVICE_UNAVAILABLE' ||
      err.code === 'NOT_FOUND')
  );
}

export function createPaymentService(deps: PaymentServiceDeps): PaymentService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const paymentsLive = deps.paymentsLive ?? true;
  const allowedOrigins = new Set(deps.allowedReturnOrigins);
  const webhookSecret = deps.chapaWebhookSecret?.trim();
  const initRateLimiter =
    deps.initRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_PAYMENT_INIT_RATE_LIMIT_PER_HOUR,
      windowSec: 3600,
    });
  const webhookRateLimiter =
    deps.webhookRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_PAYMENT_WEBHOOK_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  async function markEventProcessedSafe(input: {
    readonly eventId: string | undefined;
    readonly processedAt?: Date | undefined;
    readonly processingError?: string | undefined;
  }): Promise<void> {
    if (input.eventId === undefined) {
      return;
    }
    await deps.repository.markPaymentEventProcessed({
      eventId: input.eventId,
      ...(input.processedAt !== undefined ? { processedAt: input.processedAt } : {}),
      ...(input.processingError !== undefined ? { processingError: input.processingError } : {}),
    });
  }

  async function verifyAndProcessPayment(
    txRef: string,
    options?: VerifyPaymentOptions,
  ): Promise<VerifyPaymentResult> {
    const trimmedTxRef = txRef.trim();
    if (!paymentsLive) {
      return { outcome: 'not_live', txRef: trimmedTxRef };
    }
    const now = nowFn();

    const target =
      options?.existingTarget ?? (await deps.repository.findPaymentForVerification(trimmedTxRef));
    if (target === null) {
      return { outcome: 'not_found', txRef: trimmedTxRef };
    }

    if (target.paymentStatus !== 'INITIATED') {
      await markEventProcessedSafe({ eventId: options?.eventId, processedAt: now });
      return { outcome: 'already_processed', txRef: target.txRef };
    }

    let verifyResult: ChapaVerifyResult;
    try {
      verifyResult = await deps.chapaGateway.verifyTransaction(target.txRef);
    } catch (err: unknown) {
      if (isDeferrableVerifyError(err)) {
        deps.logger?.warn(
          {
            event: 'chapa_verify_deferred',
            txRef: target.txRef,
            orderId: target.orderId,
            errorCode: err.code,
          },
          'chapa_verify_deferred',
        );
        await markEventProcessedSafe({
          eventId: options?.eventId,
          processingError: `VERIFY_${err.code}`,
        });
        return {
          outcome: 'verification_deferred',
          txRef: target.txRef,
          deferredReason: err.code,
        };
      }
      throw err;
    }

    if (verifyResult.status === 'pending' || verifyResult.status === 'initiated') {
      await markEventProcessedSafe({
        eventId: options?.eventId,
        processedAt: now,
        processingError: 'GATEWAY_STATUS_PENDING',
      });
      return { outcome: 'pending', txRef: target.txRef };
    }

    if (verifyResult.status !== 'success') {
      const transitioned = await deps.repository.markVerificationFailed({
        paymentId: target.paymentId,
        orderId: target.orderId,
        providerRef: verifyResult.providerRef,
        paymentChannel: verifyResult.paymentChannel,
      });
      await markEventProcessedSafe({ eventId: options?.eventId, processedAt: now });
      deps.logger?.info(
        {
          event: 'chapa_payment_verification_failed',
          txRef: target.txRef,
          orderId: target.orderId,
          gatewayStatus: verifyResult.status,
          transitioned,
        },
        'chapa_payment_verification_failed',
      );
      return { outcome: transitioned ? 'failed' : 'already_processed', txRef: target.txRef };
    }

    const txRefMismatch = verifyResult.txRef !== target.txRef;
    const currencyMismatch =
      verifyResult.currency !== CURRENCY_ETB || verifyResult.currency !== target.currency;
    const amountMismatch = verifyResult.amountMinor !== target.expectedAmountMinor;

    if (txRefMismatch || currencyMismatch || amountMismatch) {
      const disputed = await deps.repository.markOrderDisputed({
        paymentId: target.paymentId,
        orderId: target.orderId,
        verifiedAmountMinor: verifyResult.amountMinor,
        providerRef: verifyResult.providerRef,
        paymentChannel: verifyResult.paymentChannel,
      });
      deps.logger?.error(
        {
          event: 'payment_amount_mismatch_total',
          txRef: target.txRef,
          verifiedTxRef: verifyResult.txRef,
          orderId: target.orderId,
          expectedAmountMinor: target.expectedAmountMinor,
          verifiedAmountMinor: verifyResult.amountMinor,
          expectedCurrency: target.currency,
          verifiedCurrency: verifyResult.currency,
          disputed,
        },
        'payment_amount_mismatch_total',
      );
      await markEventProcessedSafe({
        eventId: options?.eventId,
        processedAt: now,
        processingError: 'VERIFICATION_MISMATCH_DISPUTED',
      });
      return { outcome: disputed ? 'disputed' : 'already_processed', txRef: target.txRef };
    }

    if (target.productType !== 'SEASON_PASS') {
      await markEventProcessedSafe({
        eventId: options?.eventId,
        processedAt: now,
        processingError: 'UNSUPPORTED_PRODUCT_TYPE',
      });
      throw new AppError('CONFLICT', 'Unsupported product type for activation');
    }

    const activation = await deps.repository.activateVerifiedPayment({
      paymentId: target.paymentId,
      orderId: target.orderId,
      userId: target.userId,
      examSittingId: target.examSittingId,
      passValidFrom: target.passValidFrom,
      passValidUntil: target.passValidUntil,
      verifiedAmountMinor: verifyResult.amountMinor,
      providerRef: verifyResult.providerRef,
      paymentChannel: verifyResult.paymentChannel,
      now,
    });

    await markEventProcessedSafe({ eventId: options?.eventId, processedAt: now });

    if (activation.outcome === 'activated') {
      deps.logger?.info(
        {
          event: 'chapa_payment_verified_activated',
          txRef: target.txRef,
          orderId: target.orderId,
          userId: target.userId,
          entitlementId: activation.entitlementId,
          amountMinor: verifyResult.amountMinor,
          currency: verifyResult.currency,
        },
        'chapa_payment_verified_activated',
      );
      return { outcome: 'activated', txRef: target.txRef };
    }

    deps.logger?.info(
      {
        event: 'chapa_payment_already_processed',
        txRef: target.txRef,
        orderId: target.orderId,
        outcome: activation.outcome,
      },
      'chapa_payment_already_processed',
    );
    return { outcome: 'already_processed', txRef: target.txRef };
  }

  return {
    async initializeChapaCheckout(input: InitializeChapaInput): Promise<InitializeCheckoutResult> {
      if (!paymentsLive) {
        throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
      }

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
          ...(reserved.email !== undefined ? { email: reserved.email } : {}),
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

    async handleChapaWebhook(input: HandleChapaWebhookInput): Promise<HandleChapaWebhookResult> {
      const now = nowFn();
      const rateCheck = webhookRateLimiter.consume('chapa_webhook', now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many webhook requests; please retry shortly', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      if (webhookSecret === undefined || webhookSecret.length === 0) {
        throw new AppError('SERVICE_UNAVAILABLE', 'Webhook verification is not configured');
      }

      const { txRef, eventType, webhookStatus } = extractWebhookFields(input.parsedBody);
      const rawHeadersJson = sanitizeWebhookHeaders(input.headers);
      const rawBodyText = input.rawBody.toString('utf8');

      const sigResult = verifyChapaWebhookSignature({
        secret: webhookSecret,
        rawBody: input.rawBody,
        parsedBody: input.parsedBody,
        headers: input.headers,
      });

      if (!sigResult.valid) {
        if (sigResult.reason === 'invalid_signature') {
          try {
            const target =
              txRef !== undefined && txRef.length <= MAX_TX_REF_LENGTH
                ? await deps.repository.findPaymentForVerification(txRef)
                : null;
            await deps.repository.recordPaymentEvent({
              paymentId: target?.paymentId ?? null,
              txRef: txRef !== undefined ? txRef.slice(0, MAX_TX_REF_LENGTH) : null,
              eventType,
              rawHeadersJson,
              rawBodyText,
              signatureValid: false,
              processedAt: now,
              processingError: 'INVALID_SIGNATURE',
              receivedAt: now,
            });
          } catch {
            // Do not mask 401 on audit-persist failure for invalid signature
          }
        }

        deps.logger?.warn(
          {
            event: 'chapa_webhook_signature_rejected',
            reason: sigResult.reason,
            txRef,
          },
          'chapa_webhook_signature_rejected',
        );
        throw new AppError(
          'UNAUTHORIZED',
          sigResult.reason === 'missing_signature'
            ? 'Missing webhook signature'
            : 'Invalid webhook signature',
        );
      }

      if (sigResult.usedFallbackSerialization) {
        deps.logger?.warn(
          {
            event: 'chapa_webhook_signature_whitespace_fallback',
            txRef,
            headerName: sigResult.headerName,
          },
          'chapa_webhook_signature_whitespace_fallback',
        );
      }

      if (!isRecord(input.parsedBody) || txRef === undefined || txRef.length > MAX_TX_REF_LENGTH) {
        throw new AppError('VALIDATION_ERROR', 'Webhook payload must include a valid tx_ref');
      }

      const target = await deps.repository.findPaymentForVerification(txRef);

      const { eventId } = await deps.repository.recordPaymentEvent({
        paymentId: target?.paymentId ?? null,
        txRef,
        eventType,
        rawHeadersJson,
        rawBodyText,
        signatureValid: true,
        receivedAt: now,
        ...(target === null ? { processedAt: now, processingError: 'PAYMENT_NOT_FOUND' } : {}),
      });

      if (target === null) {
        deps.logger?.warn(
          {
            event: 'chapa_webhook_unknown_tx_ref',
            txRef,
            eventId,
          },
          'chapa_webhook_unknown_tx_ref',
        );
        return { received: true };
      }

      if (target.paymentStatus === 'VERIFIED_PAID') {
        if (isFailureWebhookEvent(eventType, webhookStatus)) {
          deps.logger?.error(
            {
              event: 'chapa_webhook_late_failure_on_paid',
              txRef,
              orderId: target.orderId,
              eventId,
              eventType,
            },
            'chapa_webhook_late_failure_on_paid',
          );
          await markEventProcessedSafe({
            eventId,
            processedAt: now,
            processingError: 'LATE_FAILURE_ON_VERIFIED_PAID',
          });
          return { received: true };
        }

        await markEventProcessedSafe({ eventId, processedAt: now });
        return { received: true };
      }

      await verifyAndProcessPayment(txRef, {
        existingTarget: target,
        eventId,
      });

      return { received: true };
    },

    verifyAndProcessPayment,
  };
}
