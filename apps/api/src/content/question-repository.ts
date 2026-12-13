import type { LicenceStatus, Prisma, PrismaClient, ReviewStatus } from '@prisma/client';
import {
  ContentSchemaValidationError,
  isVerifiedLicenceStatus,
  renderKatexMarkdown,
  renderQuestionContentHtml,
  type ValidatedBulkQuestionItem,
  type ValidatedQuestionExplanationInput,
  type ValidatedQuestionOptionInput,
} from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';

export interface AdminQuestionOptionView {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect: boolean;
}

export interface AdminExplanationView {
  readonly id: string;
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
  readonly amharicReviewStatus: ReviewStatus;
  readonly reviewStatus: ReviewStatus;
}

export interface AdminQuestionRecord {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly authorId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly provenanceNote: string;
  readonly licenceStatus: LicenceStatus;
  readonly reviewStatus: ReviewStatus;
  readonly publishedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly options: readonly AdminQuestionOptionView[];
  readonly explanation: AdminExplanationView | null;
}

export interface LearnerQuestionOptionView {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect?: boolean | undefined;
}

export interface LearnerExplanationView {
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
}

export interface LearnerQuestionItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly options: readonly LearnerQuestionOptionView[];
  readonly explanation?: LearnerExplanationView | null | undefined;
}

export interface CreateQuestionRepoInput {
  readonly authorId: string;
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly stemMarkdown: string;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly provenanceNote: string;
  readonly licenceStatus: LicenceStatus;
  readonly options: readonly ValidatedQuestionOptionInput[];
  readonly explanation: ValidatedQuestionExplanationInput;
  readonly publishNow: boolean;
  readonly now: Date;
}

export interface UpdateQuestionRepoInput {
  readonly questionId: string;
  readonly actorUserId: string;
  readonly blueprintModuleId?: string | undefined;
  readonly stemMarkdown?: string | undefined;
  readonly mediaObjectKey?: string | null | undefined;
  readonly mediaAltText?: string | null | undefined;
  readonly provenanceNote?: string | undefined;
  readonly licenceStatus?: LicenceStatus | undefined;
  readonly options?: readonly ValidatedQuestionOptionInput[] | undefined;
  readonly explanation?: ValidatedQuestionExplanationInput | undefined;
  readonly now: Date;
}

export interface PublishQuestionRepoInput {
  readonly questionId: string;
  readonly actorUserId: string;
  readonly now: Date;
}

export interface ListLearnerQuestionsFilter {
  readonly disciplineId: string;
  readonly blueprintModuleId?: string | undefined;
  readonly includeAnswers: boolean;
  readonly limit?: number | undefined;
}

export interface ListAdminQuestionsFilter {
  readonly disciplineId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
  readonly reviewStatus?: ReviewStatus | undefined;
  readonly licenceStatus?: LicenceStatus | undefined;
  readonly limit?: number | undefined;
}

export interface BulkImportQuestionsRepoInput {
  readonly authorId: string;
  readonly disciplineId: string;
  readonly blueprintId: string | null;
  readonly questions: readonly ValidatedBulkQuestionItem[];
  readonly now: Date;
}

export interface BulkImportQuestionsResult {
  readonly importedCount: number;
  readonly publishedCount: number;
  readonly draftCount: number;
  readonly questions: readonly AdminQuestionRecord[];
}

export interface QuestionRepository {
  createQuestion(input: CreateQuestionRepoInput): Promise<AdminQuestionRecord>;
  updateQuestion(input: UpdateQuestionRepoInput): Promise<AdminQuestionRecord>;
  publishQuestion(input: PublishQuestionRepoInput): Promise<AdminQuestionRecord>;
  getQuestionByIdForAdmin(questionId: string): Promise<AdminQuestionRecord | null>;
  listQuestionsForAdmin(filter: ListAdminQuestionsFilter): Promise<readonly AdminQuestionRecord[]>;
  bulkImportQuestions(input: BulkImportQuestionsRepoInput): Promise<BulkImportQuestionsResult>;
  listPublishedQuestionsForLearners(
    filter: ListLearnerQuestionsFilter,
  ): Promise<readonly LearnerQuestionItem[]>;
}

