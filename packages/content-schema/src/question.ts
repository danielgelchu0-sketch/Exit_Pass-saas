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
