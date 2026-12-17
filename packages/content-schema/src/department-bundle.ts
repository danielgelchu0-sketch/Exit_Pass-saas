import {
  DISCIPLINE_CODE_PATTERN,
  collectBlueprint,
  type ValidatedBlueprint,
} from './catalog.ts';
import {
  ContentSchemaValidationError,
  isPlainRecord,
  readTrimmedString,
  type ContentValidationIssue,
} from './errors.ts';
import { collectSeedMockExam, type ValidatedSeedMockExam } from './seed-bundle.ts';

export interface ValidatedDepartmentBundle {
  readonly disciplineCode: string;
  readonly blueprint: ValidatedBlueprint | null;
  readonly mockExams: readonly ValidatedSeedMockExam[];
}

/** Validate a modular per-department mock exam & optional blueprint JSON bundle. */
export function validateDepartmentBundle(raw: unknown): ValidatedDepartmentBundle {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Department bundle must be a JSON object', [
      { path: 'bundle', code: 'INVALID_TYPE', message: 'Department bundle must be an object' },
    ]);
  }

  const disciplineCode = readTrimmedString(raw['disciplineCode'], 'disciplineCode', issues, {
    max: 40,
    pattern: DISCIPLINE_CODE_PATTERN,
  });

  let blueprint: ValidatedBlueprint | null = null;
  let blueprintModuleMap: Map<string, ReadonlySet<string>> | null = null;

  if (raw['blueprint'] !== undefined && raw['blueprint'] !== null) {
    const parsedBp = collectBlueprint(raw['blueprint'], 'blueprint', issues);
    if (parsedBp !== null) {
      if (disciplineCode !== null && parsedBp.disciplineCode !== disciplineCode) {
        issues.push({
          path: 'blueprint.disciplineCode',
          code: 'INVALID_FORMAT',
          message: `Blueprint disciplineCode "${parsedBp.disciplineCode}" must match bundle disciplineCode "${disciplineCode}"`,
        });
      } else {
        blueprint = parsedBp;
        blueprintModuleMap = new Map([
          [`${parsedBp.disciplineCode}@${parsedBp.versionNumber}`, new Set(parsedBp.modules.map((m) => m.code))],
        ]);
      }
    }
  }

  const mockExams: ValidatedSeedMockExam[] = [];
  const seenTitles = new Set<string>();
  const rawMockExams = raw['mockExams'];
  if (!Array.isArray(rawMockExams) || rawMockExams.length === 0) {
    issues.push({
      path: 'mockExams',
      code: 'REQUIRED',
      message: 'mockExams must be a non-empty array',
    });
  } else {
    rawMockExams.forEach((examRaw, idx) => {
      const examPath = `mockExams[${idx}]`;
      const parsedExam = collectSeedMockExam(examRaw, examPath, blueprintModuleMap, issues);
      if (parsedExam !== null) {
        if (disciplineCode !== null && parsedExam.disciplineCode !== disciplineCode) {
          issues.push({
            path: `${examPath}.disciplineCode`,
            code: 'INVALID_FORMAT',
            message: `Mock exam disciplineCode "${parsedExam.disciplineCode}" must match bundle disciplineCode "${disciplineCode}"`,
          });
          return;
        }
        if (seenTitles.has(parsedExam.title)) {
          issues.push({
            path: `${examPath}.title`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate mock exam title "${parsedExam.title}" in bundle`,
          });
          return;
        }
        seenTitles.add(parsedExam.title);
        mockExams.push(parsedExam);
      }
    });
  }

  if (issues.length > 0 || disciplineCode === null) {
    throw new ContentSchemaValidationError('Invalid department bundle', issues);
  }

  return {
    disciplineCode,
    blueprint,
    mockExams,
  };
}
