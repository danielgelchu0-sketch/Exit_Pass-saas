import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger } from '../observability/logger.ts';
import {
  createMockEmailGateway,
  createResendEmailGateway,
  maskEmail,
  type SendOtpEmailInput,
} from './email-gateway.ts';

function captureLogs(): { logger: ReturnType<typeof createLogger>; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb): void {
      chunks.push(chunk.toString());
      cb();
    },
  });
  return {
    logger: createLogger(stream, 'trace'),
    output: () => chunks.join(''),
  };
}

test('maskEmail masks local part cleanly', () => {
  assert.equal(maskEmail('dawit.tesfaye@gmail.com'), 'da***@gmail.com');
  assert.equal(maskEmail('a@hu.edu.et'), 'a***@hu.edu.et');
});

test('createMockEmailGateway dispatches without logging raw OTP code or full email', async () => {
  const sent: SendOtpEmailInput[] = [];
  const { logger, output } = captureLogs();
  const gateway = createMockEmailGateway({
    logger,
    onSend: (input) => sent.push(input),
  });

  const result = await gateway.sendOtp({
    toEmail: 'dawit.student@gmail.com',
    code: '654321',
    expiresInMinutes: 5,
    purpose: 'signup',
  });

  assert.equal(gateway.providerName, 'mock');
  assert.equal(result.provider, 'mock');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.code, '654321');
  const logs = output();
  assert.equal(logs.includes('654321'), false);
  assert.equal(logs.includes('dawit.student@gmail.com'), false);
  assert.ok(logs.includes('da***@gmail.com'));
});

test('createResendEmailGateway posts JSON and never leaks OTP code, API key, or full email in logs', async () => {
  const delivered: Array<{
    authorization: string;
    contentType: string;
    body: {
      from: string;
      to: string[];
      subject: string;
      text: string;
      html: string;
    };
  }> = [];
  const fakeFetch: typeof fetch = async (_url, init) => {
    delivered.push({
      authorization: String(new Headers(init?.headers).get('authorization')),
      contentType: String(new Headers(init?.headers).get('content-type')),
      body: JSON.parse(String(init?.body)) as {
        from: string;
        to: string[];
        subject: string;
        text: string;
        html: string;
      },
    });
    return Response.json({ id: 'resend-123' });
  };
  const { logger, output } = captureLogs();
  const gateway = createResendEmailGateway({
    apiKey: 're_test_secret_123',
    from: 'Exit_Pass <exitpass@gmail.com>',
    fetchImpl: fakeFetch,
    retries: 0,
    logger,
  });

  const res = await gateway.sendOtp({
    toEmail: 'Abebe.Kebede@gmail.com',
    code: '987654',
    expiresInMinutes: 5,
    purpose: 'recover',
  });

  assert.equal(res.provider, 'resend');
  assert.equal(res.messageId, 'resend-123');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]?.authorization, 'Bearer re_test_secret_123');
  assert.equal(delivered[0]?.contentType, 'application/json');
  assert.equal(delivered[0]?.body.to[0], 'abebe.kebede@gmail.com');
  assert.ok(delivered[0]?.body.text.includes('987654'));
  assert.ok(delivered[0]?.body.html.includes('987654'));
  assert.equal(delivered[0]?.body.subject.includes('987654'), false);

  const logs = output();
  assert.equal(logs.includes('987654'), false);
  assert.equal(logs.includes('re_test_secret_123'), false);
  assert.equal(logs.includes('abebe.kebede@gmail.com'), false);
  assert.ok(logs.includes('ab***@gmail.com'));
});

test('createResendEmailGateway rejects missing configuration and bubbles HTTP errors without leaking secrets', async () => {
  assert.throws(
    () =>
      createResendEmailGateway({
        apiKey: '',
        from: 'Exit_Pass <exitpass@gmail.com>',
      }),
    /must not be empty/,
  );

  const failingFetch: typeof fetch = async () =>
    new Response('upstream unavailable', { status: 503 });
  const { logger, output } = captureLogs();
  const gateway = createResendEmailGateway({
    apiKey: 're_test_secret_123',
    from: 'Exit_Pass <exitpass@gmail.com>',
    fetchImpl: failingFetch,
    retries: 0,
    logger,
  });

  await assert.rejects(
    async () =>
      gateway.sendOtp({
        toEmail: 'student@gmail.com',
        code: '112233',
        expiresInMinutes: 5,
      }),
    /503/,
  );
  assert.equal(output().includes('re_test_secret_123'), false);
  assert.equal(output().includes('112233'), false);
});