const QUESTION_FULL_INCLUDE = {
  options: {
    orderBy: { optionIndex: 'asc' as const },
  },
  explanation: true,
} as const;

type PrismaQuestionWithRelations = Prisma.QuestionGetPayload<{
  include: typeof QUESTION_FULL_INCLUDE;
}>;

function toAdminQuestionRecord(row: PrismaQuestionWithRelations): AdminQuestionRecord {
  return {
    id: row.id,
    disciplineId: row.disciplineId,
    blueprintModuleId: row.blueprintModuleId,
    authorId: row.authorId,
    versionNumber: row.versionNumber,
    stemMarkdown: row.stemMarkdown,
    stemRenderedHtml: row.stemRenderedHtml,
    mediaObjectKey: row.mediaObjectKey,
    mediaAltText: row.mediaAltText,
    provenanceNote: row.provenanceNote,
    licenceStatus: row.licenceStatus,
    reviewStatus: row.reviewStatus,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    options: row.options.map((opt) => ({
      id: opt.id,
      optionIndex: opt.optionIndex,
      label: opt.label,
      bodyMarkdown: opt.bodyMarkdown,
      bodyRenderedHtml: opt.bodyRenderedHtml,
      isCorrect: opt.isCorrect,
    })),
    explanation:
      row.explanation === null
        ? null
        : {
            id: row.explanation.id,
            rationaleMarkdown: row.explanation.rationaleMarkdown,
            rationaleHtml: row.explanation.rationaleHtml,
            amharicConceptNotes: row.explanation.amharicConceptNotes,
            amharicReviewStatus: row.explanation.amharicReviewStatus,
            reviewStatus: row.explanation.reviewStatus,
          },
  };
}

function toAuditSnapshot(q: AdminQuestionRecord): Prisma.InputJsonObject {
  return {
    id: q.id,
    versionNumber: q.versionNumber,
    blueprintModuleId: q.blueprintModuleId,
    licenceStatus: q.licenceStatus,
    reviewStatus: q.reviewStatus,
    publishedAt: q.publishedAt?.toISOString() ?? null,
    optionCount: q.options.length,
  };
}

function toLearnerQuestionItem(
  row: PrismaQuestionWithRelations,
  includeAnswers: boolean,
): LearnerQuestionItem {
  const options: LearnerQuestionOptionView[] = row.options.map((opt) => ({
    id: opt.id,
    optionIndex: opt.optionIndex,
    label: opt.label,
    bodyMarkdown: opt.bodyMarkdown,
    bodyRenderedHtml: opt.bodyRenderedHtml,
    ...(includeAnswers ? { isCorrect: opt.isCorrect } : {}),
  }));

  return {
    id: row.id,
    disciplineId: row.disciplineId,
    blueprintModuleId: row.blueprintModuleId,
    versionNumber: row.versionNumber,
    stemMarkdown: row.stemMarkdown,
    stemRenderedHtml: row.stemRenderedHtml,
    mediaObjectKey: row.mediaObjectKey,
    mediaAltText: row.mediaAltText,
    options,
    ...(includeAnswers
      ? {
          explanation:
            row.explanation !== null && row.explanation.reviewStatus === 'PUBLISHED'
              ? {
                  rationaleMarkdown: row.explanation.rationaleMarkdown,
                  rationaleHtml: row.explanation.rationaleHtml,
                  amharicConceptNotes:
                    row.explanation.amharicReviewStatus === 'PUBLISHED'
                      ? row.explanation.amharicConceptNotes
                      : null,
                }
              : null,
        }
      : {}),
  };
}

function runKatexPreRender<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err: unknown) {
    if (err instanceof ContentSchemaValidationError) {
      throw new AppError('VALIDATION_ERROR', err.message, { issues: err.issues });
    }
    throw err;
  }
}

/**
 * Prisma-backed content repository supporting single-operator Question/Option/Explanation
 * authoring, KaTeX HTML pre-rendering on save/publish, version increments without mutating
 * historical AttemptResponse snapshots, direct ADMIN publish, and strict PUBLISHED +
 * verified-licence learner queries.
 */
