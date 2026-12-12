import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySwUpdateSafely,
  canApplySwUpdate,
  checkForSwUpdateSafely,
  isExamAttemptActive,
  shouldReloadOnControlling,
  shouldShowSwUpdatePrompt,
} from './sw-update.ts';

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

test('shouldShowSwUpdatePrompt suppresses prompt during active attempt and surfaces after submit', () => {
  // Waiting SW arrives while student is on Q45 of an exam.
  assert.equal(
    shouldShowSwUpdatePrompt({
      needRefresh: true,
      isAttemptInProgress: true,
      isDismissed: false,
    }),
    false,
  );

  // Immediately after exam submission, isAttemptInProgress becomes false while needRefresh stays true.
  assert.equal(
    shouldShowSwUpdatePrompt({
      needRefresh: true,
      isAttemptInProgress: false,
      isDismissed: false,
    }),
    true,
  );

  // Dismissed notice stays hidden until a fresh update clears dismissal.
  assert.equal(
    shouldShowSwUpdatePrompt({
      needRefresh: true,
      isAttemptInProgress: false,
      isDismissed: true,
    }),
    false,
  );

  // No waiting SW means no prompt.
  assert.equal(
    shouldShowSwUpdatePrompt({
      needRefresh: false,
      isAttemptInProgress: false,
      isDismissed: false,
    }),
    false,
  );
});

test('applySwUpdateSafely refuses to reload during active exam attempt', async () => {
  let called = 0;
  const result = await applySwUpdateSafely({
    needRefresh: true,
    isAttemptInProgress: true,
    isApplying: false,
    updateServiceWorker: async () => {
      called += 1;
    },
  });

  assert.equal(result, false);
  assert.equal(called, 0);
});

test('applySwUpdateSafely invokes updateServiceWorker once outside active attempts', async () => {
  const args: Array<boolean | undefined> = [];
  const result = await applySwUpdateSafely({
    needRefresh: true,
    isAttemptInProgress: false,
    isApplying: false,
    updateServiceWorker: async (reloadPage) => {
      args.push(reloadPage);
    },
  });

  assert.equal(result, true);
  assert.deepEqual(args, [true]);

  assert.equal(
    canApplySwUpdate({ needRefresh: true, isAttemptInProgress: false, isApplying: true }),
    false,
  );
});

test('shouldReloadOnControlling blocks cross-tab reloads during active attempts', () => {
  assert.equal(shouldReloadOnControlling(true), false);
  assert.equal(shouldReloadOnControlling(false), true);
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
