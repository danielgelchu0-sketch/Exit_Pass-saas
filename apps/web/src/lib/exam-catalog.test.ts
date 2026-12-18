import assert from 'node:assert/strict';
import test from 'node:test';
import type { MockExamItem } from './api-client.ts';
import { groupDepartmentExams } from './exam-catalog.ts';

function mock(id: string, title: string, examYear: number | null = null): MockExamItem {
  return {
    id,
    disciplineId: 'discipline-1',
    blueprintId: 'blueprint-1',
    title,
    examYear,
    isFreeEligible: false,
    durationMinutes: 120,
    questionCount: 100,
  };
}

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
