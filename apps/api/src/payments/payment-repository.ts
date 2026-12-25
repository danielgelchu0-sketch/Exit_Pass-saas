import type { OrderStatus, PaymentStatus, Prisma, PrismaClient, ProductType } from '@prisma/client';
import { AppError, CURRENCY_ETB, assertMinorUnits } from '@exit-pass/shared';

export const IN_FLIGHT_INIT_GRACE_MS = 15_000;

export interface InitializeCheckoutResult {
  readonly txRef: string;
  readonly checkoutUrl: string;
  readonly paymentStatus: PaymentStatus;
}

export interface ReservePaymentInput {
  readonly userId: string;
  readonly orderId: string;
  readonly now: Date;
}

export type ReservePaymentResult =
  | {
      readonly kind: 'reused';
      readonly result: InitializeCheckoutResult;
    }
  | {
      readonly kind: 'created';
      readonly paymentId: string;
      readonly txRef: string;
      readonly expectedAmountMinor: number;
      readonly currency: typeof CURRENCY_ETB;
      readonly productName: string;
      readonly customerFirstName: string;
      readonly customerLastName: string;
      readonly email?: string | undefined;
      readonly phoneNumber?: string | undefined;
    };

export interface PaymentVerificationTarget {
  readonly paymentId: string;
  readonly orderId: string;
  readonly userId: string;
  readonly txRef: string;
  readonly paymentStatus: PaymentStatus;
  readonly orderStatus: OrderStatus;
  readonly expectedAmountMinor: number;
  readonly currency: string;
  readonly productType: ProductType;
  readonly examSittingId: string;
  readonly passValidFrom: Date;
  readonly passValidUntil: Date;
}

export interface RecordPaymentEventInput {
  readonly paymentId: string | null;
  readonly txRef: string | null;
  readonly eventType: string;
  readonly rawHeadersJson: Prisma.InputJsonValue;
  readonly rawBodyText: string;
  readonly signatureValid: boolean;
  readonly processedAt?: Date | undefined;
  readonly processingError?: string | undefined;
  readonly receivedAt: Date;
}

export interface MarkPaymentEventProcessedInput {
  readonly eventId: string;
  readonly processedAt?: Date | undefined;
  readonly processingError?: string | undefined;
}

export interface ActivateVerifiedPaymentInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly userId: string;
  readonly examSittingId: string;
  readonly passValidFrom: Date;
  readonly passValidUntil: Date;
  readonly verifiedAmountMinor: number;
  readonly providerRef?: string | undefined;
  readonly paymentChannel?: string | undefined;
  readonly now: Date;
}

export type ActivatePaymentOutcome =
  | { readonly outcome: 'activated'; readonly entitlementId: string }
  | { readonly outcome: 'already_processed' }
  | { readonly outcome: 'order_not_pending' };

export interface MarkVerificationFailedInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly providerRef?: string | undefined;
  readonly paymentChannel?: string | undefined;
}

export interface MarkOrderDisputedInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly verifiedAmountMinor: number;
  readonly providerRef?: string | undefined;
  readonly paymentChannel?: string | undefined;
}

export interface PaymentRepository {
  reservePaymentAttempt(input: ReservePaymentInput): Promise<ReservePaymentResult>;
  saveCheckoutUrl(paymentId: string, checkoutUrl: string): Promise<InitializeCheckoutResult>;
  markPaymentInitFailed(paymentId: string): Promise<void>;
  findPaymentForVerification(txRef: string): Promise<PaymentVerificationTarget | null>;
  recordPaymentEvent(input: RecordPaymentEventInput): Promise<{ readonly eventId: string }>;
  markPaymentEventProcessed(input: MarkPaymentEventProcessedInput): Promise<void>;
  activateVerifiedPayment(input: ActivateVerifiedPaymentInput): Promise<ActivatePaymentOutcome>;
  markVerificationFailed(input: MarkVerificationFailedInput): Promise<boolean>;
  markOrderDisputed(input: MarkOrderDisputedInput): Promise<boolean>;
}

type PaymentTx = Pick<Prisma.TransactionClient, 'order' | 'payment' | 'entitlement'>;

async function transitionInitiatedPaymentAndPendingOrderInTx(
  tx: PaymentTx,
  input: {
    readonly paymentId: string;
    readonly orderId: string;
    readonly orderStatus: 'FAILED' | 'DISPUTED';
    readonly verifiedAmountMinor?: number | undefined;
    readonly providerRef?: string | undefined;
    readonly paymentChannel?: string | undefined;
  },
): Promise<boolean> {
  const paymentUpdated = await tx.payment.updateMany({
    where: { id: input.paymentId, status: 'INITIATED' },
    data: {
      status: 'FAILED',
      ...(input.verifiedAmountMinor !== undefined
        ? { verifiedAmountMinor: input.verifiedAmountMinor }
        : {}),
      ...(input.providerRef !== undefined ? { providerRef: input.providerRef } : {}),
      ...(input.paymentChannel !== undefined ? { paymentChannel: input.paymentChannel } : {}),
    },
  });
  if (paymentUpdated.count === 0) {
    return false;
  }

  await tx.order.updateMany({
    where: { id: input.orderId, status: 'PENDING' },
    data: { status: input.orderStatus },
  });
  return true;
}

