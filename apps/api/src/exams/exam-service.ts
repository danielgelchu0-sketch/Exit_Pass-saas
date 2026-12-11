import type { AttemptMode } from '@prisma/client';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import {
  MAX_TOPIC_PRACTICE_LIMIT,
  type AttemptDeliveryItem,
  type AttemptQuestionOptionView,
  type AttemptReviewItem,
  type CreateAttemptRepoResult,
  type ExamRepository,
  type GetAttemptItemsRepoResult,
  type GetAttemptResultRepoResult,
  type ListMocksRepoResult,
  type SaveAttemptResponseItemInput,
  type SaveAttemptResponsesRepoResult,
  type SubmitAttemptRepoResult,
} from './exam-repository.ts';
import { applyWatermarkToHtml, applyWatermarkToText, createWatermarkTag } from './watermark.ts';

export const DEFAULT_MOCKS_RATE_LIMIT_PER_MIN = 30;
export const DEFAULT_ATTEMPTS_RATE_LIMIT_PER_HOUR = 15;
export const DEFAULT_ATTEMPT_ITEMS_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_RESPONSES_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_SUBMIT_RATE_LIMIT_PER_MIN = 10;
export const DEFAULT_RESULT_RATE_LIMIT_PER_MIN = 30;
export const DEFAULT_ATTEMPT_ITEMS_LIMIT = 50;
export const MAX_ATTEMPT_ITEMS_LIMIT = 100;
export const MAX_RESPONSE_BATCH_SIZE = 100;
export const MAX_TIME_SPENT_SECONDS = 86_400;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ListMocksInput {
  readonly userId: string;
  readonly disciplineId?: string | undefined;
}

export interface CreateAttemptInput {
  readonly userId: string;
  readonly mode: AttemptMode;
  readonly mockExamId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
  readonly questionLimit?: number | undefined;
}

export interface GetAttemptItemsInput {
  readonly userId: string;
  readonly deviceId: string;
  readonly attemptId: string;
  readonly offset?: number | undefined;
  readonly limit?: number | undefined;
}

export interface SaveAttemptResponseItem {
  readonly questionId: string;
  readonly selectedOptionId?: string | null | undefined;
  readonly isFlagged?: boolean | undefined;
  readonly timeSpentSeconds?: number | undefined;
}

export interface SaveAttemptResponsesInput {
  readonly userId: string;
  readonly attemptId: string;
  readonly responses: readonly SaveAttemptResponseItem[];
}

export interface SubmitAttemptInput {
  readonly userId: string;
  readonly attemptId: string;
}

export interface GetAttemptResultInput {
  readonly userId: string;
  readonly deviceId: string;
  readonly attemptId: string;
}

export interface ExamService {
  listMocks(input: ListMocksInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptInput): Promise<CreateAttemptRepoResult>;
  getAttemptItems(input: GetAttemptItemsInput): Promise<GetAttemptItemsRepoResult>;
  saveAttemptResponses(input: SaveAttemptResponsesInput): Promise<SaveAttemptResponsesRepoResult>;
  submitAttempt(input: SubmitAttemptInput): Promise<SubmitAttemptRepoResult>;
  getAttemptResult(input: GetAttemptResultInput): Promise<GetAttemptResultRepoResult>;
}

