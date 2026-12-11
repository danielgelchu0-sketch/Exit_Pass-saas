import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSlidingWindowRateLimiter } from './rate-limiter.ts';

test('createSlidingWindowRateLimiter enforces maxRequests and computes retryAfterSec', () => {
  const limiter = createSlidingWindowRateLimiter({ maxRequests: 3, windowSec: 60 });
  const t0 = new Date('2026-12-11T10:00:00.000Z');

  assert.deepEqual(limiter.consume('ip:1', t0), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.consume('ip:1', new Date(t0.getTime() + 10_000)), {
    allowed: true,
    retryAfterSec: 0,
  });
  assert.deepEqual(limiter.consume('ip:1', new Date(t0.getTime() + 20_000)), {
    allowed: true,
    retryAfterSec: 0,
  });

  // 4th attempt within window is rejected with 35s left until t0 expires.
  const blocked = limiter.consume('ip:1', new Date(t0.getTime() + 25_000));
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 35);

  // Separate key is unaffected.
  assert.deepEqual(limiter.consume('ip:2', new Date(t0.getTime() + 25_000)), {
    allowed: true,
    retryAfterSec: 0,
  });

  // After 60s window expires from t0, a slot opens up.
  assert.deepEqual(limiter.consume('ip:1', new Date(t0.getTime() + 60_000)), {
    allowed: true,
    retryAfterSec: 0,
  });
});

test('createSlidingWindowRateLimiter rejects invalid configuration', () => {
  assert.throws(
    () => createSlidingWindowRateLimiter({ maxRequests: 0, windowSec: 60 }),
    /maxRequests/,
  );
  assert.throws(
    () => createSlidingWindowRateLimiter({ maxRequests: 5, windowSec: 0 }),
    /windowSec/,
  );
});
