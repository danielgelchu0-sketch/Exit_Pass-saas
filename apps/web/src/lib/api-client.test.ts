import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClientRequestError, createApiClient, toPlainEnglishErrorMessage } from './api-client.ts';

test('toPlainEnglishErrorMessage translates internal error codes without leaking jargon or HTTP numbers', () => {
  const entitlementMsg = toPlainEnglishErrorMessage(403, 'ENTITLEMENT_REQUIRED');
  assert.ok(entitlementMsg.includes('Season Pass'));
  assert.equal(entitlementMsg.includes('403'), false);
  assert.equal(entitlementMsg.includes('ENTITLEMENT_REQUIRED'), false);

  const rateLimitMsg = toPlainEnglishErrorMessage(429, 'RATE_LIMITED');
  assert.ok(rateLimitMsg.includes('wait 1 minute'));
  assert.equal(rateLimitMsg.includes('429'), false);

  const otpVerifyUnauthorized = toPlainEnglishErrorMessage(401, 'UNAUTHORIZED', 'otp-verify');
  assert.ok(otpVerifyUnauthorized.includes('6 digits'));
  assert.equal(otpVerifyUnauthorized.includes('401'), false);

  const sessionExpired = toPlainEnglishErrorMessage(401, 'UNAUTHORIZED', 'profile');
  assert.equal(sessionExpired, 'Please sign in again.');

  const networkTimeout = toPlainEnglishErrorMessage(undefined);
  assert.equal(networkTimeout, 'Connection is slow. Please try again.');

  const lockedMsg = toPlainEnglishErrorMessage(409, 'ATTEMPT_LOCKED', 'exam');
  assert.ok(lockedMsg.includes('time has ended'));
  assert.equal(lockedMsg.includes('ATTEMPT_LOCKED'), false);
  assert.equal(lockedMsg.includes('409'), false);

  const notSubmittedMsg = toPlainEnglishErrorMessage(409, 'NOT_SUBMITTED', 'exam');
  assert.ok(notSubmittedMsg.includes('still in progress'));
  assert.equal(notSubmittedMsg.includes('NOT_SUBMITTED'), false);
});

