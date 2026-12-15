import type { LicenceStatus, Prisma, PrismaClient, ReviewStatus } from '@prisma/client';
import { isVerifiedLicenceStatus } from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';

export interface AdminMockExamItemRecord {
  readonly id: string;
  readonly questionId: string;
  readonly sortOrder: number;
  readonly stemMarkdown: string;
  readonly blueprintModuleId: string;
  readonly licenceStatus: LicenceStatus;
  readonly reviewStatus: ReviewStatus;
  readonly versionNumber: number;
}

export interface AdminMockExamRecord {
  readonly id: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly blueprintId: string;
  readonly blueprintVersion: number;
  readonly title: string;
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionCount: number;
  readonly reviewStatus: ReviewStatus;
  readonly createdAt: string;
  readonly items: readonly AdminMockExamItemRecord[];
}

export interface CreateMockExamRepoInput {
  readonly actorUserId: string;
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly examYear: number | null;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionIds: readonly string[];
  readonly publishNow: boolean;
}

export interface UpdateMockExamRepoInput {
  readonly actorUserId: string;
  readonly mockId: string;
  readonly blueprintId?: string | undefined;
  readonly title?: string | undefined;
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible?: boolean | undefined;
  readonly durationMinutes?: number | undefined;
  readonly questionIds?: readonly string[] | undefined;
}

export interface PublishMockExamRepoInput {
  readonly actorUserId: string;
  readonly mockId: string;
}

export interface AdminContentRepository {
  listMocks(disciplineId?: string): Promise<readonly AdminMockExamRecord[]>;
  createMock(input: CreateMockExamRepoInput): Promise<AdminMockExamRecord>;
  updateMock(input: UpdateMockExamRepoInput): Promise<AdminMockExamRecord>;
  publishMock(input: PublishMockExamRepoInput): Promise<AdminMockExamRecord>;
}

const MOCK_FULL_INCLUDE = {
  discipline: {
    select: { code: true, name: true },
  },
  blueprint: {
    select: { versionNumber: true },
  },
  items: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      question: {
        select: {
          stemMarkdown: true,
          blueprintModuleId: true,
          licenceStatus: true,
          reviewStatus: true,
          versionNumber: true,
        },
      },
    },
  },
} as const;

type PrismaMockWithRelations = Prisma.MockExamGetPayload<{
  include: typeof MOCK_FULL_INCLUDE;
}>;

function toAdminMockExamRecord(row: PrismaMockWithRelations): AdminMockExamRecord {
  return {
    id: row.id,
    disciplineId: row.disciplineId,
    disciplineCode: row.discipline.code,
    disciplineName: row.discipline.name,
    blueprintId: row.blueprintId,
    blueprintVersion: row.blueprint.versionNumber,
    title: row.title,
    examYear: row.examYear,
    isFreeEligible: row.isFreeEligible,
    durationMinutes: row.durationMinutes,
    questionCount: row.questionCount,
    reviewStatus: row.reviewStatus,
    createdAt: row.createdAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      questionId: item.questionId,
      sortOrder: item.sortOrder,
      stemMarkdown: item.question.stemMarkdown,
      blueprintModuleId: item.question.blueprintModuleId,
      licenceStatus: item.question.licenceStatus,
      reviewStatus: item.question.reviewStatus,
      versionNumber: item.question.versionNumber,
    })),
  };
}

function toMockAuditSnapshot(mock: AdminMockExamRecord): Prisma.InputJsonObject {
  return {
    id: mock.id,
    disciplineId: mock.disciplineId,
    blueprintId: mock.blueprintId,
    title: mock.title,
    examYear: mock.examYear ?? null,
    isFreeEligible: mock.isFreeEligible,
    durationMinutes: mock.durationMinutes,
    questionCount: mock.questionCount,
    reviewStatus: mock.reviewStatus,
    questionIds: mock.items.map((item) => item.questionId),
  };
}

async function validateMockQuestionsForDiscipline(
  tx: Prisma.TransactionClient,
  disciplineId: string,
  questionIds: readonly string[],
  requirePublishedVerified: boolean,
): Promise<void> {
  const foundQuestions = await tx.question.findMany({
    where: { id: { in: [...questionIds] } },
    select: {
      id: true,
      disciplineId: true,
      reviewStatus: true,
      licenceStatus: true,
    },
  });

  const byId = new Map(foundQuestions.map((q) => [q.id, q]));
  for (let i = 0; i < questionIds.length; i += 1) {
    const qId = questionIds[i];
    if (qId === undefined) continue;
    const q = byId.get(qId);
    if (q === undefined) {
      throw new AppError('NOT_FOUND', `Question ${qId} not found`);
    }
    if (q.disciplineId !== disciplineId) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Question ${qId} does not belong to the mock exam discipline`,
      );
    }
    if (requirePublishedVerified) {
      if (q.reviewStatus !== 'PUBLISHED' || !isVerifiedLicenceStatus(q.licenceStatus)) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Question ${qId} must be PUBLISHED with verified licenceStatus before publishing mock exam`,
        );
      }
    }
  }
}

/**
 * Prisma-backed single-operator repository for MockExam authoring, question composition,
 * direct publishing (`DRAFT` -> `PUBLISHED`), and immutable audit logging.
 */
