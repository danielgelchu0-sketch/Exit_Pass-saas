import type { UserRole } from '@prisma/client';
import type { Logger } from 'pino';
import {
  ContentSchemaValidationError,
  UUID_PATTERN,
  validateCreateMockExamInput,
  validateUpdateMockExamInput,
} from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';
import { assertSingleOperatorAdmin } from '../auth/auth-guard.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { AdminContentRepository, AdminMockExamRecord } from './admin-content-repository.ts';

export const DEFAULT_ADMIN_CONTENT_READ_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_ADMIN_CONTENT_WRITE_RATE_LIMIT_PER_MIN = 30;

export interface AdminContentContext {
  readonly actorUserId: string;
  readonly actorRole: UserRole;
}

export interface AdminContentService {
  listMocks(
    ctx: AdminContentContext,
    disciplineId?: string,
  ): Promise<readonly AdminMockExamRecord[]>;
  createMock(ctx: AdminContentContext, payload: unknown): Promise<AdminMockExamRecord>;
  updateMock(
    ctx: AdminContentContext,
    mockId: string,
    payload: unknown,
  ): Promise<AdminMockExamRecord>;
  publishMock(ctx: AdminContentContext, mockId: string): Promise<AdminMockExamRecord>;
}

export interface AdminContentServiceDeps {
  readonly repository: AdminContentRepository;
  readonly readRateLimiter?: VerifyRateLimiter | undefined;
  readonly writeRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function assertUuid(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function mapSchemaError(err: unknown): never {
  if (err instanceof ContentSchemaValidationError) {
    throw new AppError('VALIDATION_ERROR', err.message, { issues: err.issues });
  }
  throw err;
}

/**
 * Single-operator Admin Content service for MockExam CRUD and direct publishing (`DRAFT` -> `PUBLISHED`).
 */
export function createAdminContentService(deps: AdminContentServiceDeps): AdminContentService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const readRateLimiter =
    deps.readRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_CONTENT_READ_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });
  const writeRateLimiter =
    deps.writeRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_CONTENT_WRITE_RATE_LIMIT_PER_MIN,
      windowSec: 60,
    });

  function checkRateLimit(limiter: VerifyRateLimiter, actorUserId: string): void {
    const check = limiter.consume(actorUserId, nowFn());
    if (!check.allowed) {
      throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
        retryAfterSec: check.retryAfterSec,
      });
    }
  }

  return {
    async listMocks(
      ctx: AdminContentContext,
      disciplineId?: string,
    ): Promise<readonly AdminMockExamRecord[]> {
      assertSingleOperatorAdmin(ctx.actorRole);
      checkRateLimit(readRateLimiter, ctx.actorUserId);

      const validatedDisciplineId =
        disciplineId !== undefined && disciplineId.trim().length > 0
          ? assertUuid(disciplineId, 'disciplineId')
          : undefined;
      return deps.repository.listMocks(validatedDisciplineId);
    },

    async createMock(ctx: AdminContentContext, payload: unknown): Promise<AdminMockExamRecord> {
      assertSingleOperatorAdmin(ctx.actorRole);
      checkRateLimit(writeRateLimiter, ctx.actorUserId);

      let validated;
      try {
        validated = validateCreateMockExamInput(payload);
      } catch (err: unknown) {
        mapSchemaError(err);
      }

      const created = await deps.repository.createMock({
        actorUserId: ctx.actorUserId,
        disciplineId: validated.disciplineId,
        blueprintId: validated.blueprintId,
        title: validated.title,
        examYear: validated.examYear,
        isFreeEligible: validated.isFreeEligible,
        durationMinutes: validated.durationMinutes,
        questionIds: validated.questionIds,
        publishNow: validated.publishNow,
      });

      deps.logger?.info(
        {
          event: 'admin_mock_created',
          mockId: created.id,
          disciplineId: created.disciplineId,
          reviewStatus: created.reviewStatus,
          questionCount: created.questionCount,
        },
        'admin_mock_created',
      );

      return created;
    },

    async updateMock(
      ctx: AdminContentContext,
      mockId: string,
      payload: unknown,
    ): Promise<AdminMockExamRecord> {
      assertSingleOperatorAdmin(ctx.actorRole);
      checkRateLimit(writeRateLimiter, ctx.actorUserId);
      const validMockId = assertUuid(mockId, 'mockId');

      let validated;
      try {
        validated = validateUpdateMockExamInput(payload);
      } catch (err: unknown) {
        mapSchemaError(err);
      }

      const updated = await deps.repository.updateMock({
        actorUserId: ctx.actorUserId,
        mockId: validMockId,
        ...(validated.blueprintId !== undefined ? { blueprintId: validated.blueprintId } : {}),
        ...(validated.title !== undefined ? { title: validated.title } : {}),
        ...(validated.examYear !== undefined ? { examYear: validated.examYear } : {}),
        ...(validated.isFreeEligible !== undefined
          ? { isFreeEligible: validated.isFreeEligible }
          : {}),
        ...(validated.durationMinutes !== undefined
          ? { durationMinutes: validated.durationMinutes }
          : {}),
        ...(validated.questionIds !== undefined ? { questionIds: validated.questionIds } : {}),
      });

      deps.logger?.info(
        {
          event: 'admin_mock_updated',
          mockId: updated.id,
          reviewStatus: updated.reviewStatus,
          questionCount: updated.questionCount,
        },
        'admin_mock_updated',
      );

      return updated;
    },

    async publishMock(ctx: AdminContentContext, mockId: string): Promise<AdminMockExamRecord> {
      assertSingleOperatorAdmin(ctx.actorRole);
      checkRateLimit(writeRateLimiter, ctx.actorUserId);
      const validMockId = assertUuid(mockId, 'mockId');

      const published = await deps.repository.publishMock({
        actorUserId: ctx.actorUserId,
        mockId: validMockId,
      });

      deps.logger?.info(
        {
          event: 'admin_mock_published',
          mockId: published.id,
          questionCount: published.questionCount,
        },
        'admin_mock_published',
      );

      return published;
    },
  };
}
