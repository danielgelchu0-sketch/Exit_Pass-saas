import type { Prisma, PrismaClient, ReadinessBand } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { DEFAULT_PASS_MARK_PERCENT } from '../exams/exam-repository.ts';
import {
  computeBlueprintReadiness,
  type ReadinessModuleSummary,
  type WeakModuleSummary,
} from './readiness-calculator.ts';

export interface GetMyReadinessRepoInput {
  readonly userId: string;
  readonly disciplineId?: string | undefined;
  readonly now: Date;
}

export interface GetMyReadinessRepoResult {
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly band: ReadinessBand;
  readonly minimumSampleMet: boolean;
  readonly completedMocksCount: number;
  readonly totalAnsweredCount: number;
  readonly passMarkPercent: number;
  readonly topWeakModules: readonly WeakModuleSummary[];
  readonly modules: readonly ReadinessModuleSummary[];
  readonly methodSummary: string;
  readonly includesOffline: boolean;
  readonly computedAt: string;
}

export interface ReadinessRepository {
  getMyReadiness(input: GetMyReadinessRepoInput): Promise<GetMyReadinessRepoResult>;
}

type ReadinessTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'discipline'
  | 'blueprint'
  | 'masterySnapshot'
  | 'attempt'
  | 'entitlement'
  | 'readinessReport'
>;

async function resolveSittingPassMarkPercent(tx: ReadinessTx, userId: string): Promise<number> {
  const activeEntitlement = await tx.entitlement.findFirst({
    where: { userId, status: 'ACTIVE' },
    orderBy: { validUntil: 'desc' },
    select: {
      examSitting: {
        select: { passMarkPercent: true },
      },
    },
  });
  if (activeEntitlement?.examSitting?.passMarkPercent !== undefined) {
    return activeEntitlement.examSitting.passMarkPercent;
  }

  const expiredEntitlement = await tx.entitlement.findFirst({
    where: { userId, status: 'EXPIRED' },
    orderBy: { validUntil: 'desc' },
    select: {
      examSitting: {
        select: { passMarkPercent: true },
      },
    },
  });
  if (expiredEntitlement?.examSitting?.passMarkPercent !== undefined) {
    return expiredEntitlement.examSitting.passMarkPercent;
  }

  return DEFAULT_PASS_MARK_PERCENT;
}

/**
 * Prisma-backed repository aggregating `MasterySnapshot` rows against the active
 * `Blueprint` and persisting a `ReadinessReport` (`FR-017`, `BR-008`).
 */
export function createPrismaReadinessRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): ReadinessRepository {
  return {
    async getMyReadiness(input: GetMyReadinessRepoInput): Promise<GetMyReadinessRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: {
            id: true,
            status: true,
            disciplineId: true,
          },
        });
        if (user === null) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }

        const targetDisciplineId = input.disciplineId ?? user.disciplineId;
        if (targetDisciplineId === null) {
          throw new AppError('VALIDATION_ERROR', 'disciplineId is required');
        }

        const discipline = await tx.discipline.findUnique({
          where: { id: targetDisciplineId },
          select: { id: true, isLaunched: true },
        });
        if (discipline === null || !discipline.isLaunched) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }

        const blueprint = await tx.blueprint.findFirst({
          where: {
            disciplineId: discipline.id,
            reviewStatus: 'PUBLISHED',
            OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: input.now } }],
          },
          orderBy: [{ versionNumber: 'desc' }],
          include: {
            modules: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                code: true,
                title: true,
                amharicTitle: true,
                weightPercent: true,
                sortOrder: true,
              },
            },
          },
        });
        if (blueprint === null || blueprint.modules.length === 0) {
          throw new AppError('NOT_FOUND', 'No published blueprint found for discipline');
        }

        const moduleIds = blueprint.modules.map((mod) => mod.id);
        const [snapshots, completedMocksCount, passMarkPercent] = await Promise.all([
          tx.masterySnapshot.findMany({
            where: {
              userId: user.id,
              blueprintModuleId: { in: moduleIds },
            },
            select: {
              blueprintModuleId: true,
              answeredCount: true,
              correctCount: true,
              includesOffline: true,
            },
          }),
          tx.attempt.count({
            where: {
              userId: user.id,
              disciplineId: discipline.id,
              mockExamId: { not: null },
              status: { in: ['SUBMITTED', 'EXPIRED_SUBMITTED'] },
            },
          }),
          resolveSittingPassMarkPercent(tx, user.id),
        ]);

        const snapshotByModuleId = new Map(snapshots.map((s) => [s.blueprintModuleId, s]));
        const computed = computeBlueprintReadiness({
          modules: blueprint.modules.map((mod) => {
            const snapshot = snapshotByModuleId.get(mod.id);
            return {
              blueprintModuleId: mod.id,
              code: mod.code,
              title: mod.title,
              amharicTitle: mod.amharicTitle,
              weightPercent: mod.weightPercent,
              sortOrder: mod.sortOrder,
              answeredCount: snapshot?.answeredCount ?? 0,
              correctCount: snapshot?.correctCount ?? 0,
              includesOffline: snapshot?.includesOffline ?? false,
            };
          }),
          completedMocksCount,
          passMarkPercent,
        });

        const savedReport = await tx.readinessReport.create({
          data: {
            userId: user.id,
            disciplineId: discipline.id,
            blueprintId: blueprint.id,
            band: computed.band,
            weightedScoreBand: computed.weightedScoreBand,
            weakModulesJson: computed.topWeakModules as unknown as Prisma.InputJsonValue,
            includesOffline: computed.includesOffline,
            computedAt: input.now,
          },
          select: {
            computedAt: true,
          },
        });

        return {
          disciplineId: discipline.id,
          blueprintId: blueprint.id,
          band: computed.band,
          minimumSampleMet: computed.minimumSampleMet,
          completedMocksCount: computed.completedMocksCount,
          totalAnsweredCount: computed.totalAnsweredCount,
          passMarkPercent: computed.passMarkPercent,
          topWeakModules: computed.topWeakModules,
          modules: computed.modules,
          methodSummary: computed.methodSummary,
          includesOffline: computed.includesOffline,
          computedAt: savedReport.computedAt.toISOString(),
        };
      });
    },
  };
}
