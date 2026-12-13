import type { Prisma, ReviewStatus, UserRole } from '@prisma/client';
import type { Logger } from 'pino';
import {
  ContentSchemaValidationError,
  REVIEW_STATUSES,
  SLUG_CODE_PATTERN,
  UUID_PATTERN,
  validateDisciplineInput,
  validateExamSittingInput,
  type PermittedAidsMap,
} from '@exit-pass/content-schema';
import { AppError, assertMinorUnits } from '@exit-pass/shared';
import { assertSingleOperatorAdmin } from '../auth/auth-guard.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type {
  AdminBlueprintRecord,
  AdminCatalogRepository,
  AdminDisciplineRecord,
  AdminExamSittingRecord,
  AdminPriceVersionRecord,
  AdminProductWithPricesRecord,
  BlueprintModuleWriteInput,
} from './admin-catalog-repository.ts';

export const DEFAULT_ADMIN_READ_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_ADMIN_WRITE_RATE_LIMIT_PER_MIN = 20;
const PRODUCT_CODE_PATTERN = /^[A-Z0-9_-]{2,64}$/;
const ISO_DATE_TIME_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export interface AdminContext {
  readonly actorUserId: string;
  readonly actorRole: UserRole;
}

export interface AdminCatalogService {
  listDisciplines(ctx: AdminContext): Promise<readonly AdminDisciplineRecord[]>;
  createDiscipline(ctx: AdminContext, payload: unknown): Promise<AdminDisciplineRecord>;
  updateDiscipline(
    ctx: AdminContext,
    disciplineId: string,
    payload: unknown,
  ): Promise<AdminDisciplineRecord>;

  listBlueprints(
    ctx: AdminContext,
    disciplineId?: string,
  ): Promise<readonly AdminBlueprintRecord[]>;
  createBlueprint(ctx: AdminContext, payload: unknown): Promise<AdminBlueprintRecord>;
  updateBlueprint(
    ctx: AdminContext,
    blueprintId: string,
    payload: unknown,
  ): Promise<AdminBlueprintRecord>;

  listExamSittings(ctx: AdminContext): Promise<readonly AdminExamSittingRecord[]>;
  createExamSitting(ctx: AdminContext, payload: unknown): Promise<AdminExamSittingRecord>;
  updateExamSitting(
    ctx: AdminContext,
    sittingId: string,
    payload: unknown,
  ): Promise<AdminExamSittingRecord>;

  listProductsWithPrices(ctx: AdminContext): Promise<readonly AdminProductWithPricesRecord[]>;
  createProduct(ctx: AdminContext, payload: unknown): Promise<AdminProductWithPricesRecord>;
  updateProduct(
    ctx: AdminContext,
    productId: string,
    payload: unknown,
  ): Promise<AdminProductWithPricesRecord>;
  createPriceVersion(ctx: AdminContext, payload: unknown): Promise<AdminPriceVersionRecord>;
}

export interface AdminCatalogServiceDeps {
  readonly repository: AdminCatalogRepository;
  readonly readRateLimiter?: VerifyRateLimiter | undefined;
  readonly writeRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertUuid(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a UUID string`);
  }
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function parseIsoUtcDate(value: unknown, fieldName: string): Date {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be an ISO-8601 timestamp string`);
  }
  const trimmed = value.trim();
  if (!ISO_DATE_TIME_WITH_OFFSET.test(trimmed)) {
    throw new AppError(
      'VALIDATION_ERROR',
      `${fieldName} must include an explicit UTC offset (e.g. Z or +03:00)`,
    );
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} is not a valid timestamp`);
  }
  return parsed;
}

function parseOptionalNullableTrimmedString(
  value: unknown,
  fieldName: string,
  maxLength: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a string or null`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

function parsePermittedAidsPatch(value: unknown): PermittedAidsMap | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isPlainRecord(value)) {
    throw new AppError('VALIDATION_ERROR', 'permittedAidsJson must be an object or null');
  }
  const out: Record<string, boolean | string | number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== 'boolean' && typeof v !== 'string' && typeof v !== 'number') {
      throw new AppError(
        'VALIDATION_ERROR',
        `permittedAidsJson.${k} must be a boolean, string, or number`,
      );
    }
    out[k] = v;
  }
  return out;
}

