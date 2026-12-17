import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentSchemaValidationError,
  validateBlueprintInput,
  validateDisciplineInput,
  validateExamSittingInput,
  validateInstitutionInput,
  validateSeedCatalogBundle,
} from './index.ts';

test('validateDisciplineInput validates Wave-1 discipline shape and rejects invalid codes', () => {
  const valid = validateDisciplineInput({
    code: 'CS_SE',
    name: 'Computer Science and Software Engineering',
    amharicName: 'ኮምፒውተር ሳይንስ',
    isLaunched: true,
    examQuestionCount: 100,
    examDurationMinutes: 120,
    permittedAidsJson: { calculator: false, scratchpad: true },
  });
  assert.equal(valid.code, 'CS_SE');
  assert.equal(valid.isLaunched, true);
  assert.equal(valid.examQuestionCount, 100);

  assert.throws(
    () =>
      validateDisciplineInput({
        code: 'bad-code!',
        name: 'Test',
        isLaunched: true,
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some(
        (issue) => issue.path === 'discipline.code' && issue.code === 'INVALID_FORMAT',
      ),
  );
});

test('validateInstitutionInput validates PUBLIC/PRIVATE institutions and rejects invalid types', () => {
  const valid = validateInstitutionInput({
    name: 'Addis Ababa University',
    shortCode: 'AAU',
    type: 'PUBLIC',
    region: 'Addis Ababa',
  });
  assert.equal(valid.type, 'PUBLIC');
  assert.equal(valid.isActive, true);

  assert.throws(
    () =>
      validateInstitutionInput({
        name: 'Example College',
        type: 'INTERNATIONAL',
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.path === 'institution.type'),
  );
});

test('validateBlueprintInput enforces strict 100% module weight sum and unique module codes', () => {
  const valid = validateBlueprintInput({
    disciplineCode: 'CS_SE',
    versionNumber: 1,
    sourceRef: 'MoE Public Syllabus',
    reviewStatus: 'PUBLISHED',
    modules: [
      { code: 'DSA', title: 'Data Structures', weightPercent: 40, sortOrder: 1 },
      { code: 'DB', title: 'Databases', weightPercent: 35, sortOrder: 2 },
      { code: 'NET', title: 'Networks', weightPercent: 25, sortOrder: 3 },
    ],
  });
  assert.equal(valid.modules.length, 3);

  // Under 100% -> rejected
  assert.throws(
    () =>
      validateBlueprintInput({
        disciplineCode: 'CS_SE',
        versionNumber: 1,
        sourceRef: 'MoE Public Syllabus',
        modules: [
          { code: 'DSA', title: 'Data Structures', weightPercent: 50, sortOrder: 1 },
          { code: 'DB', title: 'Databases', weightPercent: 40, sortOrder: 2 },
        ],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.code === 'BLUEPRINT_WEIGHT_SUM'),
  );

  // Over 100% -> rejected
  assert.throws(
    () =>
      validateBlueprintInput({
        disciplineCode: 'CS_SE',
        versionNumber: 1,
        sourceRef: 'MoE Public Syllabus',
        modules: [
          { code: 'DSA', title: 'Data Structures', weightPercent: 60, sortOrder: 1 },
          { code: 'DB', title: 'Databases', weightPercent: 50, sortOrder: 2 },
        ],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.code === 'BLUEPRINT_WEIGHT_SUM'),
  );

  // Duplicate module code -> rejected
  assert.throws(
    () =>
      validateBlueprintInput({
        disciplineCode: 'CS_SE',
        versionNumber: 1,
        sourceRef: 'MoE Public Syllabus',
        modules: [
          { code: 'DSA', title: 'Data Structures A', weightPercent: 50, sortOrder: 1 },
          { code: 'DSA', title: 'Data Structures B', weightPercent: 50, sortOrder: 2 },
        ],
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.code === 'DUPLICATE_VALUE'),
  );
});

test('validateExamSittingInput enforces UTC timestamps, date ordering, and passMarkPercent bounds', () => {
  const sitting = validateExamSittingInput({
    code: 'EAES_2027_JUNE',
    label: 'June 2027 Sitting',
    examWindowStart: '2027-06-14T05:00:00Z',
    examWindowEnd: '2027-06-25T15:00:00Z',
    passValidFrom: '2026-12-01T00:00:00Z',
    passValidUntil: '2027-07-15T20:59:59Z',
  });
  assert.equal(sitting.passMarkPercent, 50);
  assert.equal(sitting.isActive, true);

  // passValidUntil before examWindowEnd -> rejected
  assert.throws(
    () =>
      validateExamSittingInput({
        code: 'EAES_BAD',
        label: 'Invalid Sitting',
        examWindowStart: '2027-06-14T05:00:00Z',
        examWindowEnd: '2027-06-25T15:00:00Z',
        passValidFrom: '2026-12-01T00:00:00Z',
        passValidUntil: '2027-06-20T00:00:00Z',
        passMarkPercent: 50,
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.code === 'INVALID_DATE_RANGE'),
  );

  // Missing timezone offset -> rejected
  assert.throws(
    () =>
      validateExamSittingInput({
        code: 'EAES_NAIVE',
        label: 'Naive Date Sitting',
        examWindowStart: '2027-06-14T05:00:00',
        examWindowEnd: '2027-06-25T15:00:00Z',
        passValidFrom: '2026-12-01T00:00:00Z',
        passValidUntil: '2027-07-15T20:59:59Z',
      }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.path === 'examSitting.examWindowStart'),
  );
});

test('validateSeedCatalogBundle validates the Wave-1 catalog JSON file and rejects unverified questions', () => {
  const seedPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../infra/db/seeds/wave1-catalog.json',
  );
  const raw = JSON.parse(readFileSync(seedPath, 'utf8')) as Record<string, unknown>;
  const validated = validateSeedCatalogBundle(raw);

  assert.equal(validated.disciplines.length, 98);
  assert.equal(validated.institutions.length, 7);
  assert.equal(validated.institutions[0]?.name, 'Haramaya University');
  assert.equal(validated.examSittings.length, 1);
  assert.equal(validated.blueprints.length, 8);
  assert.equal(validated.products.length, 1);
  assert.equal(validated.products[0]?.amountMinor, 9900);
  assert.equal(validated.mockExams.length, 10);
  assert.equal(validated.mockExams[0]?.questions.length, 18);
  assert.equal(validated.mockExams[1]?.questions.length, 18);
  assert.equal(validated.mockExams[2]?.questions.length, 18);
  assert.equal(validated.mockExams[3]?.disciplineCode, 'CIVIL_ENG');
  assert.equal(validated.mockExams[3]?.questions.length, 80);
  assert.equal(validated.mockExams[4]?.disciplineCode, 'ACCT_FIN');
  assert.equal(validated.mockExams[4]?.questions.length, 88);
  assert.equal(validated.mockExams[5]?.disciplineCode, 'CHEM_ENG');
  assert.equal(validated.mockExams[5]?.questions.length, 97);
  assert.equal(validated.mockExams[6]?.disciplineCode, 'CIVIL_ENG');
  assert.equal(validated.mockExams[6]?.questions.length, 111);
  assert.equal(validated.mockExams[7]?.disciplineCode, 'CIVIL_ENG');
  assert.equal(validated.mockExams[7]?.questions.length, 100);
  assert.equal(validated.mockExams[8]?.disciplineCode, 'CS_SE');
  assert.equal(validated.mockExams[8]?.questions.length, 99);
  assert.equal(validated.mockExams[9]?.disciplineCode, 'NURS_PH');
  assert.equal(validated.mockExams[9]?.questions.length, 77);

  // Reject unverified provenance in seed bundle
  const tamperedMockExams = structuredClone(raw['mockExams']) as Array<Record<string, unknown>>;
  const firstExam = tamperedMockExams[0];
  assert.ok(firstExam !== undefined);
  const questions = firstExam['questions'] as Array<Record<string, unknown>>;
  const firstQ = questions[0];
  assert.ok(firstQ !== undefined);
  firstQ['licenceStatus'] = 'UNVERIFIED';

  assert.throws(
    () => validateSeedCatalogBundle({ ...raw, mockExams: tamperedMockExams }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((issue) => issue.path.endsWith('.licenceStatus')),
  );
});
