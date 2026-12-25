import type { AttemptMode, AttemptStatus, Prisma, PrismaClient } from '@prisma/client';
import { extractExamYearFromTitle } from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';
import { updateMasterySnapshotsForAttempt } from '../readiness/mastery-updater.ts';

export const FREE_LIFETIME_TIMED_MOCK_LIMIT = 1;
export const FREE_LIFETIME_WHOLE_PRACTICE_LIMIT = 1;
export const DEFAULT_TOPIC_PRACTICE_LIMIT = 20;
export const MAX_TOPIC_PRACTICE_LIMIT = 100;
export const RESPONSE_GRACE_WINDOW_MS = 30_000;
export const DEFAULT_PASS_MARK_PERCENT = 50;

const EXIT_EXAM_PATTERN = /\bexit\s+(?:[a-z]+\s+)?exam(?:ination)?s?\b/i;

export function isExitExamTitle(title: string): boolean {
  return EXIT_EXAM_PATTERN.test(title);
}

export interface MockExamCatalogItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible: boolean;
  readonly isFreeExit?: boolean | undefined;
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

export interface SaveAttemptResponseItemInput {
  readonly questionId: string;
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly timeSpentSeconds: number;
}

export interface SaveAttemptResponsesRepoInput {
  readonly userId: string;
  readonly attemptId: string;
  readonly responses: readonly SaveAttemptResponseItemInput[];
  readonly now: Date;
}

export interface TutorResponseFeedbackItem {
  readonly questionId: string;
  readonly selectedOptionId: string | null;
  readonly isCorrect: boolean | null;
  readonly correctOptionId: string | null;
  readonly explanation: AttemptQuestionExplanationView | null;
}

export interface SaveAttemptResponsesRepoResult {
  readonly savedCount: number;
  readonly serverTime: string;
  readonly feedback?: readonly TutorResponseFeedbackItem[] | undefined;
}

export interface SubmitAttemptRepoInput {
  readonly userId: string;
  readonly attemptId: string;
  readonly now: Date;
}

export interface SubmitAttemptRepoResult {
  readonly attemptId: string;
  readonly status: AttemptStatus;
  readonly scoreCorrect: number;
  readonly scoreTotal: number;
  readonly scorePercent: number;
  readonly passMarkPercent: number;
  readonly passed: boolean;
}

export interface GetAttemptResultRepoInput {
  readonly userId: string;
  readonly attemptId: string;
  readonly now: Date;
}

export interface AttemptResultSummary {
  readonly id: string;
  readonly mode: AttemptMode;
  readonly status: AttemptStatus;
  readonly verificationStatus: string;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly submittedAt: string | null;
  readonly scoreCorrect: number;
  readonly scoreTotal: number;
  readonly scorePercent: number;
}

export interface ModuleBreakdownItem {
  readonly blueprintModuleId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly totalCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
}

export interface AttemptReviewItem {
  readonly questionId: string;
  readonly sortOrder: number;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly selectedOptionId: string | null;
  readonly correctOptionId: string | null;
  readonly isCorrect: boolean;
  readonly isFlagged: boolean;
  readonly timeSpentSeconds: number;
  readonly options: readonly AttemptQuestionOptionView[];
  readonly explanation: AttemptQuestionExplanationView | null;
}

export interface GetAttemptResultRepoResult {
  readonly attempt: AttemptResultSummary;
  readonly passed: boolean;
  readonly passMarkPercent: number;
  readonly moduleBreakdown: readonly ModuleBreakdownItem[];
  readonly itemsWithRationales: readonly AttemptReviewItem[];
}

