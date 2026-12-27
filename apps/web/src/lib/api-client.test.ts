import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ClientRequestError,
  createApiClient,
  decodeAccessTokenDeviceId,
  generateSeatCodes,
  listPendingManualPayments,
  PAYMENT_NOT_LIVE_MESSAGE,
  PAYMENT_NOT_LIVE_TITLE,
  resolveApiUrl,
  toPlainEnglishErrorMessage,
} from './api-client.ts';

test('toPlainEnglishErrorMessage translates internal error codes without leaking jargon or HTTP numbers', () => {
  const entitlementMsg = toPlainEnglishErrorMessage(403, 'ENTITLEMENT_REQUIRED');
  assert.ok(entitlementMsg.includes('paid access'));
  assert.equal(entitlementMsg.includes('403'), false);
  assert.equal(entitlementMsg.includes('ENTITLEMENT_REQUIRED'), false);

  const rateLimitMsg = toPlainEnglishErrorMessage(429, 'RATE_LIMITED');
  assert.ok(rateLimitMsg.includes('wait 1 minute'));
  assert.equal(rateLimitMsg.includes('429'), false);

  const otpVerifyUnauthorized = toPlainEnglishErrorMessage(401, 'UNAUTHORIZED', 'otp-verify');
  assert.ok(otpVerifyUnauthorized.includes('6 digits'));
  assert.equal(otpVerifyUnauthorized.includes('401'), false);

  const otpVerifyValidation = toPlainEnglishErrorMessage(400, 'VALIDATION_ERROR', 'otp-verify');
  assert.ok(otpVerifyValidation.includes('code you received'));
  assert.equal(otpVerifyValidation.includes('SMS'), false);
  assert.ok(
    toPlainEnglishErrorMessage(503, 'SERVICE_UNAVAILABLE', 'otp-request').includes(
      'send your verification code',
    ),
  );
  assert.ok(
    toPlainEnglishErrorMessage(503, 'SERVICE_UNAVAILABLE', 'otp-verify').includes(
      'check your code',
    ),
  );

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

  const paymentNotLiveMsg = toPlainEnglishErrorMessage(503, 'PAYMENT_NOT_LIVE_YET', 'checkout');
  assert.ok(paymentNotLiveMsg.includes(PAYMENT_NOT_LIVE_TITLE));
  assert.ok(paymentNotLiveMsg.includes(PAYMENT_NOT_LIVE_MESSAGE));
  assert.ok(paymentNotLiveMsg.includes('busy') === false);
});

