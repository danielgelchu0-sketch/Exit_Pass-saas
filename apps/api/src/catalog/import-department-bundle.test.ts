import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  importDepartmentBundle,
  type DepartmentImportPrismaClient,
  type DepartmentImportTransactionClient,
} from './import-department-bundle.ts';

function createInMemoryDeptPrisma() {
  const csSeId = randomUUID();
  const lawId = randomUUID();
  const disciplines = new Map<string, { id: string; code: string }>([
    ['CS_SE', { id: csSeId, code: 'CS_SE' }],
    ['LAW_LLB', { id: lawId, code: 'LAW_LLB' }],
  ]);
  const csBpId = randomUUID();
  const blueprints = new Map<string, { id: string; disciplineId: string; versionNumber: number }>([
    [`${csSeId}@1`, { id: csBpId, disciplineId: csSeId, versionNumber: 1 }],
  ]);
  const modules = new Map<string, { id: string; blueprintId: string; code: string }>([
    [`${csBpId}@PROG_ALG`, { id: randomUUID(), blueprintId: csBpId, code: 'PROG_ALG' }],
  ]);
  const users: Array<{ id: string; role: string; status: string }> = [
    { id: randomUUID(), role: 'SUPER_ADMIN', status: 'ACTIVE' },
  ];
  const questions: Array<{ id: string; stemMarkdown: string }> = [];
  const mockExams: Array<{ id: string; disciplineId: string; blueprintId: string; title: string }> = [];

  const tx = {
    discipline: {
      async findUnique(args: { where: { code: string } }) {
        return disciplines.get(args.where.code) ?? null;
      },
    },
    blueprint: {
      async upsert(args: {
        where: { disciplineId_versionNumber: { disciplineId: string; versionNumber: number } };
      }) {
        const key = `${args.where.disciplineId_versionNumber.disciplineId}@${args.where.disciplineId_versionNumber.versionNumber}`;
        const existing = blueprints.get(key);
        if (existing !== undefined) return { id: existing.id };
        const created = {
          id: randomUUID(),
          disciplineId: args.where.disciplineId_versionNumber.disciplineId,
          versionNumber: args.where.disciplineId_versionNumber.versionNumber,
        };
        blueprints.set(key, created);
        return { id: created.id };
      },
      async findUnique(args: {
        where: { disciplineId_versionNumber: { disciplineId: string; versionNumber: number } };
      }) {
        const key = `${args.where.disciplineId_versionNumber.disciplineId}@${args.where.disciplineId_versionNumber.versionNumber}`;
        const found = blueprints.get(key);
        if (found === undefined) return null;
        const bpModules = [...modules.values()]
          .filter((m) => m.blueprintId === found.id)
          .map((m) => ({ id: m.id, code: m.code }));
        return { id: found.id, modules: bpModules };
      },
    },
    blueprintModule: {
      async upsert(args: { where: { blueprintId_code: { blueprintId: string; code: string } } }) {
        const key = `${args.where.blueprintId_code.blueprintId}@${args.where.blueprintId_code.code}`;
        const existing = modules.get(key);
        if (existing !== undefined) return { id: existing.id, code: existing.code };
        const created = {
          id: randomUUID(),
          blueprintId: args.where.blueprintId_code.blueprintId,
          code: args.where.blueprintId_code.code,
        };
        modules.set(key, created);
        return { id: created.id, code: created.code };
      },
    },
    user: {
      async findFirst() {
        return users[0] ?? null;
      },
      async create() {
        const created = { id: randomUUID(), role: 'SUPER_ADMIN', status: 'ACTIVE' };
        users.push(created);
        return { id: created.id };
      },
    },
    question: {
      async create(args: { data: { stemMarkdown: string } }) {
        const created = { id: randomUUID(), stemMarkdown: args.data.stemMarkdown };
        questions.push(created);
        return { id: created.id };
      },
    },
    mockExam: {
      async findFirst(args: { where: { disciplineId: string; blueprintId: string; title: string } }) {
        const found = mockExams.find(
          (m) =>
            m.disciplineId === args.where.disciplineId &&
            m.blueprintId === args.where.blueprintId &&
            m.title === args.where.title,
        );
        return found ? { id: found.id } : null;
      },
      async create(args: { data: { disciplineId: string; blueprintId: string; title: string } }) {
        const created = {
          id: randomUUID(),
          disciplineId: args.data.disciplineId,
          blueprintId: args.data.blueprintId,
          title: args.data.title,
        };
        mockExams.push(created);
        return { id: created.id };
      },
    },
  } as unknown as DepartmentImportTransactionClient;

  const prisma: DepartmentImportPrismaClient = {
    async $transaction<T>(fn: (client: DepartmentImportTransactionClient) => Promise<T>) {
      return fn(tx);
    },
  };

  return { prisma, mockExams, questions };
}

