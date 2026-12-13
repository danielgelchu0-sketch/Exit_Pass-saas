import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentSchemaValidationError,
  isVerifiedLicenceStatus,
  validateBulkQuestionImportInput,
  validateCreateMockExamInput,
  validateCreateQuestionInput,
  validateUpdateMockExamInput,
  validateUpdateQuestionInput,
} from './index.ts';

const DISCIPLINE_ID = '11111111-1111-4111-8111-111111111111';
const MODULE_ID = '22222222-2222-4222-8222-222222222222';

test('validateCreateQuestionInput accepts valid question with Amharic notes and rejects unverified publishNow', () => {
  const valid = validateCreateQuestionInput({
    disciplineId: DISCIPLINE_ID,
    blueprintModuleId: MODULE_ID,
    stemMarkdown: 'What is $2 + 2$?',
    provenanceNote: 'Original SME item',
    licenceStatus: 'ORIGINAL_OWNED',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: '3', isCorrect: false },
      { optionIndex: 1, label: 'B', bodyMarkdown: '4', isCorrect: true },
    ],
    explanation: {
      rationaleMarkdown: '$2 + 2 = 4$.',
      amharicConceptNotes: 'ሁለት ሲደመር ሁለት አራት ነው።',
    },
    publishNow: true,
  });

  assert.equal(valid.publishNow, true);
  assert.equal(valid.options.length, 2);
  assert.equal(valid.explanation.amharicConceptNotes, 'ሁለት ሲደመር ሁለት አራት ነው።');

  assert.throws(
    () =>
      validateCreateQuestionInput({
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Unverified publish attempt',
        provenanceNote: 'Pending check',
        licenceStatus: 'UNVERIFIED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: 'Yes', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: 'No', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Because yes.' },
        publishNow: true,
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.path === 'question.licenceStatus'),
  );
});

test('validateCreateQuestionInput enforces option uniqueness and strictly 1 correct option', () => {
  // 2 correct options -> rejected
  assert.throws(
    () =>
      validateCreateQuestionInput({
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Pick one',
        provenanceNote: 'Original',
        licenceStatus: 'LICENSED_PARTNER',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: '1', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: '2', isCorrect: true },
        ],
        explanation: { rationaleMarkdown: 'Explanation' },
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.code === 'INVALID_OPTION_SET'),
  );

  // Duplicate optionIndex -> rejected
  assert.throws(
    () =>
      validateCreateQuestionInput({
        disciplineId: DISCIPLINE_ID,
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'Pick one',
        provenanceNote: 'Original',
        licenceStatus: 'ORIGINAL_OWNED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: '1', isCorrect: true },
          { optionIndex: 0, label: 'B', bodyMarkdown: '2', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Explanation' },
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.code === 'DUPLICATE_VALUE'),
  );
});

test('validateUpdateQuestionInput rejects empty payloads and isVerifiedLicenceStatus checks licence', () => {
  assert.throws(
    () => validateUpdateQuestionInput({}),
    (err: unknown) => err instanceof ContentSchemaValidationError,
  );

  const partial = validateUpdateQuestionInput({ stemMarkdown: '  Updated stem  ' });
  assert.equal(partial.stemMarkdown, 'Updated stem');

  assert.equal(isVerifiedLicenceStatus('ORIGINAL_OWNED'), true);
  assert.equal(isVerifiedLicenceStatus('LICENSED_PARTNER'), true);
  assert.equal(isVerifiedLicenceStatus('UNVERIFIED'), false);
  assert.equal(isVerifiedLicenceStatus('REJECTED'), false);
});

test('validateBulkQuestionImportInput supports moduleCode or blueprintModuleId and rejects unverified publishNow', () => {
  const valid = validateBulkQuestionImportInput({
    disciplineId: DISCIPLINE_ID,
    publishNow: true,
    questions: [
      {
        moduleCode: 'alg',
        stemMarkdown: 'Time complexity of binary search?',
        provenanceNote: 'Original SME batch',
        licenceStatus: 'ORIGINAL_OWNED',
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: '$O(\\log n)$', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: '$O(n)$', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Each step halves the search space.' },
      },
      {
        blueprintModuleId: MODULE_ID,
        stemMarkdown: 'What is a primary key?',
        provenanceNote: 'Original SME batch',
        licenceStatus: 'UNVERIFIED',
        publishNow: false,
        options: [
          { optionIndex: 0, label: 'A', bodyMarkdown: 'Unique row identifier', isCorrect: true },
          { optionIndex: 1, label: 'B', bodyMarkdown: 'Temp buffer', isCorrect: false },
        ],
        explanation: { rationaleMarkdown: 'Identifies rows uniquely.' },
      },
    ],
  });

  assert.equal(valid.questions.length, 2);
  assert.equal(valid.questions[0]?.moduleCode, 'ALG');
  assert.equal(valid.questions[0]?.publishNow, true);
  assert.equal(valid.questions[1]?.publishNow, false);

  assert.throws(
    () =>
      validateBulkQuestionImportInput({
        disciplineId: DISCIPLINE_ID,
        questions: [],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.path === 'import.questions'),
  );

  assert.throws(
    () =>
      validateBulkQuestionImportInput({
        disciplineId: DISCIPLINE_ID,
        publishNow: true,
        questions: [
          {
            moduleCode: 'ALG',
            stemMarkdown: 'Unverified publish attempt',
            provenanceNote: 'Pending',
            licenceStatus: 'UNVERIFIED',
            options: [
              { optionIndex: 0, label: 'A', bodyMarkdown: '1', isCorrect: true },
              { optionIndex: 1, label: 'B', bodyMarkdown: '2', isCorrect: false },
            ],
            explanation: { rationaleMarkdown: 'Because 1.' },
          },
        ],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.path === 'import.questions[0].licenceStatus'),
  );
});

test('validateCreateMockExamInput and validateUpdateMockExamInput enforce UUID uniqueness and ranges', () => {
  const BLUEPRINT_ID = '33333333-3333-4333-8333-333333333333';
  const Q1 = '44444444-4444-4444-8444-444444444444';
  const Q2 = '55555555-5555-4555-8555-555555555555';

  const created = validateCreateMockExamInput({
    disciplineId: DISCIPLINE_ID,
    blueprintId: BLUEPRINT_ID,
    title: '  Mock Exam 1  ',
    isFreeEligible: true,
    durationMinutes: 120,
    questionIds: [Q1, Q2],
    publishNow: true,
  });

  assert.equal(created.title, 'Mock Exam 1');
  assert.equal(created.isFreeEligible, true);
  assert.equal(created.publishNow, true);
  assert.deepEqual(created.questionIds, [Q1, Q2]);

  assert.throws(
    () =>
      validateCreateMockExamInput({
        disciplineId: DISCIPLINE_ID,
        blueprintId: BLUEPRINT_ID,
        title: 'Dupes',
        durationMinutes: 60,
        questionIds: [Q1, Q1],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.code === 'DUPLICATE_VALUE'),
  );

  assert.throws(
    () => validateUpdateMockExamInput({}),
    (err: unknown) => err instanceof ContentSchemaValidationError,
  );

  const patched = validateUpdateMockExamInput({
    title: 'Updated Title',
    durationMinutes: 90,
  });
  assert.equal(patched.title, 'Updated Title');
  assert.equal(patched.durationMinutes, 90);
});
