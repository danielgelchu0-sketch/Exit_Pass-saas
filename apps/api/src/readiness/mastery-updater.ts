import type { Prisma } from '@prisma/client';

export type MasteryUpdaterTx = Pick<
  Prisma.TransactionClient,
  'attemptResponse' | 'masterySnapshot'
>;

export interface UpdateMasterySnapshotsInput {
  readonly userId: string;
  readonly attemptId: string;
}

interface ModuleMasteryAccumulator {
  answeredCount: number;
  correctCount: number;
  includesOffline: boolean;
}

/**
 * Recompute `MasterySnapshot` rows idempotently per `(userId, blueprintModuleId)`
 * for all blueprint modules touched by `attemptId`, aggregating across all finalized
 * (`SUBMITTED` | `EXPIRED_SUBMITTED`) attempts owned by `userId`.
 */
export async function updateMasterySnapshotsForAttempt(
  tx: MasteryUpdaterTx,
  input: UpdateMasterySnapshotsInput,
): Promise<readonly string[]> {
  const attemptResponses = await tx.attemptResponse.findMany({
    where: { attemptId: input.attemptId },
    select: {
      question: {
        select: {
          blueprintModuleId: true,
        },
      },
    },
  });

  const moduleIdSet = new Set<string>();
  for (const row of attemptResponses) {
    moduleIdSet.add(row.question.blueprintModuleId);
  }
  const moduleIds = Array.from(moduleIdSet);
  if (moduleIds.length === 0) {
    return [];
  }

  const scoredResponses = await tx.attemptResponse.findMany({
    where: {
      selectedOptionId: { not: null },
      isCorrect: { not: null },
      attempt: {
        userId: input.userId,
        status: { in: ['SUBMITTED', 'EXPIRED_SUBMITTED'] },
      },
      question: {
        blueprintModuleId: { in: moduleIds },
      },
    },
    select: {
      isCorrect: true,
      question: {
        select: {
          blueprintModuleId: true,
        },
      },
      attempt: {
        select: {
          verificationStatus: true,
        },
      },
    },
  });

  const statsByModule = new Map<string, ModuleMasteryAccumulator>();
  for (const moduleId of moduleIds) {
    statsByModule.set(moduleId, {
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    });
  }

  for (const row of scoredResponses) {
    const acc = statsByModule.get(row.question.blueprintModuleId);
    if (acc === undefined) {
      continue;
    }
    acc.answeredCount += 1;
    if (row.isCorrect === true) {
      acc.correctCount += 1;
    }
    if (row.attempt.verificationStatus === 'UNVERIFIED_OFFLINE') {
      acc.includesOffline = true;
    }
  }

  for (const [blueprintModuleId, acc] of statsByModule.entries()) {
    const accuracyPercent =
      acc.answeredCount > 0 ? Math.round((acc.correctCount * 100) / acc.answeredCount) : 0;

    await tx.masterySnapshot.upsert({
      where: {
        userId_blueprintModuleId: {
          userId: input.userId,
          blueprintModuleId,
        },
      },
      create: {
        userId: input.userId,
        blueprintModuleId,
        answeredCount: acc.answeredCount,
        correctCount: acc.correctCount,
        accuracyPercent,
        includesOffline: acc.includesOffline,
      },
      update: {
        answeredCount: acc.answeredCount,
        correctCount: acc.correctCount,
        accuracyPercent,
        includesOffline: acc.includesOffline,
      },
    });
  }

  return moduleIds;
}
