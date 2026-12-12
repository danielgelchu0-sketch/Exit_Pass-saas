import {
  ClientRequestError,
  type AttemptDeliveryItem,
  type AttemptQuestionOption,
  type AttemptReviewItem,
  type ExamAttemptMode,
  type ExitPassApiClient,
  type GetAttemptItemsResponse,
  type GetAttemptResultResponse,
  type ModuleBreakdownItem,
  type SaveAttemptResponsesResponse,
  type SaveResponseInput,
  type SubmitAttemptResponse,
  type SyncAttemptEventPayload,
  type SyncRejectedEvent,
  type TutorResponseFeedback,
} from './api-client.ts';
import {
  createSessionMonotonicAnchor,
  evaluateOfflineAccess,
  recordServerUtcClockSync,
  type OfflineGuardEvaluation,
  type OfflineGuardLockReason,
  type SessionMonotonicAnchor,
} from './clock-guard.ts';
import type { ActiveAttemptSession } from './exam-session.ts';
import {
  computeSha256Hex,
  decryptOfflinePackBlob,
  unwrapPackCek,
  type OfflinePackBlueprintModule,
  type OfflinePackMockExam,
  type OfflinePackPlaintext,
  type OfflinePackQuestion,
} from './offline-crypto.ts';
import type {
  OfflineAttemptEventType,
  OfflineStorageAdapter,
  StoredEncryptedPackRecord,
  StoredOfflineAttemptEventRecord,
  StoredOfflineAttemptRecord,
  StoredOfflineResponseRecord,
  StoredPackLeaseRecord,
} from './offline-db.ts';

export interface OfflinePackSummaryView {
  readonly packId: string;
  readonly disciplineId: string;
  readonly disciplineName: string;
  readonly packVersion: number;
  readonly sizeBytes: number;
  readonly downloadedAt: string;
  readonly leaseExpiresAt: string | null;
  readonly mockExams: readonly OfflinePackMockExam[];
  readonly topics: readonly OfflinePackBlueprintModule[];
  readonly questionCount: number;
}

export interface OfflineStudySnapshot {
  readonly hasPack: boolean;
  readonly pack: StoredEncryptedPackRecord | null;
  readonly lease: StoredPackLeaseRecord | null;
  readonly guard: OfflineGuardEvaluation;
  readonly unlocked: OfflinePackSummaryView | null;
  readonly recentAttempts: readonly StoredOfflineAttemptRecord[];
}

export class OfflineAccessLockedError extends Error {
  public readonly lockReason: OfflineGuardLockReason;
  public readonly userMessage: string;

  public constructor(lockReason: OfflineGuardLockReason, userMessage: string) {
    super(userMessage);
    this.name = 'OfflineAccessLockedError';
    this.lockReason = lockReason;
    this.userMessage = userMessage;
  }
}

export interface OfflineStudyDeps {
  readonly storage: OfflineStorageAdapter;
  readonly nowMs?: (() => number) | undefined;
  readonly perfNowMs?: (() => number) | undefined;
  readonly generateId?: (() => string) | undefined;
}

function defaultUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `off-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function clockStateKey(userId: string, deviceId: string): string {
  return `${userId}:${deviceId}`;
}

function cacheKey(userId: string, packId: string): string {
  return `${userId}:${packId}`;
}

export const DEFAULT_SYNC_BATCH_SIZE = 50;

export interface OfflineSyncFlushResult {
  readonly status: 'idle' | 'completed' | 'partial' | 'failed';
  readonly ackedCount: number;
  readonly rejectedCount: number;
  readonly remainingCount: number;
  readonly syncedAttemptIds: readonly string[];
  readonly rejected: readonly SyncRejectedEvent[];
  readonly errorMessage: string | null;
}

const SYNC_EVENT_ORDER: Readonly<Record<OfflineAttemptEventType, number>> = {
  ATTEMPT_STARTED: 0,
  RESPONSE_SAVED: 1,
  ATTEMPT_SUBMITTED: 2,
};

export interface OfflineStudyManager {
  clearMemoryCache(): void;
  downloadAndStorePack(input: {
    readonly apiClient: Pick<
      ExitPassApiClient,
      'listOfflinePacks' | 'downloadOfflinePack' | 'issueOfflinePackLease'
    >;
    readonly accessToken: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly disciplineId: string;
    readonly passMarkPercent?: number | undefined;
  }): Promise<{
    readonly status: 'downloaded' | 'unavailable';
    readonly snapshot: OfflineStudySnapshot;
  }>;
  refreshLeaseOnline(input: {
    readonly apiClient: Pick<ExitPassApiClient, 'issueOfflinePackLease'>;
    readonly accessToken: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly packId: string;
    readonly disciplineId: string;
    readonly passMarkPercent?: number | undefined;
  }): Promise<OfflineStudySnapshot>;
  loadOfflineSnapshot(input: {
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly disciplineId: string;
  }): Promise<OfflineStudySnapshot>;
  startOfflineAttempt(input: {
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly disciplineId: string;
    readonly mode: ExamAttemptMode;
    readonly mockExamId?: string | undefined;
    readonly blueprintModuleId?: string | undefined;
    readonly questionLimit?: number | undefined;
  }): Promise<ActiveAttemptSession>;
  getOfflineAttemptItems(input: {
    readonly attemptId: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
  }): Promise<GetAttemptItemsResponse>;
  saveOfflineAttemptResponses(input: {
    readonly attemptId: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly responses: readonly SaveResponseInput[];
  }): Promise<SaveAttemptResponsesResponse>;
  submitOfflineAttempt(input: {
    readonly attemptId: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly expired?: boolean | undefined;
  }): Promise<SubmitAttemptResponse>;
  getOfflineAttemptResult(input: {
    readonly attemptId: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
  }): Promise<GetAttemptResultResponse>;
  hasOfflineAttempt(attemptId: string): Promise<boolean>;
  flushPendingAttempts(input: {
    readonly apiClient: Pick<ExitPassApiClient, 'syncAttempts'>;
    readonly accessToken: string;
    readonly userId: string;
    readonly deviceId: string;
    readonly batchSize?: number | undefined;
  }): Promise<OfflineSyncFlushResult>;
}

/**
 * Coordinates encrypted offline pack downloads, device-bound leases, volatile in-memory
 * per-item decryption, clock-tamper verification, and offline Exam/Practice attempts.
 */
export function createOfflineStudyManager(deps: OfflineStudyDeps): OfflineStudyManager {
  const nowMsFn = deps.nowMs ?? ((): number => Date.now());
  const perfNowMsFn =
    deps.perfNowMs ?? ((): number => (typeof performance !== 'undefined' ? performance.now() : 0));
  const generateId = deps.generateId ?? defaultUuid;

  // Volatile in-memory decrypted packs only (never persisted to IndexedDB/localStorage).
  const decryptedCache = new Map<string, OfflinePackPlaintext>();
  let sessionAnchor: SessionMonotonicAnchor | null = null;
  let activeFlushPromise: Promise<OfflineSyncFlushResult> | null = null;

  async function decryptInMemory(input: {
    readonly pack: StoredEncryptedPackRecord;
    readonly lease: StoredPackLeaseRecord;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
  }): Promise<OfflinePackPlaintext> {
    const key = cacheKey(input.userId, input.pack.packId);
    const cached = decryptedCache.get(key);
    if (cached !== undefined && cached.packVersion === input.pack.packVersion) {
      return cached;
    }

    const packCek = await unwrapPackCek({
      wrappedCek: input.lease.wrappedCek,
      userId: input.userId,
      deviceId: input.deviceId,
      deviceFingerprint: input.deviceFingerprint,
      packId: input.pack.packId,
      expiresAt: input.lease.expiresAt,
    });

    const plaintext = await decryptOfflinePackBlob(input.pack.encryptedBlob, packCek, {
      packId: input.pack.packId,
      disciplineId: input.pack.disciplineId,
      packVersion: input.pack.packVersion,
    });
    packCek.fill(0);
    decryptedCache.set(key, plaintext);
    return plaintext;
  }

  function buildSummaryView(
    pack: StoredEncryptedPackRecord,
    lease: StoredPackLeaseRecord | null,
    plaintext: OfflinePackPlaintext,
  ): OfflinePackSummaryView {
    return {
      packId: pack.packId,
      disciplineId: pack.disciplineId,
      disciplineName: plaintext.disciplineName,
      packVersion: pack.packVersion,
      sizeBytes: pack.sizeBytes,
      downloadedAt: pack.downloadedAt,
      leaseExpiresAt: lease?.expiresAt ?? null,
      mockExams: plaintext.mockExams,
      topics: [...(plaintext.blueprint?.modules ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
      questionCount: plaintext.questions.length,
    };
  }

  async function evaluateAndPersistClock(input: {
    readonly userId: string;
    readonly deviceId: string;
    readonly lease: StoredPackLeaseRecord | null;
  }): Promise<OfflineGuardEvaluation> {
    const clockId = clockStateKey(input.userId, input.deviceId);
    const clockState = await deps.storage.getClockState(clockId);
    const deviceNowMs = nowMsFn();
    const perfNowMs = perfNowMsFn();

    if (sessionAnchor === null) {
      sessionAnchor = createSessionMonotonicAnchor({
        clockState,
        deviceNowMs,
        perfNowMs,
      });
    }

    const guard = evaluateOfflineAccess({
      lease: input.lease,
      clockState,
      deviceNowMs,
      sessionAnchor,
      currentPerfMs: perfNowMs,
    });

    if (guard.nextClockState !== null) {
      await deps.storage.putClockState({
        ...guard.nextClockState,
        id: clockId,
      });
    }

    return guard;
  }

  async function loadOfflineSnapshot(input: {
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
    readonly disciplineId: string;
  }): Promise<OfflineStudySnapshot> {
    const pack = await deps.storage.getLatestPackByDiscipline(input.disciplineId);
    const recentAttempts = await deps.storage.listAttemptsByUser(input.userId, input.disciplineId);

    if (pack === null) {
      const guard = await evaluateAndPersistClock({
        userId: input.userId,
        deviceId: input.deviceId,
        lease: null,
      });
      return {
        hasPack: false,
        pack: null,
        lease: null,
        guard,
        unlocked: null,
        recentAttempts,
      };
    }

    const lease = await deps.storage.getLease(input.userId, pack.packId);
    const guard = await evaluateAndPersistClock({
      userId: input.userId,
      deviceId: input.deviceId,
      lease,
    });

    if (!guard.allowed || lease === null) {
      decryptedCache.delete(cacheKey(input.userId, pack.packId));
      return {
        hasPack: true,
        pack,
        lease,
        guard,
        unlocked: null,
        recentAttempts,
      };
    }

    try {
      const plaintext = await decryptInMemory({
        pack,
        lease,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });
      return {
        hasPack: true,
        pack,
        lease,
        guard,
        unlocked: buildSummaryView(pack, lease, plaintext),
        recentAttempts,
      };
    } catch {
      decryptedCache.delete(cacheKey(input.userId, pack.packId));
      return {
        hasPack: true,
        pack,
        lease,
        guard: {
          allowed: false,
          lockReason: 'no_lease',
          userMessage: 'Connect to the internet to refresh your offline study pack.',
          effectiveNowMs: guard.effectiveNowMs,
          nextClockState: guard.nextClockState,
        },
        unlocked: null,
        recentAttempts,
      };
    }
  }

  function questionLookupMap(plaintext: OfflinePackPlaintext): Map<string, OfflinePackQuestion> {
    const map = new Map<string, OfflinePackQuestion>();
    for (const q of plaintext.questions) {
      map.set(q.id, q);
    }
    return map;
  }

  function toDeliveryItem(input: {
    readonly question: OfflinePackQuestion;
    readonly sortOrder: number;
    readonly response: StoredOfflineResponseRecord | undefined;
    readonly mode: ExamAttemptMode;
  }): AttemptDeliveryItem {
    const selectedOptionId = input.response?.selectedOptionId ?? null;
    const includeTutorAnswer = input.mode === 'TUTOR' && selectedOptionId !== null;

    const options: AttemptQuestionOption[] = input.question.options.map((opt) => ({
      id: opt.id,
      optionIndex: opt.optionIndex,
      label: opt.label,
      bodyMarkdown: opt.bodyMarkdown,
      bodyRenderedHtml: opt.bodyRenderedHtml,
      ...(includeTutorAnswer ? { isCorrect: opt.isCorrect } : {}),
    }));

    return {
      questionId: input.question.id,
      sortOrder: input.sortOrder,
      blueprintModuleId: input.question.blueprintModuleId,
      versionNumber: input.question.versionNumber,
      stemMarkdown: input.question.stemMarkdown,
      stemRenderedHtml: input.question.stemRenderedHtml,
      mediaObjectKey: input.question.mediaObjectKey,
      mediaAltText: input.question.mediaAltText,
      selectedOptionId,
      isFlagged: input.response?.isFlagged ?? false,
      options,
      ...(includeTutorAnswer ? { explanation: input.question.explanation } : {}),
    };
  }

  async function requirePackForAttempt(input: {
    readonly attempt: StoredOfflineAttemptRecord;
    readonly userId: string;
    readonly deviceId: string;
    readonly deviceFingerprint: string;
  }): Promise<OfflinePackPlaintext> {
    const pack = await deps.storage.getPack(input.attempt.packId);
    const lease = await deps.storage.getLease(input.userId, input.attempt.packId);
    if (pack === null || lease === null) {
      throw new OfflineAccessLockedError(
        'no_lease',
        'Connect to the internet to refresh your offline study pack.',
      );
    }
    return decryptInMemory({
      pack,
      lease,
      userId: input.userId,
      deviceId: input.deviceId,
      deviceFingerprint: input.deviceFingerprint,
    });
  }

  return {
    clearMemoryCache(): void {
      decryptedCache.clear();
      sessionAnchor = null;
    },

    async downloadAndStorePack(input): Promise<{
      readonly status: 'downloaded' | 'unavailable';
      readonly snapshot: OfflineStudySnapshot;
    }> {
      const manifest = await input.apiClient.listOfflinePacks(
        input.accessToken,
        input.disciplineId,
      );
      if (manifest.packs.length === 0) {
        const snapshot = await loadOfflineSnapshot({
          userId: input.userId,
          deviceId: input.deviceId,
          deviceFingerprint: input.deviceFingerprint,
          disciplineId: input.disciplineId,
        });
        return { status: 'unavailable', snapshot };
      }

      const sortedManifest = [...manifest.packs].sort((a, b) => b.packVersion - a.packVersion);
      const target = sortedManifest[0];
      if (target === undefined) {
        const snapshot = await loadOfflineSnapshot({
          userId: input.userId,
          deviceId: input.deviceId,
          deviceFingerprint: input.deviceFingerprint,
          disciplineId: input.disciplineId,
        });
        return { status: 'unavailable', snapshot };
      }

      const encryptedBlob = await input.apiClient.downloadOfflinePack(
        input.accessToken,
        target.downloadUrl,
      );
      const actualChecksum = await computeSha256Hex(encryptedBlob);
      if (actualChecksum !== target.sha256Checksum.toLowerCase()) {
        throw new Error('Downloaded study pack could not be verified. Please try again.');
      }

      const leaseRes = await input.apiClient.issueOfflinePackLease(
        input.accessToken,
        target.packId,
        input.deviceId,
      );

      const packCek = await unwrapPackCek({
        wrappedCek: leaseRes.wrappedCek,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
        packId: target.packId,
        expiresAt: leaseRes.expiresAt,
      });

      const plaintext = await decryptOfflinePackBlob(encryptedBlob, packCek, {
        packId: target.packId,
        disciplineId: input.disciplineId,
        packVersion: target.packVersion,
      });
      packCek.fill(0);

      const clockId = clockStateKey(input.userId, input.deviceId);
      const prevClock = await deps.storage.getClockState(clockId);
      const deviceNowMs = nowMsFn();
      const nextClock = recordServerUtcClockSync({
        id: clockId,
        previous: prevClock,
        serverUtcIso: leaseRes.serverUtc,
        deviceNowMs,
      });
      await deps.storage.putClockState(nextClock);
      sessionAnchor = createSessionMonotonicAnchor({
        serverUtcMs: Date.parse(leaseRes.serverUtc),
        clockState: nextClock,
        deviceNowMs,
        perfNowMs: perfNowMsFn(),
      });

      const packRecord: StoredEncryptedPackRecord = {
        packId: target.packId,
        disciplineId: input.disciplineId,
        disciplineCode: plaintext.disciplineCode,
        disciplineName: plaintext.disciplineName,
        packVersion: target.packVersion,
        sizeBytes: encryptedBlob.byteLength,
        sha256Checksum: actualChecksum,
        downloadedAt: leaseRes.serverUtc,
        encryptedBlob,
      };
      await deps.storage.putPack(packRecord);

      const leaseRecord: StoredPackLeaseRecord = {
        leaseKey: cacheKey(input.userId, target.packId),
        leaseId: leaseRes.leaseId,
        userId: input.userId,
        deviceId: input.deviceId,
        packId: target.packId,
        disciplineId: input.disciplineId,
        wrappedCek: leaseRes.wrappedCek,
        expiresAt: leaseRes.expiresAt,
        serverUtc: leaseRes.serverUtc,
        entitlementValidUntil: leaseRes.entitlementValidUntil,
        passMarkPercent: input.passMarkPercent ?? 50,
        issuedAt: leaseRes.serverUtc,
      };
      await deps.storage.putLease(leaseRecord);

      decryptedCache.set(cacheKey(input.userId, target.packId), plaintext);

      const snapshot = await loadOfflineSnapshot({
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
        disciplineId: input.disciplineId,
      });
      return { status: 'downloaded', snapshot };
    },

    async refreshLeaseOnline(input): Promise<OfflineStudySnapshot> {
      const leaseRes = await input.apiClient.issueOfflinePackLease(
        input.accessToken,
        input.packId,
        input.deviceId,
      );

      const pack = await deps.storage.getPack(input.packId);
      if (pack !== null) {
        const cek = await unwrapPackCek({
          wrappedCek: leaseRes.wrappedCek,
          userId: input.userId,
          deviceId: input.deviceId,
          deviceFingerprint: input.deviceFingerprint,
          packId: input.packId,
          expiresAt: leaseRes.expiresAt,
        });
        cek.fill(0);

        const prevLease = await deps.storage.getLease(input.userId, input.packId);
        await deps.storage.putLease({
          leaseKey: cacheKey(input.userId, input.packId),
          leaseId: leaseRes.leaseId,
          userId: input.userId,
          deviceId: input.deviceId,
          packId: input.packId,
          disciplineId: input.disciplineId,
          wrappedCek: leaseRes.wrappedCek,
          expiresAt: leaseRes.expiresAt,
          serverUtc: leaseRes.serverUtc,
          entitlementValidUntil: leaseRes.entitlementValidUntil,
          passMarkPercent: input.passMarkPercent ?? prevLease?.passMarkPercent ?? 50,
          issuedAt: leaseRes.serverUtc,
        });
      }

      const clockId = clockStateKey(input.userId, input.deviceId);
      const prevClock = await deps.storage.getClockState(clockId);
      const deviceNowMs = nowMsFn();
      const nextClock = recordServerUtcClockSync({
        id: clockId,
        previous: prevClock,
        serverUtcIso: leaseRes.serverUtc,
        deviceNowMs,
      });
      await deps.storage.putClockState(nextClock);
      sessionAnchor = createSessionMonotonicAnchor({
        serverUtcMs: Date.parse(leaseRes.serverUtc),
        clockState: nextClock,
        deviceNowMs,
        perfNowMs: perfNowMsFn(),
      });

      return loadOfflineSnapshot({
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
        disciplineId: input.disciplineId,
      });
    },

    loadOfflineSnapshot,

    async startOfflineAttempt(input): Promise<ActiveAttemptSession> {
      const snapshot = await loadOfflineSnapshot({
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
        disciplineId: input.disciplineId,
      });

      if (!snapshot.guard.allowed || snapshot.pack === null || snapshot.lease === null) {
        throw new OfflineAccessLockedError(
          snapshot.guard.lockReason ?? 'no_lease',
          snapshot.guard.userMessage ??
            'Connect to the internet to unlock offline study for this department.',
        );
      }

      const plaintext = await decryptInMemory({
        pack: snapshot.pack,
        lease: snapshot.lease,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });

      let questionIds: string[] = [];
      let title = input.mode === 'TIMED' ? 'Offline Timed Mock' : 'Offline Practice';
      let expiresAt: string | null = null;
      const startedMs = snapshot.guard.effectiveNowMs;
      const startedAt = new Date(startedMs).toISOString();

      if (input.mockExamId !== undefined) {
        const mockExam = plaintext.mockExams.find((m) => m.id === input.mockExamId);
        if (mockExam === undefined) {
          throw new Error('Could not find that offline exam in your downloaded pack.');
        }
        const sortedItems = [...mockExam.items].sort((a, b) => a.sortOrder - b.sortOrder);
        questionIds = sortedItems.map((i) => i.questionId);
        title = input.mode === 'TIMED' ? mockExam.title : `${mockExam.title} (Practice)`;
        if (input.mode === 'TIMED') {
          expiresAt = new Date(startedMs + mockExam.durationMinutes * 60_000).toISOString();
        }
      } else {
        let filtered = plaintext.questions;
        if (input.blueprintModuleId !== undefined) {
          filtered = filtered.filter((q) => q.blueprintModuleId === input.blueprintModuleId);
          const topic = plaintext.blueprint?.modules.find((m) => m.id === input.blueprintModuleId);
          title = topic !== undefined ? `Topic: ${topic.title}` : 'Topic Practice';
        }
        if (input.questionLimit !== undefined && input.questionLimit > 0) {
          filtered = filtered.slice(0, input.questionLimit);
        }
        questionIds = filtered.map((q) => q.id);
        if (input.mode === 'TIMED') {
          const durationMin = Math.max(15, questionIds.length * 2);
          expiresAt = new Date(startedMs + durationMin * 60_000).toISOString();
        }
      }

      if (questionIds.length === 0) {
        throw new Error('No questions are available in this topic yet.');
      }

      const attemptId = generateId();
      const attemptRecord: StoredOfflineAttemptRecord = {
        attemptId,
        userId: input.userId,
        disciplineId: input.disciplineId,
        packId: snapshot.pack.packId,
        mockExamId: input.mockExamId ?? null,
        blueprintModuleId: input.blueprintModuleId ?? null,
        title,
        mode: input.mode,
        status: 'IN_PROGRESS',
        startedAt,
        expiresAt,
        submittedAt: null,
        passMarkPercent: snapshot.lease.passMarkPercent,
        questionIds,
        scoreCorrect: null,
        scoreTotal: null,
        scorePercent: null,
        passed: null,
        syncStatus: 'PENDING',
        createdAt: startedAt,
      };
      await deps.storage.putAttempt(attemptRecord);

      await deps.storage.appendEvent({
        clientEventId: generateId(),
        attemptId,
        deviceId: input.deviceId,
        eventType: 'ATTEMPT_STARTED',
        payload: {
          disciplineId: input.disciplineId,
          packId: snapshot.pack.packId,
          mockExamId: input.mockExamId ?? null,
          blueprintModuleId: input.blueprintModuleId ?? null,
          mode: input.mode,
          questionIds,
          startedAt,
          expiresAt,
        },
        clientOccurredAt: startedAt,
        syncedAt: null,
      });

      return {
        attemptId,
        mode: input.mode,
        startedAt,
        expiresAt,
        title,
        isOffline: true,
        packId: snapshot.pack.packId,
        disciplineId: input.disciplineId,
      };
    },

    async getOfflineAttemptItems(input): Promise<GetAttemptItemsResponse> {
      const attempt = await deps.storage.getAttempt(input.attemptId);
      if (attempt === null || attempt.userId !== input.userId) {
        throw new Error('Offline exam session could not be found.');
      }

      const plaintext = await requirePackForAttempt({
        attempt,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });

      const qMap = questionLookupMap(plaintext);
      const responses = await deps.storage.listResponsesByAttempt(attempt.attemptId);
      const respMap = new Map<string, StoredOfflineResponseRecord>();
      for (const r of responses) {
        respMap.set(r.questionId, r);
      }

      const items: AttemptDeliveryItem[] = [];
      attempt.questionIds.forEach((qid, idx) => {
        const question = qMap.get(qid);
        if (question !== undefined) {
          items.push(
            toDeliveryItem({
              question,
              sortOrder: idx + 1,
              response: respMap.get(qid),
              mode: attempt.mode,
            }),
          );
        }
      });

      return {
        attemptId: attempt.attemptId,
        mode: attempt.mode,
        status: attempt.status,
        totalCount: items.length,
        offset: 0,
        limit: items.length,
        items,
      };
    },

    async saveOfflineAttemptResponses(input): Promise<SaveAttemptResponsesResponse> {
      const attempt = await deps.storage.getAttempt(input.attemptId);
      if (attempt === null || attempt.userId !== input.userId) {
        throw new Error('Offline exam session could not be found.');
      }
      if (attempt.status !== 'IN_PROGRESS') {
        throw new Error('This exam is already finished.');
      }

      const lease = await deps.storage.getLease(input.userId, attempt.packId);
      const guard = await evaluateAndPersistClock({
        userId: input.userId,
        deviceId: input.deviceId,
        lease,
      });
      const nowIso = new Date(guard.effectiveNowMs).toISOString();

      const plaintext = await requirePackForAttempt({
        attempt,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });
      const qMap = questionLookupMap(plaintext);
      const existingResponses = await deps.storage.listResponsesByAttempt(attempt.attemptId);
      const existingMap = new Map<string, StoredOfflineResponseRecord>();
      for (const r of existingResponses) {
        existingMap.set(r.questionId, r);
      }

      const feedback: TutorResponseFeedback[] = [];
      let savedCount = 0;

      for (const resp of input.responses) {
        const question = qMap.get(resp.questionId);
        if (question === undefined) {
          continue;
        }
        const prev = existingMap.get(resp.questionId);
        const selectedOptionId =
          resp.selectedOptionId !== undefined
            ? resp.selectedOptionId
            : (prev?.selectedOptionId ?? null);
        const isFlagged =
          resp.isFlagged !== undefined ? resp.isFlagged : (prev?.isFlagged ?? false);
        const timeSpentSeconds =
          resp.timeSpentSeconds !== undefined
            ? resp.timeSpentSeconds
            : (prev?.timeSpentSeconds ?? 0);

        const stored: StoredOfflineResponseRecord = {
          id: `${attempt.attemptId}:${resp.questionId}`,
          attemptId: attempt.attemptId,
          questionId: resp.questionId,
          questionVersion: question.versionNumber,
          selectedOptionId,
          isFlagged,
          timeSpentSeconds,
          updatedAt: nowIso,
        };
        await deps.storage.upsertResponse(stored);
        existingMap.set(resp.questionId, stored);
        savedCount += 1;

        await deps.storage.appendEvent({
          clientEventId: generateId(),
          attemptId: attempt.attemptId,
          deviceId: input.deviceId,
          eventType: 'RESPONSE_SAVED',
          payload: {
            questionId: resp.questionId,
            questionVersion: question.versionNumber,
            selectedOptionId,
            isFlagged,
            timeSpentSeconds,
          },
          clientOccurredAt: nowIso,
          syncedAt: null,
        });

        if (attempt.mode === 'TUTOR' && selectedOptionId !== null) {
          const correctOption = question.options.find((o) => o.isCorrect);
          const selectedOption = question.options.find((o) => o.id === selectedOptionId);
          feedback.push({
            questionId: question.id,
            selectedOptionId,
            isCorrect: selectedOption?.isCorrect ?? false,
            correctOptionId: correctOption?.id ?? null,
            explanation: question.explanation,
          });
        }
      }

      return {
        savedCount,
        serverTime: nowIso,
        ...(attempt.mode === 'TUTOR' ? { feedback } : {}),
      };
    },

    async submitOfflineAttempt(input): Promise<SubmitAttemptResponse> {
      const attempt = await deps.storage.getAttempt(input.attemptId);
      if (attempt === null || attempt.userId !== input.userId) {
        throw new Error('Offline exam session could not be found.');
      }

      if (
        attempt.status !== 'IN_PROGRESS' &&
        attempt.scoreCorrect !== null &&
        attempt.scoreTotal !== null &&
        attempt.scorePercent !== null &&
        attempt.passed !== null
      ) {
        return {
          attemptId: attempt.attemptId,
          status: attempt.status,
          scoreCorrect: attempt.scoreCorrect,
          scoreTotal: attempt.scoreTotal,
          scorePercent: attempt.scorePercent,
          passMarkPercent: attempt.passMarkPercent,
          passed: attempt.passed,
        };
      }

      const plaintext = await requirePackForAttempt({
        attempt,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });
      const qMap = questionLookupMap(plaintext);
      const responses = await deps.storage.listResponsesByAttempt(attempt.attemptId);
      const respMap = new Map<string, StoredOfflineResponseRecord>();
      for (const r of responses) {
        respMap.set(r.questionId, r);
      }

      let scoreCorrect = 0;
      const scoreTotal = attempt.questionIds.length;
      for (const qid of attempt.questionIds) {
        const question = qMap.get(qid);
        const resp = respMap.get(qid);
        if (question === undefined || resp?.selectedOptionId == null) {
          continue;
        }
        const correctOption = question.options.find((o) => o.isCorrect);
        if (correctOption !== undefined && resp.selectedOptionId === correctOption.id) {
          scoreCorrect += 1;
        }
      }

      const scorePercent = scoreTotal === 0 ? 0 : Math.round((scoreCorrect / scoreTotal) * 100);
      const passed = scorePercent >= attempt.passMarkPercent;
      const lease = await deps.storage.getLease(input.userId, attempt.packId);
      const guard = await evaluateAndPersistClock({
        userId: input.userId,
        deviceId: input.deviceId,
        lease,
      });
      const submittedAt = new Date(guard.effectiveNowMs).toISOString();
      const nextStatus = input.expired === true ? 'EXPIRED_SUBMITTED' : 'SUBMITTED';

      await deps.storage.putAttempt({
        ...attempt,
        status: nextStatus,
        submittedAt,
        scoreCorrect,
        scoreTotal,
        scorePercent,
        passed,
      });

      await deps.storage.appendEvent({
        clientEventId: generateId(),
        attemptId: attempt.attemptId,
        deviceId: input.deviceId,
        eventType: 'ATTEMPT_SUBMITTED',
        payload: {
          status: nextStatus,
          submittedAt,
        },
        clientOccurredAt: submittedAt,
        syncedAt: null,
      });

      return {
        attemptId: attempt.attemptId,
        status: nextStatus,
        scoreCorrect,
        scoreTotal,
        scorePercent,
        passMarkPercent: attempt.passMarkPercent,
        passed,
      };
    },

    async getOfflineAttemptResult(input): Promise<GetAttemptResultResponse> {
      const attempt = await deps.storage.getAttempt(input.attemptId);
      if (attempt === null || attempt.userId !== input.userId) {
        throw new Error('Offline exam result could not be found.');
      }

      const plaintext = await requirePackForAttempt({
        attempt,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: input.deviceFingerprint,
      });
      const qMap = questionLookupMap(plaintext);
      const moduleMap = new Map<string, OfflinePackBlueprintModule>();
      for (const m of plaintext.blueprint?.modules ?? []) {
        moduleMap.set(m.id, m);
      }

      const responses = await deps.storage.listResponsesByAttempt(attempt.attemptId);
      const respMap = new Map<string, StoredOfflineResponseRecord>();
      for (const r of responses) {
        respMap.set(r.questionId, r);
      }

      const moduleAgg = new Map<string, { total: number; correct: number }>();
      const itemsWithRationales: AttemptReviewItem[] = [];
      let computedCorrect = 0;

      attempt.questionIds.forEach((qid, idx) => {
        const question = qMap.get(qid);
        if (question === undefined) return;
        const resp = respMap.get(qid);
        const correctOption = question.options.find((o) => o.isCorrect);
        const selectedOptionId = resp?.selectedOptionId ?? null;
        const isCorrect =
          selectedOptionId !== null &&
          correctOption !== undefined &&
          selectedOptionId === correctOption.id;

        if (isCorrect) {
          computedCorrect += 1;
        }

        const prevAgg = moduleAgg.get(question.blueprintModuleId) ?? { total: 0, correct: 0 };
        moduleAgg.set(question.blueprintModuleId, {
          total: prevAgg.total + 1,
          correct: prevAgg.correct + (isCorrect ? 1 : 0),
        });

        itemsWithRationales.push({
          questionId: question.id,
          sortOrder: idx + 1,
          blueprintModuleId: question.blueprintModuleId,
          versionNumber: question.versionNumber,
          stemMarkdown: question.stemMarkdown,
          stemRenderedHtml: question.stemRenderedHtml,
          mediaObjectKey: question.mediaObjectKey,
          mediaAltText: question.mediaAltText,
          selectedOptionId,
          correctOptionId: correctOption?.id ?? null,
          isCorrect,
          isFlagged: resp?.isFlagged ?? false,
          timeSpentSeconds: resp?.timeSpentSeconds ?? 0,
          options: question.options.map((o) => ({
            id: o.id,
            optionIndex: o.optionIndex,
            label: o.label,
            bodyMarkdown: o.bodyMarkdown,
            bodyRenderedHtml: o.bodyRenderedHtml,
            isCorrect: o.isCorrect,
          })),
          explanation: question.explanation,
        });
      });

      const scoreTotal = attempt.scoreTotal ?? itemsWithRationales.length;
      const scoreCorrect = attempt.scoreCorrect ?? computedCorrect;
      const scorePercent =
        attempt.scorePercent ??
        (scoreTotal === 0 ? 0 : Math.round((scoreCorrect / scoreTotal) * 100));
      const passed = attempt.passed ?? scorePercent >= attempt.passMarkPercent;

      const moduleBreakdown: ModuleBreakdownItem[] = Array.from(moduleAgg.entries())
        .map(([moduleId, counts]) => {
          const mod = moduleMap.get(moduleId);
          return {
            sortOrder: mod?.sortOrder ?? 999,
            item: {
              blueprintModuleId: moduleId,
              code: mod?.code ?? 'TOPIC',
              title: mod?.title ?? 'Topic',
              amharicTitle: mod?.amharicTitle ?? null,
              totalCount: counts.total,
              correctCount: counts.correct,
              accuracyPercent:
                counts.total === 0 ? 0 : Math.round((counts.correct / counts.total) * 100),
            },
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((entry) => entry.item);

      return {
        attempt: {
          id: attempt.attemptId,
          mode: attempt.mode,
          status: attempt.status,
          verificationStatus: 'UNVERIFIED_OFFLINE',
          startedAt: attempt.startedAt,
          expiresAt: attempt.expiresAt,
          submittedAt: attempt.submittedAt,
          scoreCorrect,
          scoreTotal,
          scorePercent,
        },
        passed,
        passMarkPercent: attempt.passMarkPercent,
        moduleBreakdown,
        itemsWithRationales,
      };
    },

    async hasOfflineAttempt(attemptId): Promise<boolean> {
      const existing = await deps.storage.getAttempt(attemptId);
      return existing !== null;
    },

    async flushPendingAttempts(input): Promise<OfflineSyncFlushResult> {
      if (activeFlushPromise !== null) {
        return activeFlushPromise;
      }

      const runFlush = async (): Promise<OfflineSyncFlushResult> => {
        const userAttempts = await deps.storage.listAttemptsByUser(input.userId);
        const attemptById = new Map(userAttempts.map((a) => [a.attemptId, a]));

        const allPending = await deps.storage.listPendingEvents();
        const readyToFlush: StoredOfflineAttemptEventRecord[] = allPending.filter((ev) => {
          const attempt = attemptById.get(ev.attemptId);
          return attempt !== undefined && attempt.status !== 'IN_PROGRESS';
        });

        if (readyToFlush.length === 0) {
          return {
            status: 'idle',
            ackedCount: 0,
            rejectedCount: 0,
            remainingCount: 0,
            syncedAttemptIds: [],
            rejected: [],
            errorMessage: null,
          };
        }

        readyToFlush.sort((a, b) => {
          const timeDiff = Date.parse(a.clientOccurredAt) - Date.parse(b.clientOccurredAt);
          if (timeDiff !== 0) return timeDiff;
          return SYNC_EVENT_ORDER[a.eventType] - SYNC_EVENT_ORDER[b.eventType];
        });

        const batchSize = Math.min(200, Math.max(1, input.batchSize ?? DEFAULT_SYNC_BATCH_SIZE));
        let ackedCount = 0;
        let rejectedCount = 0;
        const allRejected: SyncRejectedEvent[] = [];
        const attemptIdByEventId = new Map(
          readyToFlush.map((ev) => [ev.clientEventId, ev.attemptId]),
        );
        const rejectedAttemptIds = new Set<string>();
        const touchedAttemptIds = new Set<string>();
        let errorMessage: string | null = null;

        for (let i = 0; i < readyToFlush.length; i += batchSize) {
          const chunk = readyToFlush.slice(i, i + batchSize);
          const payloadEvents: SyncAttemptEventPayload[] = chunk.map((ev) => ({
            clientEventId: ev.clientEventId,
            attemptId: ev.attemptId,
            eventType: ev.eventType,
            payload: ev.payload,
            clientOccurredAt: ev.clientOccurredAt,
          }));

          try {
            const response = await input.apiClient.syncAttempts(input.accessToken, {
              deviceId: input.deviceId,
              events: payloadEvents,
            });
            const syncTimeIso = new Date(nowMsFn()).toISOString();

            if (response.ackedIds.length > 0) {
              await deps.storage.markEventsSynced(response.ackedIds, syncTimeIso);
              ackedCount += response.ackedIds.length;
              for (const eventId of response.ackedIds) {
                const aid = attemptIdByEventId.get(eventId);
                if (aid !== undefined) {
                  touchedAttemptIds.add(aid);
                }
              }
            }

            if (response.rejected.length > 0) {
              await deps.storage.markEventsRejected(response.rejected, syncTimeIso);
              rejectedCount += response.rejected.length;
              allRejected.push(...response.rejected);
              for (const rej of response.rejected) {
                const aid = attemptIdByEventId.get(rej.id);
                if (aid !== undefined) {
                  rejectedAttemptIds.add(aid);
                }
              }
            }
          } catch (err: unknown) {
            if (err instanceof ClientRequestError && err.requiresReauth) {
              throw err;
            }
            errorMessage =
              err instanceof ClientRequestError
                ? err.userMessage
                : 'Connection is slow. Your offline results will sync automatically when you are back online.';
            break;
          }
        }

        const remainingAfter = await deps.storage.listPendingEvents();
        const remainingForCompleted = remainingAfter.filter((ev) => {
          const attempt = attemptById.get(ev.attemptId);
          return attempt !== undefined && attempt.status !== 'IN_PROGRESS';
        });
        const attemptsWithPending = new Set(remainingForCompleted.map((ev) => ev.attemptId));

        const syncedAttemptIds: string[] = [];
        for (const attemptId of touchedAttemptIds) {
          if (attemptsWithPending.has(attemptId) || rejectedAttemptIds.has(attemptId)) {
            continue;
          }
          const attempt = attemptById.get(attemptId);
          if (attempt !== undefined && attempt.status !== 'IN_PROGRESS') {
            if (attempt.syncStatus !== 'SYNCED') {
              await deps.storage.putAttempt({
                ...attempt,
                syncStatus: 'SYNCED',
              });
            }
            syncedAttemptIds.push(attemptId);
          }
        }

        const status: OfflineSyncFlushResult['status'] =
          errorMessage === null
            ? 'completed'
            : ackedCount > 0 || rejectedCount > 0
              ? 'partial'
              : 'failed';

        return {
          status,
          ackedCount,
          rejectedCount,
          remainingCount: remainingForCompleted.length,
          syncedAttemptIds,
          rejected: allRejected,
          errorMessage,
        };
      };

      activeFlushPromise = runFlush().finally(() => {
        activeFlushPromise = null;
      });
      return activeFlushPromise;
    },
  };
}
