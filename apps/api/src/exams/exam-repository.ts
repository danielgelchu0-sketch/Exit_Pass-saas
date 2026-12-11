import type { AttemptMode, AttemptStatus, Prisma, PrismaClient } from '@prisma/client';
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

export interface AttemptQuestionOptionView {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect?: boolean | undefined;
}

export interface AttemptQuestionExplanationView {
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
}

export interface AttemptDeliveryItem {
  readonly questionId: string;
  readonly sortOrder: number;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly options: readonly AttemptQuestionOptionView[];
  readonly explanation?: AttemptQuestionExplanationView | null | undefined;
}

export interface GetAttemptItemsRepoInput {
  readonly userId: string;
  readonly attemptId: string;
  readonly offset: number;
  readonly limit: number;
  readonly now: Date;
}

export interface GetAttemptItemsRepoResult {
  readonly attemptId: string;
  readonly mode: AttemptMode;
  readonly status: AttemptStatus;
  readonly totalCount: number;
  readonly offset: number;
  readonly limit: number;
  readonly items: readonly AttemptDeliveryItem[];
}

export interface ExamRepository {
  listMockExams(input: ListMocksRepoInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptRepoInput): Promise<CreateAttemptRepoResult>;
  getAttemptItems(input: GetAttemptItemsRepoInput): Promise<GetAttemptItemsRepoResult>;
}

type ExamTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'discipline'
  | 'blueprintModule'
  | 'entitlement'
  | 'mockExam'
  | 'mockExamItem'
  | 'question'
  | 'attempt'
  | 'attemptResponse'
>;

interface DeliveryQuestionRecord {
  readonly id: string;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly options: readonly {
    readonly id: string;
    readonly optionIndex: number;
    readonly label: string;
    readonly bodyMarkdown: string;
    readonly bodyRenderedHtml: string | null;
    readonly isCorrect: boolean;
  }[];
  readonly explanation?: {
    readonly rationaleMarkdown: string;
    readonly rationaleHtml: string | null;
    readonly amharicConceptNotes: string | null;
    readonly reviewStatus: string;
    readonly amharicReviewStatus: string;
  } | null;
}

