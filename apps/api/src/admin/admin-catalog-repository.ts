import { Prisma, type PrismaClient, type ProductType, type ReviewStatus } from '@prisma/client';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';

export interface AdminDisciplineRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: Prisma.JsonValue | null;
  readonly createdAt: string;
}

export interface AdminBlueprintModuleRecord {
  readonly id: string;
  readonly blueprintId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface AdminBlueprintRecord {
  readonly id: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly versionNumber: number;
  readonly sourceRef: string;
  readonly reviewStatus: ReviewStatus;
  readonly effectiveFrom: string | null;
  readonly createdAt: string;
  readonly modules: readonly AdminBlueprintModuleRecord[];
}

export interface AdminExamSittingRecord {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: string;
  readonly examWindowEnd: string;
  readonly passValidFrom: string;
  readonly passValidUntil: string;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export interface AdminPriceVersionRecord {
  readonly id: string;
  readonly productId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
  readonly createdAt: string;
}

export interface AdminProductWithPricesRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: ProductType;
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly priceVersions: readonly AdminPriceVersionRecord[];
}

export interface CreateDisciplineRepoInput {
  readonly actorUserId: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: Record<string, boolean | string | number> | null;
}

export interface UpdateDisciplineRepoInput {
  readonly actorUserId: string;
  readonly disciplineId: string;
  readonly name?: string | undefined;
  readonly amharicName?: string | null | undefined;
  readonly isLaunched?: boolean | undefined;
  readonly examQuestionCount?: number | null | undefined;
  readonly examDurationMinutes?: number | null | undefined;
  readonly permittedAidsJson?: Record<string, boolean | string | number> | null | undefined;
}

export interface BlueprintModuleWriteInput {
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface CreateBlueprintRepoInput {
  readonly actorUserId: string;
  readonly disciplineId: string;
  readonly versionNumber?: number | undefined;
  readonly sourceRef: string;
  readonly reviewStatus: ReviewStatus;
  readonly effectiveFrom: Date | null;
  readonly modules: readonly BlueprintModuleWriteInput[];
}

export interface UpdateBlueprintRepoInput {
  readonly actorUserId: string;
  readonly blueprintId: string;
  readonly sourceRef?: string | undefined;
  readonly reviewStatus?: ReviewStatus | undefined;
  readonly effectiveFrom?: Date | null | undefined;
  readonly modules?: readonly BlueprintModuleWriteInput[] | undefined;
}

export interface CreateExamSittingRepoInput {
  readonly actorUserId: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: Date;
  readonly examWindowEnd: Date;
  readonly passValidFrom: Date;
  readonly passValidUntil: Date;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
}

export interface UpdateExamSittingRepoInput {
  readonly actorUserId: string;
  readonly sittingId: string;
  readonly label?: string | undefined;
  readonly examWindowStart?: Date | undefined;
  readonly examWindowEnd?: Date | undefined;
  readonly passValidFrom?: Date | undefined;
  readonly passValidUntil?: Date | undefined;
  readonly passMarkPercent?: number | undefined;
  readonly isActive?: boolean | undefined;
}

export interface CreateProductRepoInput {
  readonly actorUserId: string;
  readonly code: string;
  readonly name: string;
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
}

export interface UpdateProductRepoInput {
  readonly actorUserId: string;
  readonly productId: string;
  readonly name?: string | undefined;
  readonly isActive?: boolean | undefined;
}

export interface CreatePriceVersionRepoInput {
  readonly actorUserId: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: Date;
  readonly effectiveUntil: Date | null;
}

export interface AdminCatalogRepository {
  listDisciplines(): Promise<readonly AdminDisciplineRecord[]>;
  createDiscipline(input: CreateDisciplineRepoInput): Promise<AdminDisciplineRecord>;
  updateDiscipline(input: UpdateDisciplineRepoInput): Promise<AdminDisciplineRecord>;

  listBlueprints(disciplineId?: string): Promise<readonly AdminBlueprintRecord[]>;
  getBlueprintById(blueprintId: string): Promise<AdminBlueprintRecord | null>;
  createBlueprint(input: CreateBlueprintRepoInput): Promise<AdminBlueprintRecord>;
  updateBlueprint(input: UpdateBlueprintRepoInput): Promise<AdminBlueprintRecord>;

