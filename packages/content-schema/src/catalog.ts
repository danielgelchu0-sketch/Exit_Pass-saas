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

export const DISCIPLINE_CODE_PATTERN = /^[A-Z0-9_]{2,40}$/;
export const SLUG_CODE_PATTERN = /^[A-Z0-9_-]{2,40}$/;
export const SHORT_CODE_PATTERN = /^[A-Z0-9_-]{2,24}$/;

export const REVIEW_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'ARCHIVED',
] as const;

export type ContentReviewStatus = (typeof REVIEW_STATUSES)[number];
export type InstitutionCategory = 'PUBLIC' | 'PRIVATE';
export type PermittedAidValue = boolean | string | number;
export type PermittedAidsMap = Readonly<Record<string, PermittedAidValue>>;

export interface ValidatedDiscipline {
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: PermittedAidsMap | null;
}

export interface ValidatedInstitution {
  readonly name: string;
  readonly shortCode: string | null;
  readonly type: InstitutionCategory;
  readonly region: string | null;
  readonly isActive: boolean;
}

export interface ValidatedBlueprintModule {
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface ValidatedBlueprint {
  readonly disciplineCode: string;
  readonly versionNumber: number;
  readonly sourceRef: string;
  readonly reviewStatus: ContentReviewStatus;
  readonly effectiveFrom: Date | null;
  readonly modules: readonly ValidatedBlueprintModule[];
}

export interface ValidatedExamSitting {
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: Date;
  readonly examWindowEnd: Date;
  readonly passValidFrom: Date;
  readonly passValidUntil: Date;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
}

function validatePermittedAids(
  raw: unknown,
  path: string,
  issues: ContentValidationIssue[],
): PermittedAidsMap | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (!isPlainRecord(raw)) {
    issues.push({
      path,
      code: 'INVALID_TYPE',
      message: `${path} must be a plain object`,
    });
    return null;
  }
  const result: Record<string, PermittedAidValue> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val !== 'boolean' && typeof val !== 'string' && typeof val !== 'number') {
      issues.push({
        path: `${path}.${key}`,
        code: 'INVALID_TYPE',
        message: `${path}.${key} must be a boolean, string, or number`,
      });
      continue;
    }
    result[key] = val;
  }
  return result;
}

export function validateDisciplineInput(
  raw: unknown,
  basePath = 'discipline',
): ValidatedDiscipline {
  const issues: ContentValidationIssue[] = [];
  const parsed = collectDiscipline(raw, basePath, issues);
  if (issues.length > 0 || parsed === null) {
    throw new ContentSchemaValidationError('Invalid discipline payload', issues);
  }
  return parsed;
}

export function collectDiscipline(
  raw: unknown,
  basePath: string,
  issues: ContentValidationIssue[],
): ValidatedDiscipline | null {
  if (!isPlainRecord(raw)) {
    issues.push({ path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` });
    return null;
  }

  const code = readTrimmedString(raw['code'], `${basePath}.code`, issues, {
    max: 40,
    pattern: DISCIPLINE_CODE_PATTERN,
  });
  const name = readTrimmedString(raw['name'], `${basePath}.name`, issues, { max: 160 });
  const amharicName = readNullableTrimmedString(
    raw['amharicName'],
    `${basePath}.amharicName`,
    issues,
    { max: 160 },
  );
  const isLaunched = readBoolean(raw['isLaunched'], `${basePath}.isLaunched`, issues, false);

  const examQuestionCount =
    raw['examQuestionCount'] === undefined || raw['examQuestionCount'] === null
      ? null
      : readIntRange(raw['examQuestionCount'], `${basePath}.examQuestionCount`, issues, 1, 300);

  const examDurationMinutes =
    raw['examDurationMinutes'] === undefined || raw['examDurationMinutes'] === null
      ? null
      : readIntRange(
          raw['examDurationMinutes'],
          `${basePath}.examDurationMinutes`,
          issues,
          10,
          480,
        );

  const permittedAidsJson = validatePermittedAids(
    raw['permittedAidsJson'],
    `${basePath}.permittedAidsJson`,
    issues,
  );

  if (code === null || name === null || isLaunched === null) {
    return null;
  }

  return {
    code,
    name,
    amharicName,
    isLaunched,
    examQuestionCount,
    examDurationMinutes,
    permittedAidsJson,
  };
}

export function validateInstitutionInput(
  raw: unknown,
  basePath = 'institution',
): ValidatedInstitution {
  const issues: ContentValidationIssue[] = [];
  const parsed = collectInstitution(raw, basePath, issues);
  if (issues.length > 0 || parsed === null) {
    throw new ContentSchemaValidationError('Invalid institution payload', issues);
  }
  return parsed;
}

export function collectInstitution(
  raw: unknown,
  basePath: string,
  issues: ContentValidationIssue[],
): ValidatedInstitution | null {
  if (!isPlainRecord(raw)) {
    issues.push({ path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` });
    return null;
  }

  const name = readTrimmedString(raw['name'], `${basePath}.name`, issues, { max: 160 });
  const shortCode = readNullableTrimmedString(raw['shortCode'], `${basePath}.shortCode`, issues, {
    max: 24,
    pattern: SHORT_CODE_PATTERN,
  });

  const rawType = raw['type'];
  let type: InstitutionCategory | null = null;
  if (rawType === 'PUBLIC' || rawType === 'PRIVATE') {
    type = rawType;
  } else {
    issues.push({
      path: `${basePath}.type`,
      code: 'INVALID_FORMAT',
      message: `${basePath}.type must be "PUBLIC" or "PRIVATE"`,
    });
  }

  const region = readNullableTrimmedString(raw['region'], `${basePath}.region`, issues, {
    max: 80,
  });
  const isActive = readBoolean(raw['isActive'], `${basePath}.isActive`, issues, true);

  if (name === null || type === null || isActive === null) {
    return null;
  }

  return {
    name,
    shortCode,
    type,
    region,
    isActive,
  };
}

