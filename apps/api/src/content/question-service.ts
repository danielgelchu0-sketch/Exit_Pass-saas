import type { LicenceStatus, ReviewStatus, UserRole } from '@prisma/client';
import type { Logger } from 'pino';
import {
  ContentSchemaValidationError,
  LICENCE_STATUSES,
  REVIEW_STATUSES,
  UUID_PATTERN,
  renderKatexMarkdown,
  validateBulkQuestionImportInput,
  validateCreateQuestionInput,
  validateUpdateQuestionInput,
} from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';
import { assertSingleOperatorAdmin } from '../auth/auth-guard.ts';
import type {
  AdminQuestionRecord,
  BulkImportQuestionsResult,
  LearnerQuestionItem,
  ListLearnerQuestionsFilter,
  QuestionRepository,
} from './question-repository.ts';

export interface PreviewKatexResult {
  readonly stemRenderedHtml: string | null;
  readonly options: ReadonlyArray<{
    readonly optionIndex: number;
    readonly bodyRenderedHtml: string;
  }>;
  readonly rationaleHtml: string | null;
}

export interface QuestionService {
  createQuestion(input: {
    readonly actorUserId: string;
    readonly actorRole: UserRole;
    readonly payload: unknown;
  }): Promise<AdminQuestionRecord>;
  updateQuestion(input: {
    readonly questionId: string;
    readonly actorUserId: string;
    readonly actorRole: UserRole;
    readonly payload: unknown;
  }): Promise<AdminQuestionRecord>;
  publishQuestion(input: {
    readonly questionId: string;
    readonly actorUserId: string;
    readonly actorRole: UserRole;
  }): Promise<AdminQuestionRecord>;
  getQuestionForAdmin(input: {
    readonly questionId: string;
    readonly actorRole: UserRole;
  }): Promise<AdminQuestionRecord>;
  listQuestionsForAdmin(input: {
    readonly actorRole: UserRole;
    readonly disciplineId?: string | undefined;
    readonly blueprintModuleId?: string | undefined;
    readonly reviewStatus?: string | undefined;
    readonly licenceStatus?: string | undefined;
    readonly limit?: number | undefined;
  }): Promise<readonly AdminQuestionRecord[]>;
  previewQuestionKatex(input: {
    readonly actorRole: UserRole;
    readonly payload: unknown;
  }): PreviewKatexResult;
  bulkImportQuestions(input: {
    readonly actorUserId: string;
    readonly actorRole: UserRole;
    readonly payload: unknown;
  }): Promise<BulkImportQuestionsResult>;
  listPublishedForLearners(
    filter: ListLearnerQuestionsFilter,
  ): Promise<readonly LearnerQuestionItem[]>;
}

