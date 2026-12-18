import type {
  EntitlementSourceType,
  EntitlementStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import {
  FREE_LIFETIME_TIMED_MOCK_LIMIT,
  FREE_LIFETIME_WHOLE_PRACTICE_LIMIT,
} from '../exams/exam-repository.ts';

export interface EntitlementItemView {
  readonly id: string;
  readonly examSittingId: string;
  readonly examSittingCode: string;
  readonly examSittingLabel: string;
  readonly passMarkPercent: number;
  readonly sourceType: EntitlementSourceType;
  readonly sourceOrderId: string | null;
  readonly status: EntitlementStatus;
  readonly validFrom: string;
  readonly validUntil: string;
}

export interface GetMyEntitlementsRepoResult {
  readonly active: readonly EntitlementItemView[];
  readonly expired: readonly EntitlementItemView[];
  readonly freeMocksRemaining: number;
  readonly freeTutorRemaining: number;
}

export interface EntitlementRepository {
  getMyEntitlements(userId: string, now: Date): Promise<GetMyEntitlementsRepoResult>;
}

type EntitlementTx = Pick<Prisma.TransactionClient, 'user' | 'entitlement'>;

async function getMyEntitlementsInTx(
  tx: EntitlementTx,
  userId: string,
  now: Date,
): Promise<GetMyEntitlementsRepoResult> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      status: true,
      freeMocksUsed: true,
      freeTutorUsed: true,
    },
  });
  if (user === null || user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'Account is not active');
  }

  // Server-UTC expiry evaluation (FR-013, BR-003) before returning entitlements.
  await tx.entitlement.updateMany({
    where: {
      userId,
      status: 'ACTIVE',
      validUntil: { lte: now },
    },
    data: {
      status: 'EXPIRED',
    },
  });

  const rows = await tx.entitlement.findMany({
    where: {
      userId,
      status: { in: ['ACTIVE', 'EXPIRED'] },
    },
    orderBy: [{ validUntil: 'desc' }, { createdAt: 'desc' }],
    include: {
      examSitting: {
        select: {
          code: true,
          label: true,
          passMarkPercent: true,
        },
      },
    },
  });

  const active: EntitlementItemView[] = [];
  const expired: EntitlementItemView[] = [];

  for (const row of rows) {
    const view: EntitlementItemView = {
      id: row.id,
      examSittingId: row.examSittingId,
      examSittingCode: row.examSitting.code,
      examSittingLabel: row.examSitting.label,
      passMarkPercent: row.examSitting.passMarkPercent,
      sourceType: row.sourceType,
      sourceOrderId: row.sourceOrderId,
      status: row.status,
      validFrom: row.validFrom.toISOString(),
      validUntil: row.validUntil.toISOString(),
    };

    if (
      row.status === 'ACTIVE' &&
      row.validFrom.getTime() <= now.getTime() &&
      row.validUntil.getTime() > now.getTime()
    ) {
      active.push(view);
    } else if (row.status === 'EXPIRED') {
      expired.push(view);
    }
  }

  return {
    active,
    expired,
    freeMocksRemaining: Math.max(0, FREE_LIFETIME_TIMED_MOCK_LIMIT - user.freeMocksUsed),
    freeTutorRemaining: Math.max(0, FREE_LIFETIME_WHOLE_PRACTICE_LIMIT - user.freeTutorUsed),
  };
}

/** Prisma-backed repository for evaluating and reading learner Season Pass entitlements. */
export function createPrismaEntitlementRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): EntitlementRepository {
  return {
    async getMyEntitlements(userId: string, now: Date): Promise<GetMyEntitlementsRepoResult> {
      return prisma.$transaction((tx) => getMyEntitlementsInTx(tx, userId, now));
    },
  };
}
