import type { AttemptMode, Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '@exit-pass/shared';

export const FREE_LIFETIME_TIMED_MOCK_LIMIT = 2;
export const DEFAULT_TOPIC_PRACTICE_LIMIT = 20;
export const MAX_TOPIC_PRACTICE_LIMIT = 100;

export interface MockExamCatalogItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionCount: number;
}

export interface ListMocksRepoInput {
  readonly userId: string;
  readonly disciplineId?: string | undefined;
  readonly now: Date;
}

export interface ListMocksRepoResult {
  readonly mocks: readonly MockExamCatalogItem[];
  readonly freeMocksRemaining: number;
  readonly hasActivePass: boolean;
}

export interface CreateAttemptRepoInput {
  readonly userId: string;
  readonly mode: AttemptMode;
  readonly mockExamId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
  readonly questionLimit?: number | undefined;
  readonly now: Date;
}

export interface CreateAttemptRepoResult {
  readonly attemptId: string;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly mode: AttemptMode;
}

export interface ExamRepository {
  listMockExams(input: ListMocksRepoInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptRepoInput): Promise<CreateAttemptRepoResult>;
}

type ExamTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'discipline'
  | 'blueprintModule'
  | 'entitlement'
  | 'mockExam'
  | 'question'
  | 'attempt'
  | 'attemptResponse'
>;

async function hasActiveEntitlement(tx: ExamTx, userId: string, now: Date): Promise<boolean> {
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

  const activeCount = await tx.entitlement.count({
    where: {
      userId,
      status: 'ACTIVE',
      validFrom: { lte: now },
      validUntil: { gt: now },
    },
  });

  return activeCount > 0;
}

/**
 * Prisma-backed exam catalog & attempt repository enforcing server-UTC entitlement checks
 * and atomic 2-lifetime-free-mock quota increments (`BR-004`).
 */