export interface ExamServiceDeps {
  readonly repository: ExamRepository;
  readonly mocksRateLimiter?: VerifyRateLimiter | undefined;
  readonly attemptsRateLimiter?: VerifyRateLimiter | undefined;
  readonly itemsRateLimiter?: VerifyRateLimiter | undefined;
  readonly responsesRateLimiter?: VerifyRateLimiter | undefined;
  readonly submitRateLimiter?: VerifyRateLimiter | undefined;
  readonly resultRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function validateOptionalUuid(value: string | undefined, fieldName: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function validateRequiredUuid(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function watermarkOptions(
  options: readonly AttemptQuestionOptionView[],
  tag: string,
): readonly AttemptQuestionOptionView[] {
  return options.map((opt) => ({
    id: opt.id,
    optionIndex: opt.optionIndex,
    label: opt.label,
    bodyMarkdown: applyWatermarkToText(opt.bodyMarkdown, tag),
    bodyRenderedHtml: applyWatermarkToHtml(opt.bodyRenderedHtml, tag),
    ...(opt.isCorrect !== undefined ? { isCorrect: opt.isCorrect } : {}),
  }));
}

function watermarkDeliveryItem(item: AttemptDeliveryItem, tag: string): AttemptDeliveryItem {
  const base: AttemptDeliveryItem = {
    questionId: item.questionId,
    sortOrder: item.sortOrder,
    blueprintModuleId: item.blueprintModuleId,
    versionNumber: item.versionNumber,
    stemMarkdown: applyWatermarkToText(item.stemMarkdown, tag),
    stemRenderedHtml: applyWatermarkToHtml(item.stemRenderedHtml, tag),
    mediaObjectKey: item.mediaObjectKey,
    mediaAltText: item.mediaAltText,
    selectedOptionId: item.selectedOptionId,
    isFlagged: item.isFlagged,
    options: watermarkOptions(item.options, tag),
  };

  if (item.explanation !== undefined) {
    return {
      ...base,
      explanation: item.explanation,
    };
  }
  return base;
}

function watermarkReviewItem(item: AttemptReviewItem, tag: string): AttemptReviewItem {
  return {
    ...item,
    stemMarkdown: applyWatermarkToText(item.stemMarkdown, tag),
    stemRenderedHtml: applyWatermarkToHtml(item.stemRenderedHtml, tag),
    options: watermarkOptions(item.options, tag),
  };
}

export function createExamService(deps: ExamServiceDeps): ExamService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const mocksRateLimiter =
    deps.mocksRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_MOCKS_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const attemptsRateLimiter =
    deps.attemptsRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ATTEMPTS_RATE_LIMIT_PER_HOUR,
      windowSec: 3600,
    });
  const itemsRateLimiter =
    deps.itemsRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ATTEMPT_ITEMS_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const responsesRateLimiter =
    deps.responsesRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_RESPONSES_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const submitRateLimiter =
    deps.submitRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_SUBMIT_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const resultRateLimiter =
    deps.resultRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_RESULT_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  return {
    async listMocks(input: ListMocksInput): Promise<ListMocksRepoResult> {
      const now = nowFn();
      const rateCheck = mocksRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const disciplineId = validateOptionalUuid(input.disciplineId, 'disciplineId');
      return deps.repository.listMockExams({
        userId: input.userId,
        ...(disciplineId !== undefined ? { disciplineId } : {}),
        now,
      });
    },

    async createAttempt(input: CreateAttemptInput): Promise<CreateAttemptRepoResult> {
      const now = nowFn();
      const rateCheck = attemptsRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many exam starts; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const mockExamId = validateOptionalUuid(input.mockExamId, 'mockExamId');
      const blueprintModuleId = validateOptionalUuid(input.blueprintModuleId, 'blueprintModuleId');

      if (input.mode === 'TIMED' && mockExamId === undefined) {
        throw new AppError('VALIDATION_ERROR', 'mockExamId is required for TIMED mode');
      }

      if (input.mode === 'TIMED' && blueprintModuleId !== undefined) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Topic practice (blueprintModuleId) is only supported in TUTOR mode',
        );
      }

