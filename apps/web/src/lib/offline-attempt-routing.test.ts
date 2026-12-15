import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideAttemptLaunchRoute } from './offline-attempt-routing.ts';
import type { OfflineStudySnapshot } from './offline-study.ts';

function buildUnlockedSnapshot(): Pick<OfflineStudySnapshot, 'hasPack' | 'guard' | 'unlocked'> {
  return {
    hasPack: true,
    guard: {
      allowed: true,
      lockReason: null,
      userMessage: null,
      effectiveNowMs: 1_700_000_000_000,
      nextClockState: null,
    },
    unlocked: {
      packId: 'pack-cs-1',
      disciplineId: 'disc-cs',
      disciplineName: 'Computer Science',
      packVersion: 1,
      sizeBytes: 2048,
      downloadedAt: '2026-12-14T08:00:00.000Z',
      leaseExpiresAt: '2026-12-21T08:00:00.000Z',
      mockExams: [
        {
          id: 'mock-1',
          blueprintId: 'bp-cs-1',
          title: 'CS Mock 1',
          durationMinutes: 30,
          questionCount: 18,
          isFreeEligible: true,
          items: [],
        },
      ],
      topics: [],
      questionCount: 18,
    },
  };
}

test('decideAttemptLaunchRoute routes to online API whenever online', () => {
  const route = decideAttemptLaunchRoute({
    isOnline: true,
    offlineSnapshot: buildUnlockedSnapshot(),
    mode: 'TUTOR',
    mockExamId: 'mock-1',
  });

  assert.deepEqual(route, { target: 'online' });
});

test('decideAttemptLaunchRoute routes Practice Mode and Timed Mock offline when unlocked pack has mock', () => {
  const tutorRoute = decideAttemptLaunchRoute({
    isOnline: false,
    offlineSnapshot: buildUnlockedSnapshot(),
    mode: 'TUTOR',
    mockExamId: 'mock-1',
  });
  assert.deepEqual(tutorRoute, {
    target: 'offline',
    mode: 'TUTOR',
    mockExamId: 'mock-1',
  });

  const quickPracticeRoute = decideAttemptLaunchRoute({
    isOnline: false,
    offlineSnapshot: buildUnlockedSnapshot(),
    mode: 'TUTOR',
    blueprintModuleId: 'mod-1',
  });
  assert.deepEqual(quickPracticeRoute, {
    target: 'offline',
    mode: 'TUTOR',
    blueprintModuleId: 'mod-1',
  });
});

test('decideAttemptLaunchRoute explains clearly when offline mock is missing or pack is locked/absent', () => {
  const missingMock = decideAttemptLaunchRoute({
    isOnline: false,
    offlineSnapshot: buildUnlockedSnapshot(),
    mode: 'TIMED',
    mockExamId: 'mock-99',
  });
  assert.equal(missingMock.target, 'unavailable');
  assert.ok(missingMock.message.includes('not in your saved offline study pack'));

  const locked = decideAttemptLaunchRoute({
    isOnline: false,
    offlineSnapshot: {
      hasPack: true,
      guard: {
        allowed: false,
        lockReason: 'lease_expired',
        userMessage: 'Connect to the internet to check your pass and continue studying offline.',
        effectiveNowMs: 1_700_000_000_000,
        nextClockState: null,
      },
      unlocked: null,
    },
    mode: 'TUTOR',
  });
  assert.deepEqual(locked, {
    target: 'unavailable',
    message: 'Connect to the internet to check your pass and continue studying offline.',
  });

  const noPack = decideAttemptLaunchRoute({
    isOnline: false,
    offlineSnapshot: null,
    mode: 'TUTOR',
  });
  assert.deepEqual(noPack, {
    target: 'unavailable',
    message: 'Connect to the internet or download your offline study pack to study offline.',
  });
});