export function buildTxRef(orderId: string, attemptSeq: number): string {
  const shortId = orderId.replace(/-/g, '').slice(0, 12).toUpperCase();
  return `EP-${shortId}-${attemptSeq}`;
}

function parseAttemptSequence(txRef: string): number {
  const match = /-(\d+)$/.exec(txRef);
  if (match === null || match[1] === undefined) {
    return 0;
  }
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function splitCustomerName(displayName: string | null): {
  readonly firstName: string;
  readonly lastName: string;
} {
  const trimmed = displayName?.trim() ?? '';
  if (trimmed.length === 0) {
    return { firstName: 'Exit_Pass', lastName: 'Learner' };
  }
  const parts = trimmed.split(/\s+/);
  const firstName = (parts[0] ?? 'Exit_Pass').slice(0, 60);
  const rest = parts.slice(1).join(' ').trim();
  const lastName = (rest.length > 0 ? rest : 'Learner').slice(0, 60);
  return { firstName, lastName };
}

async function reserveInTx(
  tx: PaymentTx,
  input: ReservePaymentInput,
): Promise<ReservePaymentResult> {
  const order = await tx.order.findUnique({
    where: { id: input.orderId },
    include: {
      user: {
        select: {
          id: true,
          status: true,
          displayName: true,
          email: true,
          contactPhone: true,
        },
      },
      product: {
        select: {
          id: true,
          name: true,
        },
      },
      payments: {
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (order === null) {
    throw new AppError('NOT_FOUND', 'Order not found');
  }
  if (order.userId !== input.userId) {
    throw new AppError('FORBIDDEN', 'You do not have access to this order');
  }
  if (order.user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'Account is not active');
  }
  if (order.status !== 'PENDING') {
    throw new AppError('CONFLICT', 'Order is no longer pending payment');
  }
  if (order.expiresAt.getTime() <= input.now.getTime()) {
    throw new AppError('CONFLICT', 'Order has expired');
  }
  if (order.currency !== CURRENCY_ETB) {
    throw new AppError('CONFLICT', 'Unsupported order currency');
  }

  let maxSeq = 0;
  for (const payment of order.payments) {
    const seq = parseAttemptSequence(payment.txRef);
    if (seq > maxSeq) {
      maxSeq = seq;
    }

    if (payment.status === 'INITIATED') {
      if (payment.checkoutUrl !== null && payment.checkoutUrl.trim().length > 0) {
        return {
          kind: 'reused',
          result: {
            txRef: payment.txRef,
            checkoutUrl: payment.checkoutUrl,
            paymentStatus: payment.status,
          },
        };
      }

      const ageMs = input.now.getTime() - payment.createdAt.getTime();
      if (ageMs < IN_FLIGHT_INIT_GRACE_MS) {
        throw new AppError(
          'CONFLICT',
          'Checkout initialization is already in progress; please retry shortly',
        );
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED' },
      });
    }
  }

  const nextSeq = Math.max(maxSeq, order.payments.length) + 1;
  const txRef = buildTxRef(order.id, nextSeq);
  const expectedAmountMinor = assertMinorUnits(order.totalAmountMinor, 'order.totalAmountMinor');

  const created = await tx.payment.create({
    data: {
      orderId: order.id,
      provider: 'CHAPA',
      txRef,
      currency: CURRENCY_ETB,
      expectedAmountMinor,
      status: 'INITIATED',
    },
  });

  const { firstName, lastName } = splitCustomerName(order.user.displayName);
  const resolvedPhone = order.user.contactPhone;

  return {
    kind: 'created',
    paymentId: created.id,
    txRef: created.txRef,
    expectedAmountMinor: created.expectedAmountMinor,
    currency: CURRENCY_ETB,
    productName: order.product.name,
    customerFirstName: firstName,
    customerLastName: lastName,
    ...(order.user.email !== null && order.user.email !== undefined
      ? { email: order.user.email }
      : {}),
    ...(resolvedPhone !== null && resolvedPhone !== undefined
      ? { phoneNumber: resolvedPhone }
      : {}),
  };
}

/** Prisma-backed repository for Chapa payment initialization, webhook events, and atomic activation. */
export function createPrismaPaymentRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'payment' | 'paymentEvent'>,
): PaymentRepository {
  return {
    async reservePaymentAttempt(input: ReservePaymentInput): Promise<ReservePaymentResult> {
      return prisma.$transaction((tx) => reserveInTx(tx, input));
    },

    async saveCheckoutUrl(
      paymentId: string,
      checkoutUrl: string,
    ): Promise<InitializeCheckoutResult> {
      const updated = await prisma.payment.update({
        where: { id: paymentId },
        data: { checkoutUrl },
      });

      return {
        txRef: updated.txRef,
        checkoutUrl,
        paymentStatus: updated.status,
      };
    },

    async markPaymentInitFailed(paymentId: string): Promise<void> {
      await prisma.payment.updateMany({
        where: { id: paymentId, status: 'INITIATED' },
        data: { status: 'FAILED' },
      });
    },

    async findPaymentForVerification(txRef: string): Promise<PaymentVerificationTarget | null> {
      const payment = await prisma.payment.findUnique({
        where: { txRef },
        include: {
          order: {
            include: {
              product: {
                include: {
                  examSitting: true,
                },
              },
            },
          },
        },
      });
      if (payment === null) {
        return null;
      }

      return {
        paymentId: payment.id,
        orderId: payment.order.id,
        userId: payment.order.userId,
        txRef: payment.txRef,
        paymentStatus: payment.status,
        orderStatus: payment.order.status,
        expectedAmountMinor: payment.expectedAmountMinor,
        currency: payment.currency,
        productType: payment.order.product.type,
        examSittingId: payment.order.product.examSittingId,
        passValidFrom: payment.order.product.examSitting.passValidFrom,
        passValidUntil: payment.order.product.examSitting.passValidUntil,
      };
    },

    async recordPaymentEvent(
      input: RecordPaymentEventInput,
    ): Promise<{ readonly eventId: string }> {
      const created = await prisma.paymentEvent.create({
        data: {
          paymentId: input.paymentId,
          txRef: input.txRef,
          eventType: input.eventType.slice(0, 64),
          rawHeadersJson: input.rawHeadersJson,
          rawBodyText: input.rawBodyText,
          signatureValid: input.signatureValid,
          receivedAt: input.receivedAt,
          ...(input.processedAt !== undefined ? { processedAt: input.processedAt } : {}),
          ...(input.processingError !== undefined
            ? { processingError: input.processingError }
            : {}),
        },
        select: { id: true },
      });

      return { eventId: created.id };
    },

    async markPaymentEventProcessed(input: MarkPaymentEventProcessedInput): Promise<void> {
      await prisma.paymentEvent.update({
        where: { id: input.eventId },
        data: {
          ...(input.processedAt !== undefined ? { processedAt: input.processedAt } : {}),
          ...(input.processingError !== undefined
            ? { processingError: input.processingError }
            : {}),
        },
      });
    },

    async activateVerifiedPayment(
      input: ActivateVerifiedPaymentInput,
    ): Promise<ActivatePaymentOutcome> {
      return prisma.$transaction(async (tx: PaymentTx): Promise<ActivatePaymentOutcome> => {
        const paymentUpdated = await tx.payment.updateMany({
          where: { id: input.paymentId, status: 'INITIATED' },
          data: {
            status: 'VERIFIED_PAID',
            verifiedAmountMinor: input.verifiedAmountMinor,
            verifiedAt: input.now,
            ...(input.providerRef !== undefined ? { providerRef: input.providerRef } : {}),
            ...(input.paymentChannel !== undefined ? { paymentChannel: input.paymentChannel } : {}),
          },
        });
        if (paymentUpdated.count === 0) {
          return { outcome: 'already_processed' };
        }

        const orderUpdated = await tx.order.updateMany({
          where: { id: input.orderId, status: 'PENDING' },
          data: {
            status: 'PAID',
            paidAt: input.now,
          },
        });
        if (orderUpdated.count === 0) {
          return { outcome: 'order_not_pending' };
        }

        const existingEntitlement = await tx.entitlement.findFirst({
          where: {
            sourceOrderId: input.orderId,
            sourceType: 'DIRECT_ORDER',
          },
          select: { id: true },
        });
        if (existingEntitlement !== null) {
          return { outcome: 'activated', entitlementId: existingEntitlement.id };
        }

        const createdEntitlement = await tx.entitlement.create({
          data: {
            userId: input.userId,
            examSittingId: input.examSittingId,
            sourceType: 'DIRECT_ORDER',
            sourceOrderId: input.orderId,
            status: 'ACTIVE',
            validFrom: input.passValidFrom,
            validUntil: input.passValidUntil,
          },
          select: { id: true },
        });

        return { outcome: 'activated', entitlementId: createdEntitlement.id };
      });
    },

    async markVerificationFailed(input: MarkVerificationFailedInput): Promise<boolean> {
      return prisma.$transaction((tx) =>
        transitionInitiatedPaymentAndPendingOrderInTx(tx, {
          paymentId: input.paymentId,
          orderId: input.orderId,
          orderStatus: 'FAILED',
          providerRef: input.providerRef,
          paymentChannel: input.paymentChannel,
        }),
      );
    },

    async markOrderDisputed(input: MarkOrderDisputedInput): Promise<boolean> {
      return prisma.$transaction((tx) =>
        transitionInitiatedPaymentAndPendingOrderInTx(tx, {
          paymentId: input.paymentId,
          orderId: input.orderId,
          orderStatus: 'DISPUTED',
          verifiedAmountMinor: input.verifiedAmountMinor,
          providerRef: input.providerRef,
          paymentChannel: input.paymentChannel,
        }),
      );
    },
  };
}