export interface QuestionServiceDeps {
  readonly repository: QuestionRepository;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function assertUuid(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function mapSchemaError(err: unknown): never {
  if (err instanceof ContentSchemaValidationError) {
    throw new AppError('VALIDATION_ERROR', err.message, { issues: err.issues });
  }
  throw err;
}

/**
 * Single-operator content service for Question, Option, Explanation authoring,
 * versioned edits, and direct ADMIN publishing (`DRAFT` -> `PUBLISHED`).
 */
export function createQuestionService(deps: QuestionServiceDeps): QuestionService {
  const nowFn = deps.now ?? ((): Date => new Date());

  return {
    async createQuestion(input): Promise<AdminQuestionRecord> {
      assertSingleOperatorAdmin(input.actorRole);

      let validated;
      try {
        validated = validateCreateQuestionInput(input.payload);
      } catch (err: unknown) {
        mapSchemaError(err);
      }

      const record = await deps.repository.createQuestion({
        authorId: input.actorUserId,
        disciplineId: validated.disciplineId,
        blueprintModuleId: validated.blueprintModuleId,
        stemMarkdown: validated.stemMarkdown,
        mediaObjectKey: validated.mediaObjectKey,
        mediaAltText: validated.mediaAltText,
        provenanceNote: validated.provenanceNote,
        licenceStatus: validated.licenceStatus,
        options: validated.options,
        explanation: validated.explanation,
        publishNow: validated.publishNow,
        now: nowFn(),
      });

      deps.logger?.info(
        {
          event: 'question_created',
          questionId: record.id,
          reviewStatus: record.reviewStatus,
          versionNumber: record.versionNumber,
        },
        'question_created',
      );

      return record;
    },

    async updateQuestion(input): Promise<AdminQuestionRecord> {
      assertSingleOperatorAdmin(input.actorRole);
      const questionId = assertUuid(input.questionId, 'questionId');

      let validated;
      try {
        validated = validateUpdateQuestionInput(input.payload);
      } catch (err: unknown) {
        mapSchemaError(err);
      }

      const record = await deps.repository.updateQuestion({
        questionId,
        actorUserId: input.actorUserId,
        ...(validated.blueprintModuleId !== undefined
          ? { blueprintModuleId: validated.blueprintModuleId }
          : {}),
        ...(validated.stemMarkdown !== undefined ? { stemMarkdown: validated.stemMarkdown } : {}),
        ...(validated.mediaObjectKey !== undefined
          ? { mediaObjectKey: validated.mediaObjectKey }
          : {}),
        ...(validated.mediaAltText !== undefined ? { mediaAltText: validated.mediaAltText } : {}),
        ...(validated.provenanceNote !== undefined
          ? { provenanceNote: validated.provenanceNote }
          : {}),
        ...(validated.licenceStatus !== undefined
          ? { licenceStatus: validated.licenceStatus }
          : {}),
        ...(validated.options !== undefined ? { options: validated.options } : {}),
        ...(validated.explanation !== undefined ? { explanation: validated.explanation } : {}),
        now: nowFn(),
      });

      deps.logger?.info(
        {
          event: 'question_updated',
          questionId: record.id,
          versionNumber: record.versionNumber,
          reviewStatus: record.reviewStatus,
        },
        'question_updated',
      );

      return record;
    },

    async publishQuestion(input): Promise<AdminQuestionRecord> {
      assertSingleOperatorAdmin(input.actorRole);
      const questionId = assertUuid(input.questionId, 'questionId');

      const record = await deps.repository.publishQuestion({
        questionId,
        actorUserId: input.actorUserId,
        now: nowFn(),
      });

      deps.logger?.info(
        {
          event: 'question_published',
          questionId: record.id,
          versionNumber: record.versionNumber,
        },
        'question_published',
      );

      return record;
    },

    async getQuestionForAdmin(input): Promise<AdminQuestionRecord> {
      assertSingleOperatorAdmin(input.actorRole);
      const questionId = assertUuid(input.questionId, 'questionId');

      const record = await deps.repository.getQuestionByIdForAdmin(questionId);
      if (record === null) {
        throw new AppError('NOT_FOUND', 'Question not found');
      }
      return record;
    },

    async listQuestionsForAdmin(input): Promise<readonly AdminQuestionRecord[]> {
      assertSingleOperatorAdmin(input.actorRole);

      const disciplineId =
        input.disciplineId !== undefined && input.disciplineId.trim().length > 0
          ? assertUuid(input.disciplineId, 'disciplineId')
          : undefined;
      const blueprintModuleId =
        input.blueprintModuleId !== undefined && input.blueprintModuleId.trim().length > 0
          ? assertUuid(input.blueprintModuleId, 'blueprintModuleId')
          : undefined;

      let reviewStatus: ReviewStatus | undefined;
      if (input.reviewStatus !== undefined && input.reviewStatus.trim().length > 0) {
        const trimmed = input.reviewStatus.trim();
        if (!(REVIEW_STATUSES as readonly string[]).includes(trimmed)) {
          throw new AppError('VALIDATION_ERROR', 'Invalid reviewStatus filter');
        }
        reviewStatus = trimmed as ReviewStatus;
      }

      let licenceStatus: LicenceStatus | undefined;
      if (input.licenceStatus !== undefined && input.licenceStatus.trim().length > 0) {
        const trimmed = input.licenceStatus.trim();
        if (!(LICENCE_STATUSES as readonly string[]).includes(trimmed)) {
          throw new AppError('VALIDATION_ERROR', 'Invalid licenceStatus filter');
        }
        licenceStatus = trimmed as LicenceStatus;
      }

      const limit =
        input.limit !== undefined ? Math.max(1, Math.min(200, Math.trunc(input.limit))) : undefined;

      return deps.repository.listQuestionsForAdmin({
        ...(disciplineId !== undefined ? { disciplineId } : {}),
        ...(blueprintModuleId !== undefined ? { blueprintModuleId } : {}),
        ...(reviewStatus !== undefined ? { reviewStatus } : {}),
        ...(licenceStatus !== undefined ? { licenceStatus } : {}),
        ...(limit !== undefined ? { limit } : {}),
      });
    },

    previewQuestionKatex(input): PreviewKatexResult {
      assertSingleOperatorAdmin(input.actorRole);

      if (
        typeof input.payload !== 'object' ||
        input.payload === null ||
        Array.isArray(input.payload)
      ) {
        throw new AppError('VALIDATION_ERROR', 'Preview payload must be an object');
      }
      const record = input.payload as Record<string, unknown>;

      const rawStem = record['stemMarkdown'];
      if (rawStem !== undefined && typeof rawStem !== 'string') {
        throw new AppError('VALIDATION_ERROR', 'stemMarkdown must be a string');
      }
      const rawRationale = record['rationaleMarkdown'];
      if (rawRationale !== undefined && typeof rawRationale !== 'string') {
        throw new AppError('VALIDATION_ERROR', 'rationaleMarkdown must be a string');
      }
      const rawOptions = record['options'];
      if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
        throw new AppError('VALIDATION_ERROR', 'options must be an array');
      }

      try {
        const stemRenderedHtml =
          typeof rawStem === 'string' && rawStem.trim().length > 0
            ? renderKatexMarkdown(rawStem.trim(), { path: 'question.stemMarkdown' })
            : null;

        const renderedOptions: Array<{
          readonly optionIndex: number;
          readonly bodyRenderedHtml: string;
        }> = [];
        if (Array.isArray(rawOptions)) {
          rawOptions.forEach((optRaw, idx) => {
            if (typeof optRaw !== 'object' || optRaw === null || Array.isArray(optRaw)) {
              throw new AppError('VALIDATION_ERROR', `options[${idx}] must be an object`);
            }
            const optRec = optRaw as Record<string, unknown>;
            const optionIndex = optRec['optionIndex'];
            const bodyMarkdown = optRec['bodyMarkdown'];
            if (typeof optionIndex !== 'number' || !Number.isInteger(optionIndex)) {
              throw new AppError(
                'VALIDATION_ERROR',
                `options[${idx}].optionIndex must be an integer`,
              );
            }
            if (typeof bodyMarkdown !== 'string') {
              throw new AppError(
                'VALIDATION_ERROR',
                `options[${idx}].bodyMarkdown must be a string`,
              );
            }
            const bodyRenderedHtml =
              bodyMarkdown.trim().length > 0
                ? renderKatexMarkdown(bodyMarkdown.trim(), {
                    path: `question.options[${idx}].bodyMarkdown`,
                    inlineContainer: true,
                  })
                : '';
            renderedOptions.push({ optionIndex, bodyRenderedHtml });
          });
        }

        const rationaleHtml =
          typeof rawRationale === 'string' && rawRationale.trim().length > 0
            ? renderKatexMarkdown(rawRationale.trim(), {
                path: 'question.explanation.rationaleMarkdown',
              })
            : null;

        return {
          stemRenderedHtml,
          options: renderedOptions,
          rationaleHtml,
        };
      } catch (err: unknown) {
        mapSchemaError(err);
      }
    },

    async bulkImportQuestions(input): Promise<BulkImportQuestionsResult> {
      assertSingleOperatorAdmin(input.actorRole);

      let validated;
      try {
        validated = validateBulkQuestionImportInput(input.payload);
      } catch (err: unknown) {
        mapSchemaError(err);
      }

      const result = await deps.repository.bulkImportQuestions({
        authorId: input.actorUserId,
        disciplineId: validated.disciplineId,
        blueprintId: validated.blueprintId,
        questions: validated.questions,
        now: nowFn(),
      });

      deps.logger?.info(
        {
          event: 'questions_bulk_imported',
          disciplineId: validated.disciplineId,
          importedCount: result.importedCount,
          publishedCount: result.publishedCount,
          draftCount: result.draftCount,
        },
        'questions_bulk_imported',
      );

      return result;
    },

    async listPublishedForLearners(
      filter: ListLearnerQuestionsFilter,
    ): Promise<readonly LearnerQuestionItem[]> {
      const disciplineId = assertUuid(filter.disciplineId, 'disciplineId');
      const blueprintModuleId =
        filter.blueprintModuleId !== undefined
          ? assertUuid(filter.blueprintModuleId, 'blueprintModuleId')
          : undefined;

      return deps.repository.listPublishedQuestionsForLearners({
        disciplineId,
        ...(blueprintModuleId !== undefined ? { blueprintModuleId } : {}),
        includeAnswers: filter.includeAnswers,
        ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
      });
    },
  };
}
