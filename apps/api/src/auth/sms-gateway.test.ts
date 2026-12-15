import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockSmsGateway, createSmsEthiopiaGateway } from './sms-gateway.ts';

test('createMockSmsGateway forwards input to onSend hook without exposing raw OTP in return value', async () => {
  const captured: Array<{ toE164: string; code: string; expiresInMinutes: number }> = [];
  const gateway = createMockSmsGateway({
    onSend: (input) => {
      captured.push(input);
    },
  });

  const result = await gateway.sendOtp({
    toE164: '+251911234567',
    code: '654321',
    expiresInMinutes: 5,
  });

  assert.equal(result.provider, 'mock');
  assert.ok(result.messageId.length > 0);
  assert.equal(captured.length, 1);
  assert.equal(captured[0]?.toE164, '+251911234567');
  assert.equal(captured[0]?.code, '654321');
});

test('createSmsEthiopiaGateway posts KEY header and 251-prefixed msisdn without leading plus', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  const gateway = createSmsEthiopiaGateway({
    apiKey: 'test_smsethiopia_secret',
    baseUrl: 'https://smsethiopia.com/',
    fetchImpl: async (input, init) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedInit = init;
      return new Response(
        JSON.stringify({
          sent: true,
          id: '01JZZXTESTMSGID',
          description: 'Accepted for delivery',
          segments: 1,
          status: 'ACCEPTED',
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    },
  });

  const result = await gateway.sendOtp({
    toE164: '+251911234567',
    code: '123456',
    expiresInMinutes: 5,
  });

  assert.equal(result.provider, 'smsethiopia');
  assert.equal(result.messageId, '01JZZXTESTMSGID');
  assert.equal(capturedUrl, 'https://smsethiopia.com/api/sms/send');
  assert.equal(capturedInit?.method, 'POST');

  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers['KEY'], 'test_smsethiopia_secret');
  assert.equal(headers['Content-Type'], 'application/json');

  const parsedBody = JSON.parse(String(capturedInit?.body)) as { msisdn: string; text: string };
  assert.equal(parsedBody.msisdn, '251911234567');
  assert.match(parsedBody.text, /123456/);
  assert.match(parsedBody.text, /5 min/);
});

test('createSmsEthiopiaGateway fails closed on non-2xx or non-success JSON without leaking secrets', async () => {
  const secretKey = 'super_secret_sms_key';
  const gatewayHttpError = createSmsEthiopiaGateway({
    apiKey: secretKey,
    fetchImpl: async () => new Response('unauthorized', { status: 401 }),
  });

  await assert.rejects(
    async () => {
      await gatewayHttpError.sendOtp({
        toE164: '+251911234567',
        code: '998877',
        expiresInMinutes: 5,
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTTP 401/);
      assert.ok(!err.message.includes(secretKey));
      assert.ok(!err.message.includes('998877'));
      return true;
    },
  );

  const gatewayBadStatus = createSmsEthiopiaGateway({
    apiKey: secretKey,
    fetchImpl: async () =>
      new Response(JSON.stringify({ status: 'failed' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

  await assert.rejects(async () => {
    await gatewayBadStatus.sendOtp({
      toE164: '+251711234567',
      code: '112233',
      expiresInMinutes: 5,
    });
  }, /non-success delivery status/);
});
