import type { Prisma, PrismaClient } from '@prisma/client';
import type { PaymentVerificationTarget } from '@exit-pass/api/payments';

export interface ReconciliationOrderRecord {
  readonly orderId: string;
  readonly userId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly initiatedPayments: readonly PaymentVerificationTarget[];
}

export interface FindStalePendingOrdersInput {
  readonly staleBefore: Date;
  readonly now: Date;
  readonly limit: number;
}

export interface FindExpiredPendingOrdersInput {
  readonly now: Date;
  readonly limit: number;
}

export interface ReconciliationRepository {
  findStalePendingOrders(
    input: FindStalePendingOrdersInput,
  ): Promise<readonly ReconciliationOrderRecord[]>;
  findExpiredPendingOrders(
    input: FindExpiredPendingOrdersInput,
  ): Promise<readonly ReconciliationOrderRecord[]>;
  expirePendingOrder(orderId: string): Promise<boolean>;
}

type ReconciliationTx = Pick<Prisma.TransactionClient, 'order' | 'payment'>;
type ReconciliationPrisma = Pick<PrismaClient, '$transaction' | 'order'>;

async function queryPendingOrders(
  prisma: Pick<PrismaClient, 'order'>,
  where: Prisma.OrderWhereInput,
  limit: number,
): Promise<readonly ReconciliationOrderRecord[]> {
  const orders = await prisma.order.findMany({
    where,
    include: {
      product: {
        include: {
          examSitting: true,
        },
      },
      payments: {
        where: { status: 'INITIATED' },
        orderBy: { createdAt: 'desc' },
      },
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  return orders.map((order): ReconciliationOrderRecord => ({
    orderId: order.id,
    userId: order.userId,
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
    initiatedPayments: order.payments.map((payment): PaymentVerificationTarget => ({
      paymentId: payment.id,
      orderId: order.id,
      userId: order.userId,
      txRef: payment.txRef,
      paymentStatus: payment.status,
      orderStatus: order.status,
      expectedAmountMinor: payment.expectedAmountMinor,
      currency: payment.currency,
      productType: order.product.type,
      examSittingId: order.product.examSittingId,
      passValidFrom: order.product.examSitting.passValidFrom,
      passValidUntil: order.product.examSitting.passValidUntil,
    })),
  }));
}

/** Prisma-backed repository for scheduled Chapa reconciliation and stale order expiration. */
export function createPrismaReconciliationRepository(
  prisma: ReconciliationPrisma,
): ReconciliationRepository {
  return {
    async findStalePendingOrders(
      input: FindStalePendingOrdersInput,
    ): Promise<readonly ReconciliationOrderRecord[]> {
      return queryPendingOrders(
        prisma,
        {
          status: 'PENDING',
          createdAt: { lt: input.staleBefore },
          expiresAt: { gt: input.now },
          payments: {
            some: { status: 'INITIATED' },
          },
        },
        input.limit,
      );
    },

    async findExpiredPendingOrders(
      input: FindExpiredPendingOrdersInput,
    ): Promise<readonly ReconciliationOrderRecord[]> {
      return queryPendingOrders(
        prisma,
        {
          status: 'PENDING',
          expiresAt: { lte: input.now },
        },
        input.limit,
      );
    },

    async expirePendingOrder(orderId: string): Promise<boolean> {
      return prisma.$transaction(async (tx: ReconciliationTx): Promise<boolean> => {
        const orderUpdated = await tx.order.updateMany({
          where: { id: orderId, status: 'PENDING' },
          data: { status: 'EXPIRED' },
        });
        if (orderUpdated.count === 0) {
          return false;
        }

        await tx.payment.updateMany({
          where: { orderId, status: 'INITIATED' },
          data: { status: 'EXPIRED' },
        });

        return true;
      });
    },
  };
}
