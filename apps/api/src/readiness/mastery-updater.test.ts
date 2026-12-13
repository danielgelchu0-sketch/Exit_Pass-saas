import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AttemptStatus, AttemptVerificationStatus } from '@prisma/client';
import { updateMasterySnapshotsForAttempt, type MasteryUpdaterTx } from './mastery-updater.ts';

interface StoredAttempt {
  readonly id: string;
  readonly userId: string;
  readonly status: AttemptStatus;
  readonly verificationStatus: AttemptVerificationStatus;
}

interface StoredResponse {
  readonly attemptId: string;
  readonly questionId: string;
  readonly blueprintModuleId: string;
  readonly selectedOptionId: string | null;
  readonly isCorrect: boolean | null;
}

interface StoredSnapshot {
  id: string;
  userId: string;
  blueprintModuleId: string;
  answeredCount: number;
  correctCount: number;
  accuracyPercent: number;
  includesOffline: boolean;
}

function createMasteryTestStore() {
  const attempts = new Map<string, StoredAttempt>();
  const responses: StoredResponse[] = [];
  const snapshots: StoredSnapshot[] = [];

  const tx = {
    attemptResponse: {
      async findMany(args: {
        where: {
          attemptId?: string;
          selectedOptionId?: { not: null };
          isCorrect?: { not: null };
          attempt?: { userId: string; status: { in: AttemptStatus[] } };
          question?: { blueprintModuleId: { in: string[] } };
        };
      }) {
        return responses
          .filter((r) => {
            if (args.where.attemptId !== undefined && r.attemptId !== args.where.attemptId) {
              return false;
            }
            if (args.where.selectedOptionId?.not === null && r.selectedOptionId === null) {
              return false;
            }
            if (args.where.isCorrect?.not === null && r.isCorrect === null) {
              return false;
            }
            if (args.where.attempt !== undefined) {
              const att = attempts.get(r.attemptId);
              if (
                att === undefined ||
                att.userId !== args.where.attempt.userId ||
                !args.where.attempt.status.in.includes(att.status)
              ) {
                return false;
              }
            }
            if (
              args.where.question !== undefined &&
              !args.where.question.blueprintModuleId.in.includes(r.blueprintModuleId)
            ) {
              return false;
            }
            return true;
          })
          .map((r) => {
            const att = attempts.get(r.attemptId);
            return {
              isCorrect: r.isCorrect,
              question: { blueprintModuleId: r.blueprintModuleId },
              attempt: {
                verificationStatus: att?.verificationStatus ?? 'VERIFIED_ONLINE',
              },
            };
          });
      },
    },
    masterySnapshot: {
      async upsert(args: {
        where: { userId_blueprintModuleId: { userId: string; blueprintModuleId: string } };
        create: Omit<StoredSnapshot, 'id'>;
        update: Omit<StoredSnapshot, 'id' | 'userId' | 'blueprintModuleId'>;
      }) {
        const existing = snapshots.find(
          (s) =>
            s.userId === args.where.userId_blueprintModuleId.userId &&
            s.blueprintModuleId === args.where.userId_blueprintModuleId.blueprintModuleId,
        );
        if (existing !== undefined) {
          existing.answeredCount = args.update.answeredCount;
          existing.correctCount = args.update.correctCount;
          existing.accuracyPercent = args.update.accuracyPercent;
          existing.includesOffline = args.update.includesOffline;
          return existing;
        }
        const created: StoredSnapshot = { id: randomUUID(), ...args.create };
        snapshots.push(created);
        return created;
      },
    },
  } as unknown as MasteryUpdaterTx;

  return { attempts, responses, snapshots, tx };
}

