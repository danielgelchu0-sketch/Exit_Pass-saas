import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger, maskPhone, scrubString, REDACTED } from './logger.ts';

function captureLogger(): { log: ReturnType<typeof createLogger>; lines: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb): void {
      chunks.push(chunk.toString());
      cb();
    },
  });
  return { log: createLogger(stream, 'trace'), lines: () => chunks.join('') };
}

test('maskPhone masks Ethiopian E.164 numbers to +2519****1234', () => {
  assert.equal(maskPhone('+251911234567'), '+2519****4567');
  assert.equal(maskPhone('user +251911231234 failed'), 'user +2519****1234 failed');
});

test('log output never contains raw phone numbers', () => {
  const { log, lines } = captureLogger();
  log.info({ phone: '+251911231234', msg: 'otp sent to +251911231234' });
  const out = lines();
  assert.ok(!out.includes('+251911231234'), 'raw phone leaked');
  assert.ok(out.includes('+2519****1234'));
});

test('OTP, token and secret fields never appear in log output', () => {
  const { log, lines } = captureLogger();
  log.info({
    otp: '483921',
    otpCode: '483921',
    accessToken: 'SECRET_ACCESS_VALUE',
    refreshToken: 'SECRET_REFRESH_VALUE',
    CHAPA_SECRET_KEY: 'CHASECK_TEST-secretvalue',
    nested: { password: 'hunter2', apiKey: 'KEY_VALUE' },
  });
  const out = lines();
  for (const leaked of [
    '483921',
    'SECRET_ACCESS_VALUE',
    'SECRET_REFRESH_VALUE',
    'CHASECK_TEST-secretvalue',
    'hunter2',
    'KEY_VALUE',
  ]) {
    assert.ok(!out.includes(leaked), `leaked: ${leaked}`);
  }
  assert.ok(out.includes(REDACTED));
});

test('JWTs and bearer tokens in free text are scrubbed', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
  const scrubbed = scrubString(`token=${jwt} Authorization: Bearer abc.def-ghi`);
  assert.ok(!scrubbed.includes(jwt));
  assert.ok(!scrubbed.includes('abc.def-ghi'));
});
