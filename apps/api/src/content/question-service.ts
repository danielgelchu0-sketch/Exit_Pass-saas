import type { UserRole } from '@prisma/client';
import type { Logger } from 'pino';
import {
  ContentSchemaValidationError,
  UUID_PATTERN,
  validateCreateQuestionInput,
  validateUpdateQuestionInput,
} from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';
import type {
  AdminQuestionRecord,
  LearnerQuestionItem,
  ListLearnerQuestionsFilter,
  QuestionRepository,
} from './question-repository.ts';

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
  listPublishedForLearners(
    filter: ListLearnerQuestionsFilter,
  ): Promise<readonly LearnerQuestionItem[]>;
}

export interface QuestionServiceDeps {
  readonly repository: QuestionRepository;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function assertSingleOperatorAdmin(role: UserRole): void {
  if (role !== 'SUPER_ADMIN' && role !== 'OPS_ADMIN') {
    throw new AppError('FORBIDDEN', 'Single-operator admin access required');
  }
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