      if (input.questionLimit !== undefined) {
        if (
          !Number.isInteger(input.questionLimit) ||
          input.questionLimit < 1 ||
          input.questionLimit > MAX_TOPIC_PRACTICE_LIMIT
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            `questionLimit must be an integer between 1 and ${MAX_TOPIC_PRACTICE_LIMIT}`,
          );
        }
      }

      const result = await deps.repository.createAttempt({
        userId: input.userId,
        mode: input.mode,
        ...(mockExamId !== undefined ? { mockExamId } : {}),
        ...(blueprintModuleId !== undefined ? { blueprintModuleId } : {}),
        ...(input.questionLimit !== undefined ? { questionLimit: input.questionLimit } : {}),
        now,
      });

      deps.logger?.info(
        {
          event: 'exam_attempt_started',
          attemptId: result.attemptId,
          userId: input.userId,
          mode: result.mode,
        },
        'exam_attempt_started',
      );

      return result;
    },

    async getAttemptItems(input: GetAttemptItemsInput): Promise<GetAttemptItemsRepoResult> {
      const now = nowFn();
      const rateCheck = itemsRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const attemptId = validateRequiredUuid(input.attemptId, 'attemptId');
      const offset = input.offset ?? 0;
      const limit = input.limit ?? DEFAULT_ATTEMPT_ITEMS_LIMIT;

      if (!Number.isInteger(offset) || offset < 0) {
        throw new AppError('VALIDATION_ERROR', 'offset must be a non-negative integer');
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ATTEMPT_ITEMS_LIMIT) {
        throw new AppError(
          'VALIDATION_ERROR',
          `limit must be an integer between 1 and ${MAX_ATTEMPT_ITEMS_LIMIT}`,
        );
      }

      const result = await deps.repository.getAttemptItems({
        userId: input.userId,
        attemptId,
        offset,
        limit,
        now,
      });

      const watermarkTag = createWatermarkTag(input.userId, input.deviceId);
      const watermarkedItems = result.items.map((item) =>
        watermarkDeliveryItem(item, watermarkTag),
      );

      deps.logger?.info(
        {
          event: 'attempt_items_delivered',
          attemptId: result.attemptId,
          userId: input.userId,
          mode: result.mode,
          itemCount: watermarkedItems.length,
          offset: result.offset,
        },
        'attempt_items_delivered',
      );

      return {
        ...result,
        items: watermarkedItems,
      };
    },

    async saveAttemptResponses(
      input: SaveAttemptResponsesInput,
    ): Promise<SaveAttemptResponsesRepoResult> {
      const now = nowFn();
      const rateCheck = responsesRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many saves; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const attemptId = validateRequiredUuid(input.attemptId, 'attemptId');
      if (input.responses.length > MAX_RESPONSE_BATCH_SIZE) {
        throw new AppError(
          'VALIDATION_ERROR',
          `At most ${MAX_RESPONSE_BATCH_SIZE} responses may be saved in a single request`,
        );
      }

      const dedupedByQuestionId = new Map<string, SaveAttemptResponseItemInput>();
      for (const item of input.responses) {
        const questionId = validateRequiredUuid(item.questionId, 'questionId');
        const selectedOptionId =
          item.selectedOptionId === undefined || item.selectedOptionId === null
            ? null
            : validateRequiredUuid(item.selectedOptionId, 'selectedOptionId');
        const isFlagged = item.isFlagged ?? false;
        const timeSpentSeconds = item.timeSpentSeconds ?? 0;

        if (
          !Number.isInteger(timeSpentSeconds) ||
          timeSpentSeconds < 0 ||
          timeSpentSeconds > MAX_TIME_SPENT_SECONDS
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            `timeSpentSeconds must be an integer between 0 and ${MAX_TIME_SPENT_SECONDS}`,
          );
        }

        dedupedByQuestionId.set(questionId, {
          questionId,
          selectedOptionId,
          isFlagged,
          timeSpentSeconds,
        });
      }

      try {
        const result = await deps.repository.saveAttemptResponses({
          userId: input.userId,
          attemptId,
          responses: Array.from(dedupedByQuestionId.values()),
          now,
        });

        deps.logger?.info(
          {
            event: 'attempt_responses_saved',
            attemptId,
            userId: input.userId,
            savedCount: result.savedCount,
          },
          'attempt_responses_saved',
        );

        return result;
      } catch (err: unknown) {
        if (err instanceof AppError && err.code === 'ATTEMPT_LOCKED') {
          deps.logger?.info(
            {
              event: 'attempt_responses_locked',
              attemptId,
              userId: input.userId,
            },
            'attempt_responses_locked',
          );
        }
        throw err;
      }
    },

    async submitAttempt(input: SubmitAttemptInput): Promise<SubmitAttemptRepoResult> {
      const now = nowFn();
      const rateCheck = submitRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const attemptId = validateRequiredUuid(input.attemptId, 'attemptId');
      const result = await deps.repository.submitAttempt({
        userId: input.userId,
        attemptId,
        now,
      });

      deps.logger?.info(
        {
          event: 'attempt_submitted',
          attemptId: result.attemptId,
          userId: input.userId,
          status: result.status,
          scoreCorrect: result.scoreCorrect,
          scoreTotal: result.scoreTotal,
          scorePercent: result.scorePercent,
          passed: result.passed,
        },
        'attempt_submitted',
      );

      return result;
    },

    async getAttemptResult(input: GetAttemptResultInput): Promise<GetAttemptResultRepoResult> {
      const now = nowFn();
      const rateCheck = resultRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const attemptId = validateRequiredUuid(input.attemptId, 'attemptId');
      const result = await deps.repository.getAttemptResult({
        userId: input.userId,
        attemptId,
        now,
      });

      const watermarkTag = createWatermarkTag(input.userId, input.deviceId);
      const watermarkedItems = result.itemsWithRationales.map((item) =>
        watermarkReviewItem(item, watermarkTag),
      );

      deps.logger?.info(
        {
          event: 'attempt_result_viewed',
          attemptId: result.attempt.id,
          userId: input.userId,
          status: result.attempt.status,
          passed: result.passed,
        },
        'attempt_result_viewed',
      );

      return {
        ...result,
        itemsWithRationales: watermarkedItems,
      };
    },
  };
}
