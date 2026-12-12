import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasChapaSignatureHeader,
  sanitizeWebhookHeaders,
  verifyChapaWebhookSignature,
} from './chapa-webhook-signature.ts';

// Verified deterministic HMAC-SHA256 vector from docs/05_API_AND_PAYMENT_SPEC.md §3.3
const DOCS_05_SECRET = 'test_chapa_webhook_secret_key';
const DOCS_05_RAW_BODY =
  '{"event":"charge.success","tx_ref":"EXITPASS-ORD-0001","status":"success","amount":"500.00","currency":"ETB"}';
const DOCS_05_EXPECTED_SIG = '21ec7b7d3bb68d15d237da53c13efbb4228887c7c0fad9ec224d09d17e4b89f2';

test('verifyChapaWebhookSignature accepts verified docs/05 §3.3 x-chapa-signature vector', () => {
  const rawBody = Buffer.from(DOCS_05_RAW_BODY, 'utf8');
  const result = verifyChapaWebhookSignature({
    secret: DOCS_05_SECRET,
    rawBody,
    parsedBody: JSON.parse(DOCS_05_RAW_BODY),
    headers: {
      'x-chapa-signature': DOCS_05_EXPECTED_SIG,
    },
  });

  assert.deepEqual(result, {
    valid: true,
    usedFallbackSerialization: false,
    headerName: 'x-chapa-signature',
  });
});

test('verifyChapaWebhookSignature accepts Chapa-Signature header when x-chapa-signature is absent', () => {
  const rawBody = Buffer.from(DOCS_05_RAW_BODY, 'utf8');
  const result = verifyChapaWebhookSignature({
    secret: DOCS_05_SECRET,
    rawBody,
    headers: {
      'chapa-signature': DOCS_05_EXPECTED_SIG,
    },
  });

  assert.deepEqual(result, {
    valid: true,
    usedFallbackSerialization: false,
    headerName: 'chapa-signature',
  });
});

test('verifyChapaWebhookSignature rejects missing, malformed, wrong-length, or tampered signatures', () => {
  const rawBody = Buffer.from(DOCS_05_RAW_BODY, 'utf8');

  assert.deepEqual(
    verifyChapaWebhookSignature({
      secret: DOCS_05_SECRET,
      rawBody,
      headers: {},
    }),
    { valid: false, reason: 'missing_signature' },
  );

  assert.deepEqual(
    verifyChapaWebhookSignature({
      secret: DOCS_05_SECRET,
      rawBody,
      headers: { 'x-chapa-signature': 'not-hex' },
    }),
    { valid: false, reason: 'invalid_signature' },
  );

  assert.deepEqual(
    verifyChapaWebhookSignature({
      secret: DOCS_05_SECRET,
      rawBody,
      headers: { 'x-chapa-signature': DOCS_05_EXPECTED_SIG.slice(0, 32) },
    }),
    { valid: false, reason: 'invalid_signature' },
  );

  const tamperedBody = Buffer.from(DOCS_05_RAW_BODY.replace('"500.00"', '"1.00"'), 'utf8');
  assert.deepEqual(
    verifyChapaWebhookSignature({
      secret: DOCS_05_SECRET,
      rawBody: tamperedBody,
      parsedBody: JSON.parse(tamperedBody.toString('utf8')),
      headers: { 'x-chapa-signature': DOCS_05_EXPECTED_SIG },
    }),
    { valid: false, reason: 'invalid_signature' },
  );
});

test('verifyChapaWebhookSignature supports JSON.stringify fallback when only whitespace differs', () => {
  const prettyRaw = JSON.stringify(JSON.parse(DOCS_05_RAW_BODY), null, 2);
  const parsed = JSON.parse(prettyRaw) as unknown;
  const sigOverCompact = createHmac('sha256', DOCS_05_SECRET)
    .update(JSON.stringify(parsed), 'utf8')
    .digest('hex');

  const result = verifyChapaWebhookSignature({
    secret: DOCS_05_SECRET,
    rawBody: Buffer.from(prettyRaw, 'utf8'),
    parsedBody: parsed,
    headers: { 'x-chapa-signature': sigOverCompact },
  });

  assert.deepEqual(result, {
    valid: true,
    usedFallbackSerialization: true,
    headerName: 'x-chapa-signature',
  });
});

test('hasChapaSignatureHeader and sanitizeWebhookHeaders handle headers safely', () => {
  assert.equal(hasChapaSignatureHeader({}), false);
  assert.equal(hasChapaSignatureHeader({ 'x-chapa-signature': 'abc' }), true);
  assert.equal(hasChapaSignatureHeader({ 'chapa-signature': 'abc' }), true);

  const sanitized = sanitizeWebhookHeaders({
    'content-type': 'application/json',
    'x-chapa-signature': DOCS_05_EXPECTED_SIG,
    authorization: 'Bearer secret-jwt',
    cookie: 'session=abc',
  });

  assert.equal(sanitized['content-type'], 'application/json');
  assert.equal(sanitized['x-chapa-signature'], DOCS_05_EXPECTED_SIG);
  assert.equal(sanitized['authorization'], '[REDACTED]');
  assert.equal(sanitized['cookie'], '[REDACTED]');
});
