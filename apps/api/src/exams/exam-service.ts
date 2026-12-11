import type { AttemptMode } from '@prisma/client';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import {
  MAX_TOPIC_PRACTICE_LIMIT,
  type AttemptDeliveryItem,
  type CreateAttemptRepoResult,
  type ExamRepository,
  type GetAttemptItemsRepoResult,
  type ListMocksRepoResult,
} from './exam-repository.ts';
import { applyWatermarkToHtml, applyWatermarkToText, createWatermarkTag } from './watermark.ts';

export const DEFAULT_MOCKS_RATE_LIMIT_PER_MIN = 30;
export const DEFAULT_ATTEMPTS_RATE_LIMIT_PER_HOUR = 15;
export const DEFAULT_ATTEMPT_ITEMS_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_ATTEMPT_ITEMS_LIMIT = 50;
export const MAX_ATTEMPT_ITEMS_LIMIT = 100;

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

export interface ExamService {
  listMocks(input: ListMocksInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptInput): Promise<CreateAttemptRepoResult>;
  getAttemptItems(input: GetAttemptItemsInput): Promise<GetAttemptItemsRepoResult>;
}

export interface ExamServiceDeps {
  readonly repository: ExamRepository;
  readonly mocksRateLimiter?: VerifyRateLimiter | undefined;
  readonly attemptsRateLimiter?: VerifyRateLimiter | undefined;
  readonly itemsRateLimiter?: VerifyRateLimiter | undefined;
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

function watermarkDeliveryItem(item: AttemptDeliveryItem, tag: string): AttemptDeliveryItem {
  const watermarkedOptions = item.options.map((opt) => ({
    id: opt.id,
    optionIndex: opt.optionIndex,
    label: opt.label,
    bodyMarkdown: applyWatermarkToText(opt.bodyMarkdown, tag),
    bodyRenderedHtml: applyWatermarkToHtml(opt.bodyRenderedHtml, tag),
    ...(opt.isCorrect !== undefined ? { isCorrect: opt.isCorrect } : {}),
  }));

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
    options: watermarkedOptions,
  };

  if (item.explanation !== undefined) {
    return {
      ...base,
      explanation: item.explanation,
    };
  }
  return base;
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
  };
}
