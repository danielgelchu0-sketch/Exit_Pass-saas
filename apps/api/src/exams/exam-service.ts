import type { AttemptMode } from '@prisma/client';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import {
  MAX_TOPIC_PRACTICE_LIMIT,
  type CreateAttemptRepoResult,
  type ExamRepository,
  type ListMocksRepoResult,
} from './exam-repository.ts';

export const DEFAULT_MOCKS_RATE_LIMIT_PER_MIN = 30;
export const DEFAULT_ATTEMPTS_RATE_LIMIT_PER_HOUR = 15;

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

export interface ExamService {
  listMocks(input: ListMocksInput): Promise<ListMocksRepoResult>;
  createAttempt(input: CreateAttemptInput): Promise<CreateAttemptRepoResult>;
}

export interface ExamServiceDeps {
  readonly repository: ExamRepository;
  readonly mocksRateLimiter?: VerifyRateLimiter | undefined;
  readonly attemptsRateLimiter?: VerifyRateLimiter | undefined;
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
  };
}
