import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkForSwUpdateSafely, isExamAttemptActive } from './sw-update.ts';

test('isExamAttemptActive returns true on exam route or whenever an active attempt exists', () => {
  assert.equal(isExamAttemptActive({ activeRoute: 'home', activeAttempt: null }), false);
  assert.equal(isExamAttemptActive({ activeRoute: 'review', activeAttempt: null }), false);
  assert.equal(isExamAttemptActive({ activeRoute: 'exam', activeAttempt: null }), true);
  assert.equal(
    isExamAttemptActive({ activeRoute: 'home', activeAttempt: { attemptId: 'att-1' } }),
    true,
  );
  assert.equal(
    isExamAttemptActive({ activeRoute: 'exam', activeAttempt: { attemptId: 'att-1' } }),
    true,
  );
});

test('checkForSwUpdateSafely skips registration.update while offline or in active attempt', async () => {
  let updateCalls = 0;
  const registration = {
    update: async (): Promise<void> => {
      updateCalls += 1;
    },
  };

  assert.equal(
    await checkForSwUpdateSafely({
      registration,
      isAttemptInProgress: true,
      isOnline: true,
    }),
    false,
  );
  assert.equal(
    await checkForSwUpdateSafely({
      registration,
      isAttemptInProgress: false,
      isOnline: false,
    }),
    false,
  );
  assert.equal(
    await checkForSwUpdateSafely({
      registration: undefined,
      isAttemptInProgress: false,
      isOnline: true,
    }),
    false,
  );
  assert.equal(updateCalls, 0);

  assert.equal(
    await checkForSwUpdateSafely({
      registration,
      isAttemptInProgress: false,
      isOnline: true,
    }),
    true,
  );
  assert.equal(updateCalls, 1);
});

test('VitePWA uses silent background autoUpdate with skipWaiting and clientsClaim enabled', () => {
  const viteConfig = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  assert.ok(viteConfig.includes("registerType: 'autoUpdate'"));
  assert.ok(viteConfig.includes('skipWaiting: true'));
  assert.ok(viteConfig.includes('clientsClaim: true'));
});