  listExamSittings(): Promise<readonly AdminExamSittingRecord[]>;
  getExamSittingById(sittingId: string): Promise<AdminExamSittingRecord | null>;
  createExamSitting(input: CreateExamSittingRepoInput): Promise<AdminExamSittingRecord>;
  updateExamSitting(input: UpdateExamSittingRepoInput): Promise<AdminExamSittingRecord>;

  listProductsWithPrices(): Promise<readonly AdminProductWithPricesRecord[]>;
  createProduct(input: CreateProductRepoInput): Promise<AdminProductWithPricesRecord>;
  updateProduct(input: UpdateProductRepoInput): Promise<AdminProductWithPricesRecord>;
  createPriceVersion(input: CreatePriceVersionRepoInput): Promise<AdminPriceVersionRecord>;
}

function isPrismaKnownError(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === code
  );
}

function mapDiscipline(row: {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: Prisma.JsonValue | null;
  readonly createdAt: Date;
}): AdminDisciplineRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    amharicName: row.amharicName,
    isLaunched: row.isLaunched,
    examQuestionCount: row.examQuestionCount,
    examDurationMinutes: row.examDurationMinutes,
    permittedAidsJson: row.permittedAidsJson,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapBlueprint(row: {
  readonly id: string;
  readonly disciplineId: string;
  readonly versionNumber: number;
  readonly sourceRef: string;
  readonly reviewStatus: ReviewStatus;
  readonly effectiveFrom: Date | null;
  readonly createdAt: Date;
  readonly discipline: { readonly code: string; readonly name: string };
  readonly modules: ReadonlyArray<{
    readonly id: string;
    readonly blueprintId: string;
    readonly code: string;
    readonly title: string;
    readonly amharicTitle: string | null;
    readonly weightPercent: number;
    readonly sortOrder: number;
  }>;
}): AdminBlueprintRecord {
  return {
    id: row.id,
    disciplineId: row.disciplineId,
    disciplineCode: row.discipline.code,
    disciplineName: row.discipline.name,
    versionNumber: row.versionNumber,
    sourceRef: row.sourceRef,
    reviewStatus: row.reviewStatus,
    effectiveFrom: row.effectiveFrom?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    modules: row.modules.map((mod) => ({
      id: mod.id,
      blueprintId: mod.blueprintId,
      code: mod.code,
      title: mod.title,
      amharicTitle: mod.amharicTitle,
      weightPercent: mod.weightPercent,
      sortOrder: mod.sortOrder,
    })),
  };
}

function mapExamSitting(row: {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: Date;
  readonly examWindowEnd: Date;
  readonly passValidFrom: Date;
  readonly passValidUntil: Date;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
  readonly createdAt: Date;
}): AdminExamSittingRecord {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    examWindowStart: row.examWindowStart.toISOString(),
    examWindowEnd: row.examWindowEnd.toISOString(),
    passValidFrom: row.passValidFrom.toISOString(),
    passValidUntil: row.passValidUntil.toISOString(),
    passMarkPercent: row.passMarkPercent,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapPriceVersion(row: {
  readonly id: string;
  readonly productId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: Date;
  readonly effectiveUntil: Date | null;
  readonly createdAt: Date;
}): AdminPriceVersionRecord {
  return {
    id: row.id,
    productId: row.productId,
    currency: row.currency,
    amountMinor: row.amountMinor,
    taxMinor: row.taxMinor,
    isTaxInclusive: row.isTaxInclusive,
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapProductWithPrices(row: {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: ProductType;
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
  readonly priceVersions: ReadonlyArray<{
    readonly id: string;
    readonly productId: string;
    readonly currency: string;
    readonly amountMinor: number;
    readonly taxMinor: number;
    readonly isTaxInclusive: boolean;
    readonly effectiveFrom: Date;
    readonly effectiveUntil: Date | null;
    readonly createdAt: Date;
  }>;
}): AdminProductWithPricesRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    disciplineId: row.disciplineId,
    examSittingId: row.examSittingId,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    priceVersions: row.priceVersions.map(mapPriceVersion),
  };
}

function toJsonOrNull(value: Prisma.JsonValue | null): Prisma.InputJsonValue {
  return value === null
    ? (Prisma.JsonNull as unknown as Prisma.InputJsonValue)
    : (value as Prisma.InputJsonValue);
}

/**
 * Prisma-backed repository for single-operator admin CRUD on Discipline,
 * Blueprint, ExamSitting, Product, and immutable ETB PriceVersion rows.
 */
export function createPrismaAdminCatalogRepository(
  prisma: Pick<
    PrismaClient,
    '$transaction' | 'discipline' | 'blueprint' | 'examSitting' | 'product'
  >,
): AdminCatalogRepository {
  return {
    async listDisciplines(): Promise<readonly AdminDisciplineRecord[]> {
      const rows = await prisma.discipline.findMany({
        orderBy: [{ isLaunched: 'desc' }, { name: 'asc' }],
      });
      return rows.map(mapDiscipline);
    },

    async createDiscipline(input: CreateDisciplineRepoInput): Promise<AdminDisciplineRecord> {
      try {
        return await prisma.$transaction(async (tx) => {
          const created = await tx.discipline.create({
            data: {
              code: input.code,
              name: input.name,
              amharicName: input.amharicName,
              isLaunched: input.isLaunched,
              examQuestionCount: input.examQuestionCount,
              examDurationMinutes: input.examDurationMinutes,
              permittedAidsJson:
                input.permittedAidsJson === null
                  ? Prisma.DbNull
                  : (input.permittedAidsJson as Prisma.InputJsonObject),
            },
          });

          const record = mapDiscipline(created);
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'ADMIN_DISCIPLINE_CREATED',
              targetType: 'Discipline',
              targetId: created.id,
              afterJson: record as unknown as Prisma.InputJsonValue,
            },
          });

          return record;
        });
      } catch (err: unknown) {
        if (isPrismaKnownError(err, 'P2002')) {
          throw new AppError('CONFLICT', `Discipline code "${input.code}" already exists`);
        }
        throw err;
      }
    },

