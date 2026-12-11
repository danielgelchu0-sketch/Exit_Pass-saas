export type ContentValidationIssueCode =
  | 'INVALID_TYPE'
  | 'REQUIRED'
  | 'INVALID_FORMAT'
  | 'OUT_OF_RANGE'
  | 'DUPLICATE_VALUE'
  | 'BLUEPRINT_WEIGHT_SUM'
  | 'INVALID_DATE_RANGE'
  | 'UNKNOWN_REFERENCE'
  | 'INVALID_OPTION_SET';

export interface ContentValidationIssue {
  readonly path: string;
  readonly code: ContentValidationIssueCode;
  readonly message: string;
}

/** Structured validation error thrown when catalog, blueprint, or sitting inputs fail schema checks. */
export class ContentSchemaValidationError extends Error {
  public readonly issues: readonly ContentValidationIssue[];

  public constructor(message: string, issues: readonly ContentValidationIssue[]) {
    super(message);
    this.name = 'ContentSchemaValidationError';
    this.issues = issues;
  }
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readTrimmedString(
  value: unknown,
  path: string,
  issues: ContentValidationIssue[],
  options: { readonly min?: number; readonly max: number; readonly pattern?: RegExp },
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'INVALID_TYPE', message: `${path} must be a string` });
    return null;
  }
  const trimmed = value.trim();
  const min = options.min ?? 1;
  if (trimmed.length < min) {
    issues.push({
      path,
      code: 'REQUIRED',
      message: `${path} must be at least ${min} character(s)`,
    });
    return null;
  }
  if (trimmed.length > options.max) {
    issues.push({
      path,
      code: 'OUT_OF_RANGE',
      message: `${path} must be at most ${options.max} characters`,
    });
    return null;
  }
  if (options.pattern !== undefined && !options.pattern.test(trimmed)) {
    issues.push({
      path,
      code: 'INVALID_FORMAT',
      message: `${path} does not match expected format`,
    });
    return null;
  }
  return trimmed;
}

export function readNullableTrimmedString(
  value: unknown,
  path: string,
  issues: ContentValidationIssue[],
  options: { readonly max: number; readonly pattern?: RegExp },
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return readTrimmedString(value, path, issues, {
    min: 1,
    max: options.max,
    ...(options.pattern !== undefined ? { pattern: options.pattern } : {}),
  });
}

export function readIntRange(
  value: unknown,
  path: string,
  issues: ContentValidationIssue[],
  min: number,
  max: number,
): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push({ path, code: 'INVALID_TYPE', message: `${path} must be an integer` });
    return null;
  }
  if (value < min || value > max) {
    issues.push({
      path,
      code: 'OUT_OF_RANGE',
      message: `${path} must be between ${min} and ${max}`,
    });
    return null;
  }
  return value;
}

export function readBoolean(
  value: unknown,
  path: string,
  issues: ContentValidationIssue[],
  defaultValue?: boolean,
): boolean | null {
  if (value === undefined && defaultValue !== undefined) {
    return defaultValue;
  }
  if (typeof value !== 'boolean') {
    issues.push({ path, code: 'INVALID_TYPE', message: `${path} must be a boolean` });
    return null;
  }
  return value;
}

const ISO_DATE_TIME_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function readUtcDate(
  value: unknown,
  path: string,
  issues: ContentValidationIssue[],
): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      issues.push({ path, code: 'INVALID_FORMAT', message: `${path} must be a valid Date` });
      return null;
    }
    return new Date(value.getTime());
  }

  if (typeof value !== 'string') {
    issues.push({
      path,
      code: 'INVALID_TYPE',
      message: `${path} must be an ISO-8601 UTC timestamp string or Date`,
    });
    return null;
  }

  const trimmed = value.trim();
  if (!ISO_DATE_TIME_WITH_OFFSET.test(trimmed)) {
    issues.push({
      path,
      code: 'INVALID_FORMAT',
      message: `${path} must include explicit UTC offset (e.g. Z or +03:00)`,
    });
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    issues.push({ path, code: 'INVALID_FORMAT', message: `${path} is not a valid timestamp` });
    return null;
  }
  return parsed;
}