test('createApiClient calls catalog and profile endpoints and maps errors to ClientRequestError', async () => {
  const calls: Array<{ url: string; method: string; auth: string | null }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? 'GET',
      auth: headers.get('Authorization'),
    });

    if (url.endsWith('/v1/catalog/disciplines?launchedOnly=true')) {
      return new Response(
        JSON.stringify({
          disciplines: [
            {
              id: 'disc-1',
              code: 'CS',
              name: 'Computer Science',
              amharicName: null,
              isLaunched: true,
              examQuestionCount: 100,
              examDurationMinutes: 120,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/me/profile')) {
      return new Response(
        JSON.stringify({
          error: { code: 'UNAUTHORIZED', message: 'Token expired' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/mocks?disciplineId=disc-1')) {
      return new Response(
        JSON.stringify({
          mocks: [
            {
              id: 'mock-1',
              disciplineId: 'disc-1',
              blueprintId: 'bp-1',
              title: 'Sample Mock 1',
              isFreeEligible: true,
              durationMinutes: 120,
              questionCount: 100,
            },
          ],
          freeMocksRemaining: 1,
          hasActivePass: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/attempts')) {
      return new Response(
        JSON.stringify({
          error: { code: 'ENTITLEMENT_REQUIRED', message: 'Season Pass required' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: mockFetch,
  });

  const disciplines = await client.listDisciplines(true);
  assert.equal(disciplines.length, 1);
  assert.equal(disciplines[0]?.code, 'CS');

  await assert.rejects(
    async () => {
      await client.updateProfile('jwt-token', { dataSaverPref: true });
    },
    (err: unknown) => {
      if (!(err instanceof ClientRequestError)) {
        return false;
      }
      assert.equal(err.status, 401);
      assert.equal(err.requiresReauth, true);
      assert.equal(err.userMessage, 'Please sign in again.');
      return true;
    },
  );

  const mocksData = await client.listMocks('jwt-token', 'disc-1');
  assert.equal(mocksData.mocks.length, 1);
  assert.equal(mocksData.freeMocksRemaining, 1);

  await assert.rejects(
    async () => {
      await client.startAttempt('jwt-token', { mode: 'TUTOR' });
    },
    (err: unknown) => {
      if (!(err instanceof ClientRequestError)) {
        return false;
      }
      assert.equal(err.status, 403);
      assert.equal(err.code, 'ENTITLEMENT_REQUIRED');
      assert.equal(err.userMessage.includes('ENTITLEMENT_REQUIRED'), false);
      assert.equal(err.userMessage.includes('403'), false);
      assert.ok(err.userMessage.includes('Season Pass'));
      return true;
    },
  );

  assert.equal(calls.length, 4);
  assert.equal(calls[0]?.url, 'https://api.example.test/v1/catalog/disciplines?launchedOnly=true');
  assert.equal(calls[1]?.auth, 'Bearer jwt-token');
  assert.equal(calls[2]?.url, 'https://api.example.test/v1/exams/mocks?disciplineId=disc-1');
  assert.equal(calls[3]?.method, 'POST');
});

test('createApiClient handles exam items, TUTOR response feedback, submit, result, and 409 ATTEMPT_LOCKED', async () => {
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url.endsWith('/v1/exams/attempts/att-1/items?offset=0&limit=50')) {
      return new Response(
        JSON.stringify({
          attemptId: 'att-1',
          mode: 'TUTOR',
          status: 'IN_PROGRESS',
          totalCount: 1,
          offset: 0,
          limit: 50,
          items: [
            {
              questionId: 'q-1',
              sortOrder: 1,
              blueprintModuleId: 'mod-1',
              versionNumber: 1,
              stemMarkdown: '2 + 2 = ?',
              stemRenderedHtml: null,
              mediaObjectKey: null,
              mediaAltText: null,
              selectedOptionId: null,
              isFlagged: false,
              options: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/attempts/att-1/responses') && init?.method === 'PUT') {
      return new Response(
        JSON.stringify({
          savedCount: 1,
          serverTime: '2026-12-11T10:05:00.000Z',
          feedback: [
            {
              questionId: 'q-1',
              selectedOptionId: 'opt-b',
              isCorrect: true,
              correctOptionId: 'opt-b',
              explanation: {
                rationaleMarkdown: '2 + 2 equals 4.',
                rationaleHtml: null,
                amharicConceptNotes: null,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/attempts/att-locked/responses')) {
      return new Response(
        JSON.stringify({
          error: { code: 'ATTEMPT_LOCKED', message: 'Attempt expired' },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/attempts/att-1/submit') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          attemptId: 'att-1',
          status: 'SUBMITTED',
          scoreCorrect: 1,
          scoreTotal: 1,
          scorePercent: 100,
          passMarkPercent: 50,
          passed: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/exams/attempts/att-1/result')) {
      return new Response(
        JSON.stringify({
          attempt: {
            id: 'att-1',
            mode: 'TUTOR',
            status: 'SUBMITTED',
            verificationStatus: 'VERIFIED_ONLINE',
            startedAt: '2026-12-11T10:00:00.000Z',
            expiresAt: null,
            submittedAt: '2026-12-11T10:06:00.000Z',
            scoreCorrect: 1,
            scoreTotal: 1,
            scorePercent: 100,
          },
          passed: true,
          passMarkPercent: 50,
          moduleBreakdown: [],
          itemsWithRationales: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: mockFetch,
  });

  const itemsRes = await client.getAttemptItems('jwt', 'att-1', { offset: 0, limit: 50 });
  assert.equal(itemsRes.items.length, 1);
  assert.equal(itemsRes.mode, 'TUTOR');

  const saveRes = await client.saveAttemptResponses('jwt', 'att-1', [
    { questionId: 'q-1', selectedOptionId: 'opt-b', isFlagged: false, timeSpentSeconds: 12 },
  ]);
  assert.equal(saveRes.savedCount, 1);
  assert.equal(saveRes.feedback?.[0]?.isCorrect, true);

  await assert.rejects(
    async () => {
      await client.saveAttemptResponses('jwt', 'att-locked', [
        { questionId: 'q-1', selectedOptionId: 'opt-a' },
      ]);
    },
    (err: unknown) => {
      if (!(err instanceof ClientRequestError)) return false;
      assert.equal(err.status, 409);
      assert.equal(err.code, 'ATTEMPT_LOCKED');
      assert.equal(err.userMessage.includes('ATTEMPT_LOCKED'), false);
      return true;
    },
  );

  const submitRes = await client.submitAttempt('jwt', 'att-1');
  assert.equal(submitRes.passed, true);
  assert.equal(submitRes.passMarkPercent, 50);

  const resultRes = await client.getAttemptResult('jwt', 'att-1');
  assert.equal(resultRes.passed, true);
  assert.equal(resultRes.attempt.scorePercent, 100);
});
