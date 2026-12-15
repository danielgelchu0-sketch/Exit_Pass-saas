import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import {
  derivePackCek,
  wrapCekForDevice,
  type OfflinePackBlueprintPayload,
  type OfflinePackMockExamPayload,
  type OfflinePackQuestionPayload,
} from './pack-crypto.ts';

export const MAX_OFFLINE_LEASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const LEASE_REUSE_GRACE_MS = 60_000;

export interface OfflinePackSummaryRow {
  readonly id: string;
  readonly disciplineId: string;
  readonly packVersion: number;
  readonly objectKey: string;
  readonly sha256Checksum: string;
  readonly sizeBytes: number;
  readonly questionCount: number;
  readonly createdAt: string;
}

export interface ListOfflinePacksRepoInput {
  readonly userId: string;
  readonly disciplineId?: string | undefined;
  readonly now: Date;
}

export interface ListOfflinePacksRepoResult {
  readonly packs: readonly OfflinePackSummaryRow[];
}

export interface IssuePackLeaseRepoInput {
  readonly userId: string;
  readonly packId: string;
  readonly deviceId: string;
  readonly now: Date;
  readonly masterKey: string;
}

export interface IssuePackLeaseRepoResult {
  readonly leaseId: string;
  readonly wrappedCek: string;
  readonly expiresAt: string;
  readonly serverUtc: string;
  readonly entitlementValidUntil: string;
}

export interface GetPackDownloadMetaInput {
  readonly userId: string;
  readonly packId: string;
  readonly now: Date;
}

export interface GetPackDownloadMetaResult {
  readonly packId: string;
  readonly objectKey: string;
  readonly sha256Checksum: string;
  readonly sizeBytes: number;
}

export interface PackBuildSourceData {
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly nextPackVersion: number;
  readonly blueprint: OfflinePackBlueprintPayload | null;
  readonly mockExams: readonly OfflinePackMockExamPayload[];
  readonly questions: readonly OfflinePackQuestionPayload[];
}

export interface RecordBuiltPackInput {
  readonly packId: string;
  readonly disciplineId: string;
  readonly packVersion: number;
  readonly objectKey: string;
  readonly sha256Checksum: string;
  readonly sizeBytes: number;
  readonly questionCount: number;
  readonly actorUserId?: string | undefined;
}

export interface BuiltOfflinePackRecord {
  readonly packId: string;
  readonly disciplineId: string;
  readonly packVersion: number;
  readonly objectKey: string;
  readonly sha256Checksum: string;
  readonly sizeBytes: number;
  readonly questionCount: number;
  readonly createdAt: string;
}

export interface OfflinePackRepository {
  listPacksForEntitledUser(input: ListOfflinePacksRepoInput): Promise<ListOfflinePacksRepoResult>;
  issuePackLease(input: IssuePackLeaseRepoInput): Promise<IssuePackLeaseRepoResult>;
  getPackDownloadMetaForEntitledUser(
    input: GetPackDownloadMetaInput,
  ): Promise<GetPackDownloadMetaResult>;
  assertDisciplineExists(disciplineId: string): Promise<{ readonly id: string }>;
  recordBuildRequestedAudit(input: {
    readonly actorUserId: string;
    readonly disciplineId: string;
    readonly jobId: string;
  }): Promise<void>;
  loadPackBuildSource(disciplineId: string): Promise<PackBuildSourceData>;
  recordBuiltPack(input: RecordBuiltPackInput): Promise<BuiltOfflinePackRecord>;
}

type OfflinePackTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'discipline'
  | 'entitlement'
  | 'device'
  | 'blueprint'
  | 'mockExam'
  | 'question'
  | 'offlinePack'
  | 'offlinePackLease'
  | 'auditLog'
>;

const PUBLISHED_VERIFIED_QUESTION_FILTER = {
  reviewStatus: 'PUBLISHED' as const,
  licenceStatus: { in: ['ORIGINAL_OWNED' as const, 'LICENSED_PARTNER' as const] },
};

async function requireActiveUser(
  tx: OfflinePackTx,
  userId: string,
): Promise<{
  readonly id: string;
  readonly role?: string | undefined;
  readonly disciplineId: string | null;
}> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, status: true, disciplineId: true },
  });
  if (user === null) {
    throw new AppError('NOT_FOUND', 'User not found');
  }
  if (user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
  }
  return {
    id: user.id,
    role: 'role' in user && typeof user.role === 'string' ? user.role : undefined,
    disciplineId: user.disciplineId,
  };
}

