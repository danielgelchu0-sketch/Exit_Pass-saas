import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { createChapaHttpGateway, createMockChapaGateway } from './chapa-gateway.ts';

test('createChapaHttpGateway sends expected /transaction/initialize payload and returns checkoutUrl', async () => {
  let capturedUrl = '';
  let capturedMethod = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const gateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    baseUrl: 'https://api.chapa.co/v1/',
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? '';
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers['Authorization'] ?? '';
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          message: 'Hosted Link',
          status: 'success',
          data: {
            checkout_url: 'https://checkout.chapa.co/checkout/payment/test-123',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });

  const result = await gateway.initializeCheckout({
    txRef: 'EXITPASS-44444444-1',
    amountMinor: 29900,
    currency: CURRENCY_ETB,
    returnUrl: 'https://app.exitpass.et/checkout/status',
    firstName: 'Abebe',
    lastName: 'Bikila',
    phoneNumber: '+251911223344',
    productTitle: 'Accounting Season Pass',
  });

  assert.equal(capturedUrl, 'https://api.chapa.co/v1/transaction/initialize');
  assert.equal(capturedMethod, 'POST');
  assert.equal(capturedAuth, 'Bearer CHASECK_TEST-unit-key');
  assert.equal(capturedBody['amount'], '299.00');
  assert.equal(capturedBody['currency'], 'ETB');
  assert.equal(capturedBody['tx_ref'], 'EXITPASS-44444444-1');
  assert.equal(capturedBody['return_url'], 'https://app.exitpass.et/checkout/status');
  assert.equal(capturedBody['phone_number'], '+251911223344');
  assert.equal(result.checkoutUrl, 'https://checkout.chapa.co/checkout/payment/test-123');
});

test('createChapaHttpGateway maps timeouts to 504 GATEWAY_TIMEOUT', async () => {
  const gateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    timeoutMs: 1000,
    fetchImpl: async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    },
  });

  await assert.rejects(
    () =>
      gateway.initializeCheckout({
        txRef: 'EXITPASS-44444444-1',
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        returnUrl: 'https://app.exitpass.et/checkout/status',
        firstName: 'Exit_Pass',
        lastName: 'Learner',
        productTitle: 'Season Pass',
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'GATEWAY_TIMEOUT' && err.statusCode === 504,
  );
});

test('createChapaHttpGateway maps 401/402/403 merchant config errors to PAYMENT_NOT_LIVE_YET and 5xx to SERVICE_UNAVAILABLE', async () => {
  const notLiveGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ message: 'Merchant account is not active', status: 'failed' }),
        { status: 402 },
      ),
  });

  await assert.rejects(
    () =>
      notLiveGateway.initializeCheckout({
        txRef: 'EXITPASS-44444444-1',
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        returnUrl: 'https://app.exitpass.et/checkout/status',
        firstName: 'Exit_Pass',
        lastName: 'Learner',
        productTitle: 'Season Pass',
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'PAYMENT_NOT_LIVE_YET' && err.statusCode === 503,
  );

  const unavailableGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () => new Response('Bad Gateway', { status: 502 }),
  });

  await assert.rejects(
    () =>
      unavailableGateway.initializeCheckout({
        txRef: 'EXITPASS-44444444-2',
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        returnUrl: 'https://app.exitpass.et/checkout/status',
        firstName: 'Exit_Pass',
        lastName: 'Learner',
        productTitle: 'Season Pass',
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE' && err.statusCode === 503,
  );

  const malformedGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ status: 'success', data: { checkout_url: 'javascript:alert(1)' } }),
        {
          status: 200,
        },
      ),
  });

  await assert.rejects(
    () =>
      malformedGateway.initializeCheckout({
        txRef: 'EXITPASS-44444444-2',
        amountMinor: 29900,
        currency: CURRENCY_ETB,
        returnUrl: 'https://app.exitpass.et/checkout/status',
        firstName: 'Exit_Pass',
        lastName: 'Learner',
        productTitle: 'Season Pass',
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE' && err.statusCode === 503,
  );
});

