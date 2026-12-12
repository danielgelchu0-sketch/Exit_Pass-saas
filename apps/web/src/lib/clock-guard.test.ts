import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionMonotonicAnchor,
  evaluateOfflineAccess,
  MAX_CLOCK_ROLLBACK_MS,
  MAX_OFFLINE_LEASE_MS,
  recordServerUtcClockSync,
} from './clock-guard.ts';

const T0 = Date.parse('2026-12-12T10:00:00.000Z');
const LEASE = {
  serverUtc: new Date(T0).toISOString(),
  expiresAt: new Date(T0 + MAX_OFFLINE_LEASE_MS).toISOString(),
  entitlementValidUntil: new Date(T0 + 30 * 24 * 60 * 60 * 1000).toISOString(),
};

test('evaluateOfflineAccess allows valid offline session within 7-day lease and <= 5 min skew', () => {
  const clockState = recordServerUtcClockSync({
    id: 'user-1:dev-1',
    previous: null,
    serverUtcIso: LEASE.serverUtc,
    deviceNowMs: T0,
  });

  // 4 minutes behind server UTC (within 5 min tolerance) -> allowed
  const withinTolerance = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 - (MAX_CLOCK_ROLLBACK_MS - 60_000),
  });
  assert.equal(withinTolerance.allowed, true);
  assert.equal(withinTolerance.lockReason, null);
  assert.equal(withinTolerance.userMessage, null);

  // 6 days later -> still allowed
  const sixDaysLater = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 + 6 * 24 * 60 * 60 * 1000,
  });
  assert.equal(sixDaysLater.allowed, true);
});

test('evaluateOfflineAccess locks on > 5 min clock rollback vs serverUtc, wall high-water, and monotonic timer', () => {
  const clockState = recordServerUtcClockSync({
    id: 'user-1:dev-1',
    previous: null,
    serverUtcIso: LEASE.serverUtc,
    deviceNowMs: T0,
  });

  // 1. Rolled back 30 days before serverUtc (EC-04)
  const rolledBackServer = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 - 30 * 24 * 60 * 60 * 1000,
  });
  assert.equal(rolledBackServer.allowed, false);
  assert.equal(rolledBackServer.lockReason, 'clock_rollback');
  assert.ok(rolledBackServer.userMessage?.includes('Connect to the internet'));
  assert.equal(rolledBackServer.userMessage?.toLowerCase().includes('dorm'), false);
  assert.equal(rolledBackServer.userMessage?.toLowerCase().includes('tamper'), false);

  // 2. Clock moved forward 2 days, persisted high-water, then rolled back 1 day
  const twoDaysLater = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 + 2 * 24 * 60 * 60 * 1000,
  });
  assert.equal(twoDaysLater.allowed, true);
  const rolledBackHighWater = evaluateOfflineAccess({
    lease: LEASE,
    clockState: twoDaysLater.nextClockState,
    deviceNowMs: T0 + 1 * 24 * 60 * 60 * 1000,
  });
  assert.equal(rolledBackHighWater.allowed, false);
  assert.equal(rolledBackHighWater.lockReason, 'clock_rollback');

  // 3. Monotonic performance.now() advanced 20 minutes while wall clock stayed or jumped back
  const anchor = createSessionMonotonicAnchor({
    serverUtcMs: T0,
    clockState,
    deviceNowMs: T0,
    perfNowMs: 1_000,
  });
  const monotonicDivergence = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 + 60_000, // wall clock only +1 min
    sessionAnchor: anchor,
    currentPerfMs: 1_000 + 20 * 60 * 1000, // monotonic +20 min
  });
  assert.equal(monotonicDivergence.allowed, false);
  assert.equal(monotonicDivergence.lockReason, 'clock_rollback');
});

test('evaluateOfflineAccess locks after 7-day lease window or entitlementValidUntil expiry', () => {
  const clockState = recordServerUtcClockSync({
    id: 'user-1:dev-1',
    previous: null,
    serverUtcIso: LEASE.serverUtc,
    deviceNowMs: T0,
  });

  const pastSevenDays = evaluateOfflineAccess({
    lease: LEASE,
    clockState,
    deviceNowMs: T0 + MAX_OFFLINE_LEASE_MS + 1000,
  });
  assert.equal(pastSevenDays.allowed, false);
  assert.equal(pastSevenDays.lockReason, 'lease_expired');
  assert.ok(pastSevenDays.userMessage?.includes('Connect to the internet'));

  const shortEntitlementLease = {
    serverUtc: LEASE.serverUtc,
    expiresAt: new Date(T0 + 2 * 24 * 60 * 60 * 1000).toISOString(),
    entitlementValidUntil: new Date(T0 + 2 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const pastEntitlement = evaluateOfflineAccess({
    lease: shortEntitlementLease,
    clockState,
    deviceNowMs: T0 + 3 * 24 * 60 * 60 * 1000,
  });
  assert.equal(pastEntitlement.allowed, false);
  assert.equal(pastEntitlement.lockReason, 'entitlement_expired');
  assert.ok(pastEntitlement.userMessage?.includes('Season Pass has ended'));
});
