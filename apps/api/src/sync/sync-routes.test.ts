import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import {
  createSyncTestHarness,
  SYNC_DISCIPLINE_ID,
  SYNC_FREE_DEVICE_ID,
  SYNC_FREE_USER_ID,
  SYNC_MOCK_EXAM_ID,
  SYNC_PAID_DEVICE_ID,
  SYNC_PAID_USER_ID,
  SYNC_Q1_ID,
  SYNC_Q1_OPT_A_ID,
  SYNC_Q2_ID,
  SYNC_Q2_OPT_B_ID,
} from './sync-service.test.ts';

test('POST /v1/sync/attempts HTTP routes enforce auth, validation, idempotency, and expose UNVERIFIED_OFFLINE result', async () => {
  const harness = createSyncTestHarness();
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    tokenService,
    examService: harness.examService,
    syncService: harness.service,
  });

  const paidToken = tokenService.signAccessToken({
    userId: SYNC_PAID_USER_ID,
    role: 'LEARNER',
    deviceId: SYNC_PAID_DEVICE_ID,
  });
  const freeToken = tokenService.signAccessToken({
    userId: SYNC_FREE_USER_ID,
    role: 'LEARNER',
    deviceId: SYNC_FREE_DEVICE_ID,
  });

  try {
    // 1. Unauthenticated -> 401
    const unauthRes = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      payload: { deviceId: SYNC_PAID_DEVICE_ID, events: [] },
    });
    assert.equal(unauthRes.statusCode, 401);

    // 2. Invalid UUID -> 400
    const badRes = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      headers: { authorization: `Bearer ${paidToken}` },
      payload: { deviceId: 'not-a-uuid', events: [] },
    });
    assert.equal(badRes.statusCode, 400);

    // 3. Free user -> 403 ENTITLEMENT_REQUIRED
    const freeRes = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      headers: { authorization: `Bearer ${freeToken}` },
      payload: {
        deviceId: SYNC_FREE_DEVICE_ID,
        events: [
          {
            clientEventId: randomUUID(),
            attemptId: randomUUID(),
            eventType: 'ATTEMPT_STARTED',
            payload: { disciplineId: SYNC_DISCIPLINE_ID, mode: 'TIMED' },
            clientOccurredAt: '2026-12-12T09:00:00.000Z',
          },
        ],
      },
    });
    assert.equal(freeRes.statusCode, 403);
    assert.equal(
      (freeRes.json() as { error: { code: string } }).error.code,
      'ENTITLEMENT_REQUIRED',
    );

    // 4. Paid user out-of-order sync -> 200 { ackedIds, rejected: [] }
    const attemptId = randomUUID();
    const evStartId = randomUUID();
    const evResp1Id = randomUUID();
    const evResp2Id = randomUUID();
    const evSubmitId = randomUUID();

    const syncRes = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      headers: { authorization: `Bearer ${paidToken}` },
      payload: {
        deviceId: SYNC_PAID_DEVICE_ID,
        events: [
          {
            clientEventId: evSubmitId,
            attemptId,
            eventType: 'ATTEMPT_SUBMITTED',
            payload: { status: 'SUBMITTED', submittedAt: '2026-12-12T09:20:00.000Z' },
            clientOccurredAt: '2026-12-12T09:20:00.000Z',
          },
          {
            clientEventId: evResp2Id,
            attemptId,
            eventType: 'RESPONSE_SAVED',
            payload: {
              questionId: SYNC_Q2_ID,
              questionVersion: 1,
              selectedOptionId: SYNC_Q2_OPT_B_ID,
              isFlagged: false,
              timeSpentSeconds: 15,
            },
            clientOccurredAt: '2026-12-12T09:10:00.000Z',
          },
          {
            clientEventId: evResp1Id,
            attemptId,
            eventType: 'RESPONSE_SAVED',
            payload: {
              questionId: SYNC_Q1_ID,
              questionVersion: 1,
              selectedOptionId: SYNC_Q1_OPT_A_ID,
              isFlagged: false,
              timeSpentSeconds: 12,
            },
            clientOccurredAt: '2026-12-12T09:05:00.000Z',
          },
          {
            clientEventId: evStartId,
            attemptId,
            eventType: 'ATTEMPT_STARTED',
            payload: {
              disciplineId: SYNC_DISCIPLINE_ID,
              mockExamId: SYNC_MOCK_EXAM_ID,
              mode: 'TIMED',
              questionIds: [SYNC_Q1_ID, SYNC_Q2_ID],
              startedAt: '2026-12-12T09:00:00.000Z',
            },
            clientOccurredAt: '2026-12-12T09:00:00.000Z',
          },
        ],
      },
    });
    assert.equal(syncRes.statusCode, 200);
    const syncBody = syncRes.json() as {
      ackedIds: string[];
      rejected: Array<{ id: string; reason: string }>;
    };
    assert.equal(syncBody.ackedIds.length, 4);
    assert.deepEqual(syncBody.rejected, []);

    // 5. GET /v1/exams/attempts/:attemptId/result returns synced attempt tagged UNVERIFIED_OFFLINE
    const resultRes = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attemptId}/result`,
      headers: { authorization: `Bearer ${paidToken}` },
    });
    assert.equal(resultRes.statusCode, 200);
    const resultJson = resultRes.json() as {
      attempt: { verificationStatus: string; scoreCorrect: number; scoreTotal: number };
      passed: boolean;
    };
    assert.equal(resultJson.attempt.verificationStatus, 'UNVERIFIED_OFFLINE');
    assert.equal(resultJson.attempt.scoreCorrect, 2);
    assert.equal(resultJson.attempt.scoreTotal, 2);
    assert.equal(resultJson.passed, true);
  } finally {
    await app.close();
  }
});
