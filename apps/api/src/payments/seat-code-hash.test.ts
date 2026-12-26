import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { generatePlainSeatCode, hashSeatCode, normalizeSeatCode } from './seat-code-hash.ts';

test('normalizes', () => {
  assert.equal(normalizeSeatCode('  ep-ab12-cd34  '), 'EPAB12CD34');
});

test('hashes normalized', () => {
  const raw = 'ep-ab12-cd34';
  const expected = createHash('sha256').update(normalizeSeatCode(raw)).digest('hex');
  assert.equal(hashSeatCode(raw), expected);
});

test('formats generated code', () => {
  const code = generatePlainSeatCode();
  assert.match(code, /^EP-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});
