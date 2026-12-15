import { SLUG_CODE_PATTERN } from './catalog.ts';
import {
  ContentSchemaValidationError,
  isPlainRecord,
  readBoolean,
  readIntRange,
  readNullableTrimmedString,
  readTrimmedString,
  type ContentValidationIssue,
} from './errors.ts';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const LICENCE_STATUSES = [
  'UNVERIFIED',
  'ORIGINAL_OWNED',
  'LICENSED_PARTNER',
  'REJECTED',
] as const;

export type QuestionLicenceStatus = (typeof LICENCE_STATUSES)[number];

export interface ValidatedQuestionOptionInput {
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly isCorrect: boolean;
}

export interface ValidatedQuestionExplanationInput {
  readonly rationaleMarkdown: string;
  readonly amharicConceptNotes: string | null;
}

export interface ValidatedCreateQuestionInput {
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly stemMarkdown: string;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly provenanceNote: string;
  readonly licenceStatus: QuestionLicenceStatus;
  readonly options: readonly ValidatedQuestionOptionInput[];
  readonly explanation: ValidatedQuestionExplanationInput;
  readonly publishNow: boolean;
}

export interface ValidatedUpdateQuestionInput {
  readonly blueprintModuleId?: string | undefined;
  readonly stemMarkdown?: string | undefined;
  readonly mediaObjectKey?: string | null | undefined;
  readonly mediaAltText?: string | null | undefined;
  readonly provenanceNote?: string | undefined;
  readonly licenceStatus?: QuestionLicenceStatus | undefined;
  readonly options?: readonly ValidatedQuestionOptionInput[] | undefined;
  readonly explanation?: ValidatedQuestionExplanationInput | undefined;
}

/** Return true only when licenceStatus allows publishing to learners (`FR-024`). */
export function isVerifiedLicenceStatus(status: QuestionLicenceStatus): boolean {
  return status === 'ORIGINAL_OWNED' || status === 'LICENSED_PARTNER';
}

export function collectQuestionOptions(
  rawOptions: unknown,
  path: string,
  issues: ContentValidationIssue[],
): readonly ValidatedQuestionOptionInput[] | null {
  if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 10) {
    issues.push({
      path,
      code: 'INVALID_OPTION_SET',
      message: `${path} must contain between 2 and 10 options`,
    });
    return null;
  }

  const options: ValidatedQuestionOptionInput[] = [];
  const seenIndexes = new Set<number>();
  let correctCount = 0;

  rawOptions.forEach((optRaw, optIdx) => {
    const optPath = `${path}[${optIdx}]`;
    if (!isPlainRecord(optRaw)) {
      issues.push({
        path: optPath,
        code: 'INVALID_TYPE',
        message: `${optPath} must be an object`,
      });
      return;
    }

    const optionIndex = readIntRange(
      optRaw['optionIndex'],
      `${optPath}.optionIndex`,
      issues,
      0,
      10,
    );
    const label = readTrimmedString(optRaw['label'], `${optPath}.label`, issues, { max: 8 });
    const bodyMarkdown = readTrimmedString(
      optRaw['bodyMarkdown'],
      `${optPath}.bodyMarkdown`,
      issues,
      { max: 2000 },
    );
    const isCorrect = readBoolean(optRaw['isCorrect'], `${optPath}.isCorrect`, issues);

    if (optionIndex !== null) {
      if (seenIndexes.has(optionIndex)) {
        issues.push({
          path: `${optPath}.optionIndex`,
          code: 'DUPLICATE_VALUE',
          message: `Duplicate optionIndex ${optionIndex}`,
        });
      } else {
        seenIndexes.add(optionIndex);
      }
    }

    if (isCorrect === true) {
      correctCount += 1;
    }

    if (optionIndex !== null && label !== null && bodyMarkdown !== null && isCorrect !== null) {
      options.push({ optionIndex, label, bodyMarkdown, isCorrect });
    }
  });

  if (correctCount !== 1) {
    issues.push({
      path,
      code: 'INVALID_OPTION_SET',
      message: `${path} must have exactly 1 correct option (found ${correctCount})`,
    });
  }

  return options.length === rawOptions.length && correctCount === 1 ? options : null;
}

