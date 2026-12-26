import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReadinessMeResponse } from './api-client.ts';
import {
  buildReadinessViewModel,
  formatReadinessBand,
  loadStoredReadinessSnapshot,
  saveStoredReadinessSnapshot,
  type KeyValueStorageLike,
} from './readiness-helpers.ts';

function makeReadinessResponse(overrides: Partial<ReadinessMeResponse> = {}): ReadinessMeResponse {
  return {
    disciplineId: 'disc-1',
    blueprintId: 'bp-1',
    band: 'BORDERLINE',
    minimumSampleMet: true,
    completedMocksCount: 1,
    totalAnsweredCount: 100,
    passMarkPercent: 50,
    topWeakModules: [
      {
        blueprintModuleId: 'mod-1',
        code: 'MOD_1',
        title: 'Operating Systems',
        amharicTitle: 'ኦፐሬቲንግ ሲስተም',
        weightPercent: 40,
        sortOrder: 1,
        answeredCount: 40,
        correctCount: 16,
        accuracyPercent: 40,
        includesOffline: true,
        weightedGapPoints: 4,
      },
      {
        blueprintModuleId: 'mod-2',
        code: 'MOD_2',
        title: 'Databases',
        amharicTitle: null,
        weightPercent: 30,
        sortOrder: 2,
        answeredCount: 30,
        correctCount: 14,
        accuracyPercent: 47,
        includesOffline: false,
        weightedGapPoints: 0.9,
      },
    ],
    modules: [
      {
        blueprintModuleId: 'mod-3',
        code: 'MOD_3',
        title: 'Computer Networks',
        amharicTitle: null,
        weightPercent: 30,
        sortOrder: 3,
        answeredCount: 30,
        correctCount: 24,
        accuracyPercent: 80,
        includesOffline: false,
      },
      {
        blueprintModuleId: 'mod-1',
        code: 'MOD_1',
        title: 'Operating Systems',
        amharicTitle: 'ኦፐሬቲንግ ሲስተም',
        weightPercent: 40,
        sortOrder: 1,
        answeredCount: 40,
        correctCount: 16,
        accuracyPercent: 40,
        includesOffline: true,
      },
      {
        blueprintModuleId: 'mod-2',
        code: 'MOD_2',
        title: 'Databases',
        amharicTitle: null,
        weightPercent: 30,
        sortOrder: 2,
        answeredCount: 30,
        correctCount: 14,
        accuracyPercent: 47,
        includesOffline: false,
      },
    ],
    methodSummary:
      'We compare your answers in each topic with the pass mark. This result is a guide to help you choose what to study, not a promise that you will pass. This includes practice you completed offline.',
    includesOffline: true,
    computedAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  };
}

function createMemoryStorage(): KeyValueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('formatReadinessBand maps internal bands to plain-English labels without internal jargon', () => {
  const notYetUnmet = formatReadinessBand('NOT_YET', false, 10);
  assert.equal(notYetUnmet.label, 'Needs More Practice');
  assert.equal(notYetUnmet.tone, 'info');
  assert.ok(notYetUnmet.summary.includes('one mock exam or answer 30 practice questions'));
  assert.equal(notYetUnmet.summary.includes('timed'), false);

  const notYetMet = formatReadinessBand('NOT_YET', true, 100);
  assert.equal(notYetMet.label, 'Needs More Practice');
  assert.equal(notYetMet.tone, 'danger');

  const borderline = formatReadinessBand('BORDERLINE', true, 100);
  assert.equal(borderline.label, 'Close to Pass Mark');
  assert.equal(borderline.tone, 'warning');

  const onTrack = formatReadinessBand('ON_TRACK', true, 100);
  assert.equal(onTrack.label, 'Above Pass Mark');
  assert.equal(onTrack.tone, 'success');

  for (const item of [notYetUnmet, notYetMet, borderline, onTrack]) {
    const serialized = `${item.label} ${item.summary}`;
    assert.equal(serialized.includes('NOT_YET'), false);
    assert.equal(serialized.includes('BORDERLINE'), false);
    assert.equal(serialized.includes('ON_TRACK'), false);
    assert.equal(serialized.includes('Blueprint Module'), false);
  }
});

