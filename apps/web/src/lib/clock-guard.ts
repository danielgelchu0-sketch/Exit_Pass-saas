export const MAX_CLOCK_ROLLBACK_MS = 5 * 60 * 1000; // 300,000 ms (5 minutes)
export const MAX_OFFLINE_LEASE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface ClockStateRecord {
  readonly id: string;
  readonly lastKnownServerUtcMs: number;
  readonly maxObservedWallClockMs: number;
  readonly updatedAtMs: number;
}

export interface OfflineLeaseTiming {
  readonly expiresAt: string;
  readonly serverUtc: string;
  readonly entitlementValidUntil: string;
}

export interface SessionMonotonicAnchor {
  readonly anchorUtcMs: number;
  readonly anchorPerfMs: number;
}

export type OfflineGuardLockReason =
  'no_lease' | 'clock_rollback' | 'lease_expired' | 'entitlement_expired';

export interface OfflineGuardEvaluation {
  readonly allowed: boolean;
  readonly lockReason: OfflineGuardLockReason | null;
  readonly userMessage: string | null;
  readonly effectiveNowMs: number;
  readonly nextClockState: ClockStateRecord | null;
}

export interface EvaluateOfflineAccessInput {
  readonly lease: OfflineLeaseTiming | null;
  readonly clockState: ClockStateRecord | null;
  readonly deviceNowMs: number;
  readonly sessionAnchor?: SessionMonotonicAnchor | undefined;
  readonly currentPerfMs?: number | undefined;
}

/**
 * Create a monotonic session anchor from the latest trusted timestamp and `performance.now()`.
 */
export function createSessionMonotonicAnchor(input: {
  readonly serverUtcMs?: number | undefined;
  readonly clockState: ClockStateRecord | null;
  readonly deviceNowMs: number;
  readonly perfNowMs: number;
}): SessionMonotonicAnchor {
  const highWaterMs = Math.max(
    input.serverUtcMs ?? 0,
    input.clockState?.lastKnownServerUtcMs ?? 0,
    input.clockState?.maxObservedWallClockMs ?? 0,
  );
  return {
    anchorUtcMs: Math.max(input.deviceNowMs, highWaterMs),
    anchorPerfMs: input.perfNowMs,
  };
}

/**
 * Advance persisted clock state when receiving a fresh authoritative `serverUtc` timestamp online.
 */
export function recordServerUtcClockSync(input: {
  readonly id: string;
  readonly previous: ClockStateRecord | null;
  readonly serverUtcIso: string;
  readonly deviceNowMs: number;
}): ClockStateRecord {
  const parsedServerMs = Date.parse(input.serverUtcIso);
  const safeServerMs = Number.isNaN(parsedServerMs) ? input.deviceNowMs : parsedServerMs;
  const prevServerMs = input.previous?.lastKnownServerUtcMs ?? 0;
  const prevMaxWallMs = input.previous?.maxObservedWallClockMs ?? 0;

  return {
    id: input.id,
    lastKnownServerUtcMs: Math.max(prevServerMs, safeServerMs),
    maxObservedWallClockMs: Math.max(prevMaxWallMs, safeServerMs, input.deviceNowMs),
    updatedAtMs: Math.max(safeServerMs, input.deviceNowMs),
  };
}

/**
 * Enforce `FR-015`, `EC-04`, and `docs/03 §4.4`:
 * - Locks new offline attempts if the device clock is rolled back > 5 minutes vs
 *   `lastKnownServerUtcMs`, `maxObservedWallClockMs`, or monotonic `performance.now()` elapsed time.
 * - Locks offline attempts if the 7-day lease or `entitlementValidUntil` has expired.
 * - Never exposes internal jargon or error codes in `userMessage`.
 */
export function evaluateOfflineAccess(input: EvaluateOfflineAccessInput): OfflineGuardEvaluation {
  const { lease, clockState, deviceNowMs, sessionAnchor, currentPerfMs } = input;

  if (lease === null) {
    return {
      allowed: false,
      lockReason: 'no_lease',
      userMessage: 'Connect to the internet once to unlock offline study for this department.',
      effectiveNowMs: deviceNowMs,
      nextClockState: clockState,
    };
  }

  const leaseExpiresMs = Date.parse(lease.expiresAt);
  const leaseServerUtcMs = Date.parse(lease.serverUtc);
  const entitlementValidUntilMs = Date.parse(lease.entitlementValidUntil);
  if (
    Number.isNaN(leaseExpiresMs) ||
    Number.isNaN(leaseServerUtcMs) ||
    Number.isNaN(entitlementValidUntilMs)
  ) {
    return {
      allowed: false,
      lockReason: 'lease_expired',
      userMessage:
        'Your offline study access needs a quick online check. Connect to the internet to refresh it.',
      effectiveNowMs: deviceNowMs,
      nextClockState: clockState,
    };
  }

  const baselineServerUtcMs = Math.max(leaseServerUtcMs, clockState?.lastKnownServerUtcMs ?? 0);
  const highWaterWallMs = clockState?.maxObservedWallClockMs ?? 0;
  const monotonicNowMs =
    sessionAnchor !== undefined && currentPerfMs !== undefined
      ? sessionAnchor.anchorUtcMs + Math.max(0, currentPerfMs - sessionAnchor.anchorPerfMs)
      : baselineServerUtcMs;

  const effectiveNowMs = Math.max(
    deviceNowMs,
    baselineServerUtcMs,
    highWaterWallMs,
    monotonicNowMs,
  );

  const rolledBackAgainstServer = deviceNowMs < baselineServerUtcMs - MAX_CLOCK_ROLLBACK_MS;
  const rolledBackAgainstWallHighWater = deviceNowMs < highWaterWallMs - MAX_CLOCK_ROLLBACK_MS;
  const divergedFromMonotonic = deviceNowMs < monotonicNowMs - MAX_CLOCK_ROLLBACK_MS;

  if (rolledBackAgainstServer || rolledBackAgainstWallHighWater || divergedFromMonotonic) {
    return {
      allowed: false,
      lockReason: 'clock_rollback',
      userMessage:
        'Your device date and time look out of sync. Connect to the internet to check your pass and continue studying offline.',
      effectiveNowMs,
      nextClockState: clockState,
    };
  }

  const nextClockState: ClockStateRecord = {
    id: clockState?.id ?? 'default',
    lastKnownServerUtcMs: baselineServerUtcMs,
    maxObservedWallClockMs: Math.max(highWaterWallMs, deviceNowMs, baselineServerUtcMs),
    updatedAtMs: effectiveNowMs,
  };

  if (effectiveNowMs > entitlementValidUntilMs) {
    return {
      allowed: false,
      lockReason: 'entitlement_expired',
      userMessage: 'Your Season Pass has ended. Connect to the internet to renew your pass.',
      effectiveNowMs,
      nextClockState,
    };
  }

  if (effectiveNowMs > leaseExpiresMs || effectiveNowMs - leaseServerUtcMs > MAX_OFFLINE_LEASE_MS) {
    return {
      allowed: false,
      lockReason: 'lease_expired',
      userMessage:
        'Your offline study access needs a quick online check. Connect to the internet to refresh it.',
      effectiveNowMs,
      nextClockState,
    };
  }

  return {
    allowed: true,
    lockReason: null,
    userMessage: null,
    effectiveNowMs,
    nextClockState,
  };
}
