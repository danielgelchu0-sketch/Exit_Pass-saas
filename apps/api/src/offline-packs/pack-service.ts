import { randomUUID } from 'node:crypto';
import type { UserRole } from '@prisma/client';
import type { Logger } from 'pino';
import { UUID_PATTERN } from '@exit-pass/content-schema';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import {
  derivePackCek,
  encryptOfflinePackPayload,
  MAX_OFFLINE_PACK_BYTES,
  sha256Hex,
  type OfflinePackPlaintextPayload,
} from './pack-crypto.ts';
import type { OfflinePackObjectStore } from './pack-object-store.ts';
import type {
  BuiltOfflinePackRecord,
  IssuePackLeaseRepoResult,
  OfflinePackRepository,
} from './pack-repository.ts';

export const DEFAULT_LIST_PACKS_RATE_LIMIT_PER_HR = 10;
export const DEFAULT_LEASE_RATE_LIMIT_PER_24H = 5;
export const DEFAULT_DOWNLOAD_PACK_RATE_LIMIT_PER_HR = 20;
export const DEFAULT_ADMIN_PACK_BUILD_RATE_LIMIT_PER_HR = 10;

export interface OfflinePackManifestItem {
  readonly packId: string;
  readonly packVersion: number;
  readonly sizeBytes: number;
  readonly sha256Checksum: string;
  readonly downloadUrl: string;
}

export interface ListOfflinePacksResult {
  readonly packs: readonly OfflinePackManifestItem[];
}

export interface RequestPackBuildInput {
  readonly actorUserId: string;
  readonly actorRole: UserRole;
  readonly disciplineId: string;
}

export interface RequestPackBuildResult {
  readonly jobId: string;
  readonly disciplineId: string;
}

export interface BuildOfflinePackJobInput {
  readonly disciplineId: string;
  readonly actorUserId?: string | undefined;
}

export type OfflinePackBuildJobEnqueuer = (input: {
  readonly disciplineId: string;
  readonly actorUserId: string;
}) => Promise<string>;

export interface OfflinePackService {
  listPacks(input: {
    readonly userId: string;
    readonly disciplineId?: string | undefined;
  }): Promise<ListOfflinePacksResult>;
  issueLease(input: {
    readonly userId: string;
    readonly packId: string;
    readonly deviceId: string;
  }): Promise<IssuePackLeaseRepoResult>;
  downloadEncryptedPack(input: { readonly userId: string; readonly packId: string }): Promise<{
    readonly data: Buffer;
    readonly sha256Checksum: string;
    readonly sizeBytes: number;
  }>;
  requestPackBuild(input: RequestPackBuildInput): Promise<RequestPackBuildResult>;
  buildPackForDiscipline(input: BuildOfflinePackJobInput): Promise<BuiltOfflinePackRecord>;
}

export interface OfflinePackServiceDeps {
  readonly repository: OfflinePackRepository;
  readonly objectStore: OfflinePackObjectStore;
  readonly masterKey: string;
  readonly enqueueBuildJob?: OfflinePackBuildJobEnqueuer | undefined;
  readonly listRateLimiter?: VerifyRateLimiter | undefined;
  readonly leaseRateLimiter?: VerifyRateLimiter | undefined;
  readonly downloadRateLimiter?: VerifyRateLimiter | undefined;
  readonly adminBuildRateLimiter?: VerifyRateLimiter | undefined;
  readonly maxPackBytes?: number | undefined;
  readonly now?: (() => Date) | undefined;
  readonly generateId?: (() => string) | undefined;
  readonly logger?: Logger | undefined;
}

function assertUuid(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', `Invalid ${fieldName} format`);
  }
  return trimmed;
}

function assertSingleOperatorAdmin(role: UserRole): void {
  if (role !== 'SUPER_ADMIN' && role !== 'OPS_ADMIN') {
    throw new AppError('FORBIDDEN', 'Admin access required');
  }
}

/**
 * Service managing paid-only offline study pack manifests, short-lived device-bound
 * AES-256-GCM key leases, and encrypted discipline pack builds.
 */