test('buildReadinessViewModel orders topics, clamps percentages, and formats offline + weak topics', () => {
  const vm = buildReadinessViewModel(makeReadinessResponse());

  assert.equal(vm.bandDisplay.label, 'Close to Pass Mark');
  assert.equal(vm.offlineNote, 'Includes practice done offline');
  assert.equal(vm.passMarkLabel, 'Pass mark: 50%');
  assert.equal(vm.sampleSummary, 'Based on 1 completed mock exam and 100 answered questions.');

  // Sorted by sortOrder (1, 2, 3)
  assert.deepEqual(
    vm.allTopics.map((t) => t.title),
    ['Operating Systems', 'Databases', 'Computer Networks'],
  );
  assert.equal(vm.allTopics[0]?.meetsPassMark, false);
  assert.equal(vm.allTopics[0]?.includesOffline, true);
  assert.equal(vm.allTopics[2]?.meetsPassMark, true);
  assert.equal(vm.allTopics[2]?.statusLabel, '24 / 30 correct (80%)');

  // Weak topics preserved
  assert.equal(vm.weakTopics.length, 2);
  assert.equal(vm.weakTopics[0]?.blueprintModuleId, 'mod-1');
  assert.equal(vm.weakTopics[0]?.summaryLabel, '16 / 40 correct (40%) · 40% of Official Exam');
  assert.ok(vm.updatedAtLabel.length > 0);
});

test('buildReadinessViewModel handles zero practice data and omits offline note when online-only', () => {
  const vm = buildReadinessViewModel(
    makeReadinessResponse({
      band: 'NOT_YET',
      minimumSampleMet: false,
      completedMocksCount: 0,
      totalAnsweredCount: 0,
      includesOffline: false,
      topWeakModules: [
        {
          blueprintModuleId: 'mod-1',
          code: 'MOD_1',
          title: 'Operating Systems',
          amharicTitle: null,
          weightPercent: 100,
          sortOrder: 1,
          answeredCount: 0,
          correctCount: 0,
          accuracyPercent: 0,
          includesOffline: false,
          weightedGapPoints: 5,
        },
      ],
      modules: [
        {
          blueprintModuleId: 'mod-1',
          code: 'MOD_1',
          title: 'Operating Systems',
          amharicTitle: null,
          weightPercent: 100,
          sortOrder: 1,
          answeredCount: 0,
          correctCount: 0,
          accuracyPercent: 150, // defensive clamp check when answeredCount === 0
          includesOffline: true,
        },
      ],
    }),
  );

  assert.equal(vm.bandDisplay.label, 'Needs More Practice');
  assert.equal(vm.offlineNote, null);
  assert.equal(vm.sampleSummary, 'No exam results or practice answers yet.');
  assert.equal(vm.allTopics[0]?.hasPracticeData, false);
  assert.equal(vm.allTopics[0]?.accuracyPercent, 0);
  assert.equal(vm.allTopics[0]?.includesOffline, false);
  assert.equal(vm.allTopics[0]?.statusLabel, 'Not practiced yet');
  assert.equal(vm.weakTopics[0]?.summaryLabel, 'Not practiced yet · 100% of Official Exam');
});

test('saveStoredReadinessSnapshot and loadStoredReadinessSnapshot isolate by user and discipline', () => {
  const storage = createMemoryStorage();
  const sample = makeReadinessResponse({ disciplineId: 'disc-cs' });

  saveStoredReadinessSnapshot('user-1', sample, storage);

  const loaded = loadStoredReadinessSnapshot('user-1', 'disc-cs', storage);
  assert.ok(loaded !== null);
  assert.equal(loaded.band, 'BORDERLINE');
  assert.equal(loaded.modules.length, 3);

  assert.equal(loadStoredReadinessSnapshot('user-1', 'disc-other', storage), null);
  assert.equal(loadStoredReadinessSnapshot('user-2', 'disc-cs', storage), null);
});