export function collectQuestionExplanation(
  rawExplanation: unknown,
  path: string,
  issues: ContentValidationIssue[],
): ValidatedQuestionExplanationInput | null {
  if (!isPlainRecord(rawExplanation)) {
    issues.push({
      path,
      code: 'REQUIRED',
      message: `${path} must be an object`,
    });
    return null;
  }

  const rationaleMarkdown = readTrimmedString(
    rawExplanation['rationaleMarkdown'],
    `${path}.rationaleMarkdown`,
    issues,
    { max: 5000 },
  );
  const amharicConceptNotes = readNullableTrimmedString(
    rawExplanation['amharicConceptNotes'],
    `${path}.amharicConceptNotes`,
    issues,
    { max: 5000 },
  );

  if (rationaleMarkdown === null) {
    return null;
  }

  return {
    rationaleMarkdown,
    amharicConceptNotes,
  };
}

function readLicenceStatus(
  raw: unknown,
  path: string,
  issues: ContentValidationIssue[],
): QuestionLicenceStatus | null {
  if (typeof raw === 'string' && (LICENCE_STATUSES as readonly string[]).includes(raw)) {
    return raw as QuestionLicenceStatus;
  }
  issues.push({
    path,
    code: 'INVALID_FORMAT',
    message: `${path} must be one of ${LICENCE_STATUSES.join(', ')}`,
  });
  return null;
}

