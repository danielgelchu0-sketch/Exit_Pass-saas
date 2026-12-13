import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { GetMyReadinessRepoResult, ReadinessRepository } from './readiness-repository.ts';

export const DEFAULT_READINESS_RATE_LIMIT_PER_MIN = 30;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GetMyReadinessInput {
  readonly userId: string;
  readonly disciplineId?: string | undefined;
}

export interface ReadinessService {
  getMyReadiness(input: GetMyReadinessInput): Promise<GetMyReadinessRepoResult>;
}

export interface ReadinessServiceDeps {
  readonly repository: ReadinessRepository;
  readonly rateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function validateOptionalUuid(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${field}`);
  }
  return trimmed;
}

export function createReadinessService(deps: ReadinessServiceDeps): ReadinessService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const rateLimiter =
    deps.rateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_READINESS_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  return {
    async getMyReadiness(input: GetMyReadinessInput): Promise<GetMyReadinessRepoResult> {
      const now = nowFn();
      const rateCheck = rateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const disciplineId = validateOptionalUuid(input.disciplineId, 'disciplineId');
      const result = await deps.repository.getMyReadiness({
        userId: input.userId,
        disciplineId,
        now,
      });

      deps.logger?.info(
        {
          event: 'readiness_computed',
          userId: input.userId,
          disciplineId: result.disciplineId,
          blueprintId: result.blueprintId,
          band: result.band,
          minimumSampleMet: result.minimumSampleMet,
          includesOffline: result.includesOffline,
        },
        'readiness_computed',
      );

      return result;
    },
  };
}
