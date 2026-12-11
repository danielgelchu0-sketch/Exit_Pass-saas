export interface RateLimitCheckResult {
  readonly allowed: boolean;
  readonly retryAfterSec: number;
}

export interface VerifyRateLimiter {
  consume(key: string, now?: Date): RateLimitCheckResult;
}

export interface SlidingWindowRateLimiterOptions {
  readonly maxRequests: number;
  readonly windowSec: number;
}

/**
 * In-memory sliding-window rate limiter for v1.0 single-instance / per-node throttling
 * (no Redis in v1.0 MVP).
 */
export function createSlidingWindowRateLimiter(
  options: SlidingWindowRateLimiterOptions,
): VerifyRateLimiter {
  if (!Number.isInteger(options.maxRequests) || options.maxRequests <= 0) {
    throw new Error('maxRequests must be a positive integer');
  }
  if (!Number.isInteger(options.windowSec) || options.windowSec <= 0) {
    throw new Error('windowSec must be a positive integer');
  }

  const windowMs = options.windowSec * 1000;
  const buckets = new Map<string, number[]>();

  function pruneAll(cutoffMs: number): void {
    for (const [k, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoffMs);
      if (fresh.length === 0) {
        buckets.delete(k);
      } else if (fresh.length !== timestamps.length) {
        buckets.set(k, fresh);
      }
    }
  }

  return {
    consume(key: string, now: Date = new Date()): RateLimitCheckResult {
      const nowMs = now.getTime();
      const cutoffMs = nowMs - windowMs;

      if (buckets.size > 1024) {
        pruneAll(cutoffMs);
      }

      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoffMs);

      if (active.length >= options.maxRequests) {
        const oldest = active[0] ?? nowMs;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
        buckets.set(key, active);
        return { allowed: false, retryAfterSec };
      }

      active.push(nowMs);
      buckets.set(key, active);
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}