function parseReviewStatus(value: unknown, fallback?: ReviewStatus): ReviewStatus {
  const target = value ?? fallback;
  if (typeof target !== 'string' || !(REVIEW_STATUSES as readonly string[]).includes(target)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid reviewStatus');
  }
  return target as ReviewStatus;
}

function parseBlueprintModules(rawModules: unknown): readonly BlueprintModuleWriteInput[] {
  if (!Array.isArray(rawModules) || rawModules.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'modules must be a non-empty array');
  }

  const seenCodes = new Set<string>();
  const modules: BlueprintModuleWriteInput[] = [];
  let weightSum = 0;

  rawModules.forEach((rawMod, idx) => {
    if (!isPlainRecord(rawMod)) {
      throw new AppError('VALIDATION_ERROR', `modules[${idx}] must be an object`);
    }

    const rawCode = rawMod['code'];
    if (typeof rawCode !== 'string') {
      throw new AppError('VALIDATION_ERROR', `modules[${idx}].code must be a string`);
    }
    const code = rawCode.trim();
    if (!SLUG_CODE_PATTERN.test(code)) {
      throw new AppError(
        'VALIDATION_ERROR',
        `modules[${idx}].code must match ${SLUG_CODE_PATTERN.source}`,
      );
    }
    if (seenCodes.has(code)) {
      throw new AppError('VALIDATION_ERROR', `Duplicate blueprint module code "${code}"`);
    }
    seenCodes.add(code);

    const rawTitle = rawMod['title'];
    if (
      typeof rawTitle !== 'string' ||
      rawTitle.trim().length === 0 ||
      rawTitle.trim().length > 160
    ) {
      throw new AppError('VALIDATION_ERROR', `modules[${idx}].title must be 1..160 characters`);
    }
    const title = rawTitle.trim();

    const amharicTitle =
      parseOptionalNullableTrimmedString(
        rawMod['amharicTitle'],
        `modules[${idx}].amharicTitle`,
        160,
      ) ?? null;

    const weightPercent = rawMod['weightPercent'];
    if (
      typeof weightPercent !== 'number' ||
      !Number.isInteger(weightPercent) ||
      weightPercent < 1 ||
      weightPercent > 100
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        `modules[${idx}].weightPercent must be an integer between 1 and 100`,
      );
    }

    const sortOrder = rawMod['sortOrder'] ?? idx;
    if (
      typeof sortOrder !== 'number' ||
      !Number.isInteger(sortOrder) ||
      sortOrder < 0 ||
      sortOrder > 1000
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        `modules[${idx}].sortOrder must be an integer between 0 and 1000`,
      );
    }

    weightSum += weightPercent;
    modules.push({
      code,
      title,
      amharicTitle,
      weightPercent,
      sortOrder,
    });
  });

  if (weightSum !== 100) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Blueprint module weights must sum strictly to 100% (got ${weightSum}%)`,
    );
  }

  return modules;
}

function mapSchemaValidationError(err: unknown): never {
  if (err instanceof ContentSchemaValidationError) {
    throw new AppError('VALIDATION_ERROR', err.message, { issues: err.issues });
  }
  throw err;
}

function normalizeJsonToRecord(
  value: Prisma.JsonValue | null,
): Record<string, boolean | string | number> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const result: Record<string, boolean | string | number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'boolean' || typeof v === 'string' || typeof v === 'number') {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Single-operator admin service for managing Disciplines, Blueprints (100% weight rule),
 * ExamSittings (`Africa/Addis_Ababa`), Products, and immutable ETB PriceVersions (`BR-007`).
 */
export function createAdminCatalogService(deps: AdminCatalogServiceDeps): AdminCatalogService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const readRateLimiter =
    deps.readRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_READ_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const writeRateLimiter =
    deps.writeRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_WRITE_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  function guardAdmin(ctx: AdminContext, mode: 'read' | 'write'): void {
    assertSingleOperatorAdmin(ctx.actorRole);
    const limiter = mode === 'read' ? readRateLimiter : writeRateLimiter;
    const check = limiter.consume(ctx.actorUserId, nowFn());
    if (!check.allowed) {
      throw new AppError('RATE_LIMITED', 'Too many admin requests; please wait and try again', {
        retryAfterSec: check.retryAfterSec,
      });
    }
  }

  return {
    async listDisciplines(ctx): Promise<readonly AdminDisciplineRecord[]> {
      guardAdmin(ctx, 'read');
      return deps.repository.listDisciplines();
    },

    async createDiscipline(ctx, payload): Promise<AdminDisciplineRecord> {
      guardAdmin(ctx, 'write');
      let validated;
      try {
        validated = validateDisciplineInput(payload);
      } catch (err: unknown) {
        mapSchemaValidationError(err);
      }

      const created = await deps.repository.createDiscipline({
        actorUserId: ctx.actorUserId,
        code: validated.code,
        name: validated.name,
        amharicName: validated.amharicName,
        isLaunched: validated.isLaunched,
        examQuestionCount: validated.examQuestionCount,
        examDurationMinutes: validated.examDurationMinutes,
        permittedAidsJson:
          validated.permittedAidsJson === null ? null : { ...validated.permittedAidsJson },
      });
      deps.logger?.info(
        { event: 'admin_discipline_created', disciplineId: created.id, code: created.code },
        'admin_discipline_created',
      );
      return created;
    },

    async updateDiscipline(ctx, disciplineId, payload): Promise<AdminDisciplineRecord> {
      guardAdmin(ctx, 'write');
      const id = assertUuid(disciplineId, 'disciplineId');
      if (!isPlainRecord(payload) || Object.keys(payload).length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Update payload must be a non-empty object');
      }

      let name: string | undefined;
      if (payload['name'] !== undefined) {
        if (
          typeof payload['name'] !== 'string' ||
          payload['name'].trim().length === 0 ||
          payload['name'].trim().length > 160
        ) {
          throw new AppError('VALIDATION_ERROR', 'name must be 1..160 characters');
        }
        name = payload['name'].trim();
      }

      const amharicName = parseOptionalNullableTrimmedString(
        payload['amharicName'],
        'amharicName',
        160,
      );

      let isLaunched: boolean | undefined;
      if (payload['isLaunched'] !== undefined) {
        if (typeof payload['isLaunched'] !== 'boolean') {
          throw new AppError('VALIDATION_ERROR', 'isLaunched must be a boolean');
        }
        isLaunched = payload['isLaunched'];
      }

      let examQuestionCount: number | null | undefined;
      if (payload['examQuestionCount'] !== undefined) {
        if (payload['examQuestionCount'] === null) {
          examQuestionCount = null;
        } else if (
          typeof payload['examQuestionCount'] !== 'number' ||
          !Number.isInteger(payload['examQuestionCount']) ||
          payload['examQuestionCount'] < 1 ||
          payload['examQuestionCount'] > 300
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            'examQuestionCount must be an integer between 1 and 300',
          );
        } else {
          examQuestionCount = payload['examQuestionCount'];
        }
      }

      let examDurationMinutes: number | null | undefined;
      if (payload['examDurationMinutes'] !== undefined) {
        if (payload['examDurationMinutes'] === null) {
          examDurationMinutes = null;
        } else if (
          typeof payload['examDurationMinutes'] !== 'number' ||
          !Number.isInteger(payload['examDurationMinutes']) ||
          payload['examDurationMinutes'] < 10 ||
          payload['examDurationMinutes'] > 480
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            'examDurationMinutes must be an integer between 10 and 480',
          );
        } else {
          examDurationMinutes = payload['examDurationMinutes'];
        }
      }

      const permittedAidsJson = parsePermittedAidsPatch(payload['permittedAidsJson']);

      const updated = await deps.repository.updateDiscipline({
        actorUserId: ctx.actorUserId,
        disciplineId: id,
        ...(name !== undefined ? { name } : {}),
        ...(amharicName !== undefined ? { amharicName } : {}),
        ...(isLaunched !== undefined ? { isLaunched } : {}),
        ...(examQuestionCount !== undefined ? { examQuestionCount } : {}),
        ...(examDurationMinutes !== undefined ? { examDurationMinutes } : {}),
        ...(permittedAidsJson !== undefined
          ? {
              permittedAidsJson: permittedAidsJson === null ? null : { ...permittedAidsJson },
            }
          : {}),
      });
      deps.logger?.info(
        { event: 'admin_discipline_updated', disciplineId: updated.id },
        'admin_discipline_updated',
      );
      return updated;
    },

    async listBlueprints(ctx, disciplineId): Promise<readonly AdminBlueprintRecord[]> {
      guardAdmin(ctx, 'read');
      const normalizedDisciplineId =
        disciplineId !== undefined && disciplineId.trim().length > 0
          ? assertUuid(disciplineId, 'disciplineId')
          : undefined;
      return deps.repository.listBlueprints(normalizedDisciplineId);
    },

    async createBlueprint(ctx, payload): Promise<AdminBlueprintRecord> {
      guardAdmin(ctx, 'write');
      if (!isPlainRecord(payload)) {
        throw new AppError('VALIDATION_ERROR', 'Blueprint payload must be an object');
      }

      const disciplineId = assertUuid(payload['disciplineId'], 'disciplineId');

      let versionNumber: number | undefined;
      if (payload['versionNumber'] !== undefined) {
        if (
          typeof payload['versionNumber'] !== 'number' ||
          !Number.isInteger(payload['versionNumber']) ||
          payload['versionNumber'] < 1 ||
          payload['versionNumber'] > 1000
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            'versionNumber must be an integer between 1 and 1000',
          );
        }
        versionNumber = payload['versionNumber'];
      }

      const rawSourceRef = payload['sourceRef'];
      if (
        typeof rawSourceRef !== 'string' ||
        rawSourceRef.trim().length === 0 ||
        rawSourceRef.trim().length > 255
      ) {
        throw new AppError('VALIDATION_ERROR', 'sourceRef must be 1..255 characters');
      }
      const sourceRef = rawSourceRef.trim();

      const reviewStatus = parseReviewStatus(payload['reviewStatus'], 'PUBLISHED');
      const effectiveFrom =
        payload['effectiveFrom'] === undefined || payload['effectiveFrom'] === null
          ? null
          : parseIsoUtcDate(payload['effectiveFrom'], 'effectiveFrom');

      const modules = parseBlueprintModules(payload['modules']);

      const created = await deps.repository.createBlueprint({
        actorUserId: ctx.actorUserId,
        disciplineId,
        ...(versionNumber !== undefined ? { versionNumber } : {}),
        sourceRef,
        reviewStatus,
        effectiveFrom,
        modules,
      });
      deps.logger?.info(
        {
          event: 'admin_blueprint_created',
          blueprintId: created.id,
          disciplineId: created.disciplineId,
          versionNumber: created.versionNumber,
        },
        'admin_blueprint_created',
      );
      return created;
    },

    async updateBlueprint(ctx, blueprintId, payload): Promise<AdminBlueprintRecord> {
      guardAdmin(ctx, 'write');
      const id = assertUuid(blueprintId, 'blueprintId');
      if (!isPlainRecord(payload) || Object.keys(payload).length === 0) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Blueprint update payload must be a non-empty object',
        );
      }

      let sourceRef: string | undefined;
      if (payload['sourceRef'] !== undefined) {
        if (
          typeof payload['sourceRef'] !== 'string' ||
          payload['sourceRef'].trim().length === 0 ||
          payload['sourceRef'].trim().length > 255
        ) {
          throw new AppError('VALIDATION_ERROR', 'sourceRef must be 1..255 characters');
        }
        sourceRef = payload['sourceRef'].trim();
      }

      const reviewStatus =
        payload['reviewStatus'] !== undefined
          ? parseReviewStatus(payload['reviewStatus'])
          : undefined;

      let effectiveFrom: Date | null | undefined;
      if (payload['effectiveFrom'] !== undefined) {
        effectiveFrom =
          payload['effectiveFrom'] === null
            ? null
            : parseIsoUtcDate(payload['effectiveFrom'], 'effectiveFrom');
      }

      const modules =
        payload['modules'] !== undefined ? parseBlueprintModules(payload['modules']) : undefined;

      const updated = await deps.repository.updateBlueprint({
        actorUserId: ctx.actorUserId,
        blueprintId: id,
        ...(sourceRef !== undefined ? { sourceRef } : {}),
        ...(reviewStatus !== undefined ? { reviewStatus } : {}),
        ...(effectiveFrom !== undefined ? { effectiveFrom } : {}),
        ...(modules !== undefined ? { modules } : {}),
      });
      deps.logger?.info(
        { event: 'admin_blueprint_updated', blueprintId: updated.id },
        'admin_blueprint_updated',
      );
      return updated;
    },

    async listExamSittings(ctx): Promise<readonly AdminExamSittingRecord[]> {
      guardAdmin(ctx, 'read');
      return deps.repository.listExamSittings();
    },

    async createExamSitting(ctx, payload): Promise<AdminExamSittingRecord> {
      guardAdmin(ctx, 'write');
      let validated;
      try {
        validated = validateExamSittingInput(payload);
      } catch (err: unknown) {
        mapSchemaValidationError(err);
      }

      const created = await deps.repository.createExamSitting({
        actorUserId: ctx.actorUserId,
        code: validated.code,
        label: validated.label,
        examWindowStart: validated.examWindowStart,
        examWindowEnd: validated.examWindowEnd,
        passValidFrom: validated.passValidFrom,
        passValidUntil: validated.passValidUntil,
        passMarkPercent: validated.passMarkPercent,
        isActive: validated.isActive,
      });
      deps.logger?.info(
        { event: 'admin_sitting_created', sittingId: created.id, code: created.code },
        'admin_sitting_created',
      );
      return created;
    },

    async updateExamSitting(ctx, sittingId, payload): Promise<AdminExamSittingRecord> {
      guardAdmin(ctx, 'write');
      const id = assertUuid(sittingId, 'sittingId');
      if (!isPlainRecord(payload) || Object.keys(payload).length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Sitting update payload must be a non-empty object');
      }

      const existing = await deps.repository.getExamSittingById(id);
      if (existing === null) {
        throw new AppError('NOT_FOUND', 'Exam sitting not found');
      }

      const mergedRaw = {
        code: existing.code,
        label: payload['label'] ?? existing.label,
        examWindowStart: payload['examWindowStart'] ?? existing.examWindowStart,
        examWindowEnd: payload['examWindowEnd'] ?? existing.examWindowEnd,
        passValidFrom: payload['passValidFrom'] ?? existing.passValidFrom,
        passValidUntil: payload['passValidUntil'] ?? existing.passValidUntil,
        passMarkPercent: payload['passMarkPercent'] ?? existing.passMarkPercent,
        isActive: payload['isActive'] ?? existing.isActive,
      };

      let validated;
      try {
        validated = validateExamSittingInput(mergedRaw);
      } catch (err: unknown) {
        mapSchemaValidationError(err);
      }

      const updated = await deps.repository.updateExamSitting({
        actorUserId: ctx.actorUserId,
        sittingId: id,
        label: validated.label,
        examWindowStart: validated.examWindowStart,
        examWindowEnd: validated.examWindowEnd,
        passValidFrom: validated.passValidFrom,
        passValidUntil: validated.passValidUntil,
        passMarkPercent: validated.passMarkPercent,
        isActive: validated.isActive,
      });
      deps.logger?.info(
        { event: 'admin_sitting_updated', sittingId: updated.id },
        'admin_sitting_updated',
      );
      return updated;
    },

    async listProductsWithPrices(ctx): Promise<readonly AdminProductWithPricesRecord[]> {
      guardAdmin(ctx, 'read');
      return deps.repository.listProductsWithPrices();
    },

    async createProduct(ctx, payload): Promise<AdminProductWithPricesRecord> {
      guardAdmin(ctx, 'write');
      if (!isPlainRecord(payload)) {
        throw new AppError('VALIDATION_ERROR', 'Product payload must be an object');
      }

      const rawCode = payload['code'];
      if (typeof rawCode !== 'string' || !PRODUCT_CODE_PATTERN.test(rawCode.trim())) {
        throw new AppError('VALIDATION_ERROR', `code must match ${PRODUCT_CODE_PATTERN.source}`);
      }
      const code = rawCode.trim();

      const rawName = payload['name'];
      if (
        typeof rawName !== 'string' ||
        rawName.trim().length === 0 ||
        rawName.trim().length > 160
      ) {
        throw new AppError('VALIDATION_ERROR', 'name must be 1..160 characters');
      }
      const name = rawName.trim();

      const disciplineId =
        payload['disciplineId'] === undefined || payload['disciplineId'] === null
          ? null
          : assertUuid(payload['disciplineId'], 'disciplineId');
      const examSittingId = assertUuid(payload['examSittingId'], 'examSittingId');

      let isActive = true;
      if (payload['isActive'] !== undefined) {
        if (typeof payload['isActive'] !== 'boolean') {
          throw new AppError('VALIDATION_ERROR', 'isActive must be a boolean');
        }
        isActive = payload['isActive'];
      }

      const created = await deps.repository.createProduct({
        actorUserId: ctx.actorUserId,
        code,
        name,
        disciplineId,
        examSittingId,
        isActive,
      });
      deps.logger?.info(
        { event: 'admin_product_created', productId: created.id, code: created.code },
        'admin_product_created',
      );
      return created;
    },

    async updateProduct(ctx, productId, payload): Promise<AdminProductWithPricesRecord> {
      guardAdmin(ctx, 'write');
      const id = assertUuid(productId, 'productId');
      if (!isPlainRecord(payload) || Object.keys(payload).length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Product update payload must be a non-empty object');
      }

      let name: string | undefined;
      if (payload['name'] !== undefined) {
        if (
          typeof payload['name'] !== 'string' ||
          payload['name'].trim().length === 0 ||
          payload['name'].trim().length > 160
        ) {
          throw new AppError('VALIDATION_ERROR', 'name must be 1..160 characters');
        }
        name = payload['name'].trim();
      }

      let isActive: boolean | undefined;
      if (payload['isActive'] !== undefined) {
        if (typeof payload['isActive'] !== 'boolean') {
          throw new AppError('VALIDATION_ERROR', 'isActive must be a boolean');
        }
        isActive = payload['isActive'];
      }

      const updated = await deps.repository.updateProduct({
        actorUserId: ctx.actorUserId,
        productId: id,
        ...(name !== undefined ? { name } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      });
      deps.logger?.info(
        { event: 'admin_product_updated', productId: updated.id },
        'admin_product_updated',
      );
      return updated;
    },

    async createPriceVersion(ctx, payload): Promise<AdminPriceVersionRecord> {
      guardAdmin(ctx, 'write');
      if (!isPlainRecord(payload)) {
        throw new AppError('VALIDATION_ERROR', 'Pricing payload must be an object');
      }

      const productId = assertUuid(payload['productId'], 'productId');

      const rawAmountMinor = payload['amountMinor'];
      if (typeof rawAmountMinor !== 'number') {
        throw new AppError('VALIDATION_ERROR', 'amountMinor must be an integer in ETB santim');
      }
      let amountMinor: number;
      try {
        amountMinor = assertMinorUnits(rawAmountMinor, 'amountMinor');
      } catch {
        throw new AppError(
          'VALIDATION_ERROR',
          'amountMinor must be a non-negative integer in ETB santim',
        );
      }
      if (amountMinor <= 0) {
        throw new AppError('VALIDATION_ERROR', 'amountMinor must be greater than 0 santim');
      }

      const rawTaxMinor = payload['taxMinor'] ?? 0;
      if (typeof rawTaxMinor !== 'number') {
        throw new AppError('VALIDATION_ERROR', 'taxMinor must be an integer in ETB santim');
      }
      let taxMinor: number;
      try {
        taxMinor = assertMinorUnits(rawTaxMinor, 'taxMinor');
      } catch {
        throw new AppError(
          'VALIDATION_ERROR',
          'taxMinor must be a non-negative integer in ETB santim',
        );
      }

      const isTaxInclusive = payload['isTaxInclusive'] ?? true;
      if (typeof isTaxInclusive !== 'boolean') {
        throw new AppError('VALIDATION_ERROR', 'isTaxInclusive must be a boolean');
      }

      if (isTaxInclusive && taxMinor > amountMinor) {
        throw new AppError(
          'VALIDATION_ERROR',
          'taxMinor cannot exceed amountMinor when price is tax-inclusive',
        );
      }

      const effectiveFrom = parseIsoUtcDate(payload['effectiveFrom'], 'effectiveFrom');
      const effectiveUntil =
        payload['effectiveUntil'] === undefined || payload['effectiveUntil'] === null
          ? null
          : parseIsoUtcDate(payload['effectiveUntil'], 'effectiveUntil');

      if (effectiveUntil !== null && effectiveUntil.getTime() <= effectiveFrom.getTime()) {
        throw new AppError('VALIDATION_ERROR', 'effectiveUntil must be after effectiveFrom');
      }

      const created = await deps.repository.createPriceVersion({
        actorUserId: ctx.actorUserId,
        productId,
        amountMinor,
        taxMinor,
        isTaxInclusive,
        effectiveFrom,
        effectiveUntil,
      });
      deps.logger?.info(
        {
          event: 'admin_price_version_created',
          priceVersionId: created.id,
          productId: created.productId,
          amountMinor: created.amountMinor,
        },
        'admin_price_version_created',
      );
      return created;
    },
  };
}

export { normalizeJsonToRecord };
