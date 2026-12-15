import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger } from '../observability/logger.ts';
import {
  createMockEmailGateway,
  createSmtpEmailGateway,
  maskEmail,
  type SendOtpEmailInput,
  type SmtpMailTransport,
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

test('createSmtpEmailGateway sends formatted email and never leaks OTP code or SMTP password in logs', async () => {
  const delivered: Array<{
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }> = [];
  const transport: SmtpMailTransport = {
    async sendMail(mail) {
      delivered.push(mail);
      return { messageId: '<msg-123@exitpass.et>' };
    },
  };
  const { logger, output } = captureLogs();
  const gateway = createSmtpEmailGateway({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    user: 'exitpass@gmail.com',
    pass: 'super_secret_app_password',
    from: 'Exit_Pass <exitpass@gmail.com>',
    transport,
    logger,
  });

  const res = await gateway.sendOtp({
    toEmail: 'Abebe.Kebede@gmail.com',
    code: '987654',
    expiresInMinutes: 5,
    purpose: 'recover',
  });

  assert.equal(res.provider, 'smtp');
  assert.equal(res.messageId, '<msg-123@exitpass.et>');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]?.to, 'abebe.kebede@gmail.com');
  assert.ok(delivered[0]?.text.includes('987654'));
  assert.ok(delivered[0]?.html.includes('987654'));
  assert.equal(delivered[0]?.subject.includes('987654'), false);

  const logs = output();
  assert.equal(logs.includes('987654'), false);
  assert.equal(logs.includes('super_secret_app_password'), false);
  assert.equal(logs.includes('abebe.kebede@gmail.com'), false);
  assert.ok(logs.includes('ab***@gmail.com'));
});

test('createSmtpEmailGateway rejects missing SMTP configuration and bubbles transport errors', async () => {
  assert.throws(
    () =>
      createSmtpEmailGateway({
        host: '',
        port: 587,
        secure: false,
        user: 'u',
        pass: 'p',
        from: 'f',
      }),
    /must not be empty/,
  );

  const failingTransport: SmtpMailTransport = {
    async sendMail() {
      throw new Error('535 Authentication failed');
    },
  };
  const { logger, output } = captureLogs();
  const gateway = createSmtpEmailGateway({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    user: 'exitpass@gmail.com',
    pass: 'secret_pass_xyz',
    from: 'Exit_Pass <exitpass@gmail.com>',
    transport: failingTransport,
    logger,
  });

  await assert.rejects(
    async () =>
      gateway.sendOtp({
        toEmail: 'student@gmail.com',
        code: '112233',
        expiresInMinutes: 5,
      }),
    /535 Authentication failed/,
  );
  assert.equal(output().includes('secret_pass_xyz'), false);
  assert.equal(output().includes('112233'), false);
});
