import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADDIS_ABABA_TIME_ZONE,
  formatAddisAbabaDate,
  formatAddisAbabaDateTime,
  formatGeezDateLabel,
  getAddisAbabaYmd,
  toEthiopianDate,
} from './dates.ts';

test('getAddisAbabaYmd shifts UTC late-evening timestamps across midnight EAT (UTC+3)', () => {
  assert.equal(ADDIS_ABABA_TIME_ZONE, 'Africa/Addis_Ababa');
  const utcLateNight = new Date('2026-12-09T21:30:00.000Z'); // 2026-12-10 00:30 EAT
  assert.deepEqual(getAddisAbabaYmd(utcLateNight), {
    year: 2026,
    month: 12,
    day: 10,
  });
  assert.equal(formatAddisAbabaDate(utcLateNight), 'Dec 10, 2026');
  assert.match(formatAddisAbabaDateTime(utcLateNight), /Dec 10, 2026.*00:30 EAT/);
});

test('toEthiopianDate and formatGeezDateLabel handle Enkutatash, Tahsas, and Pagume 6 leap days', () => {
  // OQ-12 reference: Dec 10, 2026 (noon UTC -> same day in EAT) = Tahsas 1, 2019 E.C.
  const oq12Date = new Date('2026-12-10T12:00:00.000Z');
  assert.deepEqual(toEthiopianDate(oq12Date), {
    year: 2019,
    month: 4,
    day: 1,
    monthName: 'Tahsas',
  });
  assert.equal(formatGeezDateLabel(oq12Date), 'Tahsas 1, 2019 E.C.');

  // Enkutatash 2017 E.C. = Sep 11, 2024 (Gregorian leap year)
  const enkutatash2017 = new Date('2024-09-11T09:00:00.000Z');
  assert.equal(formatGeezDateLabel(enkutatash2017), 'Meskerem 1, 2017 E.C.');

  // Pagume 6, 2015 E.C. = Sep 11, 2023 (Ethiopian leap year)
  const pagume6 = new Date('2023-09-11T09:00:00.000Z');
  assert.deepEqual(toEthiopianDate(pagume6), {
    year: 2015,
    month: 13,
    day: 6,
    monthName: 'Pagume',
  });
  assert.equal(formatGeezDateLabel(pagume6), 'Pagume 6, 2015 E.C.');
});

test('date helpers reject invalid Date instances', () => {
  const invalid = new Date('not-a-date');
  assert.throws(() => formatAddisAbabaDate(invalid), RangeError);
  assert.throws(() => toEthiopianDate(invalid), RangeError);
});