export function createOfflinePackService(deps: OfflinePackServiceDeps): OfflinePackService {
  const masterKey = deps.masterKey.trim();
  if (masterKey.length === 0) {
    throw new Error('masterKey must not be empty');
  }

  const nowFn = deps.now ?? ((): Date => new Date());
  const generateId = deps.generateId ?? randomUUID;
  const maxPackBytes = deps.maxPackBytes ?? MAX_OFFLINE_PACK_BYTES;

  const listRateLimiter =
    deps.listRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_LIST_PACKS_RATE_LIMIT_PER_HR,
      windowSec: 3600,
    });
  const leaseRateLimiter =
    deps.leaseRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_LEASE_RATE_LIMIT_PER_24H,
      windowSec: 86_400,
    });
  const downloadRateLimiter =
    deps.downloadRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_DOWNLOAD_PACK_RATE_LIMIT_PER_HR,
      windowSec: 3600,
    });
  const adminBuildRateLimiter =
    deps.adminBuildRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_ADMIN_PACK_BUILD_RATE_LIMIT_PER_HR,
      windowSec: 3600,
    });

  async function buildPackForDiscipline(
    input: BuildOfflinePackJobInput,
  ): Promise<BuiltOfflinePackRecord> {
    const disciplineId = assertUuid(input.disciplineId, 'disciplineId');
    const now = nowFn();
    const source = await deps.repository.loadPackBuildSource(disciplineId);
    const packId = generateId();
    const packVersion = source.nextPackVersion;

    const payload: OfflinePackPlaintextPayload = {
      formatVersion: 1,
      packId,
      disciplineId: source.disciplineId,
      disciplineCode: source.disciplineCode,
      disciplineName: source.disciplineName,
      packVersion,
      builtAt: now.toISOString(),
      blueprint: source.blueprint,
      mockExams: source.mockExams,
      questions: source.questions,
    };

    const packCek = derivePackCek(masterKey, {
      packId,
      disciplineId: source.disciplineId,
      packVersion,
    });
    const encryptedBlob = encryptOfflinePackPayload(payload, packCek);
    if (encryptedBlob.byteLength > maxPackBytes) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Offline pack size (${encryptedBlob.byteLength} bytes) exceeds maximum budget (${maxPackBytes} bytes)`,
      );
    }

    const sha256Checksum = sha256Hex(encryptedBlob);
    const objectKey = `offline-packs/${source.disciplineId}/v${packVersion}/${packId}.eppk`;
    await deps.objectStore.putObject(objectKey, encryptedBlob);

    const record = await deps.repository.recordBuiltPack({
      packId,
      disciplineId: source.disciplineId,
      packVersion,
      objectKey,
      sha256Checksum,
      sizeBytes: encryptedBlob.byteLength,
      questionCount: source.questions.length,
      actorUserId: input.actorUserId,
    });

    deps.logger?.info(
      {
        event: 'offline_pack_built',
        packId: record.packId,
        disciplineId: record.disciplineId,
        packVersion: record.packVersion,
        sizeBytes: record.sizeBytes,
        questionCount: record.questionCount,
      },
      'offline_pack_built',
    );

    return record;
  }

  return {
    async listPacks(input): Promise<ListOfflinePacksResult> {
      const now = nowFn();
      const rateCheck = listRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const disciplineId =
        input.disciplineId !== undefined
          ? assertUuid(input.disciplineId, 'disciplineId')
          : undefined;

      const repoResult = await deps.repository.listPacksForEntitledUser({
        userId: input.userId,
        disciplineId,
        now,
      });

      const packs: OfflinePackManifestItem[] = await Promise.all(
        repoResult.packs.map(async (pack) => ({
          packId: pack.id,
          packVersion: pack.packVersion,
          sizeBytes: pack.sizeBytes,
          sha256Checksum: pack.sha256Checksum,
          downloadUrl: await deps.objectStore.getDownloadUrl({
            packId: pack.id,
            objectKey: pack.objectKey,
            now,
          }),
        })),
      );

      return { packs };
    },

    async issueLease(input): Promise<IssuePackLeaseRepoResult> {
      const now = nowFn();
      const packId = assertUuid(input.packId, 'packId');
      const deviceId = assertUuid(input.deviceId, 'deviceId');

      const rateCheck = leaseRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Daily offline pack lease limit reached', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const lease = await deps.repository.issuePackLease({
        userId: input.userId,
        packId,
        deviceId,
        now,
        masterKey,
      });

      deps.logger?.info(
        {
          event: 'offline_pack_lease_issued',
          userId: input.userId,
          deviceId,
          packId,
          leaseId: lease.leaseId,
          expiresAt: lease.expiresAt,
        },
        'offline_pack_lease_issued',
      );

      return lease;
    },

    async downloadEncryptedPack(input) {
      const now = nowFn();
      const packId = assertUuid(input.packId, 'packId');

      const rateCheck = downloadRateLimiter.consume(input.userId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const meta = await deps.repository.getPackDownloadMetaForEntitledUser({
        userId: input.userId,
        packId,
        now,
      });

      const data = await deps.objectStore.getObject(meta.objectKey);
      if (data === null) {
        throw new AppError('NOT_FOUND', 'Offline pack payload not found');
      }

      return {
        data,
        sha256Checksum: meta.sha256Checksum,
        sizeBytes: meta.sizeBytes,
      };
    },

    async requestPackBuild(input): Promise<RequestPackBuildResult> {
      assertSingleOperatorAdmin(input.actorRole);
      const now = nowFn();
      const rateCheck = adminBuildRateLimiter.consume(input.actorUserId, now);
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many requests; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      const disciplineId = assertUuid(input.disciplineId, 'disciplineId');
      await deps.repository.assertDisciplineExists(disciplineId);

      if (deps.enqueueBuildJob !== undefined) {
        const jobId = await deps.enqueueBuildJob({
          disciplineId,
          actorUserId: input.actorUserId,
        });
        await deps.repository.recordBuildRequestedAudit({
          actorUserId: input.actorUserId,
          disciplineId,
          jobId,
        });
        return { jobId, disciplineId };
      }

      const built = await buildPackForDiscipline({
        disciplineId,
        actorUserId: input.actorUserId,
      });
      return {
        jobId: built.packId,
        disciplineId: built.disciplineId,
      };
    },

    buildPackForDiscipline,
  };
}
