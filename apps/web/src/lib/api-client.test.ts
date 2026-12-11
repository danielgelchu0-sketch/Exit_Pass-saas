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
