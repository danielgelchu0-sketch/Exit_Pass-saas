import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClientRequestError } from './api-client.ts';
import type { OfflinePackPlaintext } from './offline-crypto.ts';
import { createInMemoryOfflineStorage } from './offline-db.ts';
import { createOfflineStudyManager, OfflineAccessLockedError } from './offline-study.ts';
import {
  testDerivePackCek,
  testEncryptOfflinePackPayload,
  testSha256Hex,
  testWrapCekForDevice,
} from './test-pack-fixture.ts';

const MASTER_KEY = 'test-offline-study-master-key-0123456789abcdef';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_FP = 'web-fp-offline-study-01';
const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const PACK_ID = '44444444-4444-4444-8444-444444444444';
const MOD_OS_ID = '55555555-5555-4555-8555-555555555551';
const MOD_DB_ID = '55555555-5555-4555-8555-555555555552';
const SECRET_RATIONALE = 'UNIQUE_SECRET_EXPLANATION_STRING_NEVER_AT_REST';

function buildPackFixtures(nowIso: string) {
  const payload: OfflinePackPlaintext = {
    formatVersion: 1,
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    disciplineCode: 'CS',
    disciplineName: 'Computer Science',
    packVersion: 1,
    builtAt: nowIso,
    blueprint: {
      id: 'bp-1',
      versionNumber: 1,
      modules: [
        {
          id: MOD_OS_ID,
          code: 'OS',
          title: 'Operating Systems',
          amharicTitle: null,
          weightPercent: 50,
          sortOrder: 1,
        },
        {
          id: MOD_DB_ID,
          code: 'DB',
          title: 'Databases',
          amharicTitle: null,
          weightPercent: 50,
          sortOrder: 2,
        },
      ],
    },
    mockExams: [
      {
        id: 'mock-offline-1',
        blueprintId: 'bp-1',
        title: 'Offline Mock 1',
        isFreeEligible: false,
        durationMinutes: 60,
        questionCount: 2,
        items: [
          { questionId: 'q-1', sortOrder: 1 },
          { questionId: 'q-2', sortOrder: 2 },
        ],
      },
    ],
    questions: [
      {
        id: 'q-1',
        blueprintModuleId: MOD_OS_ID,
        versionNumber: 1,
        stemMarkdown: 'What prevents starvation in priority scheduling?',
        stemRenderedHtml: null,
        mediaObjectKey: null,
        mediaAltText: null,
        options: [
          {
            id: 'q1-a',
            optionIndex: 0,
            label: 'A',
            bodyMarkdown: 'Aging',
            bodyRenderedHtml: null,
            isCorrect: true,
          },
          {
            id: 'q1-b',
            optionIndex: 1,
            label: 'B',
            bodyMarkdown: 'Thrashing',
            bodyRenderedHtml: null,
            isCorrect: false,
          },
        ],
        explanation: {
          rationaleMarkdown: SECRET_RATIONALE,
          rationaleHtml: null,
          amharicConceptNotes: null,
        },
      },
      {
        id: 'q-2',
        blueprintModuleId: MOD_DB_ID,
        versionNumber: 1,
        stemMarkdown: 'Which property ensures all-or-nothing transaction execution?',
        stemRenderedHtml: null,
        mediaObjectKey: null,
        mediaAltText: null,
        options: [
          {
            id: 'q2-a',
            optionIndex: 0,
            label: 'A',
            bodyMarkdown: 'Isolation',
            bodyRenderedHtml: null,
            isCorrect: false,
          },
          {
            id: 'q2-b',
            optionIndex: 1,
            label: 'B',
            bodyMarkdown: 'Atomicity',
            bodyRenderedHtml: null,
            isCorrect: true,
          },
        ],
        explanation: {
          rationaleMarkdown: 'Atomicity guarantees all operations succeed or none apply.',
          rationaleHtml: null,
          amharicConceptNotes: null,
        },
      },
    ],
  };

  const cek = testDerivePackCek(MASTER_KEY, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  const encryptedBlob = testEncryptOfflinePackPayload(payload, cek);
  const checksum = testSha256Hex(encryptedBlob);
  const expiresAt = new Date(Date.parse(nowIso) + 7 * 24 * 60 * 60 * 1000).toISOString();
  const entitlementValidUntil = new Date(
    Date.parse(nowIso) + 60 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const wrappedCek = testWrapCekForDevice({
    packCek: cek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt,
  });

  return {
    encryptedBlob,
    checksum,
    lease: {
      leaseId: 'lease-1',
      wrappedCek,
      expiresAt,
      serverUtc: nowIso,
      entitlementValidUntil,
    },
  };
}

test('offline storage persists ciphertext blobs only (zero plaintext answer keys) and runs TIMED + TUTOR + Topic Practice', async () => {
  let currentNowMs = Date.parse('2026-12-12T10:00:00.000Z');
  const fixture = buildPackFixtures(new Date(currentNowMs).toISOString());
  const storage = createInMemoryOfflineStorage();

  const manager = createOfflineStudyManager({
    storage,
    nowMs: () => currentNowMs,
    perfNowMs: () => 1000,
  });

  const apiClient = {
    async listOfflinePacks() {
      return {
        packs: [
          {
            packId: PACK_ID,
            packVersion: 1,
            sizeBytes: fixture.encryptedBlob.byteLength,
            sha256Checksum: fixture.checksum,
            downloadUrl: `/v1/offline/packs/${PACK_ID}/download`,
          },
        ],
      };
    },
    async downloadOfflinePack() {
      return fixture.encryptedBlob;
    },
    async issueOfflinePackLease() {
      return fixture.lease;
    },
  };

  const downloadRes = await manager.downloadAndStorePack({
    apiClient,
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    passMarkPercent: 50,
  });
  assert.equal(downloadRes.status, 'downloaded');
  assert.equal(downloadRes.snapshot.unlocked?.mockExams.length, 1);
  assert.equal(downloadRes.snapshot.unlocked?.topics.length, 2);

  // Verify stored snapshot has zero plaintext questions, answer keys, or explanations
  const rawSnap = storage.snapshot();
  assert.equal(rawSnap.packs.length, 1);
  assert.deepEqual(rawSnap.packs[0]?.encryptedBlob, fixture.encryptedBlob);
  const serializedNonBlob = JSON.stringify({
    packs: rawSnap.packs.map((pack) => ({
      packId: pack.packId,
      disciplineId: pack.disciplineId,
      disciplineCode: pack.disciplineCode,
      disciplineName: pack.disciplineName,
      packVersion: pack.packVersion,
      sizeBytes: pack.sizeBytes,
      sha256Checksum: pack.sha256Checksum,
      downloadedAt: pack.downloadedAt,
    })),
    leases: rawSnap.leases,
    clockState: rawSnap.clockState,
  });
  assert.equal(serializedNonBlob.includes(SECRET_RATIONALE), false);
  assert.equal(serializedNonBlob.includes('isCorrect'), false);
  assert.equal(serializedNonBlob.includes('What prevents starvation'), false);

  // 1. Offline TIMED Mock Exam: answer keys & explanations must be omitted while IN_PROGRESS
  currentNowMs += 30_000;
  const timedSession = await manager.startOfflineAttempt({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    mode: 'TIMED',
    mockExamId: 'mock-offline-1',
  });
  assert.equal(timedSession.isOffline, true);
  assert.equal(timedSession.mode, 'TIMED');

  const timedItems = await manager.getOfflineAttemptItems({
    attemptId: timedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });
  assert.equal(timedItems.items.length, 2);
  for (const item of timedItems.items) {
    assert.equal(item.explanation, undefined);
    for (const opt of item.options) {
      assert.equal(opt.isCorrect, undefined);
    }
  }

  // Answer Q1 right (q1-a), Q2 wrong (q2-a) -> 1/2 = 50% -> Passed!
  const timedSave = await manager.saveOfflineAttemptResponses({
    attemptId: timedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    responses: [
      { questionId: 'q-1', selectedOptionId: 'q1-a', isFlagged: false, timeSpentSeconds: 10 },
      { questionId: 'q-2', selectedOptionId: 'q2-a', isFlagged: true, timeSpentSeconds: 15 },
    ],
  });
  assert.equal(timedSave.savedCount, 2);
  assert.equal(timedSave.feedback, undefined);

  // Storage responses must still have zero answer keys or rationales
  const storedAfterSave = JSON.stringify({
    attempts: storage.snapshot().offlineAttempts,
    responses: storage.snapshot().offlineResponses,
    events: storage.snapshot().offlineEvents,
  });
  assert.equal(storedAfterSave.includes(SECRET_RATIONALE), false);
  assert.equal(storedAfterSave.includes('correctOptionId'), false);

  const submitRes = await manager.submitOfflineAttempt({
    attemptId: timedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });
  assert.equal(submitRes.scoreCorrect, 1);
  assert.equal(submitRes.scoreTotal, 2);
  assert.equal(submitRes.scorePercent, 50);
  assert.equal(submitRes.passed, true);

  // Repeat submit is idempotent
  const repeatSubmit = await manager.submitOfflineAttempt({
    attemptId: timedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });
  assert.equal(repeatSubmit.scorePercent, 50);

  const reviewRes = await manager.getOfflineAttemptResult({
    attemptId: timedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });
  assert.equal(reviewRes.attempt.verificationStatus, 'UNVERIFIED_OFFLINE');
  assert.equal(reviewRes.passed, true);
  assert.equal(reviewRes.moduleBreakdown.length, 2);
  assert.equal(reviewRes.itemsWithRationales[0]?.isCorrect, true);
  assert.equal(reviewRes.itemsWithRationales[1]?.isCorrect, false);
  assert.equal(reviewRes.itemsWithRationales[1]?.correctOptionId, 'q2-b');

  // 2. Offline Topic Practice (TUTOR mode filtered by blueprintModuleId)
  const topicSession = await manager.startOfflineAttempt({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    mode: 'TUTOR',
    blueprintModuleId: MOD_OS_ID,
  });
  assert.equal(topicSession.title, 'Topic: Operating Systems');
  const topicItems = await manager.getOfflineAttemptItems({
    attemptId: topicSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });
  assert.equal(topicItems.items.length, 1);

  const tutorSave = await manager.saveOfflineAttemptResponses({
    attemptId: topicSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    responses: [{ questionId: 'q-1', selectedOptionId: 'q1-b', isFlagged: false }],
  });
  assert.equal(tutorSave.feedback?.length, 1);
  assert.equal(tutorSave.feedback?.[0]?.isCorrect, false);
  assert.equal(tutorSave.feedback?.[0]?.correctOptionId, 'q1-a');
  assert.equal(tutorSave.feedback?.[0]?.explanation?.rationaleMarkdown, SECRET_RATIONALE);
});

test('clock rollback > 5 min locks new offline attempts and prompts online re-sync', async () => {
  let currentNowMs = Date.parse('2026-12-12T10:00:00.000Z');
  const fixture = buildPackFixtures(new Date(currentNowMs).toISOString());
  const storage = createInMemoryOfflineStorage();
  const manager = createOfflineStudyManager({
    storage,
    nowMs: () => currentNowMs,
    perfNowMs: () => 1000,
  });

  await manager.downloadAndStorePack({
    apiClient: {
      async listOfflinePacks() {
        return {
          packs: [
            {
              packId: PACK_ID,
              packVersion: 1,
              sizeBytes: fixture.encryptedBlob.byteLength,
              sha256Checksum: fixture.checksum,
              downloadUrl: `/v1/offline/packs/${PACK_ID}/download`,
            },
          ],
        };
      },
      async downloadOfflinePack() {
        return fixture.encryptedBlob;
      },
      async issueOfflinePackLease() {
        return fixture.lease;
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
  });

  // Simulate user rolling device clock backward by 10 minutes
  currentNowMs -= 10 * 60 * 1000;

  const snap = await manager.loadOfflineSnapshot({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
  });
  assert.equal(snap.guard.allowed, false);
  assert.equal(snap.guard.lockReason, 'clock_rollback');
  assert.equal(snap.unlocked, null);

  await assert.rejects(
    () =>
      manager.startOfflineAttempt({
        userId: USER_ID,
        deviceId: DEVICE_ID,
        deviceFingerprint: DEVICE_FP,
        disciplineId: DISCIPLINE_ID,
        mode: 'TIMED',
        mockExamId: 'mock-offline-1',
      }),
    (err: unknown) => {
      assert.ok(err instanceof OfflineAccessLockedError);
      assert.equal(err.lockReason, 'clock_rollback');
      assert.ok(err.userMessage.includes('Connect to the internet'));
      return true;
    },
  );
});

test('outbox flusher chunks completed offline attempts, preserves unsent events on partial failure (EC-11), and skips IN_PROGRESS attempts', async () => {
  let currentNowMs = Date.parse('2026-12-12T10:00:00.000Z');
  const fixture = buildPackFixtures(new Date(currentNowMs).toISOString());
  const storage = createInMemoryOfflineStorage();
  const manager = createOfflineStudyManager({
    storage,
    nowMs: () => currentNowMs,
    perfNowMs: () => 1000,
  });

  await manager.downloadAndStorePack({
    apiClient: {
      async listOfflinePacks() {
        return {
          packs: [
            {
              packId: PACK_ID,
              packVersion: 1,
              sizeBytes: fixture.encryptedBlob.byteLength,
              sha256Checksum: fixture.checksum,
              downloadUrl: `/v1/offline/packs/${PACK_ID}/download`,
            },
          ],
        };
      },
      async downloadOfflinePack() {
        return fixture.encryptedBlob;
      },
      async issueOfflinePackLease() {
        return fixture.lease;
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
  });

  // 1. Completed attempt (4 events: START + 2 SAVEs + SUBMIT)
  const completedSession = await manager.startOfflineAttempt({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    mode: 'TIMED',
    mockExamId: 'mock-offline-1',
  });
  currentNowMs += 5000;
  await manager.saveOfflineAttemptResponses({
    attemptId: completedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    responses: [
      { questionId: 'q-1', selectedOptionId: 'q1-a', isFlagged: false },
      { questionId: 'q-2', selectedOptionId: 'q2-b', isFlagged: false },
    ],
  });
  currentNowMs += 5000;
  await manager.submitOfflineAttempt({
    attemptId: completedSession.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });

  // 2. An in-progress attempt whose events must NOT be flushed yet
  currentNowMs += 5000;
  const inProgressSession = await manager.startOfflineAttempt({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    mode: 'TUTOR',
  });

  // Flush with batchSize=2: batch 1 succeeds (2 events), batch 2 fails with network error
  const sentBatches: string[][] = [];
  let callNum = 0;
  const partialResult = await manager.flushPendingAttempts({
    apiClient: {
      async syncAttempts(_token, payload) {
        callNum += 1;
        sentBatches.push(payload.events.map((e) => e.clientEventId));
        if (callNum === 2) {
          throw new ClientRequestError('Connection is slow. Please try again.');
        }
        return {
          ackedIds: payload.events.map((e) => e.clientEventId),
          rejected: [],
        };
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    batchSize: 2,
  });

  assert.equal(partialResult.status, 'partial');
  assert.equal(partialResult.ackedCount, 2);
  assert.equal(partialResult.remainingCount, 2);
  assert.equal(sentBatches.length, 2);
  assert.equal((await storage.getAttempt(completedSession.attemptId))?.syncStatus, 'PENDING');

  // Retry flush: sends ONLY the 2 remaining events for completed attempt (not the in-progress one)
  const retryBatches: string[][] = [];
  const retryResult = await manager.flushPendingAttempts({
    apiClient: {
      async syncAttempts(_token, payload) {
        retryBatches.push(payload.events.map((e) => e.clientEventId));
        return {
          ackedIds: payload.events.map((e) => e.clientEventId),
          rejected: [],
        };
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    batchSize: 2,
  });

  assert.equal(retryResult.status, 'completed');
  assert.equal(retryResult.ackedCount, 2);
  assert.equal(retryResult.remainingCount, 0);
  assert.deepEqual(retryResult.syncedAttemptIds, [completedSession.attemptId]);
  assert.equal(retryBatches.length, 1);
  assert.equal((await storage.getAttempt(completedSession.attemptId))?.syncStatus, 'SYNCED');

  // In-progress attempt's START event is still pending in outbox
  const remainingPending = await storage.listPendingEvents();
  assert.equal(remainingPending.length, 1);
  assert.equal(remainingPending[0]?.attemptId, inProgressSession.attemptId);
});

test('outbox flusher marks permanently rejected events so they do not loop and keeps attempt PENDING', async () => {
  let currentNowMs = Date.parse('2026-12-12T10:00:00.000Z');
  const fixture = buildPackFixtures(new Date(currentNowMs).toISOString());
  const storage = createInMemoryOfflineStorage();
  const manager = createOfflineStudyManager({
    storage,
    nowMs: () => currentNowMs,
    perfNowMs: () => 1000,
  });

  await manager.downloadAndStorePack({
    apiClient: {
      async listOfflinePacks() {
        return {
          packs: [
            {
              packId: PACK_ID,
              packVersion: 1,
              sizeBytes: fixture.encryptedBlob.byteLength,
              sha256Checksum: fixture.checksum,
              downloadUrl: `/v1/offline/packs/${PACK_ID}/download`,
            },
          ],
        };
      },
      async downloadOfflinePack() {
        return fixture.encryptedBlob;
      },
      async issueOfflinePackLease() {
        return fixture.lease;
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
  });

  const session = await manager.startOfflineAttempt({
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    disciplineId: DISCIPLINE_ID,
    mode: 'TIMED',
    mockExamId: 'mock-offline-1',
  });
  currentNowMs += 5000;
  await manager.submitOfflineAttempt({
    attemptId: session.attemptId,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
  });

  const result = await manager.flushPendingAttempts({
    apiClient: {
      async syncAttempts(_token, payload) {
        return {
          ackedIds: [],
          rejected: payload.events.map((e) => ({
            id: e.clientEventId,
            reason: 'SYNC_GRACE_EXPIRED',
          })),
        };
      },
    },
    accessToken: 'jwt-token',
    userId: USER_ID,
    deviceId: DEVICE_ID,
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.rejectedCount, 2);
  assert.equal(result.ackedCount, 0);
  assert.deepEqual(result.syncedAttemptIds, []);
  assert.equal((await storage.listPendingEvents()).length, 0);
  assert.equal((await storage.getAttempt(session.attemptId))?.syncStatus, 'PENDING');
});
