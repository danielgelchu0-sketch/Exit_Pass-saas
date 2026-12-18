import type { Dexie, Table } from 'dexie';
import type { ExamAttemptMode } from './api-client.ts';
import type { ClockStateRecord } from './clock-guard.ts';

/**
 * Encrypted offline pack stored in IndexedDB/Dexie.
 * Only `EPPK` v1 ciphertext (`encryptedBlob`) and non-sensitive manifest metadata are stored at rest.
 */
export interface StoredEncryptedPackRecord {
  readonly packId: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly packVersion: number;
  readonly sizeBytes: number;
  readonly sha256Checksum: string;
  readonly downloadedAt: string;
  readonly encryptedBlob: Uint8Array;
}

/**
 * Device-bound wrapped key lease stored in IndexedDB/Dexie.
 * Never contains the unwrapped plaintext CEK.
 */
export interface StoredPackLeaseRecord {
  readonly leaseKey: string; // `${userId}:${packId}`
  readonly leaseId: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly packId: string;
  readonly disciplineId: string;
  readonly wrappedCek: string;
  readonly expiresAt: string;
  readonly serverUtc: string;
  readonly entitlementValidUntil: string;
  readonly passMarkPercent: number;
  readonly issuedAt: string;
}

export type OfflineAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED_SUBMITTED';
export type OfflineSyncStatus = 'PENDING' | 'SYNCED';

export interface StoredOfflineAttemptRecord {
  readonly attemptId: string;
  readonly userId: string;
  readonly disciplineId: string;
  readonly packId: string;
  readonly mockExamId: string | null;
  readonly blueprintModuleId: string | null;
  readonly title: string;
  readonly mode: ExamAttemptMode;
  readonly status: OfflineAttemptStatus;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly submittedAt: string | null;
  readonly passMarkPercent: number;
  readonly questionIds: readonly string[];
  readonly scoreCorrect: number | null;
  readonly scoreTotal: number | null;
  readonly scorePercent: number | null;
  readonly passed: boolean | null;
  readonly syncStatus: OfflineSyncStatus;
  readonly createdAt: string;
}

/**
 * Learner responses stored locally for offline attempts.
 * Intentionally omits `isCorrect`, `correctOptionId`, and explanations at rest.
 */
export interface StoredOfflineResponseRecord {
  readonly id: string; // `${attemptId}:${questionId}`
  readonly attemptId: string;
  readonly questionId: string;
  readonly questionVersion: number;
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly timeSpentSeconds: number;
  readonly updatedAt: string;
}

export type OfflineAttemptEventType = 'ATTEMPT_STARTED' | 'RESPONSE_SAVED' | 'ATTEMPT_SUBMITTED';

export interface StoredOfflineAttemptEventRecord {
  readonly clientEventId: string;
  readonly attemptId: string;
  readonly deviceId: string;
  readonly eventType: OfflineAttemptEventType;
  readonly payload: Record<string, unknown>;
  readonly clientOccurredAt: string;
  readonly syncedAt: string | null;
  readonly rejectedAt?: string | null | undefined;
  readonly rejectedReason?: string | null | undefined;
}

export interface OfflineStorageAdapter {
  putPack(record: StoredEncryptedPackRecord): Promise<void>;
  getPack(packId: string): Promise<StoredEncryptedPackRecord | null>;
  getLatestPackByDiscipline(disciplineId: string): Promise<StoredEncryptedPackRecord | null>;
  putLease(record: StoredPackLeaseRecord): Promise<void>;
  getLease(userId: string, packId: string): Promise<StoredPackLeaseRecord | null>;
  getClockState(id: string): Promise<ClockStateRecord | null>;
  putClockState(record: ClockStateRecord): Promise<void>;
  putAttempt(record: StoredOfflineAttemptRecord): Promise<void>;
  getAttempt(attemptId: string): Promise<StoredOfflineAttemptRecord | null>;
  listAttemptsByUser(
    userId: string,
    disciplineId?: string,
  ): Promise<readonly StoredOfflineAttemptRecord[]>;
  upsertResponse(record: StoredOfflineResponseRecord): Promise<void>;
  listResponsesByAttempt(attemptId: string): Promise<readonly StoredOfflineResponseRecord[]>;
  appendEvent(event: StoredOfflineAttemptEventRecord): Promise<void>;
  listPendingEvents(): Promise<readonly StoredOfflineAttemptEventRecord[]>;
  markEventsSynced(clientEventIds: readonly string[], syncedAt: string): Promise<void>;
  markEventsRejected(
    rejected: readonly { readonly id: string; readonly reason: string }[],
    rejectedAt: string,
  ): Promise<void>;
}

interface ExitPassOfflineDbTables {
  readonly db: Dexie;
  readonly packs: Table<StoredEncryptedPackRecord, string>;
  readonly leases: Table<StoredPackLeaseRecord, string>;
  readonly clockState: Table<ClockStateRecord, string>;
  readonly offlineAttempts: Table<StoredOfflineAttemptRecord, string>;
  readonly offlineResponses: Table<StoredOfflineResponseRecord, string>;
  readonly offlineEvents: Table<StoredOfflineAttemptEventRecord, string>;
}