test('createMockChapaGateway returns deterministic sandbox URL without network calls', async () => {
  let observedTxRef = '';
  const gateway = createMockChapaGateway({
    onInitialize: (input) => {
      observedTxRef = input.txRef;
    },
  });

  const result = await gateway.initializeCheckout({
    txRef: 'EXITPASS-44444444-1',
    amountMinor: 29900,
    currency: CURRENCY_ETB,
    returnUrl: 'http://localhost:5173/checkout/status',
    firstName: 'Exit_Pass',
    lastName: 'Learner',
    productTitle: 'Season Pass',
  });

  assert.equal(observedTxRef, 'EXITPASS-44444444-1');
  assert.equal(
    result.checkoutUrl,
    'https://checkout.chapa.co/checkout/payment/EXITPASS-44444444-1',
  );
});

test('createChapaHttpGateway.verifyTransaction parses string and decimal ETB amounts into minor units', async () => {
  let capturedUrl = '';
  let capturedMethod = '';
  let capturedAuth = '';

  const gateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    baseUrl: 'https://api.chapa.co/v1',
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? '';
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers['Authorization'] ?? '';
      return new Response(
        JSON.stringify({
          message: 'Payment details',
          status: 'success',
          data: {
            tx_ref: 'EXITPASS-44444444-1',
            amount: '299.00',
            currency: 'ETB',
            status: 'success',
            reference: 'AP-CHAPA-999',
            method: 'telebirr',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });

  const verified = await gateway.verifyTransaction('EXITPASS-44444444-1');
  assert.equal(capturedUrl, 'https://api.chapa.co/v1/transaction/verify/EXITPASS-44444444-1');
  assert.equal(capturedMethod, 'GET');
  assert.equal(capturedAuth, 'Bearer CHASECK_TEST-unit-key');
  assert.deepEqual(verified, {
    status: 'success',
    txRef: 'EXITPASS-44444444-1',
    amountMinor: 29900,
    currency: 'ETB',
    providerRef: 'AP-CHAPA-999',
    paymentChannel: 'telebirr',
  });

  const numericGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          status: 'success',
          data: {
            tx_ref: 'EXITPASS-44444444-2',
            amount: 299.5,
            currency: 'ETB',
            status: 'success',
          },
        }),
        { status: 200 },
      ),
  });

  const numericVerified = await numericGateway.verifyTransaction('EXITPASS-44444444-2');
  assert.equal(numericVerified.amountMinor, 29950);
});

test('createChapaHttpGateway.verifyTransaction maps timeouts, 404, 5xx, and invalid payloads', async () => {
  const timeoutGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    },
  });

  await assert.rejects(
    () => timeoutGateway.verifyTransaction('EXITPASS-44444444-1'),
    (err: unknown) =>
      err instanceof AppError && err.code === 'GATEWAY_TIMEOUT' && err.statusCode === 504,
  );

  const notFoundGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(JSON.stringify({ status: 'failed', message: 'Not found' }), { status: 404 }),
  });

  await assert.rejects(
    () => notFoundGateway.verifyTransaction('EXITPASS-44444444-1'),
    (err: unknown) => err instanceof AppError && err.code === 'NOT_FOUND' && err.statusCode === 404,
  );

  const verifyNotLiveGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(JSON.stringify({ message: 'Invalid API key', status: 'failed' }), {
        status: 401,
      }),
  });

  await assert.rejects(
    () => verifyNotLiveGateway.verifyTransaction('EXITPASS-44444444-1'),
    (err: unknown) =>
      err instanceof AppError && err.code === 'PAYMENT_NOT_LIVE_YET' && err.statusCode === 503,
  );

  const serverErrorGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () => new Response('Bad Gateway', { status: 502 }),
  });

  await assert.rejects(
    () => serverErrorGateway.verifyTransaction('EXITPASS-44444444-1'),
    (err: unknown) =>
      err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE' && err.statusCode === 503,
  );

  const malformedGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(JSON.stringify({ status: 'success', data: { status: 'success' } }), {
        status: 200,
      }),
  });

  await assert.rejects(
    () => malformedGateway.verifyTransaction('EXITPASS-44444444-1'),
    (err: unknown) =>
      err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE' && err.statusCode === 503,
  );
});

