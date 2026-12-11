import {
  DISCIPLINE_CODE_PATTERN,
  SLUG_CODE_PATTERN,
  collectBlueprint,
  collectDiscipline,
  collectExamSitting,
  collectInstitution,
  type ValidatedBlueprint,
  type ValidatedDiscipline,
  type ValidatedExamSitting,
  type ValidatedInstitution,
} from './catalog.ts';
import {
  ContentSchemaValidationError,
  isPlainRecord,
  readBoolean,
  readIntRange,
  readTrimmedString,
  type ContentValidationIssue,
} from './errors.ts';
import {
  collectQuestionExplanation,
  collectQuestionOptions,
  type ValidatedQuestionExplanationInput,
  type ValidatedQuestionOptionInput,
} from './question.ts';

export type SeedLicenceStatus = 'ORIGINAL_OWNED' | 'LICENSED_PARTNER';
export type SeedPublishStatus = 'DRAFT' | 'PUBLISHED';

export type ValidatedSeedQuestionOption = ValidatedQuestionOptionInput;

export interface ValidatedSeedQuestion {
  readonly moduleCode: string;
  readonly stemMarkdown: string;
  readonly provenanceNote: string;
  readonly licenceStatus: SeedLicenceStatus;
  readonly reviewStatus: SeedPublishStatus;
  readonly options: readonly ValidatedSeedQuestionOption[];
  readonly explanation: ValidatedQuestionExplanationInput;
}

export interface ValidatedSeedMockExam {
  readonly disciplineCode: string;
  readonly blueprintVersion: number;
  readonly title: string;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly reviewStatus: SeedPublishStatus;
  readonly questions: readonly ValidatedSeedQuestion[];
}

export interface ValidatedSeedCatalogBundle {
  readonly disciplines: readonly ValidatedDiscipline[];
  readonly institutions: readonly ValidatedInstitution[];
  readonly examSittings: readonly ValidatedExamSitting[];
  readonly blueprints: readonly ValidatedBlueprint[];
  readonly mockExams: readonly ValidatedSeedMockExam[];
}

function collectSeedQuestion(
  raw: unknown,
  path: string,
  validModuleCodes: ReadonlySet<string>,
  issues: ContentValidationIssue[],
): ValidatedSeedQuestion | null {
  if (!isPlainRecord(raw)) {
    issues.push({ path, code: 'INVALID_TYPE', message: `${path} must be an object` });
    return null;
  }

  const moduleCode = readTrimmedString(raw['moduleCode'], `${path}.moduleCode`, issues, {
    max: 40,
    pattern: SLUG_CODE_PATTERN,
  });
  if (moduleCode !== null && !validModuleCodes.has(moduleCode)) {
    issues.push({
      path: `${path}.moduleCode`,
      code: 'UNKNOWN_REFERENCE',
      message: `Unknown blueprint module code "${moduleCode}"`,
    });
  }

  const stemMarkdown = readTrimmedString(raw['stemMarkdown'], `${path}.stemMarkdown`, issues, {
    max: 5000,
  });
  const provenanceNote = readTrimmedString(
    raw['provenanceNote'],
    `${path}.provenanceNote`,
    issues,
    { max: 2000 },
  );

  const rawLicence = raw['licenceStatus'];
  let licenceStatus: SeedLicenceStatus | null = null;
  if (rawLicence === 'ORIGINAL_OWNED' || rawLicence === 'LICENSED_PARTNER') {
    licenceStatus = rawLicence;
  } else {
    issues.push({
      path: `${path}.licenceStatus`,
      code: 'INVALID_FORMAT',
      message: `${path}.licenceStatus must be "ORIGINAL_OWNED" or "LICENSED_PARTNER"`,
    });
  }

  const rawReview = raw['reviewStatus'] ?? 'PUBLISHED';
  let reviewStatus: SeedPublishStatus | null = null;
  if (rawReview === 'DRAFT' || rawReview === 'PUBLISHED') {
    reviewStatus = rawReview;
  } else {
    issues.push({
      path: `${path}.reviewStatus`,
      code: 'INVALID_FORMAT',
      message: `${path}.reviewStatus must be "DRAFT" or "PUBLISHED"`,
    });
  }

  const options = collectQuestionOptions(raw['options'], `${path}.options`, issues);
  const explanation = collectQuestionExplanation(raw['explanation'], `${path}.explanation`, issues);

  if (
    moduleCode === null ||
    stemMarkdown === null ||
    provenanceNote === null ||
    licenceStatus === null ||
    reviewStatus === null ||
    options === null ||
    explanation === null
  ) {
    return null;
  }

  return {
    moduleCode,
    stemMarkdown,
    provenanceNote,
    licenceStatus,
    reviewStatus,
    options,
    explanation,
  };
}