export function validateCreateQuestionInput(
  raw: unknown,
  basePath = 'question',
): ValidatedCreateQuestionInput {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Invalid question payload', [
      { path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` },
    ]);
  }

  const disciplineId = readTrimmedString(raw['disciplineId'], `${basePath}.disciplineId`, issues, {
    max: 64,
    pattern: UUID_PATTERN,
  });
  const blueprintModuleId = readTrimmedString(
    raw['blueprintModuleId'],
    `${basePath}.blueprintModuleId`,
    issues,
    { max: 64, pattern: UUID_PATTERN },
  );
  const stemMarkdown = readTrimmedString(raw['stemMarkdown'], `${basePath}.stemMarkdown`, issues, {
    max: 5000,
  });
  const mediaObjectKey = readNullableTrimmedString(
    raw['mediaObjectKey'],
    `${basePath}.mediaObjectKey`,
    issues,
    { max: 255 },
  );
  const mediaAltText = readNullableTrimmedString(
    raw['mediaAltText'],
    `${basePath}.mediaAltText`,
    issues,
    { max: 255 },
  );
  if (mediaObjectKey !== null && mediaAltText === null) {
    issues.push({
      path: `${basePath}.mediaAltText`,
      code: 'REQUIRED',
      message: `${basePath}.mediaAltText is required when mediaObjectKey is provided`,
    });
  }

  const provenanceNote = readTrimmedString(
    raw['provenanceNote'],
    `${basePath}.provenanceNote`,
    issues,
    { max: 2000 },
  );
  const licenceStatus = readLicenceStatus(
    raw['licenceStatus'],
    `${basePath}.licenceStatus`,
    issues,
  );
  const options = collectQuestionOptions(raw['options'], `${basePath}.options`, issues);
  const explanation = collectQuestionExplanation(
    raw['explanation'],
    `${basePath}.explanation`,
    issues,
  );
  const publishNow = readBoolean(raw['publishNow'], `${basePath}.publishNow`, issues, false);

  if (publishNow === true && licenceStatus !== null && !isVerifiedLicenceStatus(licenceStatus)) {
    issues.push({
      path: `${basePath}.licenceStatus`,
      code: 'INVALID_FORMAT',
      message: 'Cannot publish question without verified ORIGINAL_OWNED or LICENSED_PARTNER status',
    });
  }

  if (
    issues.length > 0 ||
    disciplineId === null ||
    blueprintModuleId === null ||
    stemMarkdown === null ||
    provenanceNote === null ||
    licenceStatus === null ||
    options === null ||
    explanation === null ||
    publishNow === null
  ) {
    throw new ContentSchemaValidationError('Invalid question payload', issues);
  }

  return {
    disciplineId,
    blueprintModuleId,
    stemMarkdown,
    mediaObjectKey,
    mediaAltText,
    provenanceNote,
    licenceStatus,
    options,
    explanation,
    publishNow,
  };
}

export function validateUpdateQuestionInput(
  raw: unknown,
  basePath = 'question',
): ValidatedUpdateQuestionInput {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Invalid question update payload', [
      { path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` },
    ]);
  }

  const result: {
    blueprintModuleId?: string;
    stemMarkdown?: string;
    mediaObjectKey?: string | null;
    mediaAltText?: string | null;
    provenanceNote?: string;
    licenceStatus?: QuestionLicenceStatus;
    options?: readonly ValidatedQuestionOptionInput[];
    explanation?: ValidatedQuestionExplanationInput;
  } = {};

  if (raw['blueprintModuleId'] !== undefined) {
    const val = readTrimmedString(
      raw['blueprintModuleId'],
      `${basePath}.blueprintModuleId`,
      issues,
      { max: 64, pattern: UUID_PATTERN },
    );
    if (val !== null) result.blueprintModuleId = val;
  }

  if (raw['stemMarkdown'] !== undefined) {
    const val = readTrimmedString(raw['stemMarkdown'], `${basePath}.stemMarkdown`, issues, {
      max: 5000,
    });
    if (val !== null) result.stemMarkdown = val;
  }

  if (raw['mediaObjectKey'] !== undefined) {
    result.mediaObjectKey = readNullableTrimmedString(
      raw['mediaObjectKey'],
      `${basePath}.mediaObjectKey`,
      issues,
      { max: 255 },
    );
  }

  if (raw['mediaAltText'] !== undefined) {
    result.mediaAltText = readNullableTrimmedString(
      raw['mediaAltText'],
      `${basePath}.mediaAltText`,
      issues,
      { max: 255 },
    );
  }

  if (raw['provenanceNote'] !== undefined) {
    const val = readTrimmedString(raw['provenanceNote'], `${basePath}.provenanceNote`, issues, {
      max: 2000,
    });
    if (val !== null) result.provenanceNote = val;
  }

  if (raw['licenceStatus'] !== undefined) {
    const val = readLicenceStatus(raw['licenceStatus'], `${basePath}.licenceStatus`, issues);
    if (val !== null) result.licenceStatus = val;
  }

  if (raw['options'] !== undefined) {
    const val = collectQuestionOptions(raw['options'], `${basePath}.options`, issues);
    if (val !== null) result.options = val;
  }

  if (raw['explanation'] !== undefined) {
    const val = collectQuestionExplanation(raw['explanation'], `${basePath}.explanation`, issues);
    if (val !== null) result.explanation = val;
  }

  if (Object.keys(raw).length === 0 || Object.keys(result).length === 0) {
    if (issues.length === 0) {
      issues.push({
        path: basePath,
        code: 'REQUIRED',
        message: 'At least one updatable field must be provided',
      });
    }
  }

  if (issues.length > 0) {
    throw new ContentSchemaValidationError('Invalid question update payload', issues);
  }

  return result;
}

export const MAX_BULK_IMPORT_QUESTIONS = 200;
export const MAX_MOCK_EXAM_QUESTIONS = 300;

export interface ValidatedBulkQuestionItem {
  readonly blueprintModuleId: string | null;
  readonly moduleCode: string | null;
  readonly stemMarkdown: string;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly provenanceNote: string;
  readonly licenceStatus: QuestionLicenceStatus;
  readonly options: readonly ValidatedQuestionOptionInput[];
  readonly explanation: ValidatedQuestionExplanationInput;
  readonly publishNow: boolean;
}

export interface ValidatedBulkQuestionImportInput {
  readonly disciplineId: string;
  readonly blueprintId: string | null;
  readonly questions: readonly ValidatedBulkQuestionItem[];
}

export interface ValidatedCreateMockExamInput {
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly examYear: number | null;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionIds: readonly string[];
  readonly publishNow: boolean;
}

