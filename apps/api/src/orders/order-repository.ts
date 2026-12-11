import type { OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { AppError, CURRENCY_ETB, assertMinorUnits, multiplyMinor } from '@exit-pass/shared';

export const ORDER_TTL_MS = 24 * 60 * 60 * 1000;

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

export interface OrderRepository {
  createOrder(input: CreateOrderRepoInput): Promise<OrderSummaryResult>;
}

type OrderTx = Pick<Prisma.TransactionClient, 'user' | 'product' | 'priceVersion' | 'order'>;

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
    select: { id: true, status: true },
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

/** Prisma-backed repository for server-authoritative ETB order creation. */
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
  };
}
