import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type {
  EntitlementRepository,
  GetMyEntitlementsRepoResult,
} from './entitlement-repository.ts';

export const DEFAULT_ENTITLEMENTS_RATE_LIMIT_PER_MIN = 60;

export interface EntitlementService {
  getMyEntitlements(userId: string): Promise<GetMyEntitlementsRepoResult>;
}

export interface EntitlementServiceDeps {
  readonly repository: EntitlementRepository;
  readonly rateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

export function createEntitlementService(deps: EntitlementServiceDeps): EntitlementService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const rateLimiter =
    deps.rateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ENTITLEMENTS_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  return {
    async getMyEntitlements(userId: string): Promise<GetMyEntitlementsRepoResult> {
      const now = nowFn();
      const rateCheck = rateLimiter.consume(userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const result = await deps.repository.getMyEntitlements(userId, now);
      deps.logger?.debug(
        {
          event: 'entitlements_checked',
          userId,
          activeCount: result.active.length,
          expiredCount: result.expired.length,
          freeMocksRemaining: result.freeMocksRemaining,
        },
        'entitlements_checked',
      );
      return result;
    },
  };
}