function mapQuestionToDeliveryItem(input: {
  readonly question: DeliveryQuestionRecord;
  readonly sortOrder: number;
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly includeAnswers: boolean;
}): AttemptDeliveryItem {
  const { question, sortOrder, selectedOptionId, isFlagged, includeAnswers } = input;
  const options: AttemptQuestionOptionView[] = question.options.map((opt) => ({
    id: opt.id,
    optionIndex: opt.optionIndex,
    label: opt.label,
    bodyMarkdown: opt.bodyMarkdown,
    bodyRenderedHtml: opt.bodyRenderedHtml,
    ...(includeAnswers ? { isCorrect: opt.isCorrect } : {}),
  }));

  if (!includeAnswers) {
    return {
      questionId: question.id,
      sortOrder,
      blueprintModuleId: question.blueprintModuleId,
      versionNumber: question.versionNumber,
      stemMarkdown: question.stemMarkdown,
      stemRenderedHtml: question.stemRenderedHtml,
      mediaObjectKey: question.mediaObjectKey,
      mediaAltText: question.mediaAltText,
      selectedOptionId,
      isFlagged,
      options,
    };
  }

  const rawExplanation = question.explanation ?? null;
  const publishedExplanation: AttemptQuestionExplanationView | null =
    rawExplanation !== null && rawExplanation.reviewStatus === 'PUBLISHED'
      ? {
          rationaleMarkdown: rawExplanation.rationaleMarkdown,
          rationaleHtml: rawExplanation.rationaleHtml,
          amharicConceptNotes:
            rawExplanation.amharicReviewStatus === 'PUBLISHED'
              ? rawExplanation.amharicConceptNotes
              : null,
        }
      : null;

  return {
    questionId: question.id,
    sortOrder,
    blueprintModuleId: question.blueprintModuleId,
    versionNumber: question.versionNumber,
    stemMarkdown: question.stemMarkdown,
    stemRenderedHtml: question.stemRenderedHtml,
    mediaObjectKey: question.mediaObjectKey,
    mediaAltText: question.mediaAltText,
    selectedOptionId,
    isFlagged,
    options,
    explanation: publishedExplanation,
  };
}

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

    async getAttemptItems(input: GetAttemptItemsRepoInput): Promise<GetAttemptItemsRepoResult> {
      return prisma.$transaction(async (tx) => {
        const attempt = await tx.attempt.findUnique({
          where: { id: input.attemptId },
          select: {
            id: true,
            userId: true,
            disciplineId: true,
            mockExamId: true,
            mode: true,
            status: true,
          },
        });
        if (attempt === null) {
          throw new AppError('NOT_FOUND', 'Attempt not found');
        }
        if (attempt.userId !== input.userId) {
          throw new AppError('FORBIDDEN', 'You do not have access to this attempt');
        }

        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true, status: true },
        });
        if (user === null) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }

        if (attempt.status === 'CANCELLED') {
          throw new AppError('ATTEMPT_LOCKED', 'Attempt is cancelled');
        }

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);
        // Never leak answer keys or explanations in TIMED mode or for unpaid users
        const includeAnswers = attempt.mode === 'TUTOR' && hasActivePass;

        const publishedQuestionFilter = {
          reviewStatus: 'PUBLISHED' as const,
          licenceStatus: { in: ['ORIGINAL_OWNED' as const, 'LICENSED_PARTNER' as const] },
        };

        if (attempt.mockExamId !== null) {
          const whereMockItems = {
            mockExamId: attempt.mockExamId,
            question: publishedQuestionFilter,
          };
          const totalCount = await tx.mockExamItem.count({ where: whereMockItems });
          const mockItems = await tx.mockExamItem.findMany({
            where: whereMockItems,
            orderBy: { sortOrder: 'asc' },
            skip: input.offset,
            take: input.limit,
            include: {
              question: {
                include: {
                  options: { orderBy: { optionIndex: 'asc' } },
                  ...(includeAnswers ? { explanation: true } : {}),
                },
              },
            },
          });

          const questionIds = mockItems.map((item) => item.questionId);
          const savedResponses =
            questionIds.length > 0
              ? await tx.attemptResponse.findMany({
                  where: {
                    attemptId: attempt.id,
                    questionId: { in: questionIds },
                  },
                  select: {
                    questionId: true,
                    selectedOptionId: true,
                    isFlagged: true,
                  },
                })
              : [];
          const responseByQuestionId = new Map(
            savedResponses.map((resp) => [resp.questionId, resp]),
          );

          const items = mockItems.map((row) => {
            const saved = responseByQuestionId.get(row.questionId);
            return mapQuestionToDeliveryItem({
              question: row.question,
              sortOrder: row.sortOrder,
              selectedOptionId: saved?.selectedOptionId ?? null,
              isFlagged: saved?.isFlagged ?? false,
              includeAnswers,
            });
          });

          return {
            attemptId: attempt.id,
            mode: attempt.mode,
            status: attempt.status,
            totalCount,
            offset: input.offset,
            limit: input.limit,
            items,
          };
        }

        const whereAttemptResponses = {
          attemptId: attempt.id,
          question: publishedQuestionFilter,
        };
        const totalCount = await tx.attemptResponse.count({ where: whereAttemptResponses });
        const responseRows = await tx.attemptResponse.findMany({
          where: whereAttemptResponses,
          orderBy: [{ question: { createdAt: 'asc' } }, { questionId: 'asc' }],
          skip: input.offset,
          take: input.limit,
          include: {
            question: {
              include: {
                options: { orderBy: { optionIndex: 'asc' } },
                ...(includeAnswers ? { explanation: true } : {}),
              },
            },
          },
        });

        const items = responseRows.map((row, idx) =>
          mapQuestionToDeliveryItem({
            question: row.question,
            sortOrder: input.offset + idx + 1,
            selectedOptionId: row.selectedOptionId,
            isFlagged: row.isFlagged,
            includeAnswers,
          }),
        );

        return {
          attemptId: attempt.id,
          mode: attempt.mode,
          status: attempt.status,
          totalCount,
          offset: input.offset,
          limit: input.limit,
          items,
        };
      });
    },
  };
}
