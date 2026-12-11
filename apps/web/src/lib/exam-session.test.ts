import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AttemptReviewItem } from './api-client.ts';
import {
  computeRemainingSeconds,
  countReviewTabs,
  filterReviewItems,
  formatCountdown,
  getNavigatorTileState,
  isTimerInDanger,
  loadAllAttemptItems,
} from './exam-session.ts';

function makeReviewItem(overrides: Partial<AttemptReviewItem>): AttemptReviewItem {
  return {
    questionId: 'q-1',
    sortOrder: 1,
    blueprintModuleId: 'mod-1',
    versionNumber: 1,
    stemMarkdown: 'Sample stem',
    stemRenderedHtml: null,
    mediaObjectKey: null,
    mediaAltText: null,
    selectedOptionId: 'opt-a',
    correctOptionId: 'opt-a',
    isCorrect: true,
    isFlagged: false,
    timeSpentSeconds: 15,
    options: [],
    explanation: null,
    ...overrides,
  };
}

test('computeRemainingSeconds clamps expired timestamps to 0 and returns null for untimed', () => {
  assert.equal(computeRemainingSeconds(null, 1_000_000), null);
  assert.equal(computeRemainingSeconds('invalid-date', 1_000_000), null);

  const baseMs = Date.parse('2026-12-11T10:00:00.000Z');
  assert.equal(computeRemainingSeconds('2026-12-11T10:05:00.000Z', baseMs), 300);
  assert.equal(computeRemainingSeconds('2026-12-11T10:00:00.500Z', baseMs), 1);
  assert.equal(computeRemainingSeconds('2026-12-11T09:59:50.000Z', baseMs), 0);
});

test('formatCountdown formats mm:ss under 1 hour and h:mm:ss at or above 1 hour', () => {
  assert.equal(formatCountdown(-5), '00:00');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(65), '01:05');
  assert.equal(formatCountdown(3599), '59:59');
  assert.equal(formatCountdown(3600), '1:00:00');
  assert.equal(formatCountdown(7265), '2:01:05');
});

test('isTimerInDanger triggers strictly below 5 minutes (300s)', () => {
  assert.equal(isTimerInDanger(null), false);
  assert.equal(isTimerInDanger(300), false);
  assert.equal(isTimerInDanger(299), true);
  assert.equal(isTimerInDanger(0), true);
});

test('getNavigatorTileState prioritizes current > flagged > answered > unvisited', () => {
  assert.equal(
    getNavigatorTileState({ isCurrent: true, isFlagged: true, isAnswered: true }),
    'current',
  );
  assert.equal(
    getNavigatorTileState({ isCurrent: false, isFlagged: true, isAnswered: true }),
    'flagged',
  );
  assert.equal(
    getNavigatorTileState({ isCurrent: false, isFlagged: false, isAnswered: true }),
    'answered',
  );
  assert.equal(
    getNavigatorTileState({ isCurrent: false, isFlagged: false, isAnswered: false }),
    'unvisited',
  );
});

test('filterReviewItems and countReviewTabs filter All, Wrong Only, and Flagged accurately', () => {
  const items: readonly AttemptReviewItem[] = [
    makeReviewItem({ questionId: 'q-1', sortOrder: 1, isCorrect: true, isFlagged: false }),
    makeReviewItem({ questionId: 'q-2', sortOrder: 2, isCorrect: false, isFlagged: true }),
    makeReviewItem({ questionId: 'q-3', sortOrder: 3, isCorrect: false, isFlagged: false }),
    makeReviewItem({ questionId: 'q-4', sortOrder: 4, isCorrect: true, isFlagged: true }),
  ];

  assert.deepEqual(countReviewTabs(items), { all: 4, wrong: 2, flagged: 2 });
  assert.deepEqual(
    filterReviewItems(items, 'all').map((i) => i.questionId),
    ['q-1', 'q-2', 'q-3', 'q-4'],
  );
  assert.deepEqual(
    filterReviewItems(items, 'wrong').map((i) => i.questionId),
    ['q-2', 'q-3'],
  );
  assert.deepEqual(
    filterReviewItems(items, 'flagged').map((i) => i.questionId),
    ['q-2', 'q-4'],
  );
});

test('loadAllAttemptItems paginates across pages until totalCount is reached', async () => {
  const seenOffsets: number[] = [];
  const res = await loadAllAttemptItems(
    {
      async getAttemptItems(_token, attemptId, options) {
        const offset = options?.offset ?? 0;
        seenOffsets.push(offset);
        return {
          attemptId,
          mode: 'TIMED',
          status: 'IN_PROGRESS',
          totalCount: 3,
          offset,
          limit: 100,
          items:
            offset === 0
              ? [
                  {
                    questionId: 'q-1',
                    sortOrder: 1,
                    blueprintModuleId: 'm-1',
                    versionNumber: 1,
                    stemMarkdown: 'Q1',
                    stemRenderedHtml: null,
                    mediaObjectKey: null,
                    mediaAltText: null,
                    selectedOptionId: null,
                    isFlagged: false,
                    options: [],
                  },
                  {
                    questionId: 'q-2',
                    sortOrder: 2,
                    blueprintModuleId: 'm-1',
                    versionNumber: 1,
                    stemMarkdown: 'Q2',
                    stemRenderedHtml: null,
                    mediaObjectKey: null,
                    mediaAltText: null,
                    selectedOptionId: null,
                    isFlagged: false,
                    options: [],
                  },
                ]
              : [
                  {
                    questionId: 'q-3',
                    sortOrder: 3,
                    blueprintModuleId: 'm-1',
                    versionNumber: 1,
                    stemMarkdown: 'Q3',
                    stemRenderedHtml: null,
                    mediaObjectKey: null,
                    mediaAltText: null,
                    selectedOptionId: null,
                    isFlagged: false,
                    options: [],
                  },
                ],
        };
      },
    },
    'token-1',
    'attempt-1',
  );

  assert.deepEqual(seenOffsets, [0, 2]);
  assert.equal(res.items.length, 3);
  assert.equal(res.items[2]?.questionId, 'q-3');
});
