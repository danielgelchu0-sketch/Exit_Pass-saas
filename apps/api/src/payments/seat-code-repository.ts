import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { hashSeatCode, generatePlainSeatCode } from './seat-code-hash.ts';

export type PrismaDb = PrismaClient | Prisma.TransactionClient;

export interface CreateSeatCodeBatchInput {
  readonly adminUserId: string;
  readonly count: number;
  readonly disciplineId?: string | undefined;
  readonly examSittingId?: string | undefined;
  readonly productId?: string | undefined;
  readonly expiresInDays?: number | undefined;
}

export interface SeatCodeBatchResult {
  readonly groupPurchaseId: string;
  readonly codes: string[];
}

export class SeatCodeRepository {
  private readonly prisma: PrismaDb;
  constructor(prisma: PrismaDb) {
    this.prisma = prisma;
  }

  async findDefaultExamSitting() {
    const prisma = this.prisma as PrismaClient;
    return (
      (await prisma.examSitting.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
      })) ??
      (await prisma.examSitting.findFirst({
        orderBy: { createdAt: 'desc' },
      }))
    );
  }

  async findDefaultActiveProduct() {
    const prisma = this.prisma as PrismaClient;
    return (
      (await prisma.product.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.product.findFirst({
        orderBy: { createdAt: 'asc' },
      }))
    );
  }

  async findDefaultDiscipline() {
    const prisma = this.prisma as PrismaClient;
    return (
      (await prisma.discipline.findFirst({
        where: { isLaunched: true },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.discipline.findFirst({
        orderBy: { createdAt: 'asc' },
      }))
    );
  }

  async createGroupPurchaseWithSeatCodes(
    input: CreateSeatCodeBatchInput,
  ): Promise<SeatCodeBatchResult> {
    const prisma = this.prisma as PrismaClient;
    const product = input.productId
      ? await prisma.product.findUnique({ where: { id: input.productId } })
      : await this.findDefaultActiveProduct();
    if (!product) {
      throw new AppError('CONFLICT', 'No product is configured for seat code generation.');
    }

    const examSittingId =
      input.examSittingId ??
      (await this.findDefaultExamSitting())?.id ??
      product.examSittingId;
    if (!examSittingId) {
      throw new AppError('CONFLICT', 'No exam sitting is configured for seat code generation.');
    }

    const priceVersion =
      (await prisma.priceVersion.findFirst({
        where: { productId: product.id },
        orderBy: { effectiveFrom: 'desc' },
      })) ??
      (await prisma.priceVersion.findFirst({
        orderBy: { effectiveFrom: 'desc' },
      }));
    if (!priceVersion) {
      throw new AppError('CONFLICT', 'No price version is configured for seat code generation.');
    }

    // GroupPurchase.disciplineId has a NOT NULL FK to disciplines(id); resolve a valid
    // discipline row while keeping redeemed entitlements department-agnostic.
    const disciplineId =
      input.disciplineId ??
      product.disciplineId ??
      (await this.findDefaultDiscipline())?.id;
    if (!disciplineId) {
      throw new AppError('CONFLICT', 'No discipline is configured for seat code generation.');
    }

    const codes = Array.from({ length: input.count }, () => generatePlainSeatCode());
    const now = new Date();
    const expiresInDays = input.expiresInDays ?? 30;
    const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const order = await tx.order.create({
        data: {
          userId: input.adminUserId,
          productId: priceVersion.productId ?? product.id,
          priceVersionId: priceVersion.id,
          quantity: input.count,
          currency: 'ETB',
          totalAmountMinor: 0,
          taxAmountMinor: 0,
          status: 'PAID',
          expiresAt,
          paidAt: now,
        },
      });
      const groupPurchase = await tx.groupPurchase.create({
        data: {
          buyerUserId: input.adminUserId,
          orderId: order.id,
          disciplineId,
          examSittingId,
          organizationName: 'Seat Codes',
          seatCount: input.count,
        },
      });
      await tx.seatCode.createMany({
        data: codes.map((code) => ({
          groupPurchaseId: groupPurchase.id,
          examSittingId,
          codeHash: hashSeatCode(code),
          codeHint: code.slice(-4),
          status: 'ACTIVE',
        })),
      });
      return { groupPurchaseId: groupPurchase.id, codes };
    });
  }

  async findSeatCodeByHash(codeHash: string) {
    return (this.prisma as PrismaClient).seatCode.findUnique({
      where: { codeHash },
      include: { groupPurchase: true, redemption: true },
    });
  }

  async redeemSeatCodeAndGrantEntitlement(input: {
    readonly userId: string;
    readonly rawCode: string;
    readonly fallbackDisciplineId?: string;
  }) {
    const codeHash = hashSeatCode(input.rawCode);
    return (this.prisma as PrismaClient).$transaction(async (tx: Prisma.TransactionClient) => {
      const seatCode = await tx.seatCode.findUnique({
        where: { codeHash },
        include: { groupPurchase: true },
      });
      if (!seatCode) {
        throw new AppError('NOT_FOUND', 'Seat code was not found.');
      }
      if (seatCode.status !== 'ACTIVE') {
        throw new AppError('CONFLICT', 'This seat code has already been used or revoked.');
      }
      const existingRedemption = await tx.seatRedemption.findUnique({
        where: { seatCodeId: seatCode.id },
      });
      if (existingRedemption) {
        throw new AppError('CONFLICT', 'This seat code has already been redeemed.');
      }
      const examSittingId = seatCode.examSittingId;
      const validFrom = new Date();
      const validUntil = new Date(validFrom.getTime() + 365 * 24 * 60 * 60 * 1000);
      const createdEntitlement = await tx.entitlement.create({
        data: {
          userId: input.userId,
          examSittingId,
          sourceType: 'SEAT_REDEMPTION',
          status: 'ACTIVE',
          validFrom,
          validUntil,
        },
        select: { id: true },
      });
      await tx.seatRedemption.create({
        data: {
          seatCodeId: seatCode.id,
          userId: input.userId,
          entitlementId: createdEntitlement.id,
        },
      });
      await tx.seatCode.update({
        where: { id: seatCode.id },
        data: { status: 'REDEEMED' },
      });
      return { entitlement: { id: createdEntitlement.id } };
    });
  }
}