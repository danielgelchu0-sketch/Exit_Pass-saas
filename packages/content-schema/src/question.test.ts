import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentSchemaValidationError,
  isVerifiedLicenceStatus,
  validateCreateQuestionInput,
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
