import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addisInputValueToIsoOffset,
  createDefaultOptionDrafts,
  formatAddisWithGeez,
  formatAdminReverifyNotice,
  isAdminRole,
  parseBulkQuestionImportJson,
  parseEtbPriceDraft,
  sumBlueprintWeights,
  utcIsoToAddisInputValue,
  validateBlueprintDrafts,
  validateQuestionDraft,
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

test('validateQuestionDraft and parseBulkQuestionImportJson validate question metadata and JSON bundles', () => {
  const defaults = createDefaultOptionDrafts();
  assert.equal(defaults.length, 4);
  assert.equal(defaults.filter((o) => o.isCorrect).length, 1);

  assert.equal(
    validateQuestionDraft({
      disciplineId: 'disc-1',
      blueprintModuleId: 'mod-1',
      stemMarkdown: 'What is $2+2$?',
      provenanceNote: 'Original SME item',
      licenceStatus: 'UNVERIFIED',
      mediaObjectKey: '',
      mediaAltText: '',
      options: defaults.map((o, idx) => ({ ...o, bodyMarkdown: `Option ${idx}` })),
      rationaleMarkdown: 'Because $2+2=4$.',
      publishNow: true,
    })?.includes('ORIGINAL_OWNED'),
    true,
  );

  assert.equal(
    validateQuestionDraft({
      disciplineId: 'disc-1',
      blueprintModuleId: 'mod-1',
      stemMarkdown: 'What is $2+2$?',
      provenanceNote: 'Original SME item',
      licenceStatus: 'ORIGINAL_OWNED',
      mediaObjectKey: '',
      mediaAltText: '',
      options: defaults.map((o, idx) => ({ ...o, bodyMarkdown: `Option ${idx}` })),
      rationaleMarkdown: 'Because $2+2=4$.',
      publishNow: true,
    }),
    null,
  );

  const parsedArr = parseBulkQuestionImportJson('[{"moduleCode":"ALG","stemMarkdown":"Q1"}]');
  assert.equal(parsedArr.length, 1);
  const parsedObj = parseBulkQuestionImportJson(
    '{"questions":[{"moduleCode":"ALG","stemMarkdown":"Q2"}]}',
  );
  assert.equal(parsedObj.length, 1);

  assert.throws(() => parseBulkQuestionImportJson(''));
  assert.throws(() => parseBulkQuestionImportJson('{bad json'));
  assert.throws(() => parseBulkQuestionImportJson('{"questions":[]}'));
});

test('formatAdminReverifyNotice formats outcomes into clear operator messages', () => {
  assert.ok(
    formatAdminReverifyNotice({
      orderStatus: 'PAID',
      outcome: 'activated',
      txRef: 'EXITPASS-123-1',
    }).includes('Season Pass is now ACTIVE'),
  );
  assert.ok(
    formatAdminReverifyNotice({
      orderStatus: 'DISPUTED',
      outcome: 'disputed',
      txRef: 'EXITPASS-123-1',
    }).includes('DISPUTED'),
  );
  assert.ok(
    formatAdminReverifyNotice({
      orderStatus: 'PAID',
      outcome: 'already_settled',
      txRef: 'EXITPASS-123-1',
    }).includes('already settled'),
  );
});