let singletonDexie: Promise<ExitPassOfflineDbTables> | null = null;

function getDexieInstance(): Promise<ExitPassOfflineDbTables> {
  if (singletonDexie === null) {
    const instance = import('dexie').then(({ Dexie }) => {
      const db = new Dexie('exitpass_offline_v1');
      db.version(1).stores({
        packs: '&packId, disciplineId, packVersion',
        leases: '&leaseKey, userId, packId, deviceId, expiresAt',
        clockState: '&id',
        offlineAttempts: '&attemptId, userId, disciplineId, status, syncStatus, startedAt',
        offlineResponses: '&id, attemptId, questionId',
        offlineEvents: '&clientEventId, attemptId, deviceId, syncedAt',
      });
      return {
        db,
        packs: db.table<StoredEncryptedPackRecord, string>('packs'),
        leases: db.table<StoredPackLeaseRecord, string>('leases'),
        clockState: db.table<ClockStateRecord, string>('clockState'),
        offlineAttempts: db.table<StoredOfflineAttemptRecord, string>('offlineAttempts'),
        offlineResponses: db.table<StoredOfflineResponseRecord, string>('offlineResponses'),
        offlineEvents: db.table<StoredOfflineAttemptEventRecord, string>('offlineEvents'),
      };
    });
    singletonDexie = instance;
    void instance.catch(() => {
      if (singletonDexie === instance) {
        singletonDexie = null;
      }
    });
  }
  return singletonDexie;
}

/** Create a Dexie.js-backed IndexedDB storage adapter for browser Dorm Mode. */
export function createDexieOfflineStorage(): OfflineStorageAdapter {
  return {
    async putPack(record): Promise<void> {
      const db = await getDexieInstance();
      await db.packs.put({
        ...record,
        encryptedBlob: new Uint8Array(record.encryptedBlob),
      });
    },

    async getPack(packId): Promise<StoredEncryptedPackRecord | null> {
      const db = await getDexieInstance();
      const row = await db.packs.get(packId);
      return row ?? null;
    },

    async getLatestPackByDiscipline(disciplineId): Promise<StoredEncryptedPackRecord | null> {
      const db = await getDexieInstance();
      const rows = await db.packs.where('disciplineId').equals(disciplineId).toArray();
      if (rows.length === 0) return null;
      rows.sort((a, b) => b.packVersion - a.packVersion);
      return rows[0] ?? null;
    },

    async putLease(record): Promise<void> {
      const db = await getDexieInstance();
      await db.leases.put(record);
    },

    async getLease(userId, packId): Promise<StoredPackLeaseRecord | null> {
      const db = await getDexieInstance();
      const row = await db.leases.get(`${userId}:${packId}`);
      return row ?? null;
    },

    async getClockState(id): Promise<ClockStateRecord | null> {
      const db = await getDexieInstance();
      const row = await db.clockState.get(id);
      return row ?? null;
    },

    async putClockState(record): Promise<void> {
      const db = await getDexieInstance();
      await db.clockState.put(record);
    },

    async putAttempt(record): Promise<void> {
      const db = await getDexieInstance();
      await db.offlineAttempts.put(record);
    },

    async getAttempt(attemptId): Promise<StoredOfflineAttemptRecord | null> {
      const db = await getDexieInstance();
      const row = await db.offlineAttempts.get(attemptId);
      return row ?? null;
    },

    async listAttemptsByUser(userId, disciplineId): Promise<readonly StoredOfflineAttemptRecord[]> {
      const db = await getDexieInstance();
      const rows = await db.offlineAttempts.where('userId').equals(userId).toArray();
      const filtered =
        disciplineId !== undefined ? rows.filter((row) => row.disciplineId === disciplineId) : rows;
      filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return filtered;
    },

    async upsertResponse(record): Promise<void> {
      const db = await getDexieInstance();
      await db.offlineResponses.put(record);
    },

    async listResponsesByAttempt(attemptId): Promise<readonly StoredOfflineResponseRecord[]> {
      const db = await getDexieInstance();
      return db.offlineResponses.where('attemptId').equals(attemptId).toArray();
    },

    async appendEvent(event): Promise<void> {
      const db = await getDexieInstance();
      await db.offlineEvents.put(event);
    },

    async listPendingEvents(): Promise<readonly StoredOfflineAttemptEventRecord[]> {
      const db = await getDexieInstance();
      const all = await db.offlineEvents.toArray();
      return all.filter(
        (e) => e.syncedAt === null && (e.rejectedAt === undefined || e.rejectedAt === null),
      );
    },

    async markEventsSynced(clientEventIds, syncedAt): Promise<void> {
      if (clientEventIds.length === 0) return;
      const db = await getDexieInstance();
      const existing = await db.offlineEvents.bulkGet([...clientEventIds]);
      const updated: StoredOfflineAttemptEventRecord[] = [];
      for (const row of existing) {
        if (row !== undefined) {
          updated.push({
            ...row,
            syncedAt,
            rejectedAt: null,
            rejectedReason: null,
          });
        }
      }
      if (updated.length > 0) {
        await db.offlineEvents.bulkPut(updated);
      }
    },

    async markEventsRejected(rejected, rejectedAt): Promise<void> {
      if (rejected.length === 0) return;
      const db = await getDexieInstance();
      const reasonById = new Map(rejected.map((r) => [r.id, r.reason]));
      const existing = await db.offlineEvents.bulkGet(rejected.map((r) => r.id));
      const updated: StoredOfflineAttemptEventRecord[] = [];
      for (const row of existing) {
        if (row !== undefined) {
          updated.push({
            ...row,
            rejectedAt,
            rejectedReason: reasonById.get(row.clientEventId) ?? 'REJECTED',
          });
        }
      }
      if (updated.length > 0) {
        await db.offlineEvents.bulkPut(updated);
      }
    },
  };
}