export function createPrismaExamRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): ExamRepository {
  return {
    async listMockExams(input: ListMocksRepoInput): Promise<ListMocksRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: {
            id: true,
            status: true,
            disciplineId: true,
            freeMocksUsed: true,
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

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);
        const mocks = await tx.mockExam.findMany({
          where: {
            disciplineId: discipline.id,
            reviewStatus: 'PUBLISHED',
          },
          orderBy: [{ isFreeEligible: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            disciplineId: true,
            blueprintId: true,
            title: true,
            isFreeEligible: true,
            durationMinutes: true,
            questionCount: true,
          },
        });

        return {
          mocks,
          freeMocksRemaining: Math.max(0, FREE_LIFETIME_TIMED_MOCK_LIMIT - user.freeMocksUsed),
          hasActivePass,
        };
      });
    },

    async createAttempt(input: CreateAttemptRepoInput): Promise<CreateAttemptRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: {
            id: true,
            status: true,
            disciplineId: true,
            freeMocksUsed: true,
          },
        });
        if (user === null) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);

        if (input.mode === 'TIMED') {
          if (input.mockExamId === undefined) {
            throw new AppError('VALIDATION_ERROR', 'mockExamId is required for TIMED mode');
          }

          const mockExam = await tx.mockExam.findUnique({
            where: { id: input.mockExamId },
            include: {
              discipline: {
                select: { id: true, isLaunched: true },
              },
            },
          });
          if (
            mockExam === null ||
            mockExam.reviewStatus !== 'PUBLISHED' ||
            !mockExam.discipline.isLaunched
          ) {
            throw new AppError('NOT_FOUND', 'Mock exam not found');
          }

          const activeAttempt = await tx.attempt.findFirst({
            where: {
              userId: user.id,
              mockExamId: mockExam.id,
              mode: 'TIMED',
              status: 'IN_PROGRESS',
              expiresAt: { gt: input.now },
            },
            select: {
              id: true,
              startedAt: true,
              expiresAt: true,
              mode: true,
            },
          });
          if (activeAttempt !== null) {
            return {
              attemptId: activeAttempt.id,
              startedAt: activeAttempt.startedAt.toISOString(),
              expiresAt: activeAttempt.expiresAt?.toISOString() ?? null,
              mode: activeAttempt.mode,
            };
          }

          if (!hasActivePass) {
            if (!mockExam.isFreeEligible) {
              throw new AppError(
                'ENTITLEMENT_REQUIRED',
                'An active Season Pass is required for this mock exam',
              );
            }

            const consumed = await tx.user.updateMany({
              where: {
                id: user.id,
                status: 'ACTIVE',
                freeMocksUsed: { lt: FREE_LIFETIME_TIMED_MOCK_LIMIT },
              },
              data: {
                freeMocksUsed: { increment: 1 },
              },
            });
            if (consumed.count !== 1) {
              throw new AppError(
                'ENTITLEMENT_REQUIRED',
                'Free timed mock limit reached; an active Season Pass is required',
              );
            }
          }

          const expiresAt = new Date(input.now.getTime() + mockExam.durationMinutes * 60_000);
          const created = await tx.attempt.create({
            data: {
              userId: user.id,
              disciplineId: mockExam.disciplineId,
              mockExamId: mockExam.id,
              mode: 'TIMED',
              status: 'IN_PROGRESS',
              verificationStatus: 'VERIFIED_ONLINE',
              isFreeQuotaCounted: !hasActivePass,
              startedAt: input.now,
              expiresAt,
            },
            select: {
              id: true,
              startedAt: true,
              expiresAt: true,
              mode: true,
            },
          });

          return {
            attemptId: created.id,
            startedAt: created.startedAt.toISOString(),
            expiresAt: created.expiresAt?.toISOString() ?? null,
            mode: created.mode,
          };
        }

        // TUTOR (Practice Mode & Topic Practice) strictly requires an ACTIVE entitlement (BR-004)
        if (!hasActivePass) {
          throw new AppError(
            'ENTITLEMENT_REQUIRED',
            'An active Season Pass is required for Practice Mode',
          );
        }

        if (input.mockExamId !== undefined) {
          const mockExam = await tx.mockExam.findUnique({
            where: { id: input.mockExamId },
            include: {
              discipline: {
                select: { id: true, isLaunched: true },
              },
            },
          });
          if (
            mockExam === null ||
            mockExam.reviewStatus !== 'PUBLISHED' ||
            !mockExam.discipline.isLaunched
          ) {
            throw new AppError('NOT_FOUND', 'Mock exam not found');
          }

          const activeTutor = await tx.attempt.findFirst({
            where: {
              userId: user.id,
              mockExamId: mockExam.id,
              mode: 'TUTOR',
              status: 'IN_PROGRESS',
            },
            select: {
              id: true,
              startedAt: true,
              expiresAt: true,
              mode: true,
            },
          });
          if (activeTutor !== null) {
            return {
              attemptId: activeTutor.id,
              startedAt: activeTutor.startedAt.toISOString(),
              expiresAt: null,
              mode: activeTutor.mode,
            };
          }

          const created = await tx.attempt.create({
            data: {
              userId: user.id,
              disciplineId: mockExam.disciplineId,
              mockExamId: mockExam.id,
              mode: 'TUTOR',
              status: 'IN_PROGRESS',
              verificationStatus: 'VERIFIED_ONLINE',
              isFreeQuotaCounted: false,
              startedAt: input.now,
              expiresAt: null,
            },
            select: {
              id: true,
              startedAt: true,
              mode: true,
            },
          });

          return {
            attemptId: created.id,
            startedAt: created.startedAt.toISOString(),
            expiresAt: null,
            mode: created.mode,
          };
        }

        // Topic Practice (optional blueprintModuleId + questionLimit)
        let targetDisciplineId: string;
        if (input.blueprintModuleId !== undefined) {
          const mod = await tx.blueprintModule.findUnique({
            where: { id: input.blueprintModuleId },
            include: {
              blueprint: {
                include: {
                  discipline: {
                    select: { id: true, isLaunched: true },
                  },
                },
              },
            },
          });
          if (mod === null || !mod.blueprint.discipline.isLaunched) {
            throw new AppError('NOT_FOUND', 'Topic not found');
          }
          targetDisciplineId = mod.blueprint.discipline.id;
        } else {
          if (user.disciplineId === null) {
            throw new AppError('VALIDATION_ERROR', 'Select a discipline before starting practice');
          }
          const discipline = await tx.discipline.findUnique({
            where: { id: user.disciplineId },
            select: { id: true, isLaunched: true },
          });
          if (discipline === null || !discipline.isLaunched) {
            throw new AppError('NOT_FOUND', 'Discipline not found');
          }
          targetDisciplineId = discipline.id;
        }

        const questionLimit = input.questionLimit ?? DEFAULT_TOPIC_PRACTICE_LIMIT;
        const questions = await tx.question.findMany({
          where: {
            disciplineId: targetDisciplineId,
            ...(input.blueprintModuleId !== undefined
              ? { blueprintModuleId: input.blueprintModuleId }
              : {}),
            reviewStatus: 'PUBLISHED',
            licenceStatus: { in: ['ORIGINAL_OWNED', 'LICENSED_PARTNER'] },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: questionLimit,
          select: {
            id: true,
            versionNumber: true,
          },
        });

        if (questions.length === 0) {
          throw new AppError('NOT_FOUND', 'No published practice questions found for this topic');
        }

        const createdAttempt = await tx.attempt.create({
          data: {
            userId: user.id,
            disciplineId: targetDisciplineId,
            mockExamId: null,
            mode: 'TUTOR',
            status: 'IN_PROGRESS',
            verificationStatus: 'VERIFIED_ONLINE',
            isFreeQuotaCounted: false,
            startedAt: input.now,
            expiresAt: null,
          },
          select: {
            id: true,
            startedAt: true,
            mode: true,
          },
        });

        await tx.attemptResponse.createMany({
          data: questions.map((q) => ({
            attemptId: createdAttempt.id,
            questionId: q.id,
            questionVersion: q.versionNumber,
            selectedOptionId: null,
            isFlagged: false,
            timeSpentSeconds: 0,
          })),
        });

        return {
          attemptId: createdAttempt.id,
          startedAt: createdAttempt.startedAt.toISOString(),
          expiresAt: null,
          mode: createdAttempt.mode,
        };
      });
    },
  };
}
