import type { PaymentStatus, Prisma, PrismaClient } from '@prisma/client';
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
      readonly phoneNumber?: string | undefined;
    };

export interface PaymentRepository {
  reservePaymentAttempt(input: ReservePaymentInput): Promise<ReservePaymentResult>;
  saveCheckoutUrl(paymentId: string, checkoutUrl: string): Promise<InitializeCheckoutResult>;
  markPaymentInitFailed(paymentId: string): Promise<void>;
}

type PaymentTx = Pick<Prisma.TransactionClient, 'order' | 'payment'>;

export function buildTxRef(orderId: string, attemptSeq: number): string {
  const shortId = orderId.replace(/-/g, '').slice(0, 12).toUpperCase();
  return `EXITPASS-${shortId}-${attemptSeq}`;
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
          phoneIdentity: {
            select: {
              e164Phone: true,
            },
          },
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

  return {
    kind: 'created',
    paymentId: created.id,
    txRef: created.txRef,
    expectedAmountMinor: created.expectedAmountMinor,
    currency: CURRENCY_ETB,
    productName: order.product.name,
    customerFirstName: firstName,
    customerLastName: lastName,
    ...(order.user.phoneIdentity?.e164Phone !== undefined
      ? { phoneNumber: order.user.phoneIdentity.e164Phone }
      : {}),
  };
}

/** Prisma-backed repository for Chapa payment initialization and tx_ref lifecycle. */
export function createPrismaPaymentRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'payment'>,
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
  };
}