export interface ExamRepository {
  listMockExams(input: ListMocksRepoInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptRepoInput): Promise<CreateAttemptRepoResult>;
  getAttemptItems(input: GetAttemptItemsRepoInput): Promise<GetAttemptItemsRepoResult>;
  saveAttemptResponses(
    input: SaveAttemptResponsesRepoInput,
  ): Promise<SaveAttemptResponsesRepoResult>;
  submitAttempt(input: SubmitAttemptRepoInput): Promise<SubmitAttemptRepoResult>;
  getAttemptResult(input: GetAttemptResultRepoInput): Promise<GetAttemptResultRepoResult>;
}

type ExamTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'discipline'
  | 'blueprintModule'
  | 'entitlement'
  | 'examSitting'
  | 'mockExam'
  | 'mockExamItem'
  | 'question'
  | 'questionOption'
  | 'attempt'
  | 'attemptResponse'
  | 'masterySnapshot'
>;

/**
 * The single free preview exam per department is the first published Exit Mock,
 * unless an earlier published Exit Mock is explicitly free-eligible. Everything
 * else (including additional free-eligible model exams) requires an active pass.
 */
async function resolveDesignatedFreeExitMock(
  tx: ExamTx,
  disciplineId: string,
): Promise<string | null> {
  const exitMocks = await tx.mockExam.findMany({
    where: { disciplineId, reviewStatus: 'PUBLISHED' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, isFreeEligible: true },
  });
  const exits = exitMocks.filter((mock) => isExitExamTitle(mock.title));
  if (exits.length === 0) return null;
  const designated = exits.find((mock) => mock.isFreeEligible) ?? exits[0];
  return designated?.id ?? null;
}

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

function toPublishedExplanation(
  rawExplanation:
    | {
        readonly rationaleMarkdown: string;
        readonly rationaleHtml: string | null;
        readonly amharicConceptNotes: string | null;
        readonly reviewStatus: string;
        readonly amharicReviewStatus: string;
      }
    | null
    | undefined,
): AttemptQuestionExplanationView | null {
  if (rawExplanation === null || rawExplanation === undefined) {
    return null;
  }
  if (rawExplanation.reviewStatus !== 'PUBLISHED') {
    return null;
  }
  return {
    rationaleMarkdown: rawExplanation.rationaleMarkdown,
    rationaleHtml: rawExplanation.rationaleHtml,
    amharicConceptNotes:
      rawExplanation.amharicReviewStatus === 'PUBLISHED'
        ? rawExplanation.amharicConceptNotes
        : null,
  };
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
    explanation: toPublishedExplanation(question.explanation),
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

const PUBLISHED_VERIFIED_QUESTION_FILTER = {
  reviewStatus: 'PUBLISHED' as const,
  licenceStatus: { in: ['ORIGINAL_OWNED' as const, 'LICENSED_PARTNER' as const] },
};

async function resolvePassMarkPercent(tx: ExamTx, userId: string): Promise<number> {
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

  const sitting = await tx.examSitting.findFirst({
    where: { isActive: true },
    orderBy: { passValidFrom: 'desc' },
    select: { passMarkPercent: true },
  });
  return sitting?.passMarkPercent ?? DEFAULT_PASS_MARK_PERCENT;
}

async function requireOwnedAttemptAndActiveUser(tx: ExamTx, attemptId: string, userId: string) {
  const attempt = await tx.attempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      userId: true,
      disciplineId: true,
      mockExamId: true,
      mode: true,
      status: true,
      verificationStatus: true,
      isFreeQuotaCounted: true,
      startedAt: true,
      expiresAt: true,
      submittedAt: true,
      scoreCorrect: true,
      scoreTotal: true,
      scorePercent: true,
    },
  });
  if (attempt === null) {
    throw new AppError('NOT_FOUND', 'Attempt not found');
  }
  if (attempt.userId !== userId) {
    throw new AppError('FORBIDDEN', 'You do not have access to this attempt');
  }

  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true },
  });
  if (user === null) {
    throw new AppError('NOT_FOUND', 'User not found');
  }
  if (user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
  }

  return { attempt, user };
}

