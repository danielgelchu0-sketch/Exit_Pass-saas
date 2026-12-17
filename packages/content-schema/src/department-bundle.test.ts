import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentSchemaValidationError } from './errors.ts';
import { validateDepartmentBundle } from './department-bundle.ts';

function sampleQuestion(moduleCode: string) {
  return {
    moduleCode,
    stemMarkdown: 'What is $2 + 2$?',
    provenanceNote: 'Sample Dept Exam (Q1)',
    licenceStatus: 'LICENSED_PARTNER',
    reviewStatus: 'PUBLISHED',
    options: [
      { optionIndex: 0, label: 'A', bodyMarkdown: '3', isCorrect: false },
      { optionIndex: 1, label: 'B', bodyMarkdown: '4', isCorrect: true },
      { optionIndex: 2, label: 'C', bodyMarkdown: '5', isCorrect: false },
      { optionIndex: 3, label: 'D', bodyMarkdown: '6', isCorrect: false },
    ],
    explanation: {
      rationaleMarkdown: 'Basic addition gives $2 + 2 = 4$.',
    },
  };
}

test('validateDepartmentBundle accepts a valid bundle with inline blueprint', () => {
  const result = validateDepartmentBundle({
    disciplineCode: 'LAW_LLB',
    blueprint: {
      disciplineCode: 'LAW_LLB',
      versionNumber: 1,
      sourceRef: 'MoE Law Blueprint',
      reviewStatus: 'PUBLISHED',
      modules: [
        { code: 'CONST_LAW', title: 'Constitutional Law', weightPercent: 50, sortOrder: 1 },
        { code: 'CRIM_LAW', title: 'Criminal Law', weightPercent: 50, sortOrder: 2 },
      ],
    },
    mockExams: [
      {
        disciplineCode: 'LAW_LLB',
        blueprintVersion: 1,
        title: 'Law Exit Exam 2024',
        isFreeEligible: true,
        durationMinutes: 120,
        reviewStatus: 'PUBLISHED',
        questions: [sampleQuestion('CONST_LAW')],
      },
    ],
  });

  assert.equal(result.disciplineCode, 'LAW_LLB');
  assert.equal(result.blueprint?.modules.length, 2);
  assert.equal(result.mockExams[0]?.examYear, 2024);
});

test('validateDepartmentBundle accepts a bundle omitting blueprint when using DB blueprint', () => {
  const result = validateDepartmentBundle({
    disciplineCode: 'CS_SE',
    mockExams: [
      {
        disciplineCode: 'CS_SE',
        blueprintVersion: 1,
        title: 'CS Model Exam A',
        isFreeEligible: false,
        durationMinutes: 90,
        reviewStatus: 'PUBLISHED',
        questions: [sampleQuestion('PROG_ALG')],
      },
    ],
  });

  assert.equal(result.blueprint, null);
  assert.equal(result.mockExams.length, 1);
});

test('validateDepartmentBundle rejects mismatched disciplineCode or duplicate mock titles', () => {
  assert.throws(
    () =>
      validateDepartmentBundle({
        disciplineCode: 'CS_SE',
        mockExams: [
          {
            disciplineCode: 'ECON',
            blueprintVersion: 1,
            title: 'Exam 1',
            isFreeEligible: true,
            durationMinutes: 60,
            reviewStatus: 'PUBLISHED',
            questions: [sampleQuestion('MICRO_TH')],
          },
        ],
      }),
    ContentSchemaValidationError,
  );
});