export function validateBlueprintInput(raw: unknown, basePath = 'blueprint'): ValidatedBlueprint {
  const issues: ContentValidationIssue[] = [];
  const parsed = collectBlueprint(raw, basePath, issues);
  if (issues.length > 0 || parsed === null) {
    throw new ContentSchemaValidationError('Invalid blueprint payload', issues);
  }
  return parsed;
}

export function collectBlueprint(
  raw: unknown,
  basePath: string,
  issues: ContentValidationIssue[],
): ValidatedBlueprint | null {
  if (!isPlainRecord(raw)) {
    issues.push({ path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` });
    return null;
  }

  const disciplineCode = readTrimmedString(
    raw['disciplineCode'],
    `${basePath}.disciplineCode`,
    issues,
    { max: 40, pattern: DISCIPLINE_CODE_PATTERN },
  );
  const versionNumber = readIntRange(
    raw['versionNumber'],
    `${basePath}.versionNumber`,
    issues,
    1,
    1000,
  );
  const sourceRef = readTrimmedString(raw['sourceRef'], `${basePath}.sourceRef`, issues, {
    max: 255,
  });

  const rawStatus = raw['reviewStatus'] ?? 'DRAFT';
  let reviewStatus: ContentReviewStatus | null = null;
  if (typeof rawStatus === 'string' && (REVIEW_STATUSES as readonly string[]).includes(rawStatus)) {
    reviewStatus = rawStatus as ContentReviewStatus;
  } else {
    issues.push({
      path: `${basePath}.reviewStatus`,
      code: 'INVALID_FORMAT',
      message: `${basePath}.reviewStatus must be a valid ReviewStatus`,
    });
  }

  const effectiveFrom =
    raw['effectiveFrom'] === undefined || raw['effectiveFrom'] === null
      ? null
      : readUtcDate(raw['effectiveFrom'], `${basePath}.effectiveFrom`, issues);

  const rawModules = raw['modules'];
  const modules: ValidatedBlueprintModule[] = [];
  if (!Array.isArray(rawModules) || rawModules.length === 0) {
    issues.push({
      path: `${basePath}.modules`,
      code: 'REQUIRED',
      message: `${basePath}.modules must be a non-empty array`,
    });
  } else {
    const seenCodes = new Set<string>();
    let weightSum = 0;

    rawModules.forEach((modRaw, index) => {
      const modPath = `${basePath}.modules[${index}]`;
      if (!isPlainRecord(modRaw)) {
        issues.push({
          path: modPath,
          code: 'INVALID_TYPE',
          message: `${modPath} must be an object`,
        });
        return;
      }

      const code = readTrimmedString(modRaw['code'], `${modPath}.code`, issues, {
        max: 40,
        pattern: SLUG_CODE_PATTERN,
      });
      const title = readTrimmedString(modRaw['title'], `${modPath}.title`, issues, { max: 160 });
      const amharicTitle = readNullableTrimmedString(
        modRaw['amharicTitle'],
        `${modPath}.amharicTitle`,
        issues,
        { max: 160 },
      );
      const weightPercent = readIntRange(
        modRaw['weightPercent'],
        `${modPath}.weightPercent`,
        issues,
        1,
        100,
      );
      const sortOrder =
        modRaw['sortOrder'] === undefined
          ? index
          : readIntRange(modRaw['sortOrder'], `${modPath}.sortOrder`, issues, 0, 1000);

      if (code !== null) {
        if (seenCodes.has(code)) {
          issues.push({
            path: `${modPath}.code`,
            code: 'DUPLICATE_VALUE',
            message: `Duplicate blueprint module code "${code}"`,
          });
        } else {
          seenCodes.add(code);
        }
      }

      if (weightPercent !== null) {
        weightSum += weightPercent;
      }

      if (code !== null && title !== null && weightPercent !== null && sortOrder !== null) {
        modules.push({
          code,
          title,
          amharicTitle,
          weightPercent,
          sortOrder,
        });
      }
    });

    if (weightSum !== 100) {
      issues.push({
        path: `${basePath}.modules`,
        code: 'BLUEPRINT_WEIGHT_SUM',
        message: `Blueprint module weights must sum strictly to 100% (got ${weightSum}%)`,
      });
    }
  }

  if (
    disciplineCode === null ||
    versionNumber === null ||
    sourceRef === null ||
    reviewStatus === null
  ) {
    return null;
  }

  return {
    disciplineCode,
    versionNumber,
    sourceRef,
    reviewStatus,
    effectiveFrom,
    modules,
  };
}

export function validateExamSittingInput(
  raw: unknown,
  basePath = 'examSitting',
): ValidatedExamSitting {
  const issues: ContentValidationIssue[] = [];
  const parsed = collectExamSitting(raw, basePath, issues);
  if (issues.length > 0 || parsed === null) {
    throw new ContentSchemaValidationError('Invalid exam sitting payload', issues);
  }
  return parsed;
}

export function collectExamSitting(
  raw: unknown,
  basePath: string,
  issues: ContentValidationIssue[],
): ValidatedExamSitting | null {
  if (!isPlainRecord(raw)) {
    issues.push({ path: basePath, code: 'INVALID_TYPE', message: `${basePath} must be an object` });
    return null;
  }

  const code = readTrimmedString(raw['code'], `${basePath}.code`, issues, {
    max: 40,
    pattern: SLUG_CODE_PATTERN,
  });
  const label = readTrimmedString(raw['label'], `${basePath}.label`, issues, { max: 120 });
  const examWindowStart = readUtcDate(
    raw['examWindowStart'],
    `${basePath}.examWindowStart`,
    issues,
  );
  const examWindowEnd = readUtcDate(raw['examWindowEnd'], `${basePath}.examWindowEnd`, issues);
  const passValidFrom = readUtcDate(raw['passValidFrom'], `${basePath}.passValidFrom`, issues);
  const passValidUntil = readUtcDate(raw['passValidUntil'], `${basePath}.passValidUntil`, issues);
  const passMarkPercent =
    raw['passMarkPercent'] === undefined
      ? 50
      : readIntRange(raw['passMarkPercent'], `${basePath}.passMarkPercent`, issues, 1, 100);
  const isActive = readBoolean(raw['isActive'], `${basePath}.isActive`, issues, true);

  if (
    examWindowStart !== null &&
    examWindowEnd !== null &&
    examWindowEnd.getTime() <= examWindowStart.getTime()
  ) {
    issues.push({
      path: `${basePath}.examWindowEnd`,
      code: 'INVALID_DATE_RANGE',
      message: `${basePath}.examWindowEnd must be after examWindowStart`,
    });
  }

  if (
    passValidFrom !== null &&
    passValidUntil !== null &&
    passValidUntil.getTime() <= passValidFrom.getTime()
  ) {
    issues.push({
      path: `${basePath}.passValidUntil`,
      code: 'INVALID_DATE_RANGE',
      message: `${basePath}.passValidUntil must be after passValidFrom`,
    });
  }

  if (
    examWindowEnd !== null &&
    passValidUntil !== null &&
    passValidUntil.getTime() < examWindowEnd.getTime()
  ) {
    issues.push({
      path: `${basePath}.passValidUntil`,
      code: 'INVALID_DATE_RANGE',
      message: `${basePath}.passValidUntil must not precede examWindowEnd`,
    });
  }

  if (
    code === null ||
    label === null ||
    examWindowStart === null ||
    examWindowEnd === null ||
    passValidFrom === null ||
    passValidUntil === null ||
    passMarkPercent === null ||
    isActive === null
  ) {
    return null;
  }

  return {
    code,
    label,
    examWindowStart,
    examWindowEnd,
    passValidFrom,
    passValidUntil,
    passMarkPercent,
    isActive,
  };
}
