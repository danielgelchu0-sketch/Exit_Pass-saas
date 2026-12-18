import type {
  EntitlementStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { AppError, CURRENCY_ETB, assertMinorUnits, multiplyMinor } from '@exit-pass/shared';

export const ORDER_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_LIST_ORDERS_LIMIT = 20;
export const MAX_LIST_ORDERS_LIMIT = 50;

export interface CreateOrderRepoInput {
  readonly userId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly idempotencyKey: string;
  readonly now: Date;
}

export interface OrderSummaryResult {
  readonly orderId: string;
  readonly productId: string;
  readonly priceVersionId: string;
  readonly quantity: number;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly currency: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface GetOrderStatusRepoInput {
  readonly userId: string;
  readonly orderId: string;
  readonly now: Date;
}

export interface OrderStatusDetailResult {
  readonly orderId: string;
  readonly productId: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly txRef: string | null;
  readonly paymentStatus: PaymentStatus | null;
  readonly entitlementStatus: EntitlementStatus | null;
  readonly entitlementValidUntil: string | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface ListMyOrdersRepoInput {
  readonly userId: string;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

export interface MyOrderListItem {
  readonly orderId: string;
  readonly productId: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly txRef: string | null;
  readonly paymentStatus: PaymentStatus | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface ListMyOrdersRepoResult {
  readonly orders: readonly MyOrderListItem[];
  readonly nextCursor: string | null;
}

export interface OrderRepository {
  createOrder(input: CreateOrderRepoInput): Promise<OrderSummaryResult>;
  getOrderById(input: GetOrderStatusRepoInput): Promise<OrderStatusDetailResult>;
  listMyOrders(input: ListMyOrdersRepoInput): Promise<ListMyOrdersRepoResult>;
}

type OrderTx = Pick<
  Prisma.TransactionClient,
  'user' | 'product' | 'priceVersion' | 'order' | 'entitlement' | 'mockExam'
>;

function mapOrderToSummary(order: {
  readonly id: string;
  readonly productId: string;
  readonly priceVersionId: string;
  readonly quantity: number;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly currency: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}): OrderSummaryResult {
  return {
    orderId: order.id,
    productId: order.productId,
    priceVersionId: order.priceVersionId,
    quantity: order.quantity,
    status: order.status,
    totalAmountMinor: order.totalAmountMinor,
    taxAmountMinor: order.taxAmountMinor,
    currency: order.currency,
    expiresAt: order.expiresAt.toISOString(),
    createdAt: order.createdAt.toISOString(),
  };
}

function validateIdempotencyReplay(
  existing: {
    readonly id: string;
    readonly userId: string;
    readonly productId: string;
    readonly priceVersionId: string;
    readonly quantity: number;
    readonly status: OrderStatus;
    readonly totalAmountMinor: number;
    readonly taxAmountMinor: number;
    readonly currency: string;
    readonly expiresAt: Date;
    readonly createdAt: Date;
  },
  input: CreateOrderRepoInput,
): OrderSummaryResult {
  if (existing.userId !== input.userId) {
    throw new AppError('CONFLICT', 'Idempotency-Key is already in use');
  }
  if (existing.productId !== input.productId || existing.quantity !== input.quantity) {
    throw new AppError('CONFLICT', 'Idempotency-Key was already used for a different order');
  }
  return mapOrderToSummary(existing);
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

async function createOrderInTx(
  tx: OrderTx,
  input: CreateOrderRepoInput,
): Promise<OrderSummaryResult> {
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: { id: true, status: true, disciplineId: true },
  });
  if (user === null || user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'Account is not active');
  }
  const existing = await tx.order.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing !== null) {
    return validateIdempotencyReplay(existing, input);
  }

  const product = await tx.product.findUnique({
    where: { id: input.productId },
    include: {
      examSitting: true,
    },
  });
  if (product === null || !product.isActive) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }
  if (product.type !== 'SEASON_PASS') {
    throw new AppError('VALIDATION_ERROR', 'Only Season Pass products are supported');
  }
  if (
    !product.examSitting.isActive ||
    product.examSitting.passValidUntil.getTime() <= input.now.getTime()
  ) {
    throw new AppError('CONFLICT', 'This exam sitting is no longer open for orders');
  }
  if (
    user.disciplineId === null ||
    (await tx.mockExam.count({
      where: { disciplineId: user.disciplineId, reviewStatus: 'PUBLISHED' },
    })) === 0
  ) {
    throw new AppError(
      'FORBIDDEN',
      'Full Access cannot be purchased until practice exams are available for this department',
      { reason: 'NO_EXAMS_AVAILABLE' },
    );
  }

  const priceVersion = await tx.priceVersion.findFirst({
    where: {
      productId: product.id,
      effectiveFrom: { lte: input.now },
      OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: input.now } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  if (priceVersion === null) {
    throw new AppError('NOT_FOUND', 'No active price available for this product');
  }
  if (priceVersion.currency !== CURRENCY_ETB) {
    throw new AppError('CONFLICT', 'Unsupported product currency');
  }

  const unitAmountMinor = assertMinorUnits(priceVersion.amountMinor, 'priceVersion.amountMinor');
  const unitTaxMinor = assertMinorUnits(priceVersion.taxMinor, 'priceVersion.taxMinor');
  const totalAmountMinor = multiplyMinor(unitAmountMinor, input.quantity);
  const taxAmountMinor = multiplyMinor(unitTaxMinor, input.quantity);
  const expiresAt = new Date(input.now.getTime() + ORDER_TTL_MS);

  const created = await tx.order.create({
    data: {
      userId: user.id,
      productId: product.id,
      priceVersionId: priceVersion.id,
      quantity: input.quantity,
      currency: CURRENCY_ETB,
      totalAmountMinor,
      taxAmountMinor,
      status: 'PENDING',
      idempotencyKey: input.idempotencyKey,
      expiresAt,
    },
  });

  return mapOrderToSummary(created);
}

/** Prisma-backed repository for server-authoritative ETB order creation and status queries. */
export function createPrismaOrderRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'order'>,
): OrderRepository {
  return {
    async createOrder(input: CreateOrderRepoInput): Promise<OrderSummaryResult> {
      try {
        return await prisma.$transaction((tx) => createOrderInTx(tx, input));
      } catch (err: unknown) {
        if (isUniqueConstraintError(err)) {
          const existing = await prisma.order.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          if (existing !== null) {
            return validateIdempotencyReplay(existing, input);
          }
        }
        throw err;
      }
    },

    async getOrderById(input: GetOrderStatusRepoInput): Promise<OrderStatusDetailResult> {
      return prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: input.orderId },
          include: {
            product: {
              select: { name: true },
            },
            payments: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                txRef: true,
                status: true,
              },
            },
            entitlements: {
              orderBy: [{ createdAt: 'desc' }],
              take: 1,
              select: {
                id: true,
                status: true,
                validUntil: true,
              },
            },
          },
        });

        if (order === null) {
          throw new AppError('NOT_FOUND', 'Order not found');
        }
        if (order.userId !== input.userId) {
          throw new AppError('FORBIDDEN', 'You do not have access to this order');
        }

        const latestPayment = order.payments[0] ?? null;
        const latestEntitlement = order.entitlements[0] ?? null;
        let entitlementStatus: EntitlementStatus | null = latestEntitlement?.status ?? null;

        if (
          latestEntitlement !== null &&
          latestEntitlement.status === 'ACTIVE' &&
          latestEntitlement.validUntil.getTime() <= input.now.getTime()
        ) {
          await tx.entitlement.updateMany({
            where: {
              id: latestEntitlement.id,
              status: 'ACTIVE',
              validUntil: { lte: input.now },
            },
            data: { status: 'EXPIRED' },
          });
          entitlementStatus = 'EXPIRED';
        }

        return {
          orderId: order.id,
          productId: order.productId,
          productName: order.product.name,
          status: order.status,
          totalAmountMinor: order.totalAmountMinor,
          currency: order.currency,
          txRef: latestPayment?.txRef ?? null,
          paymentStatus: latestPayment?.status ?? null,
          entitlementStatus,
          entitlementValidUntil: latestEntitlement?.validUntil.toISOString() ?? null,
          paidAt: order.paidAt?.toISOString() ?? null,
          expiresAt: order.expiresAt.toISOString(),
          createdAt: order.createdAt.toISOString(),
        };
      });
    },

    async listMyOrders(input: ListMyOrdersRepoInput): Promise<ListMyOrdersRepoResult> {
      let cursorFilter: Prisma.OrderWhereInput | undefined;
      if (input.cursor !== undefined) {
        const cursorOrder = await prisma.order.findFirst({
          where: { id: input.cursor, userId: input.userId },
          select: { id: true, createdAt: true },
        });
        if (cursorOrder === null) {
          throw new AppError('VALIDATION_ERROR', 'Invalid pagination cursor');
        }
        cursorFilter = {
          OR: [
            { createdAt: { lt: cursorOrder.createdAt } },
            { createdAt: cursorOrder.createdAt, id: { lt: cursorOrder.id } },
          ],
        };
      }

      const rows = await prisma.order.findMany({
        where: {
          userId: input.userId,
          ...(cursorFilter ?? {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        include: {
          product: {
            select: { name: true },
          },
          payments: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: {
              txRef: true,
              status: true,
            },
          },
        },
      });

      const hasMore = rows.length > input.limit;
      const pageRows = hasMore ? rows.slice(0, input.limit) : rows;
      const orders: MyOrderListItem[] = pageRows.map((row) => {
        const latestPayment = row.payments[0] ?? null;
        return {
          orderId: row.id,
          productId: row.productId,
          productName: row.product.name,
          status: row.status,
          totalAmountMinor: row.totalAmountMinor,
          currency: row.currency,
          txRef: latestPayment?.txRef ?? null,
          paymentStatus: latestPayment?.status ?? null,
          paidAt: row.paidAt?.toISOString() ?? null,
          expiresAt: row.expiresAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
        };
      });

      const lastOrder = orders[orders.length - 1];
      return {
        orders,
        nextCursor: hasMore && lastOrder !== undefined ? lastOrder.orderId : null,
      };
    },
  };
}