export function createPrismaAdminContentRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'mockExam'>,
): AdminContentRepository {
  return {
    async listMocks(disciplineId?: string): Promise<readonly AdminMockExamRecord[]> {
      const rows = await prisma.mockExam.findMany({
        ...(disciplineId !== undefined ? { where: { disciplineId } } : {}),
        orderBy: [{ examYear: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        include: MOCK_FULL_INCLUDE,
      });
      return rows.map(toAdminMockExamRecord);
    },

    async createMock(input: CreateMockExamRepoInput): Promise<AdminMockExamRecord> {
      return prisma.$transaction(async (tx) => {
        const discipline = await tx.discipline.findUnique({
          where: { id: input.disciplineId },
          select: { id: true },
        });
        if (discipline === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }

        const blueprint = await tx.blueprint.findUnique({
          where: { id: input.blueprintId },
          select: { id: true, disciplineId: true },
        });
        if (blueprint === null) {
          throw new AppError('NOT_FOUND', 'Blueprint not found');
        }
        if (blueprint.disciplineId !== input.disciplineId) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Blueprint does not belong to the specified discipline',
          );
        }

        await validateMockQuestionsForDiscipline(
          tx,
          input.disciplineId,
          input.questionIds,
          input.publishNow,
        );

        const reviewStatus: ReviewStatus = input.publishNow ? 'PUBLISHED' : 'DRAFT';
        const created = await tx.mockExam.create({
          data: {
            disciplineId: input.disciplineId,
            blueprintId: input.blueprintId,
            title: input.title,
            examYear: input.examYear,
            isFreeEligible: input.isFreeEligible,
            durationMinutes: input.durationMinutes,
            questionCount: input.questionIds.length,
            reviewStatus,
            items: {
              create: input.questionIds.map((questionId, idx) => ({
                questionId,
                sortOrder: idx + 1,
              })),
            },
          },
          include: MOCK_FULL_INCLUDE,
        });

        const record = toAdminMockExamRecord(created);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: input.publishNow ? 'MOCK_EXAM_CREATED_PUBLISHED' : 'MOCK_EXAM_CREATED',
            targetType: 'MOCK_EXAM',
            targetId: record.id,
            afterJson: toMockAuditSnapshot(record),
          },
        });

        return record;
      });
    },

    async updateMock(input: UpdateMockExamRepoInput): Promise<AdminMockExamRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.mockExam.findUnique({
          where: { id: input.mockId },
          include: MOCK_FULL_INCLUDE,
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Mock exam not found');
        }

        const beforeRecord = toAdminMockExamRecord(existing);

        if (input.blueprintId !== undefined) {
          const blueprint = await tx.blueprint.findUnique({
            where: { id: input.blueprintId },
            select: { id: true, disciplineId: true },
          });
          if (blueprint === null) {
            throw new AppError('NOT_FOUND', 'Blueprint not found');
          }
          if (blueprint.disciplineId !== existing.disciplineId) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Blueprint does not belong to the mock exam discipline',
            );
          }
        }

        if (input.questionIds !== undefined) {
          await validateMockQuestionsForDiscipline(
            tx,
            existing.disciplineId,
            input.questionIds,
            existing.reviewStatus === 'PUBLISHED',
          );

          await tx.mockExamItem.deleteMany({
            where: { mockExamId: existing.id },
          });
          await tx.mockExamItem.createMany({
            data: input.questionIds.map((questionId, idx) => ({
              mockExamId: existing.id,
              questionId,
              sortOrder: idx + 1,
            })),
          });
        }

        const updated = await tx.mockExam.update({
          where: { id: existing.id },
          data: {
            ...(input.blueprintId !== undefined ? { blueprintId: input.blueprintId } : {}),
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.examYear !== undefined ? { examYear: input.examYear } : {}),
            ...(input.isFreeEligible !== undefined ? { isFreeEligible: input.isFreeEligible } : {}),
            ...(input.durationMinutes !== undefined
              ? { durationMinutes: input.durationMinutes }
              : {}),
            ...(input.questionIds !== undefined ? { questionCount: input.questionIds.length } : {}),
          },
          include: MOCK_FULL_INCLUDE,
        });

        const afterRecord = toAdminMockExamRecord(updated);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'MOCK_EXAM_UPDATED',
            targetType: 'MOCK_EXAM',
            targetId: afterRecord.id,
            beforeJson: toMockAuditSnapshot(beforeRecord),
            afterJson: toMockAuditSnapshot(afterRecord),
          },
        });

        return afterRecord;
      });
    },

    async publishMock(input: PublishMockExamRepoInput): Promise<AdminMockExamRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.mockExam.findUnique({
          where: { id: input.mockId },
          include: MOCK_FULL_INCLUDE,
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Mock exam not found');
        }

        if (existing.items.length === 0) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Mock exam must contain at least 1 question before publishing',
          );
        }

        for (const item of existing.items) {
          if (
            item.question.reviewStatus !== 'PUBLISHED' ||
            !isVerifiedLicenceStatus(item.question.licenceStatus)
          ) {
            throw new AppError(
              'VALIDATION_ERROR',
              `Question ${item.questionId} must be PUBLISHED with verified licenceStatus before publishing mock exam`,
            );
          }
        }

        if (existing.reviewStatus === 'PUBLISHED') {
          return toAdminMockExamRecord(existing);
        }

        const beforeRecord = toAdminMockExamRecord(existing);
        const published = await tx.mockExam.update({
          where: { id: existing.id },
          data: {
            reviewStatus: 'PUBLISHED',
            questionCount: existing.items.length,
          },
          include: MOCK_FULL_INCLUDE,
        });

        const afterRecord = toAdminMockExamRecord(published);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'MOCK_EXAM_PUBLISHED',
            targetType: 'MOCK_EXAM',
            targetId: afterRecord.id,
            beforeJson: toMockAuditSnapshot(beforeRecord),
            afterJson: toMockAuditSnapshot(afterRecord),
          },
        });

        return afterRecord;
      });
    },
  };
}