test('importDepartmentBundle imports mocks using existing DB blueprint and is idempotent', async () => {
  const { prisma, mockExams, questions } = createInMemoryDeptPrisma();
  const bundle = {
    disciplineCode: 'CS_SE',
    mockExams: [
      {
        disciplineCode: 'CS_SE',
        blueprintVersion: 1,
        title: 'CS 2015 Model Exam',
        examYear: 2023,
        isFreeEligible: true,
        durationMinutes: 90,
        reviewStatus: 'PUBLISHED',
        questions: [
          {
            moduleCode: 'PROG_ALG',
            stemMarkdown: 'What is $O(1)$?',
            provenanceNote: 'Test Q1',
            licenceStatus: 'LICENSED_PARTNER',
            reviewStatus: 'PUBLISHED',
            options: [
              { optionIndex: 0, label: 'A', bodyMarkdown: 'Constant time', isCorrect: true },
              { optionIndex: 1, label: 'B', bodyMarkdown: 'Linear time', isCorrect: false },
            ],
            explanation: { rationaleMarkdown: '$O(1)$ denotes constant time.' },
          },
        ],
      },
    ],
  };

  const first = await importDepartmentBundle(prisma, bundle);
  assert.equal(first.mockExamsCreated, 1);
  assert.equal(first.questionsCreated, 1);
  assert.equal(mockExams.length, 1);
  assert.equal(questions.length, 1);

  const second = await importDepartmentBundle(prisma, bundle);
  assert.equal(second.mockExamsCreated, 0);
  assert.equal(second.mockExamsSkippedExisting, 1);
  assert.equal(mockExams.length, 1);
  assert.equal(questions.length, 1);
});

test('importDepartmentBundle upserts inline blueprint and rejects unknown moduleCode', async () => {
  const { prisma } = createInMemoryDeptPrisma();
  const validWithBlueprint = {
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
        title: 'Law Model Exam 1',
        isFreeEligible: true,
        durationMinutes: 120,
        reviewStatus: 'PUBLISHED',
        questions: [
          {
            moduleCode: 'CONST_LAW',
            stemMarkdown: 'Question 1?',
            provenanceNote: 'Law Q1',
            licenceStatus: 'LICENSED_PARTNER',
            reviewStatus: 'PUBLISHED',
            options: [
              { optionIndex: 0, label: 'A', bodyMarkdown: 'Yes', isCorrect: true },
              { optionIndex: 1, label: 'B', bodyMarkdown: 'No', isCorrect: false },
            ],
            explanation: { rationaleMarkdown: 'Because constitutional supremacy applies.' },
          },
        ],
      },
    ],
  };

  const res = await importDepartmentBundle(prisma, validWithBlueprint);
  assert.equal(res.blueprintUpserted, true);
  assert.equal(res.mockExamsCreated, 1);

  await assert.rejects(() =>
    importDepartmentBundle(prisma, {
      disciplineCode: 'CS_SE',
      mockExams: [
        {
          disciplineCode: 'CS_SE',
          blueprintVersion: 1,
          title: 'Bad Module Exam',
          isFreeEligible: false,
          durationMinutes: 60,
          reviewStatus: 'PUBLISHED',
          questions: [
            {
              moduleCode: 'NON_EXISTENT',
              stemMarkdown: 'Q?',
              provenanceNote: 'Q1',
              licenceStatus: 'LICENSED_PARTNER',
              reviewStatus: 'PUBLISHED',
              options: [
                { optionIndex: 0, label: 'A', bodyMarkdown: '1', isCorrect: true },
                { optionIndex: 1, label: 'B', bodyMarkdown: '2', isCorrect: false },
              ],
              explanation: { rationaleMarkdown: 'Because.' },
            },
          ],
        },
      ],
    }),
  );
});
