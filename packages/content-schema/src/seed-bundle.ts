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
  readNullableTrimmedString,
  readTrimmedString,
  readUtcDate,
  type ContentValidationIssue,
} from './errors.ts';
import {
  collectQuestionExplanation,
  collectQuestionOptions,
  extractExamYearFromTitle,
  MAX_EXAM_YEAR,
  MIN_EXAM_YEAR,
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
  readonly examYear: number | null;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly reviewStatus: SeedPublishStatus;
  readonly questions: readonly ValidatedSeedQuestion[];
}

export interface ValidatedSeedProduct {
  readonly code: string;
  readonly name: string;
  readonly type: 'SEASON_PASS';
  readonly disciplineCode: string | null;
  readonly sittingCode: string;
  readonly isActive: boolean;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: Date;
}

export interface ValidatedSeedCatalogBundle {
  readonly disciplines: readonly ValidatedDiscipline[];
  readonly institutions: readonly ValidatedInstitution[];
  readonly examSittings: readonly ValidatedExamSitting[];
  readonly blueprints: readonly ValidatedBlueprint[];
  readonly mockExams: readonly ValidatedSeedMockExam[];
  readonly products: readonly ValidatedSeedProduct[];
}

export function collectSeedQuestion(
  raw: unknown,
  path: string,
  validModuleCodes: ReadonlySet<string> | null,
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
  if (moduleCode !== null && validModuleCodes !== null && !validModuleCodes.has(moduleCode)) {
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

/** Validate a single seed MockExam entry against an optional map of known blueprint module codes. */
export function collectSeedMockExam(
  examRaw: unknown,
  examPath: string,
  blueprintModuleMap: ReadonlyMap<string, ReadonlySet<string>> | null,
  issues: ContentValidationIssue[],
): ValidatedSeedMockExam | null {
  if (!isPlainRecord(examRaw)) {
    issues.push({
      path: examPath,
      code: 'INVALID_TYPE',
      message: `${examPath} must be an object`,
    });
    return null;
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
  const rawExamYear = examRaw['examYear'];
  const examYear =
    rawExamYear === undefined || rawExamYear === null
      ? title !== null
        ? extractExamYearFromTitle(title)
        : null
      : readIntRange(rawExamYear, `${examPath}.examYear`, issues, MIN_EXAM_YEAR, MAX_EXAM_YEAR);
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

  let validModules: ReadonlySet<string> | null = null;
  if (blueprintModuleMap !== null && disciplineCode !== null && blueprintVersion !== null) {
    const key = `${disciplineCode}@${blueprintVersion}`;
    const foundModules = blueprintModuleMap.get(key);
    if (foundModules === undefined) {
      issues.push({
        path: examPath,
        code: 'UNKNOWN_REFERENCE',
        message: `Mock exam references unknown blueprint ${key}`,
      });
      validModules = new Set();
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
    disciplineCode === null ||
    blueprintVersion === null ||
    title === null ||
    isFreeEligible === null ||
    durationMinutes === null ||
    reviewStatus === null
  ) {
    return null;
  }

  return {
    disciplineCode,
    blueprintVersion,
    title,
    examYear: examYear ?? null,
    isFreeEligible,
    durationMinutes,
    reviewStatus,
    questions,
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
  if (rawInstitutions !== undefined) {
    if (!Array.isArray(rawInstitutions)) {
      issues.push({
        path: 'institutions',
        code: 'INVALID_TYPE',
        message: 'institutions must be an array',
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
      const parsedExam = collectSeedMockExam(
        examRaw,
        `mockExams[${idx}]`,
        blueprintModuleMap,
        issues,
      );
      if (parsedExam !== null) {
        mockExams.push(parsedExam);
      }
    });
  }

  const products: ValidatedSeedProduct[] = [];
  const productCodes = new Set<string>();
  const rawProducts = raw['products'] ?? [];
  if (!Array.isArray(rawProducts)) {
    issues.push({
      path: 'products',
      code: 'INVALID_TYPE',
      message: 'products must be an array',
    });
  } else {
    rawProducts.forEach((prodRaw, idx) => {
      const prodPath = `products[${idx}]`;
      if (!isPlainRecord(prodRaw)) {
        issues.push({
          path: prodPath,
          code: 'INVALID_TYPE',
          message: `${prodPath} must be an object`,
        });
        return;
      }

      const code = readTrimmedString(prodRaw['code'], `${prodPath}.code`, issues, {
        max: 64,
        pattern: SLUG_CODE_PATTERN,
      });
      if (code !== null && productCodes.has(code)) {
        issues.push({
          path: `${prodPath}.code`,
          code: 'DUPLICATE_VALUE',
          message: `Duplicate product code "${code}"`,
        });
      }
      const name = readTrimmedString(prodRaw['name'], `${prodPath}.name`, issues, { max: 160 });
      const rawType = prodRaw['type'] ?? 'SEASON_PASS';
      if (rawType !== 'SEASON_PASS') {
        issues.push({
          path: `${prodPath}.type`,
          code: 'INVALID_FORMAT',
          message: `${prodPath}.type must be "SEASON_PASS"`,
        });
      }
      const disciplineCode = readNullableTrimmedString(
        prodRaw['disciplineCode'],
        `${prodPath}.disciplineCode`,
        issues,
        { max: 40, pattern: DISCIPLINE_CODE_PATTERN },
      );
      if (disciplineCode !== null && !disciplineCodes.has(disciplineCode)) {
        issues.push({
          path: `${prodPath}.disciplineCode`,
          code: 'UNKNOWN_REFERENCE',
          message: `Product references unknown discipline "${disciplineCode}"`,
        });
      }
      const sittingCode = readTrimmedString(
        prodRaw['sittingCode'],
        `${prodPath}.sittingCode`,
        issues,
        { max: 64, pattern: SLUG_CODE_PATTERN },
      );
      if (sittingCode !== null && !sittingCodes.has(sittingCode)) {
        issues.push({
          path: `${prodPath}.sittingCode`,
          code: 'UNKNOWN_REFERENCE',
          message: `Product references unknown sitting "${sittingCode}"`,
        });
      }
      const isActive = readBoolean(prodRaw['isActive'], `${prodPath}.isActive`, issues, true);
      const amountMinor = readIntRange(
        prodRaw['amountMinor'],
        `${prodPath}.amountMinor`,
        issues,
        100,
        100_000_000,
      );
      const taxMinor = readIntRange(
        prodRaw['taxMinor'] ?? 0,
        `${prodPath}.taxMinor`,
        issues,
        0,
        100_000_000,
      );
      const isTaxInclusive = readBoolean(
        prodRaw['isTaxInclusive'],
        `${prodPath}.isTaxInclusive`,
        issues,
        true,
      );
      const effectiveFrom = readUtcDate(
        prodRaw['effectiveFrom'],
        `${prodPath}.effectiveFrom`,
        issues,
      );

      if (
        code !== null &&
        !productCodes.has(code) &&
        name !== null &&
        rawType === 'SEASON_PASS' &&
        sittingCode !== null &&
        isActive !== null &&
        amountMinor !== null &&
        taxMinor !== null &&
        isTaxInclusive !== null &&
        effectiveFrom !== null
      ) {
        productCodes.add(code);
        products.push({
          code,
          name,
          type: 'SEASON_PASS',
          disciplineCode,
          sittingCode,
          isActive,
          amountMinor,
          taxMinor,
          isTaxInclusive,
          effectiveFrom,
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
    products,
  };
}