/** Validate an entire academic catalog + sample mock exam seed/import JSON bundle. */
export function validateSeedCatalogBundle(raw: unknown): ValidatedSeedCatalogBundle {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Seed bundle must be a JSON object', [
      { path: 'bundle', code: 'INVALID_TYPE', message: 'Seed bundle must be an object' },
    ]);
  }

  const disciplines: ValidatedDiscipline[] = [];
  const disciplineCodes = new Set<string>();
  const rawDisciplines = raw['disciplines'];
  if (!Array.isArray(rawDisciplines) || rawDisciplines.length === 0) {
    issues.push({
      path: 'disciplines',
      code: 'REQUIRED',
      message: 'disciplines must be a non-empty array',
    });
  } else {
    rawDisciplines.forEach((item, idx) => {
      const parsed = collectDiscipline(item, `disciplines[${idx}]`, issues);
      if (parsed !== null) {
        if (disciplineCodes.has(parsed.code)) {
          issues.push({
            path: `disciplines[${idx}].code`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate discipline code "${parsed.code}"`,
          });
        } else {
          disciplineCodes.add(parsed.code);
          disciplines.push(parsed);
        }
      }
    });
  }

  const institutions: ValidatedInstitution[] = [];
  const institutionNames = new Set<string>();
  const rawInstitutions = raw['institutions'];
  if (!Array.isArray(rawInstitutions) || rawInstitutions.length === 0) {
    issues.push({
      path: 'institutions',
      code: 'REQUIRED',
      message: 'institutions must be a non-empty array',
    });
  } else {
    rawInstitutions.forEach((item, idx) => {
      const parsed = collectInstitution(item, `institutions[${idx}]`, issues);
      if (parsed !== null) {
        if (institutionNames.has(parsed.name)) {
          issues.push({
            path: `institutions[${idx}].name`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate institution name "${parsed.name}"`,
          });
        } else {
          institutionNames.add(parsed.name);
          institutions.push(parsed);
        }
      }
    });
  }

  const examSittings: ValidatedExamSitting[] = [];
  const sittingCodes = new Set<string>();
  const rawSittings = raw['examSittings'];
  if (!Array.isArray(rawSittings) || rawSittings.length === 0) {
    issues.push({
      path: 'examSittings',
      code: 'REQUIRED',
      message: 'examSittings must be a non-empty array',
    });
  } else {
    rawSittings.forEach((item, idx) => {
      const parsed = collectExamSitting(item, `examSittings[${idx}]`, issues);
      if (parsed !== null) {
        if (sittingCodes.has(parsed.code)) {
          issues.push({
            path: `examSittings[${idx}].code`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate examSitting code "${parsed.code}"`,
          });
        } else {
          sittingCodes.add(parsed.code);
          examSittings.push(parsed);
        }
      }
    });
  }

  const blueprints: ValidatedBlueprint[] = [];
  const blueprintModuleMap = new Map<string, ReadonlySet<string>>();
  const rawBlueprints = raw['blueprints'];
  if (!Array.isArray(rawBlueprints) || rawBlueprints.length === 0) {
    issues.push({
      path: 'blueprints',
      code: 'REQUIRED',
      message: 'blueprints must be a non-empty array',
    });
  } else {
    rawBlueprints.forEach((item, idx) => {
      const parsed = collectBlueprint(item, `blueprints[${idx}]`, issues);
      if (parsed !== null) {
        if (!disciplineCodes.has(parsed.disciplineCode)) {
          issues.push({
            path: `blueprints[${idx}].disciplineCode`,
            code: 'UNKNOWN_REFERENCE',
            message: `Blueprint references unknown discipline "${parsed.disciplineCode}"`,
          });
          return;
        }
        const key = `${parsed.disciplineCode}@${parsed.versionNumber}`;
        if (blueprintModuleMap.has(key)) {
          issues.push({
            path: `blueprints[${idx}]`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate blueprint for ${key}`,
          });
          return;
        }
        blueprintModuleMap.set(key, new Set(parsed.modules.map((m) => m.code)));
        blueprints.push(parsed);
      }
    });
  }

  const mockExams: ValidatedSeedMockExam[] = [];
  const rawMockExams = raw['mockExams'] ?? [];
  if (!Array.isArray(rawMockExams)) {
    issues.push({
      path: 'mockExams',
      code: 'INVALID_TYPE',
      message: 'mockExams must be an array',
    });
  } else {
    rawMockExams.forEach((examRaw, idx) => {
      const examPath = `mockExams[${idx}]`;
      if (!isPlainRecord(examRaw)) {
        issues.push({
          path: examPath,
          code: 'INVALID_TYPE',
          message: `${examPath} must be an object`,
        });
        return;
      }

      const disciplineCode = readTrimmedString(
        examRaw['disciplineCode'],
        `${examPath}.disciplineCode`,
        issues,
        { max: 40, pattern: DISCIPLINE_CODE_PATTERN },
      );
      const blueprintVersion = readIntRange(
        examRaw['blueprintVersion'],
        `${examPath}.blueprintVersion`,
        issues,
        1,
        1000,
      );
      const title = readTrimmedString(examRaw['title'], `${examPath}.title`, issues, { max: 160 });
      const isFreeEligible = readBoolean(
        examRaw['isFreeEligible'],
        `${examPath}.isFreeEligible`,
        issues,
        false,
      );
      const durationMinutes = readIntRange(
        examRaw['durationMinutes'],
        `${examPath}.durationMinutes`,
        issues,
        1,
        480,
      );

      const rawReview = examRaw['reviewStatus'] ?? 'PUBLISHED';
      let reviewStatus: SeedPublishStatus | null = null;
      if (rawReview === 'DRAFT' || rawReview === 'PUBLISHED') {
        reviewStatus = rawReview;
      } else {
        issues.push({
          path: `${examPath}.reviewStatus`,
          code: 'INVALID_FORMAT',
          message: `${examPath}.reviewStatus must be "DRAFT" or "PUBLISHED"`,
        });
      }

      let validModules: ReadonlySet<string> = new Set();
      if (disciplineCode !== null && blueprintVersion !== null) {
        const key = `${disciplineCode}@${blueprintVersion}`;
        const foundModules = blueprintModuleMap.get(key);
        if (foundModules === undefined) {
          issues.push({
            path: examPath,
            code: 'UNKNOWN_REFERENCE',
            message: `Mock exam references unknown blueprint ${key}`,
          });
        } else {
          validModules = foundModules;
        }
      }

      const questions: ValidatedSeedQuestion[] = [];
      const rawQuestions = examRaw['questions'];
      if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
        issues.push({
          path: `${examPath}.questions`,
          code: 'REQUIRED',
          message: `${examPath}.questions must be a non-empty array`,
        });
      } else {
        rawQuestions.forEach((qRaw, qIdx) => {
          const parsedQ = collectSeedQuestion(
            qRaw,
            `${examPath}.questions[${qIdx}]`,
            validModules,
            issues,
          );
          if (parsedQ !== null) {
            questions.push(parsedQ);
          }
        });
      }

      if (
        disciplineCode !== null &&
        blueprintVersion !== null &&
        title !== null &&
        isFreeEligible !== null &&
        durationMinutes !== null &&
        reviewStatus !== null
      ) {
        mockExams.push({
          disciplineCode,
          blueprintVersion,
          title,
          isFreeEligible,
          durationMinutes,
          reviewStatus,
          questions,
        });
      }
    });
  }

  if (issues.length > 0) {
    throw new ContentSchemaValidationError('Invalid seed catalog bundle', issues);
  }

  return {
    disciplines,
    institutions,
    examSittings,
    blueprints,
    mockExams,
  };
}