export function createPrismaQuestionRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'question'>,
): QuestionRepository {
  return {
    async createQuestion(input: CreateQuestionRepoInput): Promise<AdminQuestionRecord> {
      if (input.publishNow && !isVerifiedLicenceStatus(input.licenceStatus)) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Cannot publish a question without verified ORIGINAL_OWNED or LICENSED_PARTNER licenceStatus',
        );
      }

      const rendered = runKatexPreRender(() =>
        renderQuestionContentHtml({
          stemMarkdown: input.stemMarkdown,
          options: input.options,
          rationaleMarkdown: input.explanation.rationaleMarkdown,
        }),
      );

      return prisma.$transaction(async (tx) => {
        const mod = await tx.blueprintModule.findUnique({
          where: { id: input.blueprintModuleId },
          include: { blueprint: { select: { disciplineId: true } } },
        });
        if (mod === null) {
          throw new AppError('NOT_FOUND', 'Blueprint module not found');
        }
        if (mod.blueprint.disciplineId !== input.disciplineId) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Blueprint module does not belong to the specified discipline',
          );
        }

        const reviewStatus: ReviewStatus = input.publishNow ? 'PUBLISHED' : 'DRAFT';
        const publishedAt = input.publishNow ? input.now : null;

        const created = await tx.question.create({
          data: {
            disciplineId: input.disciplineId,
            blueprintModuleId: input.blueprintModuleId,
            authorId: input.authorId,
            versionNumber: 1,
            stemMarkdown: input.stemMarkdown,
            stemRenderedHtml: rendered.stemRenderedHtml,
            mediaObjectKey: input.mediaObjectKey,
            mediaAltText: input.mediaAltText,
            provenanceNote: input.provenanceNote,
            licenceStatus: input.licenceStatus,
            reviewStatus,
            publishedAt,
            options: {
              create: input.options.map((opt) => ({
                optionIndex: opt.optionIndex,
                label: opt.label,
                bodyMarkdown: opt.bodyMarkdown,
                bodyRenderedHtml: rendered.optionRenderedHtmlByIndex.get(opt.optionIndex) ?? null,
                isCorrect: opt.isCorrect,
              })),
            },
            explanation: {
              create: {
                rationaleMarkdown: input.explanation.rationaleMarkdown,
                rationaleHtml: rendered.rationaleHtml,
                amharicConceptNotes: input.explanation.amharicConceptNotes,
                reviewStatus,
                amharicReviewStatus:
                  input.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
              },
            },
          },
          include: QUESTION_FULL_INCLUDE,
        });

        const record = toAdminQuestionRecord(created);
        await tx.auditLog.create({
          data: {
            actorUserId: input.authorId,
            action: input.publishNow ? 'QUESTION_CREATED_PUBLISHED' : 'QUESTION_CREATED',
            targetType: 'QUESTION',
            targetId: record.id,
            afterJson: toAuditSnapshot(record),
          },
        });

        return record;
      });
    },

    async updateQuestion(input: UpdateQuestionRepoInput): Promise<AdminQuestionRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.question.findUnique({
          where: { id: input.questionId },
          include: QUESTION_FULL_INCLUDE,
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Question not found');
        }

        const beforeRecord = toAdminQuestionRecord(existing);

        if (input.blueprintModuleId !== undefined) {
          const mod = await tx.blueprintModule.findUnique({
            where: { id: input.blueprintModuleId },
            include: { blueprint: { select: { disciplineId: true } } },
          });
          if (mod === null) {
            throw new AppError('NOT_FOUND', 'Blueprint module not found');
          }
          if (mod.blueprint.disciplineId !== existing.disciplineId) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Blueprint module does not belong to the question discipline',
            );
          }
        }

        const nextMediaObjectKey =
          input.mediaObjectKey !== undefined ? input.mediaObjectKey : existing.mediaObjectKey;
        const nextMediaAltText =
          input.mediaAltText !== undefined ? input.mediaAltText : existing.mediaAltText;
        if (nextMediaObjectKey !== null && nextMediaAltText === null) {
          throw new AppError(
            'VALIDATION_ERROR',
            'mediaAltText is required when mediaObjectKey is set',
          );
        }

        const nextLicenceStatus = input.licenceStatus ?? existing.licenceStatus;
        const shouldDemote =
          existing.reviewStatus === 'PUBLISHED' && !isVerifiedLicenceStatus(nextLicenceStatus);
        const nextReviewStatus: ReviewStatus = shouldDemote ? 'DRAFT' : existing.reviewStatus;
        const nextPublishedAt = shouldDemote ? null : existing.publishedAt;

        const nextStemRenderedHtml =
          input.stemMarkdown !== undefined
            ? runKatexPreRender(() =>
                renderKatexMarkdown(input.stemMarkdown as string, {
                  path: 'question.stemMarkdown',
                }),
              )
            : undefined;

        const nextOptionHtmlByIndex =
          input.options !== undefined
            ? runKatexPreRender(() => {
                const map = new Map<number, string>();
                const opts = input.options ?? [];
                for (let i = 0; i < opts.length; i += 1) {
                  const opt = opts[i];
                  if (opt === undefined) continue;
                  map.set(
                    opt.optionIndex,
                    renderKatexMarkdown(opt.bodyMarkdown, {
                      path: `question.options[${i}].bodyMarkdown`,
                      inlineContainer: true,
                    }),
                  );
                }
                return map;
              })
            : undefined;

        const nextRationaleHtml =
          input.explanation !== undefined
            ? runKatexPreRender(() =>
                renderKatexMarkdown(
                  (input.explanation as ValidatedQuestionExplanationInput).rationaleMarkdown,
                  {
                    path: 'question.explanation.rationaleMarkdown',
                  },
                ),
              )
            : undefined;

        if (input.options !== undefined) {
          const existingByIndex = new Map(existing.options.map((opt) => [opt.optionIndex, opt]));
          const incomingIndexes = new Set(input.options.map((opt) => opt.optionIndex));

          const removedOptions = existing.options.filter(
            (opt) => !incomingIndexes.has(opt.optionIndex),
          );
          if (removedOptions.length > 0) {
            const removedIds = removedOptions.map((opt) => opt.id);
            const refCount = await tx.attemptResponse.count({
              where: { selectedOptionId: { in: removedIds } },
            });
            if (refCount > 0) {
              throw new AppError(
                'CONFLICT',
                'Cannot remove options referenced by historical attempt responses',
              );
            }
            await tx.questionOption.deleteMany({
              where: { id: { in: removedIds } },
            });
          }

          for (const opt of input.options) {
            const bodyRenderedHtml = nextOptionHtmlByIndex?.get(opt.optionIndex) ?? null;
            const matched = existingByIndex.get(opt.optionIndex);
            if (matched !== undefined) {
              await tx.questionOption.update({
                where: { id: matched.id },
                data: {
                  label: opt.label,
                  bodyMarkdown: opt.bodyMarkdown,
                  bodyRenderedHtml,
                  isCorrect: opt.isCorrect,
                },
              });
            } else {
              await tx.questionOption.create({
                data: {
                  questionId: existing.id,
                  optionIndex: opt.optionIndex,
                  label: opt.label,
                  bodyMarkdown: opt.bodyMarkdown,
                  bodyRenderedHtml,
                  isCorrect: opt.isCorrect,
                },
              });
            }
          }
        }

        if (input.explanation !== undefined) {
          if (existing.explanation !== null) {
            await tx.explanation.update({
              where: { id: existing.explanation.id },
              data: {
                rationaleMarkdown: input.explanation.rationaleMarkdown,
                rationaleHtml: nextRationaleHtml ?? null,
                amharicConceptNotes: input.explanation.amharicConceptNotes,
                reviewStatus: nextReviewStatus,
                amharicReviewStatus:
                  input.explanation.amharicConceptNotes !== null ? nextReviewStatus : 'DRAFT',
              },
            });
          } else {
            await tx.explanation.create({
              data: {
                questionId: existing.id,
                rationaleMarkdown: input.explanation.rationaleMarkdown,
                rationaleHtml: nextRationaleHtml ?? null,
                amharicConceptNotes: input.explanation.amharicConceptNotes,
                reviewStatus: nextReviewStatus,
                amharicReviewStatus:
                  input.explanation.amharicConceptNotes !== null ? nextReviewStatus : 'DRAFT',
              },
            });
          }
        } else if (shouldDemote && existing.explanation !== null) {
          await tx.explanation.update({
            where: { id: existing.explanation.id },
            data: {
              reviewStatus: 'DRAFT',
              amharicReviewStatus: 'DRAFT',
            },
          });
        }

        const updated = await tx.question.update({
          where: { id: existing.id },
          data: {
            versionNumber: existing.versionNumber + 1,
            ...(input.blueprintModuleId !== undefined
              ? { blueprintModuleId: input.blueprintModuleId }
              : {}),
            ...(input.stemMarkdown !== undefined ? { stemMarkdown: input.stemMarkdown } : {}),
            ...(nextStemRenderedHtml !== undefined
              ? { stemRenderedHtml: nextStemRenderedHtml }
              : {}),
            ...(input.mediaObjectKey !== undefined ? { mediaObjectKey: input.mediaObjectKey } : {}),
            ...(input.mediaAltText !== undefined ? { mediaAltText: input.mediaAltText } : {}),
            ...(input.provenanceNote !== undefined ? { provenanceNote: input.provenanceNote } : {}),
            ...(input.licenceStatus !== undefined ? { licenceStatus: input.licenceStatus } : {}),
            reviewStatus: nextReviewStatus,
            publishedAt: nextPublishedAt,
          },
          include: QUESTION_FULL_INCLUDE,
        });

        const afterRecord = toAdminQuestionRecord(updated);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'QUESTION_UPDATED',
            targetType: 'QUESTION',
            targetId: afterRecord.id,
            beforeJson: toAuditSnapshot(beforeRecord),
            afterJson: toAuditSnapshot(afterRecord),
          },
        });

        return afterRecord;
      });
    },

    async publishQuestion(input: PublishQuestionRepoInput): Promise<AdminQuestionRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.question.findUnique({
          where: { id: input.questionId },
          include: QUESTION_FULL_INCLUDE,
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Question not found');
        }

        if (!isVerifiedLicenceStatus(existing.licenceStatus)) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Question licenceStatus must be ORIGINAL_OWNED or LICENSED_PARTNER before publishing',
          );
        }

        const correctCount = existing.options.filter((o) => o.isCorrect).length;
        if (existing.options.length < 2 || correctCount !== 1 || existing.explanation === null) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Question must have at least 2 options, 1 correct option, and an explanation before publishing',
          );
        }

        if (existing.reviewStatus === 'PUBLISHED') {
          return toAdminQuestionRecord(existing);
        }

        const beforeRecord = toAdminQuestionRecord(existing);
        const existingExplanation = existing.explanation;
        const backfilledStemHtml =
          existing.stemRenderedHtml ??
          runKatexPreRender(() =>
            renderKatexMarkdown(existing.stemMarkdown, { path: 'question.stemMarkdown' }),
          );
        const backfilledRationaleHtml =
          existingExplanation.rationaleHtml ??
          runKatexPreRender(() =>
            renderKatexMarkdown(existingExplanation.rationaleMarkdown, {
              path: 'question.explanation.rationaleMarkdown',
            }),
          );

        for (let i = 0; i < existing.options.length; i += 1) {
          const opt = existing.options[i];
          if (opt !== undefined && opt.bodyRenderedHtml === null) {
            const renderedOptHtml = runKatexPreRender(() =>
              renderKatexMarkdown(opt.bodyMarkdown, {
                path: `question.options[${i}].bodyMarkdown`,
                inlineContainer: true,
              }),
            );
            await tx.questionOption.update({
              where: { id: opt.id },
              data: {
                label: opt.label,
                bodyMarkdown: opt.bodyMarkdown,
                bodyRenderedHtml: renderedOptHtml,
                isCorrect: opt.isCorrect,
              },
            });
          }
        }

        await tx.explanation.update({
          where: { id: existingExplanation.id },
          data: {
            rationaleHtml: backfilledRationaleHtml,
            reviewStatus: 'PUBLISHED',
            amharicReviewStatus:
              existingExplanation.amharicConceptNotes !== null ? 'PUBLISHED' : 'DRAFT',
          },
        });

        const published = await tx.question.update({
          where: { id: existing.id },
          data: {
            stemRenderedHtml: backfilledStemHtml,
            reviewStatus: 'PUBLISHED',
            publishedAt: input.now,
          },
          include: QUESTION_FULL_INCLUDE,
        });

        const afterRecord = toAdminQuestionRecord(published);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'QUESTION_PUBLISHED',
            targetType: 'QUESTION',
            targetId: afterRecord.id,
            beforeJson: toAuditSnapshot(beforeRecord),
            afterJson: toAuditSnapshot(afterRecord),
          },
        });

        return afterRecord;
      });
    },

    async getQuestionByIdForAdmin(questionId: string): Promise<AdminQuestionRecord | null> {
      const row = await prisma.question.findUnique({
        where: { id: questionId },
        include: QUESTION_FULL_INCLUDE,
      });
      return row === null ? null : toAdminQuestionRecord(row);
    },

    async listQuestionsForAdmin(
      filter: ListAdminQuestionsFilter,
    ): Promise<readonly AdminQuestionRecord[]> {
      const rows = await prisma.question.findMany({
        where: {
          ...(filter.disciplineId !== undefined ? { disciplineId: filter.disciplineId } : {}),
          ...(filter.blueprintModuleId !== undefined
            ? { blueprintModuleId: filter.blueprintModuleId }
            : {}),
          ...(filter.reviewStatus !== undefined ? { reviewStatus: filter.reviewStatus } : {}),
          ...(filter.licenceStatus !== undefined ? { licenceStatus: filter.licenceStatus } : {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: filter.limit ?? 100,
        include: QUESTION_FULL_INCLUDE,
      });
      return rows.map((row) => toAdminQuestionRecord(row));
    },

    async bulkImportQuestions(
      input: BulkImportQuestionsRepoInput,
    ): Promise<BulkImportQuestionsResult> {
      for (let i = 0; i < input.questions.length; i += 1) {
        const q = input.questions[i];
        if (q !== undefined && q.publishNow && !isVerifiedLicenceStatus(q.licenceStatus)) {
          throw new AppError(
            'VALIDATION_ERROR',
            `questions[${i}] cannot publish without verified ORIGINAL_OWNED or LICENSED_PARTNER licenceStatus`,
          );
        }
      }

      const renderedList = input.questions.map((q) =>
        runKatexPreRender(() =>
          renderQuestionContentHtml({
            stemMarkdown: q.stemMarkdown,
            options: q.options,
            rationaleMarkdown: q.explanation.rationaleMarkdown,
          }),
        ),
      );

      return prisma.$transaction(async (tx) => {
        const discipline = await tx.discipline.findUnique({
          where: { id: input.disciplineId },
          select: { id: true },
        });
        if (discipline === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }

        if (input.blueprintId !== null) {
          const bp = await tx.blueprint.findUnique({
            where: { id: input.blueprintId },
            select: { id: true, disciplineId: true },
          });
          if (bp === null) {
            throw new AppError('NOT_FOUND', 'Blueprint not found');
          }
          if (bp.disciplineId !== input.disciplineId) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Blueprint does not belong to the specified discipline',
            );
          }
        }

        const candidateBlueprints = await tx.blueprint.findMany({
          where:
            input.blueprintId !== null
              ? { id: input.blueprintId }
              : { disciplineId: input.disciplineId },
          orderBy: [{ versionNumber: 'desc' }],
          include: {
            modules: {
              orderBy: [{ sortOrder: 'asc' }],
              select: { id: true, code: true },
            },
          },
        });

        const moduleIdsById = new Map<string, { readonly code: string }>();
        const moduleIdByCode = new Map<string, string>();
        for (const bp of candidateBlueprints) {
          for (const mod of bp.modules) {
            if (!moduleIdsById.has(mod.id)) {
              moduleIdsById.set(mod.id, { code: mod.code });
            }
            if (!moduleIdByCode.has(mod.code)) {
              moduleIdByCode.set(mod.code, mod.id);
            }
          }
        }

        const resolvedModuleIds: string[] = [];
        for (let i = 0; i < input.questions.length; i += 1) {
          const item = input.questions[i];
          if (item === undefined) continue;
          let resolvedId: string | undefined;

          if (item.blueprintModuleId !== null) {
            const matched = moduleIdsById.get(item.blueprintModuleId);
            if (matched === undefined) {
              throw new AppError(
                'VALIDATION_ERROR',
                `questions[${i}].blueprintModuleId does not belong to the target discipline/blueprint`,
              );
            }
            if (item.moduleCode !== null && matched.code !== item.moduleCode) {
              throw new AppError(
                'VALIDATION_ERROR',
                `questions[${i}].moduleCode "${item.moduleCode}" does not match blueprintModuleId`,
              );
            }
            resolvedId = item.blueprintModuleId;
          } else if (item.moduleCode !== null) {
            resolvedId = moduleIdByCode.get(item.moduleCode);
            if (resolvedId === undefined) {
              throw new AppError(
                'VALIDATION_ERROR',
                `questions[${i}].moduleCode "${item.moduleCode}" not found in discipline blueprint`,
              );
            }
          } else {
            throw new AppError(
              'VALIDATION_ERROR',
              `questions[${i}] must specify blueprintModuleId or moduleCode`,
            );
          }

          resolvedModuleIds.push(resolvedId);
        }

        const createdQuestions: AdminQuestionRecord[] = [];
        let publishedCount = 0;
        let draftCount = 0;

        for (let i = 0; i < input.questions.length; i += 1) {
          const item = input.questions[i];
          const rendered = renderedList[i];
          const blueprintModuleId = resolvedModuleIds[i];
          if (item === undefined || rendered === undefined || blueprintModuleId === undefined) {
            continue;
          }

          const reviewStatus: ReviewStatus = item.publishNow ? 'PUBLISHED' : 'DRAFT';
          if (item.publishNow) {
            publishedCount += 1;
          } else {
            draftCount += 1;
          }

          const created = await tx.question.create({
            data: {
              disciplineId: input.disciplineId,
              blueprintModuleId,
              authorId: input.authorId,
              versionNumber: 1,
              stemMarkdown: item.stemMarkdown,
              stemRenderedHtml: rendered.stemRenderedHtml,
              mediaObjectKey: item.mediaObjectKey,
              mediaAltText: item.mediaAltText,
              provenanceNote: item.provenanceNote,
              licenceStatus: item.licenceStatus,
              reviewStatus,
              publishedAt: item.publishNow ? input.now : null,
              options: {
                create: item.options.map((opt) => ({
                  optionIndex: opt.optionIndex,
                  label: opt.label,
                  bodyMarkdown: opt.bodyMarkdown,
                  bodyRenderedHtml: rendered.optionRenderedHtmlByIndex.get(opt.optionIndex) ?? null,
                  isCorrect: opt.isCorrect,
                })),
              },
              explanation: {
                create: {
                  rationaleMarkdown: item.explanation.rationaleMarkdown,
                  rationaleHtml: rendered.rationaleHtml,
                  amharicConceptNotes: item.explanation.amharicConceptNotes,
                  reviewStatus,
                  amharicReviewStatus:
                    item.explanation.amharicConceptNotes !== null ? reviewStatus : 'DRAFT',
                },
              },
            },
            include: QUESTION_FULL_INCLUDE,
          });
          createdQuestions.push(toAdminQuestionRecord(created));
        }

        await tx.auditLog.create({
          data: {
            actorUserId: input.authorId,
            action: 'QUESTION_BULK_IMPORTED',
            targetType: 'DISCIPLINE',
            targetId: input.disciplineId,
            afterJson: {
              disciplineId: input.disciplineId,
              blueprintId: input.blueprintId,
              importedCount: createdQuestions.length,
              publishedCount,
              draftCount,
              questionIds: createdQuestions.map((q) => q.id),
            },
          },
        });

        return {
          importedCount: createdQuestions.length,
          publishedCount,
          draftCount,
          questions: createdQuestions,
        };
      });
    },

    async listPublishedQuestionsForLearners(
      filter: ListLearnerQuestionsFilter,
    ): Promise<readonly LearnerQuestionItem[]> {
      const rows = await prisma.question.findMany({
        where: {
          disciplineId: filter.disciplineId,
          ...(filter.blueprintModuleId !== undefined
            ? { blueprintModuleId: filter.blueprintModuleId }
            : {}),
          reviewStatus: 'PUBLISHED',
          licenceStatus: { in: ['ORIGINAL_OWNED', 'LICENSED_PARTNER'] },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...(filter.limit !== undefined ? { take: filter.limit } : {}),
        include: QUESTION_FULL_INCLUDE,
      });

      return rows.map((row) => toLearnerQuestionItem(row, filter.includeAnswers));
    },
  };
}
