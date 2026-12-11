import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENCY_ETB,
  addMinor,
  assertMinorUnits,
  etbToMinor,
  formatEtb,
  minorToEtbString,
  multiplyMinor,
  splitVatInclusiveMinor,
} from './money.ts';

test('assertMinorUnits accepts non-negative safe integers and rejects floats/negatives', () => {
  assert.equal(CURRENCY_ETB, 'ETB');
  assert.equal(assertMinorUnits(0), 0);
  assert.equal(assertMinorUnits(29900), 29900);
  assert.throws(() => assertMinorUnits(-1), RangeError);
  assert.throws(() => assertMinorUnits(299.5), RangeError);
  assert.throws(() => assertMinorUnits(Number.NaN), RangeError);
  assert.throws(() => assertMinorUnits(Number.POSITIVE_INFINITY), RangeError);
});

test('etbToMinor converts integers and decimal strings without float drift', () => {
  assert.equal(etbToMinor(299), 29900);
  assert.equal(etbToMinor('299'), 29900);
  assert.equal(etbToMinor('299.00'), 29900);
  assert.equal(etbToMinor('19.9'), 1990);
  assert.equal(etbToMinor('0.05'), 5);
  assert.equal(etbToMinor('19.99'), 1999);
  assert.throws(() => etbToMinor(19.99), RangeError);
  assert.throws(() => etbToMinor('19.999'), RangeError);
  assert.throws(() => etbToMinor('-5.00'), RangeError);
  assert.throws(() => etbToMinor('abc'), RangeError);
});

test('minorToEtbString and formatEtb format santim accurately', () => {
  assert.equal(minorToEtbString(0), '0.00');
  assert.equal(minorToEtbString(5), '0.05');
  assert.equal(minorToEtbString(29900), '299.00');
  assert.equal(formatEtb(29900), '299.00 ETB');
});

test('addMinor and multiplyMinor preserve integer santim invariants', () => {
  assert.equal(addMinor(19900, 10000), 29900);
  assert.equal(multiplyMinor(19900, 10), 199000);
  assert.equal(multiplyMinor(19900, 0), 0);
  assert.throws(() => multiplyMinor(19900, -1), RangeError);
  assert.throws(() => multiplyMinor(19900, 1.5), RangeError);
});

test('splitVatInclusiveMinor splits 15% Ethiopian VAT cleanly in integer santim', () => {
  const split = splitVatInclusiveMinor(29900);
  assert.deepEqual(split, {
    netMinor: 26000,
    taxMinor: 3900,
    totalMinor: 29900,
  });

  const uneven = splitVatInclusiveMinor(10000);
  assert.equal(uneven.netMinor + uneven.taxMinor, 10000);
  assert.equal(uneven.netMinor, 8696);
  assert.equal(uneven.taxMinor, 1304);
});