test('createMockChapaGateway.verifyTransaction defaults to pending and supports onVerify hook', async () => {
  const defaultMock = createMockChapaGateway();
  const pendingResult = await defaultMock.verifyTransaction('EXITPASS-1');
  assert.deepEqual(pendingResult, {
    status: 'pending',
    txRef: 'EXITPASS-1',
    amountMinor: 0,
    currency: CURRENCY_ETB,
  });

  const customMock = createMockChapaGateway({
    onVerify: (txRef) => ({
      status: 'success',
      txRef,
      amountMinor: 29900,
      currency: CURRENCY_ETB,
    }),
  });
  const successResult = await customMock.verifyTransaction('EXITPASS-2');
  assert.equal(successResult.status, 'success');
  assert.equal(successResult.amountMinor, 29900);
});

test('createChapaHttpGateway supports Chapa v2 (api.chapa.global/v2) hosted checkout and minor-unit verify', async () => {
  const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  const gateway = createChapaHttpGateway({
    secretKey: 'CHAPA_TEST_PRIV_unit',
    baseUrl: 'https://api.chapa.global/v2',
    fetchImpl: async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const parsedBody =
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined;
      requests.push({ url, method, ...(parsedBody !== undefined ? { body: parsedBody } : {}) });

      if (url.endsWith('/payments/hosted')) {
        return new Response(
          JSON.stringify({
            status: 'success',
            message: 'Payment initiated successfully',
            data: {
              checkout_url: 'https://checkout.chapa.global/test/payment/hosted/TEST1234',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          status: 'success',
          message: 'Payment verification result',
          data: {
            chapa_reference: 'CH0Vn2VASWCi',
            merchant_reference: 'EP-444444444441-1',
            amount: 29900,
            currency: 'ETB',
            status: 'SUCCESS',
            payment_method: 'telebirr',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });

  const initResult = await gateway.initializeCheckout({
    txRef: 'EP-444444444441-1',
    amountMinor: 29900,
    currency: CURRENCY_ETB,
    returnUrl: 'https://app.exitpass.et/checkout/status',
    firstName: 'Daniel',
    lastName: 'Gelchu',
    email: 'daniel@gmail.com',
    phoneNumber: '+251938890630',
    productTitle: 'Season Pass',
  });

  assert.equal(
    initResult.checkoutUrl,
    'https://checkout.chapa.global/test/payment/hosted/TEST1234',
  );
  assert.equal(requests[0]?.url, 'https://api.chapa.global/v2/payments/hosted');
  assert.equal(requests[0]?.method, 'POST');
  assert.equal(requests[0]?.body?.['amount'], 29900);
  assert.equal(requests[0]?.body?.['merchant_reference'], 'EP-444444444441-1');
  assert.deepEqual(requests[0]?.body?.['customer'], {
    first_name: 'Daniel',
    last_name: 'Gelchu',
    email: 'daniel@gmail.com',
    phone_number: '251938890630',
  });

  const verifyResult = await gateway.verifyTransaction('EP-444444444441-1');
  assert.equal(requests[1]?.url, 'https://api.chapa.global/v2/payments/EP-444444444441-1/verify');
  assert.equal(verifyResult.status, 'success');
  assert.equal(verifyResult.txRef, 'EP-444444444441-1');
  assert.equal(verifyResult.amountMinor, 29900);
  assert.equal(verifyResult.currency, 'ETB');
  assert.equal(verifyResult.providerRef, 'CH0Vn2VASWCi');
  assert.equal(verifyResult.paymentChannel, 'telebirr');
});