test('createApiClient uses same-origin API paths from a phone-accessible Vite server', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { port: '5173' } },
  });
  const requestedUrls: string[] = [];

  try {
    const client = createApiClient({
      fetchFn: async (input) => {
        requestedUrls.push(typeof input === 'string' ? input : input.toString());
        return new Response(JSON.stringify({ disciplines: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    await client.listDisciplines(true);
    assert.deepEqual(requestedUrls, ['/v1/catalog/disciplines?launchedOnly=true']);
  } finally {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', originalWindow);
    }
  }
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
               publishedExamCount: 4,
               publishedQuestionCount: 300,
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
      assert.ok(err.userMessage.includes('paid access'));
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

test('createApiClient supports catalog products, orders, Chapa init, order polling, and entitlements in plain English', async () => {
  const seenHeaders: Array<{ url: string; idempotencyKey: string | null }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    seenHeaders.push({ url, idempotencyKey: headers.get('Idempotency-Key') });

    if (url.endsWith('/v1/catalog/products?disciplineId=disc-1')) {
      return new Response(
        JSON.stringify({
          products: [
            {
              id: 'prod-1',
              code: 'CS-2026',
              name: 'Season Pass — CS',
              type: 'SEASON_PASS',
              disciplineId: 'disc-1',
              examSittingId: 'sit-1',
              isActive: true,
              price: {
                priceVersionId: 'pv-1',
                currency: 'ETB',
                amountMinor: 29900,
                taxMinor: 3900,
                isTaxInclusive: true,
                effectiveFrom: '2026-12-01T00:00:00.000Z',
                effectiveUntil: null,
              },
            },
          ],
          sittings: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/orders')) {
      return new Response(
        JSON.stringify({
          orderId: 'ord-1',
          productId: 'prod-1',
          priceVersionId: 'pv-1',
          quantity: 1,
          status: 'PENDING',
          totalAmountMinor: 29900,
          taxAmountMinor: 3900,
          currency: 'ETB',
          expiresAt: '2026-12-12T10:00:00.000Z',
          createdAt: '2026-12-11T10:00:00.000Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/payments/chapa/initialize')) {
      return new Response(
        JSON.stringify({
          txRef: 'EXITPASS-ORD1-1',
          checkoutUrl: 'https://checkout.chapa.co/pay/123',
          paymentStatus: 'INITIATED',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/orders/ord-1')) {
      return new Response(
        JSON.stringify({
          orderId: 'ord-1',
          productId: 'prod-1',
          productName: 'Season Pass — CS',
          status: 'PAID',
          totalAmountMinor: 29900,
          currency: 'ETB',
          txRef: 'EXITPASS-ORD1-1',
          paymentStatus: 'VERIFIED_PAID',
          entitlementStatus: 'ACTIVE',
          entitlementValidUntil: '2027-07-15T20:59:59.000Z',
          paidAt: '2026-12-11T10:02:00.000Z',
          expiresAt: '2026-12-12T10:00:00.000Z',
          createdAt: '2026-12-11T10:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/orders/me?limit=5')) {
      return new Response(
        JSON.stringify({
          orders: [],
          nextCursor: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/entitlements/me')) {
      return new Response(
        JSON.stringify({
          active: [
            {
              id: 'ent-1',
              examSittingId: 'sit-1',
              examSittingCode: '2026-JUNE',
              examSittingLabel: '2026 June',
              passMarkPercent: 50,
              sourceType: 'DIRECT_ORDER',
              sourceOrderId: 'ord-1',
              status: 'ACTIVE',
              validFrom: '2026-12-01T00:00:00.000Z',
              validUntil: '2027-07-15T20:59:59.000Z',
            },
          ],
          expired: [],
          freeMocksRemaining: 0,
          freeTutorRemaining: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'Order expired' } }), {
      status: 409,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: mockFetch,
  });

  const catalog = await client.listProducts('disc-1');
  assert.equal(catalog.products[0]?.price.amountMinor, 29900);

  const order = await client.createOrder('jwt', {
    productId: 'prod-1',
    idempotencyKey: 'idem-web-1',
  });
  assert.equal(order.orderId, 'ord-1');
  assert.equal(seenHeaders.find((h) => h.url.endsWith('/v1/orders'))?.idempotencyKey, 'idem-web-1');

  const init = await client.initializeChapaPayment('jwt', {
    orderId: 'ord-1',
    returnUrl: 'https://app.example.test/checkout/status?orderId=ord-1',
  });
  assert.equal(init.txRef, 'EXITPASS-ORD1-1');

  const status = await client.getOrderStatus('jwt', 'ord-1');
  assert.equal(status.entitlementStatus, 'ACTIVE');

  const list = await client.listMyOrders('jwt', { limit: 5 });
  assert.equal(list.orders.length, 0);

  const entitlements = await client.getMyEntitlements('jwt');
  assert.equal(entitlements.active.length, 1);

  const conflictMsg = toPlainEnglishErrorMessage(409, 'CONFLICT', 'checkout');
  assert.equal(conflictMsg.includes('409'), false);
  assert.equal(conflictMsg.includes('CONFLICT'), false);
  assert.ok(conflictMsg.includes('payment order'));
});

test('createApiClient handles offline pack manifest, lease, binary download, and JWT deviceId decoding', async () => {
  const sampleBytes = new Uint8Array([0x45, 0x50, 0x50, 0x4b, 0x01, 0x02, 0x03]);
  const seenAuths: Array<{ url: string; auth: string | null }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    seenAuths.push({ url, auth: headers.get('Authorization') });

    if (url.endsWith('/v1/offline/packs?disciplineId=disc-1')) {
      return new Response(
        JSON.stringify({
          packs: [
            {
              packId: 'pack-1',
              packVersion: 2,
              sizeBytes: 1024,
              sha256Checksum: 'abcd',
              downloadUrl: '/v1/offline/packs/pack-1/download',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/offline/packs/pack-1/lease') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          leaseId: 'lease-1',
          wrappedCek: 'v1.iv.ct',
          expiresAt: '2026-12-19T00:00:00.000Z',
          serverUtc: '2026-12-12T00:00:00.000Z',
          entitlementValidUntil: '2027-07-15T20:59:59.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/offline/packs/pack-1/download')) {
      return new Response(sampleBytes, { status: 200 });
    }

    if (url === 'https://cdn.example.test/packs/pack-1.eppk?sig=1') {
      return new Response(sampleBytes, { status: 200 });
    }

    return new Response(JSON.stringify({ error: { code: 'ENTITLEMENT_REQUIRED' } }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: mockFetch,
  });

  const manifest = await client.listOfflinePacks('jwt', 'disc-1');
  assert.equal(manifest.packs.length, 1);
  assert.equal(manifest.packs[0]?.packVersion, 2);

  const lease = await client.issueOfflinePackLease('jwt', 'pack-1', 'dev-1');
  assert.equal(lease.leaseId, 'lease-1');

  const downloadedApi = await client.downloadOfflinePack(
    'jwt',
    '/v1/offline/packs/pack-1/download',
  );
  assert.deepEqual(downloadedApi, sampleBytes);
  assert.equal(
    seenAuths.find((s) => s.url.endsWith('/v1/offline/packs/pack-1/download'))?.auth,
    'Bearer jwt',
  );

  const downloadedS3 = await client.downloadOfflinePack(
    'jwt',
    'https://cdn.example.test/packs/pack-1.eppk?sig=1',
  );
  assert.deepEqual(downloadedS3, sampleBytes);
  assert.equal(seenAuths.find((s) => s.url.startsWith('https://cdn.example.test/'))?.auth, null);

  const payloadB64 = Buffer.from(
    JSON.stringify({ sub: 'u-1', deviceId: 'dev-uuid-123' }),
    'utf8',
  ).toString('base64url');
  assert.equal(decodeAccessTokenDeviceId(`hdr.${payloadB64}.sig`), 'dev-uuid-123');
  assert.equal(decodeAccessTokenDeviceId('not-a-jwt'), null);
});

test('createApiClient fetches readiness summary and maps 404 blueprint-missing error plainly', async () => {
  const seenUrls: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    seenUrls.push(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer jwt-readiness');

    if (url.endsWith('/v1/readiness/me?disciplineId=disc-1')) {
      return new Response(
        JSON.stringify({
          disciplineId: 'disc-1',
          blueprintId: 'bp-1',
          band: 'BORDERLINE',
          minimumSampleMet: true,
          completedMocksCount: 2,
          totalAnsweredCount: 120,
          passMarkPercent: 50,
          topWeakModules: [
            {
              blueprintModuleId: 'mod-1',
              code: 'MOD_1',
              title: 'Operating Systems',
              amharicTitle: null,
              weightPercent: 40,
              sortOrder: 1,
              answeredCount: 40,
              correctCount: 18,
              accuracyPercent: 45,
              includesOffline: true,
              weightedGapPoints: 2,
            },
          ],
          modules: [
            {
              blueprintModuleId: 'mod-1',
              code: 'MOD_1',
              title: 'Operating Systems',
              amharicTitle: null,
              weightPercent: 40,
              sortOrder: 1,
              answeredCount: 40,
              correctCount: 18,
              accuracyPercent: 45,
              includesOffline: true,
            },
          ],
          methodSummary: 'Weighted by official blueprint.',
          includesOffline: true,
          computedAt: '2026-12-13T10:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({ error: { code: 'NOT_FOUND', message: 'No published blueprint found' } }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const client = createApiClient({ baseUrl: 'https://api.example.test', fetchFn: mockFetch });
  const readiness = await client.getMyReadiness('jwt-readiness', 'disc-1');
  assert.equal(readiness.band, 'BORDERLINE');
  assert.equal(readiness.topWeakModules.length, 1);
  assert.equal(readiness.includesOffline, true);
  assert.equal(seenUrls[0], 'https://api.example.test/v1/readiness/me?disciplineId=disc-1');

  await assert.rejects(
    () => client.getMyReadiness('jwt-readiness', 'disc-missing'),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.status === 404 &&
      err.userMessage.includes('not published yet') &&
      !err.userMessage.includes('404') &&
      !err.userMessage.includes('NOT_FOUND'),
  );
});

test('createApiClient calls admin orders list, detail, and reverify endpoints', async () => {
  const requests: Array<{ url: string; method: string; auth: string | null }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    requests.push({
      url,
      method: init?.method ?? 'GET',
      auth: headers.get('Authorization'),
    });

    if (url.includes('/v1/admin/orders?')) {
      return new Response(
        JSON.stringify({
          orders: [
            {
              orderId: 'ord-1',
              userId: 'usr-1',
              customerDisplayName: 'Abebe',
              customerPhone: '+2519****4567',
              productId: 'prod-1',
              productCode: 'SP_CS',
              productName: 'CS Season Pass',
              status: 'PENDING',
              totalAmountMinor: 29900,
              taxAmountMinor: 3900,
              currency: 'ETB',
              latestTxRef: 'EXITPASS-ORD1-1',
              latestPaymentStatus: 'INITIATED',
              paymentCount: 1,
              eventCount: 1,
              entitlementStatus: null,
              paidAt: null,
              expiresAt: '2026-12-14T10:00:00.000Z',
              createdAt: '2026-12-13T10:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/admin/orders/ord-1/reverify')) {
      return new Response(
        JSON.stringify({
          orderStatus: 'PAID',
          paymentStatus: 'VERIFIED_PAID',
          verifiedAt: '2026-12-13T12:00:00.000Z',
          outcome: 'activated',
          txRef: 'EXITPASS-ORD1-1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.endsWith('/v1/admin/orders/ord-1')) {
      return new Response(
        JSON.stringify({
          order: {
            id: 'ord-1',
            userId: 'usr-1',
            customerDisplayName: 'Abebe',
            customerPhone: '+2519****4567',
            productId: 'prod-1',
            productCode: 'SP_CS',
            productName: 'CS Season Pass',
            priceVersionId: 'pv-1',
            quantity: 1,
            currency: 'ETB',
            totalAmountMinor: 29900,
            taxAmountMinor: 3900,
            status: 'PENDING',
            idempotencyKey: 'idem-1',
            paidAt: null,
            expiresAt: '2026-12-14T10:00:00.000Z',
            createdAt: '2026-12-13T10:00:00.000Z',
            updatedAt: '2026-12-13T10:00:00.000Z',
          },
          payments: [],
          paymentEvents: [],
          entitlements: [],
          refunds: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({ error: { code: 'GATEWAY_TIMEOUT', message: 'Timeout' } }),
      {
        status: 504,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  };

  const client = createApiClient({ baseUrl: 'https://api.example.test', fetchFn: mockFetch });
  const list = await client.adminListOrders('admin-jwt', {
    q: '0911234567',
    status: 'PENDING',
    limit: 25,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0]?.latestTxRef, 'EXITPASS-ORD1-1');
  assert.equal(
    requests[0]?.url,
    'https://api.example.test/v1/admin/orders?q=0911234567&status=PENDING&limit=25',
  );
  assert.equal(requests[0]?.auth, 'Bearer admin-jwt');

  const detail = await client.adminGetOrderDetail('admin-jwt', 'ord-1');
  assert.equal(detail.order.id, 'ord-1');

  const reverify = await client.adminReverifyOrder('admin-jwt', 'ord-1');
  assert.equal(reverify.orderStatus, 'PAID');
  assert.equal(reverify.paymentStatus, 'VERIFIED_PAID');
  assert.equal(reverify.outcome, 'activated');
});

test('createApiClient supports password login and OTP password/transfer flags with clear device errors', async () => {
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  let mode: 'ok-login' | 'device-limit' | 'device-not-bound' = 'ok-login';

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const rawBody = typeof init?.body === 'string' ? init.body : '{}';
    seen.push({ url, body: JSON.parse(rawBody) as Record<string, unknown> });

    if (mode === 'device-limit') {
      return new Response(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN',
            message: 'Registered elsewhere',
            details: { reason: 'DEVICE_LIMIT_REACHED' },
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (mode === 'device-not-bound') {
      return new Response(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN',
            message: 'Not bound',
            details: { reason: 'DEVICE_NOT_BOUND' },
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        accessToken: 'jwt-123',
        refreshToken: 'ref-123',
        user: {
          id: 'usr-1',
          role: 'LEARNER',
          status: 'ACTIVE',
          displayName: null,
          disciplineId: null,
          institutionId: null,
          freeMocksUsed: 0,
          dataSaverPref: false,
          phone: '+251911223344',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const client = createApiClient({ baseUrl: 'https://api.example.test', fetchFn: mockFetch });
  const loginRes = await client.loginWithPassword({
    email: 'dawit@gmail.com',
    password: 'MyPassword123',
    deviceFingerprint: 'fp-1',
    platformLabel: 'Android',
  });
  assert.equal(loginRes.user.id, 'usr-1');
  assert.equal(seen[0]?.url, 'https://api.example.test/v1/auth/login');
  assert.equal(seen[0]?.body['password'], 'MyPassword123');

  const otpRes = await client.verifyOtp({
    challengeId: 'ch-1',
    code: '123456',
    deviceFingerprint: 'fp-1',
    platformLabel: 'Android',
    password: 'MyPassword123',
    transferDevice: true,
  });
  assert.equal(otpRes.accessToken, 'jwt-123');
  assert.equal(seen[1]?.body['transferDevice'], true);

  mode = 'device-limit';
  await assert.rejects(
    () =>
      client.verifyOtp({
        challengeId: 'ch-1',
        code: '123456',
        deviceFingerprint: 'fp-2',
        platformLabel: 'Android',
      }),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.reason === 'DEVICE_LIMIT_REACHED' &&
      err.userMessage.includes('1 device is allowed'),
  );

  mode = 'device-not-bound';
  await assert.rejects(
    () =>
      client.loginWithPassword({
        email: 'dawit@gmail.com',
        password: 'MyPassword123',
        deviceFingerprint: 'fp-2',
        platformLabel: 'Android',
      }),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.reason === 'DEVICE_NOT_BOUND' &&
      err.userMessage.includes('another device'),
  );
});

test('createApiClient maps DISCIPLINE_LOCKED profile error clearly', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'FORBIDDEN',
          message: 'Locked',
          details: { reason: 'DISCIPLINE_LOCKED' },
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    );

  const client = createApiClient({ baseUrl: 'https://api.example.test', fetchFn: mockFetch });
  await assert.rejects(
    () => client.updateProfile('jwt-1', { disciplineId: 'disc-2' }),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.reason === 'DISCIPLINE_LOCKED' &&
      err.userMessage.includes('@Exit_pass'),
  );
});

test('createApiClient explains when paid exams are not available for a department', async () => {
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN',
            message: 'No exams available',
            details: { reason: 'NO_EXAMS_AVAILABLE' },
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
  });

  await assert.rejects(
    () =>
      client.createOrder('jwt', {
        productId: 'prod-1',
        idempotencyKey: 'idem-no-exams',
      }),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.reason === 'NO_EXAMS_AVAILABLE' &&
      err.userMessage.includes('There are no practice exams'),
  );
});

test('createApiClient sends hybrid email OTP request fields and maps recovery/signup error reasons', async () => {
  const capturedBodies: string[] = [];
  let mode: 'ok' | 'exists' | 'missing-email' | 'email-expired' = 'ok';

  const mockFetch: typeof fetch = async (_url, init) => {
    if (typeof init?.body === 'string') {
      capturedBodies.push(init.body);
    }
    if (mode === 'ok') {
      return new Response(
        JSON.stringify({
          challengeId: 'ch-email-1',
          expiresAt: '2026-12-15T10:05:00.000Z',
          resendAfterSec: 60,
          channel: 'EMAIL',
          destinationHint: 'da***@gmail.com',
        }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (mode === 'exists') {
      return new Response(
        JSON.stringify({
          error: {
            code: 'CONFLICT',
            message: 'Exists',
            details: { reason: 'ACCOUNT_ALREADY_EXISTS' },
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (mode === 'missing-email') {
      return new Response(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN',
            message: 'No recovery email',
            details: { reason: 'RECOVERY_EMAIL_MISSING' },
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        error: {
          code: 'FORBIDDEN',
          message: 'Email proof expired',
          details: { reason: 'SIGNUP_EMAIL_NOT_VERIFIED' },
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const client = createApiClient({ baseUrl: 'https://api.example.test', fetchFn: mockFetch });
  const res = await client.requestOtp({
    email: 'dawit@gmail.com',
    purpose: 'signup',
    consentAccepted: true,
  });
  assert.equal(res.channel, 'EMAIL');
  assert.equal(res.destinationHint, 'da***@gmail.com');
  assert.ok(capturedBodies[0]?.includes('"email":"dawit@gmail.com"'));

  mode = 'exists';
  await assert.rejects(
    () =>
      client.requestOtp({
        email: 'dawit@gmail.com',
        purpose: 'signup',
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof ClientRequestError && err.reason === 'ACCOUNT_ALREADY_EXISTS',
  );

  mode = 'missing-email';
  await assert.rejects(
    () =>
      client.requestOtp({
        email: 'dawit@gmail.com',
        purpose: 'recover',
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof ClientRequestError && err.reason === 'RECOVERY_EMAIL_MISSING',
  );

  mode = 'email-expired';
  await assert.rejects(
    () =>
      client.requestOtp({
        email: 'dawit@gmail.com',
        purpose: 'signup',
        consentAccepted: true,
      }),
    (err: unknown) =>
      err instanceof ClientRequestError &&
      err.reason === 'SIGNUP_EMAIL_NOT_VERIFIED' &&
      err.userMessage.includes('email verification expired'),
  );
});

test('verifySignupEmailOtp posts the email challenge code to the dedicated endpoint', async () => {
  let capturedUrl = '';
  let capturedBody = '';
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchFn: async (input, init) => {
      capturedUrl = String(input);
      capturedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ verified: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const result = await client.verifySignupEmailOtp({
    challengeId: '4a4b9cd3-b31b-4ddf-9226-192e22f2bc8f',
    code: '483921',
  });
  assert.equal(result.verified, true);
  assert.equal(capturedUrl, 'https://api.example.test/v1/auth/otp/verify-email');
  assert.equal(
    capturedBody,
    JSON.stringify({ challengeId: '4a4b9cd3-b31b-4ddf-9226-192e22f2bc8f', code: '483921' }),
  );
});

test('resolveApiUrl normalizes base URL and path for standalone payment helpers', () => {
  assert.equal(
    resolveApiUrl('/v1/admin/seat-codes/generate', 'https://api.exitpass.com.et/'),
    'https://api.exitpass.com.et/v1/admin/seat-codes/generate',
  );
  assert.equal(resolveApiUrl('v1/admin/payments/pending', ''), '/v1/admin/payments/pending');
});

test('standalone admin helpers surface API error messages and reject non-JSON HTML responses', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: { code: 'CONFLICT', message: 'No product is configured for seat code generation.' },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    await assert.rejects(
      () => generateSeatCodes('token-1', { count: 1 }),
      (err: unknown) =>
        err instanceof ClientRequestError &&
        err.status === 409 &&
        err.userMessage === 'No product is configured for seat code generation.',
    );

    globalThis.fetch = (async () =>
      new Response('<!doctype html><html><body>SPA fallback</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as typeof fetch;

    await assert.rejects(
      () => listPendingManualPayments('token-1'),
      (err: unknown) =>
        err instanceof ClientRequestError &&
        err.userMessage.includes('invalid response from the API server'),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
