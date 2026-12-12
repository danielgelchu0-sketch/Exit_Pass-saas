import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type {
  SyncAttemptEventInput,
  SyncAttemptEventType,
  SyncAttemptsRepoResult,
  SyncRepository,
} from './sync-repository.ts';

export const DEFAULT_SYNC_RATE_LIMIT_PER_HR = 30;
export const MAX_SYNC_BATCH_SIZE = 200;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_EVENT_TYPES: ReadonlySet<string> = new Set([
  'ATTEMPT_STARTED',
  'RESPONSE_SAVED',
  'ATTEMPT_SUBMITTED',
]);

export interface SyncAttemptEventDto {
  readonly clientEventId: string;
  readonly attemptId: string;
  readonly eventType: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly clientOccurredAt: string;
}

export interface SyncAttemptsInput {
  readonly userId: string;
  readonly deviceId: string;
  readonly events: readonly SyncAttemptEventDto[];
}

export interface SyncService {
  syncAttempts(input: SyncAttemptsInput): Promise<SyncAttemptsRepoResult>;
}

export interface SyncServiceDeps {
  readonly repository: SyncRepository;
  readonly rateLimiter?: VerifyRateLimiter | undefined;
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

function parseIsoTimestamp(value: string, fieldName: string): Date {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} timestamp`);
  }
  return new Date(parsed);
}

/**
 * Service validating batched offline `AttemptEvent` sync payloads, enforcing per-device
 * rate limits (`30/hr`), and delegating idempotent persistence to `SyncRepository`.
 */
export function createSyncService(deps: SyncServiceDeps): SyncService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const rateLimiter =
    deps.rateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_SYNC_RATE_LIMIT_PER_HR,
      windowSec: 3600,
    });

  return {
    async syncAttempts(input: SyncAttemptsInput): Promise<SyncAttemptsRepoResult> {
      const now = nowFn();
      const deviceId = assertUuid(input.deviceId, 'deviceId');

      const rateCheck = rateLimiter.consume(deviceId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many sync requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      if (input.events.length > MAX_SYNC_BATCH_SIZE) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Cannot sync more than ${MAX_SYNC_BATCH_SIZE} events per batch`,
        );
      }

      const validatedEvents: SyncAttemptEventInput[] = input.events.map((event) => {
        const clientEventId = assertUuid(event.clientEventId, 'clientEventId');
        const attemptId = assertUuid(event.attemptId, 'attemptId');
        if (!VALID_EVENT_TYPES.has(event.eventType)) {
          throw new AppError('VALIDATION_ERROR', `Unsupported eventType: ${event.eventType}`);
        }
        const clientOccurredAt = parseIsoTimestamp(event.clientOccurredAt, 'clientOccurredAt');
        return {
          clientEventId,
          attemptId,
          eventType: event.eventType as SyncAttemptEventType,
          payload: event.payload,
          clientOccurredAt,
        };
      });

      const result = await deps.repository.syncAttemptEvents({
        userId: input.userId,
        deviceId,
        events: validatedEvents,
        now,
      });

      deps.logger?.info(
        {
          event: 'offline_attempts_synced',
          userId: input.userId,
          deviceId,
          batchCount: validatedEvents.length,
          ackedCount: result.ackedIds.length,
          rejectedCount: result.rejected.length,
        },
        'offline_attempts_synced',
      );

      return result;
    },
  };
}
