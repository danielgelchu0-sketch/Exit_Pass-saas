import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addisInputValueToIsoOffset,
  formatAddisWithGeez,
  isAdminRole,
  parseEtbPriceDraft,
  sumBlueprintWeights,
  utcIsoToAddisInputValue,
  validateBlueprintDrafts,
} from './admin-helpers.ts';

test('isAdminRole grants access only to SUPER_ADMIN and OPS_ADMIN', () => {
  assert.equal(isAdminRole('SUPER_ADMIN'), true);
  assert.equal(isAdminRole('OPS_ADMIN'), true);
  assert.equal(isAdminRole('LEARNER'), false);
  assert.equal(isAdminRole('GROUP_ADMIN'), false);
  assert.equal(isAdminRole(undefined), false);
});

test('Addis Ababa UTC+3 datetime conversion round-trips accurately', () => {
  const utcIso = '2027-06-14T05:00:00.000Z';
  const localInput = utcIsoToAddisInputValue(utcIso);
  assert.equal(localInput, '2027-06-14T08:00');

  const offsetIso = addisInputValueToIsoOffset(localInput, 'Exam Start');
  assert.equal(offsetIso, '2027-06-14T08:00:00+03:00');
  assert.equal(new Date(offsetIso).toISOString(), utcIso);

  const label = formatAddisWithGeez(utcIso);
  assert.ok(label.includes('EAT'));
  assert.ok(label.includes('E.C.'));

  assert.throws(() => addisInputValueToIsoOffset('invalid-date', 'Exam Start'));
});

test('validateBlueprintDrafts enforces unique codes and 100% weight sum', () => {
  assert.equal(sumBlueprintWeights([{ weightPercent: 40 }, { weightPercent: 60 }]), 100);
  assert.equal(
    validateBlueprintDrafts([
      { code: 'ALG', title: 'Algorithms', amharicTitle: '', weightPercent: 50 },
      { code: 'DB', title: 'Databases', amharicTitle: '', weightPercent: 50 },
    ]),
    null,
  );
  assert.ok(
    validateBlueprintDrafts([
      { code: 'ALG', title: 'Algorithms', amharicTitle: '', weightPercent: 50 },
      { code: 'DB', title: 'Databases', amharicTitle: '', weightPercent: 40 },
    ])?.includes('100%'),
  );
  assert.ok(
    validateBlueprintDrafts([
      { code: 'ALG', title: 'A', amharicTitle: '', weightPercent: 50 },
      { code: 'alg', title: 'B', amharicTitle: '', weightPercent: 50 },
    ])?.includes('Duplicate'),
  );
});

test('parseEtbPriceDraft converts decimal ETB to exact integer santim without floats', () => {
  const parsedDefaultVat = parseEtbPriceDraft({
    amountEtb: '299.00',
    isTaxInclusive: true,
  });
  assert.equal(parsedDefaultVat.amountMinor, 29900);
  assert.equal(parsedDefaultVat.taxMinor, 3900);
  assert.equal(parsedDefaultVat.isTaxInclusive, true);

  const parsedCustomTax = parseEtbPriceDraft({
    amountEtb: '199.50',
    taxEtb: '26.02',
    isTaxInclusive: true,
  });
  assert.equal(parsedCustomTax.amountMinor, 19950);
  assert.equal(parsedCustomTax.taxMinor, 2602);

  assert.throws(() => parseEtbPriceDraft({ amountEtb: '0', isTaxInclusive: true }));
  assert.throws(() =>
    parseEtbPriceDraft({ amountEtb: '100', taxEtb: '120', isTaxInclusive: true }),
  );
});
