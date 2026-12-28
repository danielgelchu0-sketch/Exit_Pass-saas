import type { Prisma, PrismaClient } from '@prisma/client';

export type ManualPaymentMethod = 'TELEBIRR' | 'CBE';

export interface SubmitManualPaymentInput {
  readonly userId: string;
  readonly disciplineId?: string;
  readonly method: ManualPaymentMethod;
  readonly transactionRef: string;
  readonly amountEtb: number;
}

export class ManualPaymentRepository {
  private readonly prisma: PrismaClient | Prisma.TransactionClient;
  constructor(prisma: PrismaClient | Prisma.TransactionClient) { this.prisma = prisma; }

  async submitManualPayment(input: SubmitManualPaymentInput) {
    const transactionRef = input.transactionRef.trim().toUpperCase();
    const existing = await (this.prisma as PrismaClient).payment.findFirst({
      where: { txRef: transactionRef },
    });
    if (existing) throw new Error('DUPLICATE_TRANSACTION_REF');
    const product = await (this.prisma as PrismaClient).product.findFirst({ where: { isActive: true } });
    if (!product) throw new Error('NO_PRODUCT');
    const priceVersion = await (this.prisma as PrismaClient).priceVersion.findFirst({
      where: { productId: product.id },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!priceVersion) throw new Error('NO_PRICE');
    const disciplineId = input.disciplineId ?? product.id;
    void disciplineId;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    return (this.prisma as PrismaClient).$transaction(async (tx: Prisma.TransactionClient) => {
      const order = await tx.order.create({
        data: {
          userId: input.userId,
          productId: product.id,
          priceVersionId: priceVersion.id,
          quantity: 1,
          currency: 'ETB',
          totalAmountMinor: Math.round(input.amountEtb * 100),
          taxAmountMinor: 0,
          status: 'PENDING',
          expiresAt,
        },
      });
      const payment = await tx.payment.create({
        data: {
          orderId: order.id,
          txRef: transactionRef,
          expectedAmountMinor: Math.round(input.amountEtb * 100),
          status: 'INITIATED',
          paymentChannel: input.method,
        },
      });
      return { paymentId: payment.id, orderId: order.id };
    });
  }

  async listPendingManualPayments() {
    return (this.prisma as PrismaClient).payment.findMany({
      where: { status: 'INITIATED' as never },
      orderBy: { createdAt: 'desc' },
      include: { order: true },
    });
  }

  async approveManualPayment(input: { paymentId: string; adminUserId: string }) {
    void input.adminUserId;
    return (this.prisma as PrismaClient).$transaction(async (tx: Prisma.TransactionClient) => {
      const payment = await tx.payment.findUnique({ where: { id: input.paymentId } });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');
      const order = await tx.order.findUnique({
        where: { id: payment.orderId },
        include: { product: { select: { examSittingId: true } } },
      });
      if (!order) throw new Error('ORDER_NOT_FOUND');
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'VERIFIED_PAID' } });
      await tx.order.update({ where: { id: payment.orderId }, data: { status: 'PAID', paidAt: new Date() } });
      const entitlement = await tx.entitlement.create({
        data: {
          userId: order.userId,
          examSittingId: order.product.examSittingId,
          sourceType: 'DIRECT_ORDER',
          sourceOrderId: payment.orderId,
          status: 'ACTIVE',
          validFrom: new Date(),
          validUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
        select: { id: true },
      });
      return { entitlementId: entitlement.id };
    });
  }

  async rejectManualPayment(input: { paymentId: string; adminUserId: string; reason?: string }) {
    void input.adminUserId;
    void input.reason;
    await (this.prisma as PrismaClient).payment.update({ where: { id: input.paymentId }, data: { status: 'FAILED' } });
    return { rejected: true };
  }

  /** Return lightweight platform counts for the admin manual-payments dashboard. */
  async getAdminStats() {
    const prisma = this.prisma as PrismaClient;
    const [totalLearners, activePaidPasses, pendingManualPayments, totalExamAttempts] =
      await Promise.all([
        prisma.user.count({ where: { role: 'LEARNER' } }),
        prisma.entitlement.count({ where: { status: 'ACTIVE' } }),
        prisma.payment.count({ where: { status: 'INITIATED' } }),
        prisma.attempt.count(),
      ]);
    return {
      totalLearners,
      activePaidPasses,
      pendingManualPayments,
      totalExamAttempts,
    };
  }
}
