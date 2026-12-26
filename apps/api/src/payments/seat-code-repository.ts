import type { Prisma, PrismaClient } from '@prisma/client';
import { hashSeatCode, generatePlainSeatCode } from './seat-code-hash.ts';

export type PrismaDb = PrismaClient | Prisma.TransactionClient;

export interface CreateSeatCodeBatchInput {
  readonly adminUserId: string;
  readonly count: number;
  readonly disciplineId?: string;
  readonly examSittingId?: string;
  readonly productId?: string;
  readonly expiresInDays?: number;
}

export interface SeatCodeBatchResult {
  readonly groupPurchaseId: string;
  readonly codes: string[];
}

export class SeatCodeRepository {
  private readonly prisma: PrismaDb;
  constructor(prisma: PrismaDb) { this.prisma = prisma; }

  async findDefaultExamSitting() {
    return (this.prisma as PrismaClient).examSitting.findFirst({ orderBy: { createdAt: 'desc' } });
  }

  async findDefaultActiveProduct() {
    return (this.prisma as PrismaClient).product.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  }

  async createGroupPurchaseWithSeatCodes(input: CreateSeatCodeBatchInput): Promise<SeatCodeBatchResult> {
    const examSittingId = input.examSittingId ?? (await this.findDefaultExamSitting())?.id;
    if (!examSittingId) throw new Error('No exam sitting available');
    const product = input.productId
      ? await (this.prisma as PrismaClient).product.findUnique({ where: { id: input.productId } })
      : await this.findDefaultActiveProduct();
    if (!product) throw new Error('No active product available');
    const priceVersion = await (this.prisma as PrismaClient).priceVersion.findFirst({
      where: { productId: product.id },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!priceVersion) throw new Error('No price version available');
    const disciplineId = input.disciplineId ?? product.id;
    const codes = Array.from({ length: input.count }, () => generatePlainSeatCode());
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    return (this.prisma as PrismaClient).$transaction(async (tx: Prisma.TransactionClient) => {
      const order = await tx.order.create({
        data: {
          userId: input.adminUserId,
          productId: product.id,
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
      if (!seatCode) throw new Error('SEAT_CODE_NOT_FOUND');
      if (seatCode.status !== 'ACTIVE') throw new Error('SEAT_CODE_ALREADY_USED');
      const existingRedemption = await tx.seatRedemption.findUnique({ where: { seatCodeId: seatCode.id } });
      if (existingRedemption) throw new Error('SEAT_CODE_ALREADY_USED');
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