async function finalizeAndScoreAttempt(
  tx: ExamTx,
  attempt: { readonly id: string; readonly userId: string; readonly mockExamId: string | null },
  targetStatus: 'SUBMITTED' | 'EXPIRED_SUBMITTED',
  now: Date,
): Promise<{
  readonly status: AttemptStatus;
  readonly scoreCorrect: number;
  readonly scoreTotal: number;
  readonly scorePercent: number;
}> {
  const scoreTotal =
    attempt.mockExamId !== null
      ? await tx.mockExamItem.count({
          where: {
            mockExamId: attempt.mockExamId,
            question: PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
        })
      : await tx.attemptResponse.count({
          where: {
            attemptId: attempt.id,
            question: PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
        });

  const savedResponses = await tx.attemptResponse.findMany({
    where: { attemptId: attempt.id },
    select: {
      id: true,
      questionId: true,
      selectedOptionId: true,
    },
  });

  const selectedOptionIds = savedResponses
    .map((resp) => resp.selectedOptionId)
    .filter((id): id is string => id !== null);

  const options =
    selectedOptionIds.length > 0
      ? await tx.questionOption.findMany({
          where: { id: { in: selectedOptionIds } },
          select: { id: true, questionId: true, isCorrect: true },
        })
      : [];
  const optionById = new Map(options.map((opt) => [opt.id, opt]));

  const correctResponseIds: string[] = [];
  const incorrectResponseIds: string[] = [];

  for (const resp of savedResponses) {
    if (resp.selectedOptionId === null) {
      incorrectResponseIds.push(resp.id);
      continue;
    }
    const matched = optionById.get(resp.selectedOptionId);
    if (matched !== undefined && matched.questionId === resp.questionId && matched.isCorrect) {
      correctResponseIds.push(resp.id);
    } else {
      incorrectResponseIds.push(resp.id);
    }
  }

  if (correctResponseIds.length > 0) {
    await tx.attemptResponse.updateMany({
      where: { id: { in: correctResponseIds } },
      data: { isCorrect: true },
    });
  }
  if (incorrectResponseIds.length > 0) {
    await tx.attemptResponse.updateMany({
      where: { id: { in: incorrectResponseIds } },
      data: { isCorrect: false },
    });
  }

  const scoreCorrect = correctResponseIds.length;
  const scorePercent = scoreTotal > 0 ? Math.round((scoreCorrect * 100) / scoreTotal) : 0;

  const updated = await tx.attempt.updateMany({
    where: {
      id: attempt.id,
      status: 'IN_PROGRESS',
    },
    data: {
      status: targetStatus,
      submittedAt: now,
      scoreCorrect,
      scoreTotal,
      scorePercent,
    },
  });

  if (updated.count === 0) {
    const current = await tx.attempt.findUnique({
      where: { id: attempt.id },
      select: {
        status: true,
        scoreCorrect: true,
        scoreTotal: true,
        scorePercent: true,
      },
    });
    if (current !== null) {
      return {
        status: current.status,
        scoreCorrect: current.scoreCorrect ?? scoreCorrect,
        scoreTotal: current.scoreTotal ?? scoreTotal,
        scorePercent: current.scorePercent ?? scorePercent,
      };
    }
  }

  await updateMasterySnapshotsForAttempt(tx, {
    userId: attempt.userId,
    attemptId: attempt.id,
  });

  return {
    status: targetStatus,
    scoreCorrect,
    scoreTotal,
    scorePercent,
  };
}

/**
 * Prisma-backed exam catalog & attempt repository enforcing server-UTC entitlement checks
 * and atomic lifetime-free mock/practice quota increments (`BR-004`).
 */
function isOperatorRole(user: { readonly role?: string | undefined }): boolean {
  return user.role === 'SUPER_ADMIN' || user.role === 'OPS_ADMIN';
}

function assertLearnerDisciplineMatch(
  user: { readonly role?: string | undefined; readonly disciplineId: string | null },
  targetDisciplineId: string,
): void {
  if (isOperatorRole(user)) {
    return;
  }
  if (user.disciplineId !== null && targetDisciplineId !== user.disciplineId) {
    throw new AppError(
      'FORBIDDEN',
      'This exam belongs to a different department than your account.',
      { reason: 'DISCIPLINE_MISMATCH' },
    );
  }
}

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
            role: true,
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
        assertLearnerDisciplineMatch(user, discipline.id);

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);
        const designatedFreeExitId = await resolveDesignatedFreeExitMock(tx, discipline.id);
        const rawMocks = await tx.mockExam.findMany({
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
            examYear: true,
            isFreeEligible: true,
            durationMinutes: true,
            questionCount: true,
          },
        });

        const mocks: MockExamCatalogItem[] = rawMocks
          .map((mock) => {
            const rawExamYear =
              'examYear' in mock ? (mock as { examYear?: number | null }).examYear : null;
            const resolvedYear = rawExamYear ?? extractExamYearFromTitle(mock.title);
            const isFreeExit = mock.id === designatedFreeExitId;
            return {
              id: mock.id,
              disciplineId: mock.disciplineId,
              blueprintId: mock.blueprintId,
              title: mock.title,
              examYear: resolvedYear,
              isFreeEligible: isFreeExit,
              isFreeExit,
              durationMinutes: mock.durationMinutes,
              questionCount: mock.questionCount,
            };
          })
          .sort((a, b) => {
            const yearDiff = (b.examYear ?? 0) - (a.examYear ?? 0);
            if (yearDiff !== 0) {
              return yearDiff;
            }
            if (a.isFreeExit !== b.isFreeExit) return a.isFreeExit ? -1 : 1;
            return a.title.localeCompare(b.title);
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
            role: true,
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
          assertLearnerDisciplineMatch(user, mockExam.disciplineId);
          const designatedFreeExitId = await resolveDesignatedFreeExitMock(
            tx,
            mockExam.disciplineId,
          );
          const isFreePreviewExam = !hasActivePass && mockExam.id === designatedFreeExitId;
          if (!hasActivePass && !isFreePreviewExam) {
            throw new AppError(
              'ENTITLEMENT_REQUIRED',
              'An active Season Pass is required for this mock exam',
            );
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
          assertLearnerDisciplineMatch(user, mockExam.disciplineId);
          const designatedFreeExitId = await resolveDesignatedFreeExitMock(
            tx,
            mockExam.disciplineId,
          );
          const isFreePreviewExam = !hasActivePass && mockExam.id === designatedFreeExitId;
          if (!hasActivePass && !isFreePreviewExam) {
            throw new AppError(
              'ENTITLEMENT_REQUIRED',
              'An active Season Pass is required for this practice exam',
            );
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
              isFreeQuotaCounted: true,
            },
          });
          if (activeTutor !== null) {
            if (!hasActivePass && !activeTutor.isFreeQuotaCounted) {
              throw new AppError(
                'ENTITLEMENT_REQUIRED',
                'An active Season Pass is required to continue this practice exam',
              );
            }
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
              isFreeQuotaCounted: !hasActivePass,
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

        // Topic Practice remains a Season Pass feature; the free trial is one full mock only.
        if (!hasActivePass) {
          throw new AppError(
            'ENTITLEMENT_REQUIRED',
            'An active Season Pass is required for Topic Practice',
          );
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
          assertLearnerDisciplineMatch(user, targetDisciplineId);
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
        const { attempt, user } = await requireOwnedAttemptAndActiveUser(
          tx,
          input.attemptId,
          input.userId,
        );

        if (attempt.status === 'CANCELLED') {
          throw new AppError('ATTEMPT_LOCKED', 'Attempt is cancelled');
        }

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);
        const designatedFreeExitId =
          attempt.mockExamId !== null
            ? await resolveDesignatedFreeExitMock(tx, attempt.disciplineId)
            : null;
        const isFreePreviewAttempt =
          !hasActivePass &&
          attempt.mockExamId !== null &&
          attempt.mockExamId === designatedFreeExitId;
        if (!hasActivePass && !isFreePreviewAttempt) {
          throw new AppError(
            'ENTITLEMENT_REQUIRED',
            'An active Season Pass is required to access this exam.',
          );
        }
        const includeAnswers =
          attempt.mode === 'TUTOR' && (hasActivePass || attempt.isFreeQuotaCounted);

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

    async saveAttemptResponses(
      input: SaveAttemptResponsesRepoInput,
    ): Promise<SaveAttemptResponsesRepoResult> {
      const txResult = await prisma.$transaction(async (tx) => {
        const { attempt, user } = await requireOwnedAttemptAndActiveUser(
          tx,
          input.attemptId,
          input.userId,
        );

        if (attempt.status !== 'IN_PROGRESS') {
          return { kind: 'LOCKED' as const };
        }

        if (
          attempt.mode === 'TIMED' &&
          attempt.expiresAt !== null &&
          input.now.getTime() > attempt.expiresAt.getTime() + RESPONSE_GRACE_WINDOW_MS
        ) {
          // Persist EXPIRED_SUBMITTED + scores cleanly, then throw ATTEMPT_LOCKED outside the TX
          await finalizeAndScoreAttempt(tx, attempt, 'EXPIRED_SUBMITTED', input.now);
          return { kind: 'LOCKED' as const };
        }

        const hasActivePass = await hasActiveEntitlement(tx, user.id, input.now);
        const includeTutorFeedback =
          attempt.mode === 'TUTOR' && (hasActivePass || attempt.isFreeQuotaCounted);

        if (input.responses.length === 0) {
          return {
            kind: 'SAVED' as const,
            savedCount: 0,
            ...(includeTutorFeedback ? { feedback: [] as TutorResponseFeedbackItem[] } : {}),
          };
        }

        const questionIds = input.responses.map((resp) => resp.questionId);
        let versionByQuestionId: Map<string, number>;

        if (attempt.mockExamId !== null) {
          const mockItems = await tx.mockExamItem.findMany({
            where: {
              mockExamId: attempt.mockExamId,
              questionId: { in: questionIds },
              question: PUBLISHED_VERIFIED_QUESTION_FILTER,
            },
            select: {
              questionId: true,
              question: {
                select: { versionNumber: true },
              },
            },
          });
          versionByQuestionId = new Map(
            mockItems.map((item) => [item.questionId, item.question.versionNumber]),
          );
        } else {
          const existingRows = await tx.attemptResponse.findMany({
            where: {
              attemptId: attempt.id,
              questionId: { in: questionIds },
              question: PUBLISHED_VERIFIED_QUESTION_FILTER,
            },
            select: {
              questionId: true,
              questionVersion: true,
            },
          });
          versionByQuestionId = new Map(
            existingRows.map((row) => [row.questionId, row.questionVersion]),
          );
        }

        for (const resp of input.responses) {
          if (!versionByQuestionId.has(resp.questionId)) {
            throw new AppError(
              'VALIDATION_ERROR',
              'One or more questions do not belong to this attempt',
            );
          }
        }

        const optionIds = Array.from(
          new Set(
            input.responses
              .map((resp) => resp.selectedOptionId)
              .filter((id): id is string => id !== null),
          ),
        );
        const options =
          optionIds.length > 0
            ? await tx.questionOption.findMany({
                where: { id: { in: optionIds } },
                select: { id: true, questionId: true, isCorrect: true },
              })
            : [];
        const optionById = new Map(options.map((opt) => [opt.id, opt]));

        for (const resp of input.responses) {
          if (
            resp.selectedOptionId !== null &&
            optionById.get(resp.selectedOptionId)?.questionId !== resp.questionId
          ) {
            throw new AppError(
              'VALIDATION_ERROR',
              'selectedOptionId does not belong to the specified question',
            );
          }
        }

        for (const resp of input.responses) {
          const questionVersion = versionByQuestionId.get(resp.questionId);
          if (questionVersion === undefined) {
            throw new AppError('VALIDATION_ERROR', 'Question version missing for attempt');
          }
          const tutorIsCorrect =
            includeTutorFeedback && resp.selectedOptionId !== null
              ? (optionById.get(resp.selectedOptionId)?.isCorrect ?? false)
              : null;

          await tx.attemptResponse.upsert({
            where: {
              attemptId_questionId: {
                attemptId: attempt.id,
                questionId: resp.questionId,
              },
            },
            create: {
              attemptId: attempt.id,
              questionId: resp.questionId,
              questionVersion,
              selectedOptionId: resp.selectedOptionId,
              isFlagged: resp.isFlagged,
              timeSpentSeconds: resp.timeSpentSeconds,
              ...(includeTutorFeedback ? { isCorrect: tutorIsCorrect } : {}),
            },
            update: {
              selectedOptionId: resp.selectedOptionId,
              isFlagged: resp.isFlagged,
              timeSpentSeconds: resp.timeSpentSeconds,
              ...(includeTutorFeedback ? { isCorrect: tutorIsCorrect } : {}),
            },
          });
        }

        if (!includeTutorFeedback) {
          return { kind: 'SAVED' as const, savedCount: input.responses.length };
        }

        const tutorQuestions = await tx.question.findMany({
          where: {
            id: { in: questionIds },
            ...PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
          include: {
            options: { orderBy: { optionIndex: 'asc' } },
            explanation: true,
          },
        });
        const tutorQuestionById = new Map(tutorQuestions.map((q) => [q.id, q]));

        const feedback: TutorResponseFeedbackItem[] = input.responses.map((resp) => {
          const q = tutorQuestionById.get(resp.questionId);
          const correctOpt = q?.options.find((opt) => opt.isCorrect) ?? null;
          const isCorrect =
            resp.selectedOptionId !== null
              ? (optionById.get(resp.selectedOptionId)?.isCorrect ?? false)
              : null;
          return {
            questionId: resp.questionId,
            selectedOptionId: resp.selectedOptionId,
            isCorrect,
            correctOptionId: correctOpt?.id ?? null,
            explanation: toPublishedExplanation(q?.explanation),
          };
        });

        return {
          kind: 'SAVED' as const,
          savedCount: input.responses.length,
          feedback,
        };
      });

      if (txResult.kind === 'LOCKED') {
        throw new AppError(
          'ATTEMPT_LOCKED',
          'This attempt has already ended and can no longer be edited',
        );
      }

      return {
        savedCount: txResult.savedCount,
        serverTime: input.now.toISOString(),
        ...(txResult.feedback !== undefined ? { feedback: txResult.feedback } : {}),
      };
    },

    async submitAttempt(input: SubmitAttemptRepoInput): Promise<SubmitAttemptRepoResult> {
      return prisma.$transaction(async (tx) => {
        const { attempt, user } = await requireOwnedAttemptAndActiveUser(
          tx,
          input.attemptId,
          input.userId,
        );

        if (attempt.status === 'CANCELLED') {
          throw new AppError('ATTEMPT_LOCKED', 'Cancelled attempts cannot be submitted');
        }

        const passMarkPercent = await resolvePassMarkPercent(tx, user.id);

        if (attempt.status !== 'IN_PROGRESS') {
          const scoreCorrect = attempt.scoreCorrect ?? 0;
          const scoreTotal = attempt.scoreTotal ?? 0;
          const scorePercent = attempt.scorePercent ?? 0;
          return {
            attemptId: attempt.id,
            status: attempt.status,
            scoreCorrect,
            scoreTotal,
            scorePercent,
            passMarkPercent,
            passed: scorePercent >= passMarkPercent,
          };
        }

        const isTimedOut =
          attempt.mode === 'TIMED' &&
          attempt.expiresAt !== null &&
          input.now.getTime() > attempt.expiresAt.getTime() + RESPONSE_GRACE_WINDOW_MS;
        const targetStatus = isTimedOut ? 'EXPIRED_SUBMITTED' : 'SUBMITTED';

        const finalized = await finalizeAndScoreAttempt(tx, attempt, targetStatus, input.now);
        await hasActiveEntitlement(tx, user.id, input.now);
        return {
          attemptId: attempt.id,
          status: finalized.status,
          scoreCorrect: finalized.scoreCorrect,
          scoreTotal: finalized.scoreTotal,
          scorePercent: finalized.scorePercent,
          passMarkPercent,
          passed: finalized.scorePercent >= passMarkPercent,
        };
      });
    },

    async getAttemptResult(input: GetAttemptResultRepoInput): Promise<GetAttemptResultRepoResult> {
      return prisma.$transaction(async (tx) => {
        const { attempt, user } = await requireOwnedAttemptAndActiveUser(
          tx,
          input.attemptId,
          input.userId,
        );

        if (attempt.status === 'IN_PROGRESS') {
          throw new AppError('NOT_SUBMITTED', 'Attempt must be submitted before viewing results');
        }
        if (attempt.status === 'CANCELLED') {
          throw new AppError('ATTEMPT_LOCKED', 'Cancelled attempts do not have results');
        }

        const passMarkPercent = await resolvePassMarkPercent(tx, user.id);
        const scoreCorrect = attempt.scoreCorrect ?? 0;
        const scoreTotal = attempt.scoreTotal ?? 0;
        const scorePercent = attempt.scorePercent ?? 0;

        interface ReviewSourceRow {
          readonly sortOrder: number;
          readonly question: DeliveryQuestionRecord & {
            readonly blueprintModule: {
              readonly id: string;
              readonly code: string;
              readonly title: string;
              readonly amharicTitle: string | null;
              readonly sortOrder: number;
            };
          };
          readonly selectedOptionId: string | null;
          readonly isCorrect: boolean | null;
          readonly isFlagged: boolean;
          readonly timeSpentSeconds: number;
        }

        let sourceRows: ReviewSourceRow[];

        if (attempt.mockExamId !== null) {
          const mockItems = await tx.mockExamItem.findMany({
            where: {
              mockExamId: attempt.mockExamId,
              question: PUBLISHED_VERIFIED_QUESTION_FILTER,
            },
            orderBy: { sortOrder: 'asc' },
            include: {
              question: {
                include: {
                  blueprintModule: {
                    select: {
                      id: true,
                      code: true,
                      title: true,
                      amharicTitle: true,
                      sortOrder: true,
                    },
                  },
                  options: { orderBy: { optionIndex: 'asc' } },
                  explanation: true,
                },
              },
            },
          });

          const savedResponses = await tx.attemptResponse.findMany({
            where: { attemptId: attempt.id },
            select: {
              questionId: true,
              selectedOptionId: true,
              isCorrect: true,
              isFlagged: true,
              timeSpentSeconds: true,
            },
          });
          const responseByQuestionId = new Map(savedResponses.map((r) => [r.questionId, r]));

          sourceRows = mockItems.map((row) => {
            const saved = responseByQuestionId.get(row.questionId);
            return {
              sortOrder: row.sortOrder,
              question: row.question,
              selectedOptionId: saved?.selectedOptionId ?? null,
              isCorrect: saved?.isCorrect ?? null,
              isFlagged: saved?.isFlagged ?? false,
              timeSpentSeconds: saved?.timeSpentSeconds ?? 0,
            };
          });
        } else {
          const responseRows = await tx.attemptResponse.findMany({
            where: {
              attemptId: attempt.id,
              question: PUBLISHED_VERIFIED_QUESTION_FILTER,
            },
            orderBy: [{ question: { createdAt: 'asc' } }, { questionId: 'asc' }],
            include: {
              question: {
                include: {
                  blueprintModule: {
                    select: {
                      id: true,
                      code: true,
                      title: true,
                      amharicTitle: true,
                      sortOrder: true,
                    },
                  },
                  options: { orderBy: { optionIndex: 'asc' } },
                  explanation: true,
                },
              },
            },
          });

          sourceRows = responseRows.map((row, idx) => ({
            sortOrder: idx + 1,
            question: row.question,
            selectedOptionId: row.selectedOptionId,
            isCorrect: row.isCorrect,
            isFlagged: row.isFlagged,
            timeSpentSeconds: row.timeSpentSeconds,
          }));
        }

        const moduleAccum = new Map<
          string,
          {
            blueprintModuleId: string;
            code: string;
            title: string;
            amharicTitle: string | null;
            sortOrder: number;
            totalCount: number;
            correctCount: number;
          }
        >();

        const itemsWithRationales: AttemptReviewItem[] = sourceRows.map((row) => {
          const q = row.question;
          const correctOption = q.options.find((opt) => opt.isCorrect) ?? null;
          const isCorrect =
            row.isCorrect ??
            (row.selectedOptionId !== null &&
              correctOption !== null &&
              row.selectedOptionId === correctOption.id);

          const mod = q.blueprintModule;
          const existingMod = moduleAccum.get(mod.id);
          if (existingMod === undefined) {
            moduleAccum.set(mod.id, {
              blueprintModuleId: mod.id,
              code: mod.code,
              title: mod.title,
              amharicTitle: mod.amharicTitle,
              sortOrder: mod.sortOrder,
              totalCount: 1,
              correctCount: isCorrect ? 1 : 0,
            });
          } else {
            existingMod.totalCount += 1;
            if (isCorrect) {
              existingMod.correctCount += 1;
            }
          }

          return {
            questionId: q.id,
            sortOrder: row.sortOrder,
            blueprintModuleId: q.blueprintModuleId,
            versionNumber: q.versionNumber,
            stemMarkdown: q.stemMarkdown,
            stemRenderedHtml: q.stemRenderedHtml,
            mediaObjectKey: q.mediaObjectKey,
            mediaAltText: q.mediaAltText,
            selectedOptionId: row.selectedOptionId,
            correctOptionId: correctOption?.id ?? null,
            isCorrect,
            isFlagged: row.isFlagged,
            timeSpentSeconds: row.timeSpentSeconds,
            options: q.options.map((opt) => ({
              id: opt.id,
              optionIndex: opt.optionIndex,
              label: opt.label,
              bodyMarkdown: opt.bodyMarkdown,
              bodyRenderedHtml: opt.bodyRenderedHtml,
              isCorrect: opt.isCorrect,
            })),
            explanation: toPublishedExplanation(q.explanation),
          };
        });

        const moduleBreakdown: ModuleBreakdownItem[] = Array.from(moduleAccum.values())
          .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
          .map((mod) => ({
            blueprintModuleId: mod.blueprintModuleId,
            code: mod.code,
            title: mod.title,
            amharicTitle: mod.amharicTitle,
            totalCount: mod.totalCount,
            correctCount: mod.correctCount,
            accuracyPercent:
              mod.totalCount > 0 ? Math.round((mod.correctCount * 100) / mod.totalCount) : 0,
          }));

        return {
          attempt: {
            id: attempt.id,
            mode: attempt.mode,
            status: attempt.status,
            verificationStatus: attempt.verificationStatus,
            startedAt: attempt.startedAt.toISOString(),
            expiresAt: attempt.expiresAt?.toISOString() ?? null,
            submittedAt: attempt.submittedAt?.toISOString() ?? null,
            scoreCorrect,
            scoreTotal,
            scorePercent,
          },
          passed: scorePercent >= passMarkPercent,
          passMarkPercent,
          moduleBreakdown,
          itemsWithRationales,
        };
      });
    },
  };
}