    async updateDiscipline(input: UpdateDisciplineRepoInput): Promise<AdminDisciplineRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.discipline.findUnique({
          where: { id: input.disciplineId },
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }

        const beforeRecord = mapDiscipline(existing);
        const updated = await tx.discipline.update({
          where: { id: input.disciplineId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.amharicName !== undefined ? { amharicName: input.amharicName } : {}),
            ...(input.isLaunched !== undefined ? { isLaunched: input.isLaunched } : {}),
            ...(input.examQuestionCount !== undefined
              ? { examQuestionCount: input.examQuestionCount }
              : {}),
            ...(input.examDurationMinutes !== undefined
              ? { examDurationMinutes: input.examDurationMinutes }
              : {}),
            ...(input.permittedAidsJson !== undefined
              ? {
                  permittedAidsJson:
                    input.permittedAidsJson === null
                      ? Prisma.DbNull
                      : (input.permittedAidsJson as Prisma.InputJsonObject),
                }
              : {}),
          },
        });

        const afterRecord = mapDiscipline(updated);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'ADMIN_DISCIPLINE_UPDATED',
            targetType: 'Discipline',
            targetId: updated.id,
            beforeJson: {
              ...beforeRecord,
              permittedAidsJson: toJsonOrNull(beforeRecord.permittedAidsJson),
            } as unknown as Prisma.InputJsonValue,
            afterJson: {
              ...afterRecord,
              permittedAidsJson: toJsonOrNull(afterRecord.permittedAidsJson),
            } as unknown as Prisma.InputJsonValue,
          },
        });

        return afterRecord;
      });
    },

    async listBlueprints(disciplineId?: string): Promise<readonly AdminBlueprintRecord[]> {
      const rows = await prisma.blueprint.findMany({
        where: disciplineId !== undefined ? { disciplineId } : {},
        orderBy: [{ createdAt: 'desc' }, { versionNumber: 'desc' }],
        include: {
          discipline: { select: { code: true, name: true } },
          modules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
        },
      });
      return rows.map(mapBlueprint);
    },

    async getBlueprintById(blueprintId: string): Promise<AdminBlueprintRecord | null> {
      const row = await prisma.blueprint.findUnique({
        where: { id: blueprintId },
        include: {
          discipline: { select: { code: true, name: true } },
          modules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
        },
      });
      return row !== null ? mapBlueprint(row) : null;
    },

    async createBlueprint(input: CreateBlueprintRepoInput): Promise<AdminBlueprintRecord> {
      try {
        return await prisma.$transaction(async (tx) => {
          const discipline = await tx.discipline.findUnique({
            where: { id: input.disciplineId },
            select: { id: true, code: true, name: true },
          });
          if (discipline === null) {
            throw new AppError('NOT_FOUND', 'Discipline not found');
          }

          let versionNumber = input.versionNumber;
          if (versionNumber === undefined) {
            const latest = await tx.blueprint.findFirst({
              where: { disciplineId: input.disciplineId },
              orderBy: { versionNumber: 'desc' },
              select: { versionNumber: true },
            });
            versionNumber = (latest?.versionNumber ?? 0) + 1;
          }

          const created = await tx.blueprint.create({
            data: {
              disciplineId: input.disciplineId,
              versionNumber,
              sourceRef: input.sourceRef,
              reviewStatus: input.reviewStatus,
              effectiveFrom: input.effectiveFrom,
              modules: {
                create: input.modules.map((mod) => ({
                  code: mod.code,
                  title: mod.title,
                  amharicTitle: mod.amharicTitle,
                  weightPercent: mod.weightPercent,
                  sortOrder: mod.sortOrder,
                })),
              },
            },
            include: {
              discipline: { select: { code: true, name: true } },
              modules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
            },
          });

          const record = mapBlueprint(created);
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'ADMIN_BLUEPRINT_CREATED',
              targetType: 'Blueprint',
              targetId: created.id,
              afterJson: record as unknown as Prisma.InputJsonValue,
            },
          });

          return record;
        });
      } catch (err: unknown) {
        if (isPrismaKnownError(err, 'P2002')) {
          throw new AppError(
            'CONFLICT',
            'A blueprint with that versionNumber already exists for this discipline',
          );
        }
        throw err;
      }
    },

    async updateBlueprint(input: UpdateBlueprintRepoInput): Promise<AdminBlueprintRecord> {
      try {
        return await prisma.$transaction(async (tx) => {
          const existing = await tx.blueprint.findUnique({
            where: { id: input.blueprintId },
            include: {
              discipline: { select: { code: true, name: true } },
              modules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
            },
          });
          if (existing === null) {
            throw new AppError('NOT_FOUND', 'Blueprint not found');
          }

          const beforeRecord = mapBlueprint(existing);

          if (input.modules !== undefined) {
            const existingByCode = new Map(existing.modules.map((mod) => [mod.code, mod]));
            const nextCodes = new Set(input.modules.map((mod) => mod.code));

            const toDelete = existing.modules.filter((mod) => !nextCodes.has(mod.code));
            for (const removed of toDelete) {
              const [questionCount, masteryCount] = await Promise.all([
                tx.question.count({ where: { blueprintModuleId: removed.id } }),
                tx.masterySnapshot.count({ where: { blueprintModuleId: removed.id } }),
              ]);
              if (questionCount > 0 || masteryCount > 0) {
                throw new AppError(
                  'CONFLICT',
                  `Cannot remove topic "${removed.code}" because questions or learner progress reference it; create a new blueprint version instead`,
                );
              }
              await tx.blueprintModule.delete({ where: { id: removed.id } });
            }

            for (const mod of input.modules) {
              const prev = existingByCode.get(mod.code);
              if (prev !== undefined) {
                await tx.blueprintModule.update({
                  where: { id: prev.id },
                  data: {
                    title: mod.title,
                    amharicTitle: mod.amharicTitle,
                    weightPercent: mod.weightPercent,
                    sortOrder: mod.sortOrder,
                  },
                });
              } else {
                await tx.blueprintModule.create({
                  data: {
                    blueprintId: existing.id,
                    code: mod.code,
                    title: mod.title,
                    amharicTitle: mod.amharicTitle,
                    weightPercent: mod.weightPercent,
                    sortOrder: mod.sortOrder,
                  },
                });
              }
            }
          }

          const updated = await tx.blueprint.update({
            where: { id: existing.id },
            data: {
              ...(input.sourceRef !== undefined ? { sourceRef: input.sourceRef } : {}),
              ...(input.reviewStatus !== undefined ? { reviewStatus: input.reviewStatus } : {}),
              ...(input.effectiveFrom !== undefined ? { effectiveFrom: input.effectiveFrom } : {}),
            },
            include: {
              discipline: { select: { code: true, name: true } },
              modules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
            },
          });

          const afterRecord = mapBlueprint(updated);
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'ADMIN_BLUEPRINT_UPDATED',
              targetType: 'Blueprint',
              targetId: updated.id,
              beforeJson: beforeRecord as unknown as Prisma.InputJsonValue,
              afterJson: afterRecord as unknown as Prisma.InputJsonValue,
            },
          });

          return afterRecord;
        });
      } catch (err: unknown) {
        if (isPrismaKnownError(err, 'P2003')) {
          throw new AppError(
            'CONFLICT',
            'Cannot remove blueprint module referenced by existing questions or readiness snapshots',
          );
        }
        throw err;
      }
    },

    async listExamSittings(): Promise<readonly AdminExamSittingRecord[]> {
      const rows = await prisma.examSitting.findMany({
        orderBy: [{ examWindowStart: 'desc' }, { createdAt: 'desc' }],
      });
      return rows.map(mapExamSitting);
    },

    async getExamSittingById(sittingId: string): Promise<AdminExamSittingRecord | null> {
      const row = await prisma.examSitting.findUnique({ where: { id: sittingId } });
      return row !== null ? mapExamSitting(row) : null;
    },

    async createExamSitting(input: CreateExamSittingRepoInput): Promise<AdminExamSittingRecord> {
      try {
        return await prisma.$transaction(async (tx) => {
          const created = await tx.examSitting.create({
            data: {
              code: input.code,
              label: input.label,
              examWindowStart: input.examWindowStart,
              examWindowEnd: input.examWindowEnd,
              passValidFrom: input.passValidFrom,
              passValidUntil: input.passValidUntil,
              passMarkPercent: input.passMarkPercent,
              isActive: input.isActive,
            },
          });

          const record = mapExamSitting(created);
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'ADMIN_SITTING_CREATED',
              targetType: 'ExamSitting',
              targetId: created.id,
              afterJson: record as unknown as Prisma.InputJsonValue,
            },
          });

          return record;
        });
      } catch (err: unknown) {
        if (isPrismaKnownError(err, 'P2002')) {
          throw new AppError('CONFLICT', `Exam sitting code "${input.code}" already exists`);
        }
        throw err;
      }
    },

    async updateExamSitting(input: UpdateExamSittingRepoInput): Promise<AdminExamSittingRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.examSitting.findUnique({
          where: { id: input.sittingId },
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Exam sitting not found');
        }

        const beforeRecord = mapExamSitting(existing);
        const updated = await tx.examSitting.update({
          where: { id: input.sittingId },
          data: {
            ...(input.label !== undefined ? { label: input.label } : {}),
            ...(input.examWindowStart !== undefined
              ? { examWindowStart: input.examWindowStart }
              : {}),
            ...(input.examWindowEnd !== undefined ? { examWindowEnd: input.examWindowEnd } : {}),
            ...(input.passValidFrom !== undefined ? { passValidFrom: input.passValidFrom } : {}),
            ...(input.passValidUntil !== undefined ? { passValidUntil: input.passValidUntil } : {}),
            ...(input.passMarkPercent !== undefined
              ? { passMarkPercent: input.passMarkPercent }
              : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
        });

        const afterRecord = mapExamSitting(updated);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'ADMIN_SITTING_UPDATED',
            targetType: 'ExamSitting',
            targetId: updated.id,
            beforeJson: beforeRecord as unknown as Prisma.InputJsonValue,
            afterJson: afterRecord as unknown as Prisma.InputJsonValue,
          },
        });

        return afterRecord;
      });
    },

    async listProductsWithPrices(): Promise<readonly AdminProductWithPricesRecord[]> {
      const rows = await prisma.product.findMany({
        orderBy: [{ createdAt: 'desc' }],
        include: {
          priceVersions: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });
      return rows.map(mapProductWithPrices);
    },

    async createProduct(input: CreateProductRepoInput): Promise<AdminProductWithPricesRecord> {
      try {
        return await prisma.$transaction(async (tx) => {
          if (input.disciplineId !== null) {
            const discipline = await tx.discipline.findUnique({
              where: { id: input.disciplineId },
              select: { id: true },
            });
            if (discipline === null) {
              throw new AppError('NOT_FOUND', 'Discipline not found');
            }
          }

          const sitting = await tx.examSitting.findUnique({
            where: { id: input.examSittingId },
            select: { id: true },
          });
          if (sitting === null) {
            throw new AppError('NOT_FOUND', 'Exam sitting not found');
          }

          const created = await tx.product.create({
            data: {
              code: input.code,
              name: input.name,
              type: 'SEASON_PASS',
              disciplineId: input.disciplineId,
              examSittingId: input.examSittingId,
              isActive: input.isActive,
            },
            include: {
              priceVersions: {
                orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
              },
            },
          });

          const record = mapProductWithPrices(created);
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'ADMIN_PRODUCT_CREATED',
              targetType: 'Product',
              targetId: created.id,
              afterJson: record as unknown as Prisma.InputJsonValue,
            },
          });

          return record;
        });
      } catch (err: unknown) {
        if (isPrismaKnownError(err, 'P2002')) {
          throw new AppError('CONFLICT', `Product code "${input.code}" already exists`);
        }
        throw err;
      }
    },

    async updateProduct(input: UpdateProductRepoInput): Promise<AdminProductWithPricesRecord> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUnique({
          where: { id: input.productId },
          include: {
            priceVersions: {
              orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            },
          },
        });
        if (existing === null) {
          throw new AppError('NOT_FOUND', 'Product not found');
        }

        const beforeRecord = mapProductWithPrices(existing);
        const updated = await tx.product.update({
          where: { id: input.productId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          include: {
            priceVersions: {
              orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            },
          },
        });

        const afterRecord = mapProductWithPrices(updated);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'ADMIN_PRODUCT_UPDATED',
            targetType: 'Product',
            targetId: updated.id,
            beforeJson: beforeRecord as unknown as Prisma.InputJsonValue,
            afterJson: afterRecord as unknown as Prisma.InputJsonValue,
          },
        });

        return afterRecord;
      });
    },

    async createPriceVersion(input: CreatePriceVersionRepoInput): Promise<AdminPriceVersionRecord> {
      return prisma.$transaction(async (tx) => {
        const product = await tx.product.findUnique({
          where: { id: input.productId },
          select: { id: true },
        });
        if (product === null) {
          throw new AppError('NOT_FOUND', 'Product not found');
        }

        // BR-007: Never mutate existing PriceVersion amountMinor/taxMinor or historical Orders.
        // Close open-ended earlier PriceVersions at new effectiveFrom so active lookup stays clean.
        await tx.priceVersion.updateMany({
          where: {
            productId: input.productId,
            effectiveUntil: null,
            effectiveFrom: { lt: input.effectiveFrom },
          },
          data: {
            effectiveUntil: input.effectiveFrom,
          },
        });

        const created = await tx.priceVersion.create({
          data: {
            productId: input.productId,
            currency: CURRENCY_ETB,
            amountMinor: input.amountMinor,
            taxMinor: input.taxMinor,
            isTaxInclusive: input.isTaxInclusive,
            effectiveFrom: input.effectiveFrom,
            effectiveUntil: input.effectiveUntil,
          },
        });

        const record = mapPriceVersion(created);
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'ADMIN_PRICE_VERSION_CREATED',
            targetType: 'PriceVersion',
            targetId: created.id,
            afterJson: record as unknown as Prisma.InputJsonValue,
          },
        });

        return record;
      });
    },
  };
}