function assertPackDisciplineAccess(
  user: { readonly role?: string | undefined; readonly disciplineId: string | null },
  packDisciplineId: string,
): void {
  if (user.role === 'SUPER_ADMIN' || user.role === 'OPS_ADMIN') {
    return;
  }
  if (user.disciplineId !== null && packDisciplineId !== user.disciplineId) {
    throw new AppError(
      'FORBIDDEN',
      'This study pack belongs to a different department than your account.',
      { reason: 'DISCIPLINE_MISMATCH' },
    );
  }
}

async function requireActiveEntitlement(
  tx: OfflinePackTx,
  userId: string,
  now: Date,
): Promise<{ readonly id: string; readonly validUntil: Date }> {
  await tx.entitlement.updateMany({
    where: {
      userId,
      status: 'ACTIVE',
      validUntil: { lte: now },
    },
    data: {
      status: 'EXPIRED',
    },
  });

  const active = await tx.entitlement.findFirst({
    where: {
      userId,
      status: 'ACTIVE',
      validFrom: { lte: now },
      validUntil: { gt: now },
    },
    orderBy: [{ validUntil: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      validUntil: true,
    },
  });

  if (active === null) {
    throw new AppError(
      'ENTITLEMENT_REQUIRED',
      'An active Season Pass is required to access offline packs',
    );
  }

  return active;
}

/**
 * Prisma-backed repository enforcing paid-only offline pack access, bounded per-device
 * leases, and verified published question extraction for offline pack builds.
 */
export function createPrismaOfflinePackRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): OfflinePackRepository {
  return {
    async listPacksForEntitledUser(
      input: ListOfflinePacksRepoInput,
    ): Promise<ListOfflinePacksRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await requireActiveUser(tx, input.userId);
        await requireActiveEntitlement(tx, user.id, input.now);

        const targetDisciplineId = input.disciplineId ?? user.disciplineId;
        if (targetDisciplineId === null) {
          throw new AppError('VALIDATION_ERROR', 'disciplineId is required');
        }

        const discipline = await tx.discipline.findUnique({
          where: { id: targetDisciplineId },
          select: { id: true, isLaunched: true },
        });
        if (discipline === null || !discipline.isLaunched) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }
        assertPackDisciplineAccess(user, discipline.id);

        const packs = await tx.offlinePack.findMany({
          where: {
            disciplineId: discipline.id,
            status: 'READY',
          },
          orderBy: [{ packVersion: 'desc' }],
          select: {
            id: true,
            disciplineId: true,
            packVersion: true,
            objectKey: true,
            sha256Checksum: true,
            sizeBytes: true,
            questionCount: true,
            createdAt: true,
          },
        });

        return {
          packs: packs.map((pack) => ({
            id: pack.id,
            disciplineId: pack.disciplineId,
            packVersion: pack.packVersion,
            objectKey: pack.objectKey,
            sha256Checksum: pack.sha256Checksum,
            sizeBytes: pack.sizeBytes,
            questionCount: pack.questionCount,
            createdAt: pack.createdAt.toISOString(),
          })),
        };
      });
    },

    async issuePackLease(input: IssuePackLeaseRepoInput): Promise<IssuePackLeaseRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await requireActiveUser(tx, input.userId);
        const entitlement = await requireActiveEntitlement(tx, user.id, input.now);

        const pack = await tx.offlinePack.findUnique({
          where: { id: input.packId },
          select: {
            id: true,
            disciplineId: true,
            packVersion: true,
            status: true,
          },
        });
        if (pack === null || pack.status !== 'READY') {
          throw new AppError('NOT_FOUND', 'Offline pack not found');
        }
        assertPackDisciplineAccess(user, pack.disciplineId);

        const device = await tx.device.findUnique({
          where: { id: input.deviceId },
          select: {
            id: true,
            userId: true,
            deviceFingerprint: true,
            revokedAt: true,
          },
        });
        if (device === null) {
          throw new AppError('NOT_FOUND', 'Device not found');
        }
        if (device.userId !== user.id) {
          throw new AppError('FORBIDDEN', 'Device does not belong to this account');
        }
        if (device.revokedAt !== null) {
          throw new AppError('FORBIDDEN', 'Device has been revoked');
        }

        const maxLeaseUntilMs = input.now.getTime() + MAX_OFFLINE_LEASE_TTL_MS;
        const boundedExpiryMs = Math.min(maxLeaseUntilMs, entitlement.validUntil.getTime());
        const expiresAt = new Date(boundedExpiryMs);

        const existingLease = await tx.offlinePackLease.findFirst({
          where: {
            userId: user.id,
            deviceId: device.id,
            offlinePackId: pack.id,
            entitlementId: entitlement.id,
            revokedAt: null,
            expiresAt: { gt: input.now },
          },
          orderBy: [{ expiresAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            wrappedCek: true,
            expiresAt: true,
          },
        });

        if (
          existingLease !== null &&
          expiresAt.getTime() - existingLease.expiresAt.getTime() <= LEASE_REUSE_GRACE_MS
        ) {
          return {
            leaseId: existingLease.id,
            wrappedCek: existingLease.wrappedCek,
            expiresAt: existingLease.expiresAt.toISOString(),
            serverUtc: input.now.toISOString(),
            entitlementValidUntil: entitlement.validUntil.toISOString(),
          };
        }

        const packCek = derivePackCek(input.masterKey, {
          packId: pack.id,
          disciplineId: pack.disciplineId,
          packVersion: pack.packVersion,
        });
        const wrappedCek = wrapCekForDevice({
          packCek,
          userId: user.id,
          deviceId: device.id,
          deviceFingerprint: device.deviceFingerprint,
          packId: pack.id,
          expiresAt: expiresAt.toISOString(),
        });

        const created = await tx.offlinePackLease.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            offlinePackId: pack.id,
            entitlementId: entitlement.id,
            wrappedCek,
            expiresAt,
          },
          select: {
            id: true,
            wrappedCek: true,
            expiresAt: true,
          },
        });

        return {
          leaseId: created.id,
          wrappedCek: created.wrappedCek,
          expiresAt: created.expiresAt.toISOString(),
          serverUtc: input.now.toISOString(),
          entitlementValidUntil: entitlement.validUntil.toISOString(),
        };
      });
    },

    async getPackDownloadMetaForEntitledUser(
      input: GetPackDownloadMetaInput,
    ): Promise<GetPackDownloadMetaResult> {
      return prisma.$transaction(async (tx) => {
        const user = await requireActiveUser(tx, input.userId);
        await requireActiveEntitlement(tx, user.id, input.now);

        const pack = await tx.offlinePack.findUnique({
          where: { id: input.packId },
          select: {
            id: true,
            disciplineId: true,
            objectKey: true,
            sha256Checksum: true,
            sizeBytes: true,
            status: true,
          },
        });
        if (pack === null || pack.status !== 'READY') {
          throw new AppError('NOT_FOUND', 'Offline pack not found');
        }
        assertPackDisciplineAccess(user, pack.disciplineId);

        return {
          packId: pack.id,
          objectKey: pack.objectKey,
          sha256Checksum: pack.sha256Checksum,
          sizeBytes: pack.sizeBytes,
        };
      });
    },

    async assertDisciplineExists(disciplineId: string): Promise<{ readonly id: string }> {
      return prisma.$transaction(async (tx) => {
        const discipline = await tx.discipline.findUnique({
          where: { id: disciplineId },
          select: { id: true },
        });
        if (discipline === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }
        return discipline;
      });
    },

    async recordBuildRequestedAudit(input): Promise<void> {
      await prisma.$transaction(async (tx) => {
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            action: 'OFFLINE_PACK_BUILD_REQUESTED',
            targetType: 'DISCIPLINE',
            targetId: input.disciplineId,
            afterJson: {
              jobId: input.jobId,
              disciplineId: input.disciplineId,
            },
          },
        });
      });
    },

    async loadPackBuildSource(disciplineId: string): Promise<PackBuildSourceData> {
      return prisma.$transaction(async (tx) => {
        const discipline = await tx.discipline.findUnique({
          where: { id: disciplineId },
          select: {
            id: true,
            code: true,
            name: true,
          },
        });
        if (discipline === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }

        const latestPack = await tx.offlinePack.findFirst({
          where: { disciplineId: discipline.id },
          orderBy: [{ packVersion: 'desc' }],
          select: { packVersion: true },
        });
        const nextPackVersion = (latestPack?.packVersion ?? 0) + 1;

        const blueprintRow = await tx.blueprint.findFirst({
          where: {
            disciplineId: discipline.id,
            reviewStatus: 'PUBLISHED',
          },
          orderBy: [{ versionNumber: 'desc' }],
          select: {
            id: true,
            versionNumber: true,
            modules: {
              orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
              select: {
                id: true,
                code: true,
                title: true,
                amharicTitle: true,
                weightPercent: true,
                sortOrder: true,
              },
            },
          },
        });

        const questionRows = await tx.question.findMany({
          where: {
            disciplineId: discipline.id,
            ...PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            blueprintModuleId: true,
            versionNumber: true,
            stemMarkdown: true,
            stemRenderedHtml: true,
            mediaObjectKey: true,
            mediaAltText: true,
            options: {
              orderBy: [{ optionIndex: 'asc' }],
              select: {
                id: true,
                optionIndex: true,
                label: true,
                bodyMarkdown: true,
                bodyRenderedHtml: true,
                isCorrect: true,
              },
            },
            explanation: {
              select: {
                rationaleMarkdown: true,
                rationaleHtml: true,
                amharicConceptNotes: true,
                reviewStatus: true,
                amharicReviewStatus: true,
              },
            },
          },
        });

        const verifiedQuestionIds = new Set(questionRows.map((q) => q.id));

        const mockExamRows = await tx.mockExam.findMany({
          where: {
            disciplineId: discipline.id,
            reviewStatus: 'PUBLISHED',
          },
          orderBy: [{ isFreeEligible: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            blueprintId: true,
            title: true,
            isFreeEligible: true,
            durationMinutes: true,
            questionCount: true,
            items: {
              orderBy: [{ sortOrder: 'asc' }],
              select: {
                questionId: true,
                sortOrder: true,
              },
            },
          },
        });

        const questions: OfflinePackQuestionPayload[] = questionRows.map((q) => ({
          id: q.id,
          blueprintModuleId: q.blueprintModuleId,
          versionNumber: q.versionNumber,
          stemMarkdown: q.stemMarkdown,
          stemRenderedHtml: q.stemRenderedHtml,
          mediaObjectKey: q.mediaObjectKey,
          mediaAltText: q.mediaAltText,
          options: q.options.map((opt) => ({
            id: opt.id,
            optionIndex: opt.optionIndex,
            label: opt.label,
            bodyMarkdown: opt.bodyMarkdown,
            bodyRenderedHtml: opt.bodyRenderedHtml,
            isCorrect: opt.isCorrect,
          })),
          explanation:
            q.explanation !== null && q.explanation.reviewStatus === 'PUBLISHED'
              ? {
                  rationaleMarkdown: q.explanation.rationaleMarkdown,
                  rationaleHtml: q.explanation.rationaleHtml,
                  amharicConceptNotes:
                    q.explanation.amharicReviewStatus === 'PUBLISHED'
                      ? q.explanation.amharicConceptNotes
                      : null,
                }
              : null,
        }));

        const mockExams: OfflinePackMockExamPayload[] = mockExamRows.map((mock) => {
          const items = mock.items.filter((item) => verifiedQuestionIds.has(item.questionId));
          return {
            id: mock.id,
            blueprintId: mock.blueprintId,
            title: mock.title,
            isFreeEligible: mock.isFreeEligible,
            durationMinutes: mock.durationMinutes,
            questionCount: items.length,
            items: items.map((item) => ({
              questionId: item.questionId,
              sortOrder: item.sortOrder,
            })),
          };
        });

        return {
          disciplineId: discipline.id,
          disciplineCode: discipline.code,
          disciplineName: discipline.name,
          nextPackVersion,
          blueprint:
            blueprintRow !== null
              ? {
                  id: blueprintRow.id,
                  versionNumber: blueprintRow.versionNumber,
                  modules: blueprintRow.modules,
                }
              : null,
          mockExams,
          questions,
        };
      });
    },

    async recordBuiltPack(input: RecordBuiltPackInput): Promise<BuiltOfflinePackRecord> {
      return prisma.$transaction(async (tx) => {
        await tx.offlinePack.updateMany({
          where: {
            disciplineId: input.disciplineId,
            status: 'READY',
          },
          data: {
            status: 'DEPRECATED',
          },
        });

        const created = await tx.offlinePack.create({
          data: {
            id: input.packId,
            disciplineId: input.disciplineId,
            packVersion: input.packVersion,
            objectKey: input.objectKey,
            sha256Checksum: input.sha256Checksum,
            sizeBytes: input.sizeBytes,
            questionCount: input.questionCount,
            status: 'READY',
          },
          select: {
            id: true,
            disciplineId: true,
            packVersion: true,
            objectKey: true,
            sha256Checksum: true,
            sizeBytes: true,
            questionCount: true,
            createdAt: true,
          },
        });

        if (input.actorUserId !== undefined) {
          await tx.auditLog.create({
            data: {
              actorUserId: input.actorUserId,
              action: 'OFFLINE_PACK_BUILT',
              targetType: 'OFFLINE_PACK',
              targetId: created.id,
              afterJson: {
                packId: created.id,
                disciplineId: created.disciplineId,
                packVersion: created.packVersion,
                sizeBytes: created.sizeBytes,
                questionCount: created.questionCount,
                sha256Checksum: created.sha256Checksum,
              },
            },
          });
        }

        return {
          packId: created.id,
          disciplineId: created.disciplineId,
          packVersion: created.packVersion,
          objectKey: created.objectKey,
          sha256Checksum: created.sha256Checksum,
          sizeBytes: created.sizeBytes,
          questionCount: created.questionCount,
          createdAt: created.createdAt.toISOString(),
        };
      });
    },
  };
}
