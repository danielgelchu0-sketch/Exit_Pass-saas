import type {
  EntitlementSourceType,
  EntitlementStatus,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PrismaClient,
  RefundStatus,
} from '@prisma/client';
import { maskPhone } from '../observability/logger.ts';

export interface AdminOrderSummaryRecord {
  readonly orderId: string;
  readonly userId: string;
  readonly customerDisplayName: string | null;
  readonly customerPhone: string | null;
  readonly productId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly currency: string;
  readonly latestTxRef: string | null;
  readonly latestPaymentStatus: PaymentStatus | null;
  readonly paymentCount: number;
  readonly eventCount: number;
  readonly entitlementStatus: EntitlementStatus | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface AdminOrderHeaderRecord {
  readonly id: string;
  readonly userId: string;
  readonly customerDisplayName: string | null;
  readonly customerPhone: string | null;
  readonly productId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly priceVersionId: string;
  readonly quantity: number;
  readonly currency: string;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly status: OrderStatus;
  readonly idempotencyKey: string | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminOrderPaymentRecord {
  readonly id: string;
  readonly orderId: string;
  readonly provider: PaymentProvider;
  readonly txRef: string;
  readonly providerRef: string | null;
  readonly checkoutUrl: string | null;
  readonly currency: string;
  readonly expectedAmountMinor: number;
  readonly verifiedAmountMinor: number | null;
  readonly paymentChannel: string | null;
  readonly status: PaymentStatus;
  readonly verifiedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminPaymentEventRecord {
  readonly id: string;
  readonly paymentId: string | null;
  readonly txRef: string | null;
  readonly eventType: string;
  readonly rawHeadersJson: Prisma.JsonValue;
  readonly rawBodyText: string;
  readonly signatureValid: boolean;
  readonly processedAt: string | null;
  readonly processingError: string | null;
  readonly receivedAt: string;
}

export interface AdminOrderEntitlementRecord {
  readonly id: string;
  readonly userId: string;
  readonly examSittingId: string;
  readonly examSittingCode: string;
  readonly examSittingLabel: string;
  readonly sourceType: EntitlementSourceType;
  readonly sourceOrderId: string | null;
  readonly status: EntitlementStatus;
  readonly validFrom: string;
  readonly validUntil: string;
  readonly revokedReason: string | null;
  readonly createdAt: string;
}

export interface AdminOrderRefundRecord {
  readonly id: string;
  readonly orderId: string;
  readonly refundAmountMinor: number;
  readonly currency: string;
  readonly reason: string;
  readonly providerRefundRef: string | null;
  readonly status: RefundStatus;
  readonly completedAt: string | null;
  readonly createdAt: string;
}

export interface AdminOrderDetailRecord {
  readonly order: AdminOrderHeaderRecord;
  readonly payments: readonly AdminOrderPaymentRecord[];
  readonly paymentEvents: readonly AdminPaymentEventRecord[];
  readonly entitlements: readonly AdminOrderEntitlementRecord[];
  readonly refunds: readonly AdminOrderRefundRecord[];
}

export interface ListAdminOrdersRepoInput {
  readonly normalizedPhone?: string | undefined;
  readonly query?: string | undefined;
  readonly isUuidQuery?: boolean | undefined;
  readonly status?: OrderStatus | undefined;
  readonly limit: number;
}

export interface RecordOrderReverifyAuditInput {
  readonly actorUserId: string;
  readonly orderId: string;
  readonly action: string;
  readonly beforeJson: Prisma.InputJsonValue;
  readonly afterJson: Prisma.InputJsonValue;
}

export interface AdminOrderRepository {
  listOrders(input: ListAdminOrdersRepoInput): Promise<readonly AdminOrderSummaryRecord[]>;
  getOrderDetail(orderId: string): Promise<AdminOrderDetailRecord | null>;
  recordOrderReverifyAudit(input: RecordOrderReverifyAuditInput): Promise<void>;
}

function maskCustomerPhone(e164Phone: string | null | undefined): string | null {
  if (e164Phone === undefined || e164Phone === null || e164Phone.trim().length === 0) {
    return null;
  }
  return maskPhone(e164Phone);
}

function buildSearchWhere(input: ListAdminOrdersRepoInput): Prisma.OrderWhereInput {
  const andConditions: Prisma.OrderWhereInput[] = [];

  if (input.status !== undefined) {
    andConditions.push({ status: input.status });
  }

  const trimmedQuery = input.query?.trim();
  if (trimmedQuery !== undefined && trimmedQuery.length > 0) {
    const orConditions: Prisma.OrderWhereInput[] = [
      {
        payments: {
          some: {
            txRef: {
              contains: trimmedQuery,
              mode: 'insensitive',
            },
          },
        },
      },
      {
        user: {
          displayName: {
            contains: trimmedQuery,
            mode: 'insensitive',
          },
        },
      },
    ];

    if (input.normalizedPhone !== undefined) {
      orConditions.push({
        user: {
          phoneIdentity: {
            e164Phone: input.normalizedPhone,
          },
        },
      });
    } else {
      orConditions.push({
        user: {
          phoneIdentity: {
            e164Phone: {
              contains: trimmedQuery,
            },
          },
        },
      });
    }

    if (input.isUuidQuery) {
      orConditions.push({ id: trimmedQuery }, { userId: trimmedQuery });
    }

    andConditions.push({ OR: orConditions });
  }

  if (andConditions.length === 0) {
    return {};
  }
  if (andConditions.length === 1 && andConditions[0] !== undefined) {
    return andConditions[0];
  }
  return { AND: andConditions };
}

/**
 * Prisma-backed repository for Admin Order lookup, PaymentEvent inspection,
 * and immutable re-verification audit logging (`FR-023`).
 */
export function createPrismaAdminOrderRepository(
  prisma: Pick<PrismaClient, 'order' | 'paymentEvent' | 'auditLog'>,
): AdminOrderRepository {
  return {
    async listOrders(input: ListAdminOrdersRepoInput): Promise<readonly AdminOrderSummaryRecord[]> {
      const rows = await prisma.order.findMany({
        where: buildSearchWhere(input),
        orderBy: { createdAt: 'desc' },
        take: input.limit,
        include: {
          user: {
            select: {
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
              code: true,
              name: true,
            },
          },
          payments: {
            orderBy: { createdAt: 'desc' },
            include: {
              _count: {
                select: {
                  events: true,
                },
              },
            },
          },
          entitlements: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              status: true,
            },
          },
        },
      });

      return rows.map((row) => {
        const latestPayment = row.payments[0];
        const eventCount = row.payments.reduce((sum, p) => sum + p._count.events, 0);
        const latestEntitlement = row.entitlements[0];
        return {
          orderId: row.id,
          userId: row.userId,
          customerDisplayName: row.user.displayName,
          customerPhone: maskCustomerPhone(row.user.phoneIdentity?.e164Phone),
          productId: row.productId,
          productCode: row.product.code,
          productName: row.product.name,
          status: row.status,
          totalAmountMinor: row.totalAmountMinor,
          taxAmountMinor: row.taxAmountMinor,
          currency: row.currency,
          latestTxRef: latestPayment?.txRef ?? null,
          latestPaymentStatus: latestPayment?.status ?? null,
          paymentCount: row.payments.length,
          eventCount,
          entitlementStatus: latestEntitlement?.status ?? null,
          paidAt: row.paidAt?.toISOString() ?? null,
          expiresAt: row.expiresAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
        };
      });
    },

    async getOrderDetail(orderId: string): Promise<AdminOrderDetailRecord | null> {
      const row = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
          user: {
            select: {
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
              code: true,
              name: true,
            },
          },
          payments: {
            orderBy: { createdAt: 'desc' },
          },
          entitlements: {
            orderBy: { createdAt: 'desc' },
            include: {
              examSitting: {
                select: {
                  code: true,
                  label: true,
                },
              },
            },
          },
          refunds: {
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      if (row === null) {
        return null;
      }

      const paymentIds = row.payments.map((p) => p.id);
      const txRefs = row.payments.map((p) => p.txRef);
      const eventOrFilters: Prisma.PaymentEventWhereInput[] = [];
      if (paymentIds.length > 0) {
        eventOrFilters.push({ paymentId: { in: paymentIds } });
      }
      if (txRefs.length > 0) {
        eventOrFilters.push({ txRef: { in: txRefs } });
      }

      const eventRows =
        eventOrFilters.length > 0
          ? await prisma.paymentEvent.findMany({
              where: { OR: eventOrFilters },
              orderBy: { receivedAt: 'desc' },
            })
          : [];

      return {
        order: {
          id: row.id,
          userId: row.userId,
          customerDisplayName: row.user.displayName,
          customerPhone: maskCustomerPhone(row.user.phoneIdentity?.e164Phone),
          productId: row.productId,
          productCode: row.product.code,
          productName: row.product.name,
          priceVersionId: row.priceVersionId,
          quantity: row.quantity,
          currency: row.currency,
          totalAmountMinor: row.totalAmountMinor,
          taxAmountMinor: row.taxAmountMinor,
          status: row.status,
          idempotencyKey: row.idempotencyKey,
          paidAt: row.paidAt?.toISOString() ?? null,
          expiresAt: row.expiresAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        payments: row.payments.map((payment) => ({
          id: payment.id,
          orderId: payment.orderId,
          provider: payment.provider,
          txRef: payment.txRef,
          providerRef: payment.providerRef,
          checkoutUrl: payment.checkoutUrl,
          currency: payment.currency,
          expectedAmountMinor: payment.expectedAmountMinor,
          verifiedAmountMinor: payment.verifiedAmountMinor,
          paymentChannel: payment.paymentChannel,
          status: payment.status,
          verifiedAt: payment.verifiedAt?.toISOString() ?? null,
          createdAt: payment.createdAt.toISOString(),
          updatedAt: payment.updatedAt.toISOString(),
        })),
        paymentEvents: eventRows.map((evt) => ({
          id: evt.id,
          paymentId: evt.paymentId,
          txRef: evt.txRef,
          eventType: evt.eventType,
          rawHeadersJson: evt.rawHeadersJson,
          rawBodyText: evt.rawBodyText,
          signatureValid: evt.signatureValid,
          processedAt: evt.processedAt?.toISOString() ?? null,
          processingError: evt.processingError,
          receivedAt: evt.receivedAt.toISOString(),
        })),
        entitlements: row.entitlements.map((ent) => ({
          id: ent.id,
          userId: ent.userId,
          examSittingId: ent.examSittingId,
          examSittingCode: ent.examSitting.code,
          examSittingLabel: ent.examSitting.label,
          sourceType: ent.sourceType,
          sourceOrderId: ent.sourceOrderId,
          status: ent.status,
          validFrom: ent.validFrom.toISOString(),
          validUntil: ent.validUntil.toISOString(),
          revokedReason: ent.revokedReason,
          createdAt: ent.createdAt.toISOString(),
        })),
        refunds: row.refunds.map((refund) => ({
          id: refund.id,
          orderId: refund.orderId,
          refundAmountMinor: refund.refundAmountMinor,
          currency: refund.currency,
          reason: refund.reason,
          providerRefundRef: refund.providerRefundRef,
          status: refund.status,
          completedAt: refund.completedAt?.toISOString() ?? null,
          createdAt: refund.createdAt.toISOString(),
        })),
      };
    },

    async recordOrderReverifyAudit(input: RecordOrderReverifyAuditInput): Promise<void> {
      await prisma.auditLog.create({
        data: {
          actorUserId: input.actorUserId,
          action: input.action,
          targetType: 'Order',
          targetId: input.orderId,
          beforeJson: input.beforeJson,
          afterJson: input.afterJson,
        },
      });
    },
  };
}
