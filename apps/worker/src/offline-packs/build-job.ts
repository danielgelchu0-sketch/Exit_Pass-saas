import type { BuiltOfflinePackRecord, OfflinePackService } from '@exit-pass/api/offline-packs';

export const OFFLINE_PACK_BUILD_QUEUE = 'offline-pack-build';

export interface OfflinePackBuildJobPayload {
  readonly disciplineId: string;
  readonly actorUserId?: string | undefined;
}

export interface OfflinePackBuildBossJob {
  readonly id?: string | undefined;
  readonly data?: unknown;
}

export interface OfflinePackBuildJobLogger {
  info(payload: Record<string, unknown>, message?: string): void;
  error(payload: Record<string, unknown>, message?: string): void;
}

function parseJobPayload(raw: unknown): OfflinePackBuildJobPayload {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('offline-pack-build job payload must be an object');
  }
  const record = raw as Record<string, unknown>;
  const disciplineId = record['disciplineId'];
  if (typeof disciplineId !== 'string' || disciplineId.trim().length === 0) {
    throw new Error('offline-pack-build job payload requires disciplineId');
  }
  const actorUserId = record['actorUserId'];
  if (actorUserId !== undefined && typeof actorUserId !== 'string') {
    throw new Error('offline-pack-build actorUserId must be a string when provided');
  }
  return {
    disciplineId: disciplineId.trim(),
    actorUserId: actorUserId?.trim() || undefined,
  };
}

/**
 * Create a `pg-boss` batch handler for `offline-pack-build` jobs that compiles,
 * gzips, AES-256-GCM encrypts, and publishes versioned discipline offline packs.
 */
export function createOfflinePackBuildJobHandler(deps: {
  readonly offlinePackService: Pick<OfflinePackService, 'buildPackForDiscipline'>;
  readonly logger?: OfflinePackBuildJobLogger | undefined;
}): (jobs?: readonly OfflinePackBuildBossJob[]) => Promise<readonly BuiltOfflinePackRecord[]> {
  return async (
    jobs: readonly OfflinePackBuildBossJob[] = [],
  ): Promise<readonly BuiltOfflinePackRecord[]> => {
    const built: BuiltOfflinePackRecord[] = [];
    for (const job of jobs) {
      const payload = parseJobPayload(job.data);
      const record = await deps.offlinePackService.buildPackForDiscipline({
        disciplineId: payload.disciplineId,
        actorUserId: payload.actorUserId,
      });
      built.push(record);
      deps.logger?.info(
        {
          event: 'offline_pack_build_job_completed',
          jobId: job.id,
          packId: record.packId,
          disciplineId: record.disciplineId,
          packVersion: record.packVersion,
          sizeBytes: record.sizeBytes,
        },
        'offline_pack_build_job_completed',
      );
    }
    return built;
  };
}