export interface ValidatedUpdateMockExamInput {
  readonly blueprintId?: string | undefined;
  readonly title?: string | undefined;
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible?: boolean | undefined;
  readonly durationMinutes?: number | undefined;
  readonly questionIds?: readonly string[] | undefined;
}

export const MIN_EXAM_YEAR = 2020;
export const MAX_EXAM_YEAR = 2035;

/** Extract a 4-digit exam year (2020..2035) from a mock exam title when present. */
export function extractExamYearFromTitle(title: string): number | null {
  const match = /\b(20[23]\d)\b/.exec(title);
  if (match?.[1] === undefined) {
    return null;
  }
  const year = Number.parseInt(match[1], 10);
  return year >= MIN_EXAM_YEAR && year <= MAX_EXAM_YEAR ? year : null;
}

function readOptionalExamYear(
  rawValue: unknown,
  path: string,
  issues: ContentValidationIssue[],
): number | null | undefined {
  if (rawValue === undefined) {
    return undefined;
  }
  if (rawValue === null) {
    return null;
  }
  return readIntRange(rawValue, path, issues, MIN_EXAM_YEAR, MAX_EXAM_YEAR);
}

function readUuidArray(
  raw: unknown,
  path: string,
  issues: ContentValidationIssue[],
  minItems: number,
  maxItems: number,
): readonly string[] | null {
  if (!Array.isArray(raw)) {
    issues.push({ path, code: 'INVALID_TYPE', message: `${path} must be an array` });
    return null;
  }
  if (raw.length < minItems || raw.length > maxItems) {
    issues.push({
      path,
      code: 'OUT_OF_RANGE',
      message: `${path} must contain between ${minItems} and ${maxItems} items`,
    });
    return null;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  raw.forEach((item, idx) => {
    const itemPath = `${path}[${idx}]`;
    const id = readTrimmedString(item, itemPath, issues, { max: 64, pattern: UUID_PATTERN });
    if (id !== null) {
      if (seen.has(id)) {
        issues.push({
          path: itemPath,
          code: 'DUPLICATE_VALUE',
          message: `Duplicate questionId "${id}"`,
        });
      } else {
        seen.add(id);
        out.push(id);
      }
    }
  });
  return out.length === raw.length ? out : null;
}

/**
 * Validate a bulk JSON question import payload (`POST /v1/admin/questions/import`).
 * Each question may reference `blueprintModuleId` (UUID) or `moduleCode` (slug).
 */
export function validateBulkQuestionImportInput(
  raw: unknown,
  basePath = 'import',
): ValidatedBulkQuestionImportInput {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Invalid bulk question import payload', [
      { path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` },
    ]);
  }

  const disciplineId = readTrimmedString(raw['disciplineId'], `${basePath}.disciplineId`, issues, {
    max: 64,
    pattern: UUID_PATTERN,
  });
  const blueprintId = readNullableTrimmedString(
    raw['blueprintId'],
    `${basePath}.blueprintId`,
    issues,
    { max: 64, pattern: UUID_PATTERN },
  );
  const defaultPublishNow = readBoolean(raw['publishNow'], `${basePath}.publishNow`, issues, false);

  const rawQuestions = raw['questions'];
  const questions: ValidatedBulkQuestionItem[] = [];
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    issues.push({
      path: `${basePath}.questions`,
      code: 'REQUIRED',
      message: `${basePath}.questions must be a non-empty array`,
    });
  } else if (rawQuestions.length > MAX_BULK_IMPORT_QUESTIONS) {
    issues.push({
      path: `${basePath}.questions`,
      code: 'OUT_OF_RANGE',
      message: `${basePath}.questions cannot exceed ${MAX_BULK_IMPORT_QUESTIONS} items per request`,
    });
  } else {
    rawQuestions.forEach((itemRaw, idx) => {
      const itemPath = `${basePath}.questions[${idx}]`;
      if (!isPlainRecord(itemRaw)) {
        issues.push({
          path: itemPath,
          code: 'INVALID_TYPE',
          message: `${itemPath} must be an object`,
        });
        return;
      }

      const blueprintModuleId = readNullableTrimmedString(
        itemRaw['blueprintModuleId'],
        `${itemPath}.blueprintModuleId`,
        issues,
        { max: 64, pattern: UUID_PATTERN },
      );
      const rawModuleCode = itemRaw['moduleCode'];
      const moduleCode =
        rawModuleCode === undefined || rawModuleCode === null
          ? null
          : readTrimmedString(
              typeof rawModuleCode === 'string'
                ? rawModuleCode.trim().toUpperCase()
                : rawModuleCode,
              `${itemPath}.moduleCode`,
              issues,
              { max: 40, pattern: SLUG_CODE_PATTERN },
            );

      if (blueprintModuleId === null && moduleCode === null) {
        issues.push({
          path: itemPath,
          code: 'REQUIRED',
          message: `${itemPath} must provide blueprintModuleId or moduleCode`,
        });
      }

      const stemMarkdown = readTrimmedString(
        itemRaw['stemMarkdown'],
        `${itemPath}.stemMarkdown`,
        issues,
        { max: 5000 },
      );
      const mediaObjectKey = readNullableTrimmedString(
        itemRaw['mediaObjectKey'],
        `${itemPath}.mediaObjectKey`,
        issues,
        { max: 255 },
      );
      const mediaAltText = readNullableTrimmedString(
        itemRaw['mediaAltText'],
        `${itemPath}.mediaAltText`,
        issues,
        { max: 255 },
      );
      if (mediaObjectKey !== null && mediaAltText === null) {
        issues.push({
          path: `${itemPath}.mediaAltText`,
          code: 'REQUIRED',
          message: `${itemPath}.mediaAltText is required when mediaObjectKey is provided`,
        });
      }

      const provenanceNote = readTrimmedString(
        itemRaw['provenanceNote'],
        `${itemPath}.provenanceNote`,
        issues,
        { max: 2000 },
      );
      const licenceStatus = readLicenceStatus(
        itemRaw['licenceStatus'],
        `${itemPath}.licenceStatus`,
        issues,
      );
      const options = collectQuestionOptions(itemRaw['options'], `${itemPath}.options`, issues);
      const explanation = collectQuestionExplanation(
        itemRaw['explanation'],
        `${itemPath}.explanation`,
        issues,
      );
      const publishNow = readBoolean(
        itemRaw['publishNow'],
        `${itemPath}.publishNow`,
        issues,
        defaultPublishNow ?? false,
      );

      if (
        publishNow === true &&
        licenceStatus !== null &&
        !isVerifiedLicenceStatus(licenceStatus)
      ) {
        issues.push({
          path: `${itemPath}.licenceStatus`,
          code: 'INVALID_FORMAT',
          message:
            'Cannot publish question without verified ORIGINAL_OWNED or LICENSED_PARTNER status',
        });
      }

      if (
        (blueprintModuleId !== null || moduleCode !== null) &&
        stemMarkdown !== null &&
        provenanceNote !== null &&
        licenceStatus !== null &&
        options !== null &&
        explanation !== null &&
        publishNow !== null
      ) {
        questions.push({
          blueprintModuleId,
          moduleCode,
          stemMarkdown,
          mediaObjectKey,
          mediaAltText,
          provenanceNote,
          licenceStatus,
          options,
          explanation,
          publishNow,
        });
      }
    });
  }

  if (issues.length > 0 || disciplineId === null) {
    throw new ContentSchemaValidationError('Invalid bulk question import payload', issues);
  }

  return {
    disciplineId,
    blueprintId: blueprintId ?? null,
    questions,
  };
}

/** Validate Mock Exam creation payload (`POST /v1/admin/mocks`). */
export function validateCreateMockExamInput(
  raw: unknown,
  basePath = 'mock',
): ValidatedCreateMockExamInput {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Invalid mock exam payload', [
      { path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` },
    ]);
  }

  const disciplineId = readTrimmedString(raw['disciplineId'], `${basePath}.disciplineId`, issues, {
    max: 64,
    pattern: UUID_PATTERN,
  });
  const blueprintId = readTrimmedString(raw['blueprintId'], `${basePath}.blueprintId`, issues, {
    max: 64,
    pattern: UUID_PATTERN,
  });
  const title = readTrimmedString(raw['title'], `${basePath}.title`, issues, { max: 160 });
  const parsedExamYear = readOptionalExamYear(raw['examYear'], `${basePath}.examYear`, issues);
  const isFreeEligible = readBoolean(
    raw['isFreeEligible'],
    `${basePath}.isFreeEligible`,
    issues,
    false,
  );
  const durationMinutes = readIntRange(
    raw['durationMinutes'],
    `${basePath}.durationMinutes`,
    issues,
    5,
    480,
  );
  const questionIds = readUuidArray(
    raw['questionIds'],
    `${basePath}.questionIds`,
    issues,
    1,
    MAX_MOCK_EXAM_QUESTIONS,
  );
  const publishNow = readBoolean(raw['publishNow'], `${basePath}.publishNow`, issues, false);

  if (
    issues.length > 0 ||
    disciplineId === null ||
    blueprintId === null ||
    title === null ||
    isFreeEligible === null ||
    durationMinutes === null ||
    questionIds === null ||
    publishNow === null
  ) {
    throw new ContentSchemaValidationError('Invalid mock exam payload', issues);
  }

  const resolvedExamYear =
    parsedExamYear !== undefined
      ? parsedExamYear
      : title !== null
        ? extractExamYearFromTitle(title)
        : null;

  return {
    disciplineId,
    blueprintId,
    title,
    examYear: resolvedExamYear,
    isFreeEligible,
    durationMinutes,
    questionIds,
    publishNow,
  };
}

