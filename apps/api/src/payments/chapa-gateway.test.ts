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

test('createChapaHttpGateway maps non-2xx or invalid payload to 503 SERVICE_UNAVAILABLE', async () => {
  const errorGateway = createChapaHttpGateway({
    secretKey: 'CHASECK_TEST-unit-key',
    fetchImpl: async () =>
      new Response(JSON.stringify({ message: 'Unauthorized', status: 'failed' }), { status: 401 }),
  });

  await assert.rejects(
    () =>
      errorGateway.initializeCheckout({
        txRef: 'EXITPASS-44444444-1',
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
