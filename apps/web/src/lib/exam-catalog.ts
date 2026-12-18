import type { MockExamItem } from './api-client.ts';

export interface ExamYearGroup {
  readonly year: number | null;
  readonly mocks: readonly MockExamItem[];
}

export interface DepartmentExamCatalog {
  readonly exitExams: readonly ExamYearGroup[];
  readonly modelExams: readonly ExamYearGroup[];
}

function resolveMockExamYear(mock: MockExamItem): number | null {
  if (typeof mock.examYear === 'number') {
    return mock.examYear;
  }
  const match = /\b(20[23]\d)\b/.exec(mock.title);
  return match?.[1] !== undefined ? Number.parseInt(match[1], 10) : null;
}

function groupByYear(mocks: readonly MockExamItem[]): readonly ExamYearGroup[] {
  const groups = new Map<number | null, MockExamItem[]>();
  for (const mock of mocks) {
    const year = resolveMockExamYear(mock);
    const group = groups.get(year);
    if (group === undefined) {
      groups.set(year, [mock]);
    } else {
      group.push(mock);
    }
  }

  return [...groups.entries()]
    .sort(([yearA], [yearB]) => {
      if (yearA === null) return yearB === null ? 0 : 1;
      if (yearB === null) return -1;
      return yearB - yearA;
    })
    .map(([year, yearMocks]) => ({
      year,
      mocks: yearMocks.sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

export function groupDepartmentExams(mocks: readonly MockExamItem[]): DepartmentExamCatalog {
  const exitExams: MockExamItem[] = [];
  const modelExams: MockExamItem[] = [];

  for (const mock of mocks) {
    if (/\bexit\s+exam(?:ination)?\b/i.test(mock.title)) {
      exitExams.push(mock);
    } else {
      modelExams.push(mock);
    }
  }

  return {
    exitExams: groupByYear(exitExams),
    modelExams: groupByYear(modelExams),
  };
}
