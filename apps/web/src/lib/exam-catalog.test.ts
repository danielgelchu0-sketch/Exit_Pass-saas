import assert from 'node:assert/strict';
import test from 'node:test';
import type { MockExamItem } from './api-client.ts';
import {
  countAvailableExams,
  groupDepartmentExams,
  isExitExam,
  resolveExamTrialKind,
  selectBestFreeTrialExams,
  selectFreePreviewMock,
  sortExamsForDisplay,
  totalQuestionCount,
  type ExamTrialContext,
} from './exam-catalog.ts';

function mock(
  id: string,
  title: string,
  examYear: number | null = null,
  isFreeEligible = false,
  questionCount = 100,
): MockExamItem {
  return {
    id,
    disciplineId: 'discipline-1',
    blueprintId: 'blueprint-1',
    title,
    examYear,
    isFreeEligible,
    durationMinutes: 120,
    questionCount,
  };
}

const fullAccess: ExamTrialContext = {
  hasActivePass: true,
  freeMocksRemaining: 0,
  freeTutorRemaining: 0,
};

const bothFree: ExamTrialContext = {
  hasActivePass: false,
  freeMocksRemaining: 1,
  freeTutorRemaining: 1,
};

test('groups exit and model exams by year and orders models by source title', () => {
  const catalog = groupDepartmentExams([
    mock('model-jimma', 'Model Exam — Jimma University (2025)', 2025),
    mock('exit-2024', 'National Exit Examination 2024'),
    mock('model-hu', 'Model Exam — HU (2025)', 2025),
    mock('exit-2025', 'Exit Exam (2025)', 2025),
    mock('untagged', 'Practice Mock'),
  ]);

  assert.deepEqual(
    catalog.exitExams.map(({ year, mocks }) => [year, mocks.map(({ id }) => id)]),
    [
      [2025, ['exit-2025']],
      [2024, ['exit-2024']],
    ],
  );
  assert.deepEqual(
    catalog.modelExams.map(({ year, mocks }) => [year, mocks.map(({ id }) => id)]),
    [
      [2025, ['model-hu', 'model-jimma']],
      [null, ['untagged']],
    ],
  );
});

test('counts every available exam in the department', () => {
  assert.equal(countAvailableExams([]), 0);
  assert.equal(countAvailableExams([mock('a', 'A'), mock('b', 'B'), mock('c', 'C')]), 3);
});

test('sorts exams newest year first and leaves untagged exams last', () => {
  const sorted = sortExamsForDisplay([
    mock('old', 'Old Exam (2022)', 2022),
    mock('untagged', 'Untagged'),
    mock('new', 'New Exam (2025)', 2025),
    mock('same-2', 'Beta Exam (2025)', 2025),
    mock('same-1', 'Alpha Exam (2025)', 2025),
  ]);

  assert.deepEqual(
    sorted.map(({ id }) => id),
    ['same-1', 'same-2', 'new', 'old', 'untagged'],
  );
});

test('resolves full access before free trial limits', () => {
  assert.equal(
    resolveExamTrialKind(mock('free', 'Free Exam', null, true), fullAccess),
    'full-access',
  );
});

test('locks non-exit exams even when free trials remain', () => {
  assert.equal(resolveExamTrialKind(mock('paid', 'Paid Exam'), bothFree), 'locked');
});

test('only the designated free exit exam is previewable', () => {
  const freeExit = mock('free-exit', 'Exit Exam (Free)', null, true, 80);
  const freeModel = mock('free-model', 'Model Exam (Free)', null, true, 97);
  const paidExit = mock('paid-exit', 'Exit Exam (Paid)', null, false, 99);

  assert.equal(resolveExamTrialKind(freeExit, bothFree), 'free-preview');
  assert.equal(
    resolveExamTrialKind(freeExit, {
      hasActivePass: false,
      freeMocksRemaining: 0,
      freeTutorRemaining: 0,
    }),
    'free-preview',
  );
  assert.equal(resolveExamTrialKind(freeModel, bothFree), 'locked');
  assert.equal(resolveExamTrialKind(paidExit, bothFree), 'locked');
  assert.equal(resolveExamTrialKind(freeExit, fullAccess), 'full-access');
});

test('totals question count across all department exams', () => {
  assert.equal(totalQuestionCount([]), 0);
  assert.equal(
    totalQuestionCount([mock('a', 'A', null, false, 80), mock('b', 'B', null, false, 111)]),
    191,
  );
});

test('identifies exit exams by title', () => {
  assert.ok(isExitExam(mock('e', 'Exit Exam (2025)')));
  assert.ok(isExitExam(mock('e2', 'National Exit Examination 2024')));
  assert.ok(!isExitExam(mock('m', 'Model Exam — HU (2025)')));
  assert.ok(!isExitExam(mock('u', 'Practice Mock')));
});

test('selects the free exit exam and never a model exam', () => {
  const result = selectBestFreeTrialExams([
    mock('exit-small', 'Exit Exam (2025)', 2025, true, 80),
    mock('exit-big', 'National Exit Examination 2024', null, true, 111),
    mock('model-small', 'Model Exam — A', null, true, 18),
    mock('model-big', 'Model Exam — B', null, true, 97),
    mock('paid', 'Paid Exam', null, false, 99),
  ]);

  assert.equal(result.exitExam?.id, 'exit-big');
  assert.equal(result.modelExam, null);
  assert.equal(result.bestOverall?.id, 'exit-big');
});

test('selects the explicit free exit mock when multiple exits are flagged', () => {
  const result = selectFreePreviewMock([
    mock('exit-a', 'Exit Exam A', 2024, true, 80),
    { ...mock('exit-b', 'Exit Exam B', 2025, true, 111), isFreeExit: true },
    mock('model-a', 'Model Exam A', null, true, 50),
  ]);

  assert.equal(result?.id, 'exit-b');
});

test('returns null when only model exams are free-eligible', () => {
  assert.equal(selectFreePreviewMock([mock('model-a', 'Model Exam A', null, true, 50)]), null);
  const result = selectBestFreeTrialExams([mock('model-a', 'Model Exam A', null, true, 50)]);
  assert.equal(result.exitExam, null);
  assert.equal(result.modelExam, null);
  assert.equal(result.bestOverall, null);
});
