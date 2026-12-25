import type { MockExamItem } from './api-client.ts';

export interface ExamYearGroup {
  readonly year: number | null;
  readonly mocks: readonly MockExamItem[];
}

export interface DepartmentExamCatalog {
  readonly exitExams: readonly ExamYearGroup[];
  readonly modelExams: readonly ExamYearGroup[];
}

export type ExamTrialKind = 'full-access' | 'free-preview' | 'locked';

export interface ExamTrialContext {
  readonly hasActivePass: boolean;
  readonly freeMocksRemaining: number;
  readonly freeTutorRemaining: number;
}

export function countAvailableExams(mocks: readonly MockExamItem[]): number {
  return mocks.length;
}

export function countPaidExams(mocks: readonly MockExamItem[]): number {
  return mocks.filter((mock) => !isFreeExitMock(mock)).length;
}

export function countFreeEligibleExams(mocks: readonly MockExamItem[]): number {
  return mocks.filter((mock) => isFreeExitMock(mock)).length;
}

export function countExitExams(mocks: readonly MockExamItem[]): number {
  return mocks.filter((mock) => isExitExam(mock)).length;
}

export function countModelExams(mocks: readonly MockExamItem[]): number {
  return mocks.filter((mock) => !isExitExam(mock)).length;
}

export function totalQuestionCount(mocks: readonly MockExamItem[]): number {
  return mocks.reduce((sum, mock) => sum + mock.questionCount, 0);
}

export function isExitExam(mock: MockExamItem): boolean {
  return /\bexit\s+(?:[a-z]+\s+)?exam(?:ination)?s?\b/i.test(mock.title);
}

export function isModelExam(mock: MockExamItem): boolean {
  return !isExitExam(mock);
}

/**
 * Only the department's designated free Exit Mock is previewable. Free-eligible
 * model exams and any additional exit exams stay locked, matching the server rule.
 */
export function isFreeExitMock(mock: MockExamItem): boolean {
  return isExitExam(mock) && (mock.isFreeExit === true || mock.isFreeEligible);
}

export function selectFreePreviewMock(mocks: readonly MockExamItem[]): MockExamItem | null {
  const explicit = mocks.find((mock) => mock.isFreeExit === true && isFreeExitMock(mock));
  if (explicit !== undefined) return explicit;
  return mocks.find((mock) => isFreeExitMock(mock)) ?? null;
}

export interface BestFreeTrialExams {
  readonly exitExam: MockExamItem | null;
  readonly modelExam: MockExamItem | null;
  readonly bestOverall: MockExamItem | null;
}

export function selectBestFreeTrialExams(mocks: readonly MockExamItem[]): BestFreeTrialExams {
  const free = mocks.filter((mock) => isFreeExitMock(mock));
  const byQuestionCount = (a: MockExamItem, b: MockExamItem) =>
    b.questionCount - a.questionCount || a.title.localeCompare(b.title);
  const exitExam = [...free].sort(byQuestionCount)[0] ?? null;
  return { exitExam, modelExam: null, bestOverall: exitExam };
}

export function sortExamsForDisplay(mocks: readonly MockExamItem[]): readonly MockExamItem[] {
  return [...mocks].sort((a, b) => {
    const yearA = a.examYear ?? Number.NEGATIVE_INFINITY;
    const yearB = b.examYear ?? Number.NEGATIVE_INFINITY;
    if (yearA !== yearB) return yearB - yearA;
    return a.title.localeCompare(b.title);
  });
}

export function resolveExamTrialKind(mock: MockExamItem, context: ExamTrialContext): ExamTrialKind {
  if (context.hasActivePass) return 'full-access';
  return isFreeExitMock(mock) ? 'free-preview' : 'locked';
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