/**
 * In-memory storage adapter for deterministic Node tests (and fallback if IndexedDB is unavailable).
 */
export function createInMemoryOfflineStorage(): OfflineStorageAdapter & {
  readonly snapshot: () => {
    readonly packs: readonly StoredEncryptedPackRecord[];
    readonly leases: readonly StoredPackLeaseRecord[];
    readonly clockState: readonly ClockStateRecord[];
    readonly offlineAttempts: readonly StoredOfflineAttemptRecord[];
    readonly offlineResponses: readonly StoredOfflineResponseRecord[];
    readonly offlineEvents: readonly StoredOfflineAttemptEventRecord[];
  };
} {
  const packs = new Map<string, StoredEncryptedPackRecord>();
  const leases = new Map<string, StoredPackLeaseRecord>();
  const clockStates = new Map<string, ClockStateRecord>();
  const attempts = new Map<string, StoredOfflineAttemptRecord>();
  const responses = new Map<string, StoredOfflineResponseRecord>();
  const events = new Map<string, StoredOfflineAttemptEventRecord>();

  return {
    snapshot() {
      return {
        packs: Array.from(packs.values()),
        leases: Array.from(leases.values()),
        clockState: Array.from(clockStates.values()),
        offlineAttempts: Array.from(attempts.values()),
        offlineResponses: Array.from(responses.values()),
        offlineEvents: Array.from(events.values()),
      };
    },

    async putPack(record): Promise<void> {
      packs.set(record.packId, {
        ...record,
        encryptedBlob: new Uint8Array(record.encryptedBlob),
      });
    },

    async getPack(packId): Promise<StoredEncryptedPackRecord | null> {
      return packs.get(packId) ?? null;
    },

    async getLatestPackByDiscipline(disciplineId): Promise<StoredEncryptedPackRecord | null> {
      const matching = Array.from(packs.values()).filter((p) => p.disciplineId === disciplineId);
      if (matching.length === 0) return null;
      matching.sort((a, b) => b.packVersion - a.packVersion);
      return matching[0] ?? null;
    },

    async putLease(record): Promise<void> {
      leases.set(record.leaseKey, record);
    },

    async getLease(userId, packId): Promise<StoredPackLeaseRecord | null> {
      return leases.get(`${userId}:${packId}`) ?? null;
    },

    async getClockState(id): Promise<ClockStateRecord | null> {
      return clockStates.get(id) ?? null;
    },

    async putClockState(record): Promise<void> {
      clockStates.set(record.id, record);
    },

    async putAttempt(record): Promise<void> {
      attempts.set(record.attemptId, record);
    },

    async getAttempt(attemptId): Promise<StoredOfflineAttemptRecord | null> {
      return attempts.get(attemptId) ?? null;
    },

    async listAttemptsByUser(userId, disciplineId): Promise<readonly StoredOfflineAttemptRecord[]> {
      const matching = Array.from(attempts.values()).filter(
        (a) =>
          a.userId === userId && (disciplineId === undefined || a.disciplineId === disciplineId),
      );
      matching.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return matching;
    },

    async upsertResponse(record): Promise<void> {
      responses.set(record.id, record);
    },

    async listResponsesByAttempt(attemptId): Promise<readonly StoredOfflineResponseRecord[]> {
      return Array.from(responses.values()).filter((r) => r.attemptId === attemptId);
    },

    async appendEvent(event): Promise<void> {
      events.set(event.clientEventId, event);
    },

    async listPendingEvents(): Promise<readonly StoredOfflineAttemptEventRecord[]> {
      return Array.from(events.values()).filter(
        (e) => e.syncedAt === null && (e.rejectedAt === undefined || e.rejectedAt === null),
      );
    },

    async markEventsSynced(clientEventIds, syncedAt): Promise<void> {
      for (const id of clientEventIds) {
        const existing = events.get(id);
        if (existing !== undefined) {
          events.set(id, {
            ...existing,
            syncedAt,
            rejectedAt: null,
            rejectedReason: null,
          });
        }
      }
    },

    async markEventsRejected(rejected, rejectedAt): Promise<void> {
      for (const item of rejected) {
        const existing = events.get(item.id);
        if (existing !== undefined) {
          events.set(item.id, {
            ...existing,
            rejectedAt,
            rejectedReason: item.reason,
          });
        }
      }
    },
  };
}
