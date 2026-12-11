import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidEthiopianE164, normalizeEthiopianPhone } from './phone.ts';

test('normalizeEthiopianPhone normalizes valid +2519 and +2517 mobile numbers to E.164', () => {
  assert.equal(normalizeEthiopianPhone('+251911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('+251711234567'), '+251711234567');
  assert.equal(normalizeEthiopianPhone('0911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('0711234567'), '+251711234567');
  assert.equal(normalizeEthiopianPhone('911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('711234567'), '+251711234567');
  assert.equal(normalizeEthiopianPhone('251911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('00251911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone(' +251 (91) 123-4567 '), '+251911234567');
  assert.equal(normalizeEthiopianPhone('0911 23 45 67'), '+251911234567');
});

test('normalizeEthiopianPhone rejects non-Ethiopian, landline, and malformed numbers', () => {
  const invalidInputs = [
    '',
    '   ',
    '+254711234567',
    '+14155552671',
    '+2510911234567',
    '+251112345678',
    '0111234567',
    '+251811234567',
    '+25191123456',
    '+2519112345678',
    '091123456',
    '09112345678',
    '+25191123456a',
    'phone',
  ];

  for (const input of invalidInputs) {
    assert.equal(normalizeEthiopianPhone(input), null, `expected null for "${input}"`);
  }
});

test('isValidEthiopianE164 matches only canonical +2519/+2517 E.164 strings', () => {
  assert.equal(isValidEthiopianE164('+251911234567'), true);
  assert.equal(isValidEthiopianE164('+251711234567'), true);
  assert.equal(isValidEthiopianE164('0911234567'), false);
  assert.equal(isValidEthiopianE164('+251112345678'), false);
});