/** Validate partial Mock Exam update payload (`PATCH /v1/admin/mocks/:mockId`). */
export function validateUpdateMockExamInput(
  raw: unknown,
  basePath = 'mock',
): ValidatedUpdateMockExamInput {
  const issues: ContentValidationIssue[] = [];
  if (!isPlainRecord(raw)) {
    throw new ContentSchemaValidationError('Invalid mock exam update payload', [
      { path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` },
    ]);
  }

  const result: {
    blueprintId?: string;
    title?: string;
    examYear?: number | null;
    isFreeEligible?: boolean;
    durationMinutes?: number;
    questionIds?: readonly string[];
  } = {};

  if (raw['blueprintId'] !== undefined) {
    const val = readTrimmedString(raw['blueprintId'], `${basePath}.blueprintId`, issues, {
      max: 64,
      pattern: UUID_PATTERN,
    });
    if (val !== null) result.blueprintId = val;
  }

  if (raw['title'] !== undefined) {
    const val = readTrimmedString(raw['title'], `${basePath}.title`, issues, { max: 160 });
    if (val !== null) result.title = val;
  }

  if (raw['examYear'] !== undefined) {
    const val = readOptionalExamYear(raw['examYear'], `${basePath}.examYear`, issues);
    if (val !== undefined) result.examYear = val;
  }

  if (raw['isFreeEligible'] !== undefined) {
    const val = readBoolean(raw['isFreeEligible'], `${basePath}.isFreeEligible`, issues);
    if (val !== null) result.isFreeEligible = val;
  }

  if (raw['durationMinutes'] !== undefined) {
    const val = readIntRange(raw['durationMinutes'], `${basePath}.durationMinutes`, issues, 5, 480);
    if (val !== null) result.durationMinutes = val;
  }

  if (raw['questionIds'] !== undefined) {
    const val = readUuidArray(
      raw['questionIds'],
      `${basePath}.questionIds`,
      issues,
      1,
      MAX_MOCK_EXAM_QUESTIONS,
    );
    if (val !== null) result.questionIds = val;
  }

  if (Object.keys(raw).length === 0 || Object.keys(result).length === 0) {
    if (issues.length === 0) {
      issues.push({
        path: basePath,
        code: 'REQUIRED',
        message: 'At least one updatable field must be provided',
      });
    }
  }

  if (issues.length > 0) {
    throw new ContentSchemaValidationError('Invalid mock exam update payload', issues);
  }

  return result;
}