test('updateMasterySnapshotsForAttempt aggregates online & offline attempts idempotently', async () => {
  const store = createMasteryTestStore();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const modA = randomUUID();
  const modB = randomUUID();

  const onlineAttemptId = randomUUID();
  const offlineAttemptId = randomUUID();
  const inProgressAttemptId = randomUUID();
  const otherUserAttemptId = randomUUID();

  store.attempts.set(onlineAttemptId, {
    id: onlineAttemptId,
    userId,
    status: 'SUBMITTED',
    verificationStatus: 'VERIFIED_ONLINE',
  });
  store.attempts.set(offlineAttemptId, {
    id: offlineAttemptId,
    userId,
    status: 'EXPIRED_SUBMITTED',
    verificationStatus: 'UNVERIFIED_OFFLINE',
  });
  store.attempts.set(inProgressAttemptId, {
    id: inProgressAttemptId,
    userId,
    status: 'IN_PROGRESS',
    verificationStatus: 'VERIFIED_ONLINE',
  });
  store.attempts.set(otherUserAttemptId, {
    id: otherUserAttemptId,
    userId: otherUserId,
    status: 'SUBMITTED',
    verificationStatus: 'VERIFIED_ONLINE',
  });

  // Online attempt: modA 1/1 correct, modB 0/1 (plus 1 unanswered skipped row ignored)
  store.responses.push(
    {
      attemptId: onlineAttemptId,
      questionId: randomUUID(),
      blueprintModuleId: modA,
      selectedOptionId: randomUUID(),
      isCorrect: true,
    },
    {
      attemptId: onlineAttemptId,
      questionId: randomUUID(),
      blueprintModuleId: modB,
      selectedOptionId: randomUUID(),
      isCorrect: false,
    },
    {
      attemptId: onlineAttemptId,
      questionId: randomUUID(),
      blueprintModuleId: modB,
      selectedOptionId: null,
      isCorrect: false,
    },
    // In-progress and other-user responses must be ignored
    {
      attemptId: inProgressAttemptId,
      questionId: randomUUID(),
      blueprintModuleId: modA,
      selectedOptionId: randomUUID(),
      isCorrect: false,
    },
    {
      attemptId: otherUserAttemptId,
      questionId: randomUUID(),
      blueprintModuleId: modA,
      selectedOptionId: randomUUID(),
      isCorrect: false,
    },
  );

  const firstUpdated = await updateMasterySnapshotsForAttempt(store.tx, {
    userId,
    attemptId: onlineAttemptId,
  });
  assert.deepEqual(new Set(firstUpdated), new Set([modA, modB]));
  assert.equal(store.snapshots.length, 2);

  const snapA1 = store.snapshots.find((s) => s.blueprintModuleId === modA);
  const snapB1 = store.snapshots.find((s) => s.blueprintModuleId === modB);
  assert.equal(snapA1?.answeredCount, 1);
  assert.equal(snapA1?.correctCount, 1);
  assert.equal(snapA1?.accuracyPercent, 100);
  assert.equal(snapA1?.includesOffline, false);
  assert.equal(snapB1?.answeredCount, 1);
  assert.equal(snapB1?.correctCount, 0);
  assert.equal(snapB1?.accuracyPercent, 0);
  assert.equal(snapB1?.includesOffline, false);

  // Offline attempt adds 1 wrong answer to modA (total 1/2 = 50%, includesOffline = true)
  store.responses.push({
    attemptId: offlineAttemptId,
    questionId: randomUUID(),
    blueprintModuleId: modA,
    selectedOptionId: randomUUID(),
    isCorrect: false,
  });

  await updateMasterySnapshotsForAttempt(store.tx, { userId, attemptId: offlineAttemptId });
  // Repeat call must stay idempotent with zero duplicate snapshots
  await updateMasterySnapshotsForAttempt(store.tx, { userId, attemptId: offlineAttemptId });

  assert.equal(store.snapshots.length, 2);
  const snapA2 = store.snapshots.find((s) => s.blueprintModuleId === modA);
  assert.equal(snapA2?.answeredCount, 2);
  assert.equal(snapA2?.correctCount, 1);
  assert.equal(snapA2?.accuracyPercent, 50);
  assert.equal(snapA2?.includesOffline, true);

  // Empty attempt returns [] without error
  const emptyUpdated = await updateMasterySnapshotsForAttempt(store.tx, {
    userId,
    attemptId: randomUUID(),
  });
  assert.deepEqual(emptyUpdated, []);
});
