import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentSchemaValidationError } from '@exit-pass/content-schema';
import {
  seedCatalogBundle,
  type SeedCatalogPrismaClient,
  type SeedCatalogTransactionClient,
} from './seed-catalog.ts';

function createInMemorySeedPrisma() {
  const disciplines = new Map<string, { id: string; code: string }>();
  const institutions = new Map<string, { id: string; name: string }>();
  const examSittings = new Map<string, { id: string; code: string }>();
  const blueprints = new Map<string, { id: string }>();
  const blueprintModules = new Map<string, { id: string; code: string }>();
  const users: Array<{ id: string; role: string; status: string }> = [];
  const questions: Array<{ id: string }> = [];
  const mockExams: Array<{ id: string; disciplineId: string; blueprintId: string; title: string }> =
    [];

  const tx = {
    discipline: {
      async upsert(args: {
        where: { code: string };
        create: { code: string };
      }): Promise<{ id: string; code: string }> {
        const existing = disciplines.get(args.where.code);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID(), code: args.create.code };
        disciplines.set(created.code, created);
        return created;
      },
    },
    institution: {
      async upsert(args: { where: { name: string } }): Promise<{ id: string }> {
        const existing = institutions.get(args.where.name);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID(), name: args.where.name };
        institutions.set(created.name, created);
        return created;
      },
    },
    examSitting: {
      async upsert(args: { where: { code: string } }): Promise<{ id: string }> {
        const existing = examSittings.get(args.where.code);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID(), code: args.where.code };
        examSittings.set(created.code, created);
        return created;
      },
    },
    blueprint: {
      async upsert(args: {
        where: { disciplineId_versionNumber: { disciplineId: string; versionNumber: number } };
      }): Promise<{ id: string }> {
        const key = `${args.where.disciplineId_versionNumber.disciplineId}:${args.where.disciplineId_versionNumber.versionNumber}`;
        const existing = blueprints.get(key);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID() };
        blueprints.set(key, created);
        return created;
      },
    },
    blueprintModule: {
      async upsert(args: {
        where: { blueprintId_code: { blueprintId: string; code: string } };
      }): Promise<{ id: string; code: string }> {
        const key = `${args.where.blueprintId_code.blueprintId}:${args.where.blueprintId_code.code}`;
        const existing = blueprintModules.get(key);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID(), code: args.where.blueprintId_code.code };
        blueprintModules.set(key, created);
        return created;
      },
    },
    user: {
      async findFirst(): Promise<{ id: string } | null> {
        return users[0] ?? null;
      },
      async create(args: { data: { role: string; status: string } }): Promise<{ id: string }> {
        const created = { id: randomUUID(), role: args.data.role, status: args.data.status };
        users.push(created);
        return { id: created.id };
      },
    },
    question: {
      async create(): Promise<{ id: string }> {
        const created = { id: randomUUID() };
        questions.push(created);
        return created;
      },
    },
    mockExam: {
      async findFirst(args: {
        where: { disciplineId: string; blueprintId: string; title: string };
      }): Promise<{ id: string } | null> {
        const found = mockExams.find(
          (m) =>
            m.disciplineId === args.where.disciplineId &&
            m.blueprintId === args.where.blueprintId &&
            m.title === args.where.title,
        );
        return found !== undefined ? { id: found.id } : null;
      },
      async create(args: {
        data: { disciplineId: string; blueprintId: string; title: string };
      }): Promise<{ id: string }> {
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
  } as unknown as SeedCatalogTransactionClient;

  let txCount = 0;
  const prisma: SeedCatalogPrismaClient = {
    async $transaction<T>(fn: (client: SeedCatalogTransactionClient) => Promise<T>): Promise<T> {
      txCount += 1;
      return fn(tx);
    },
  };

  return {
    prisma,
    getTxCount: () => txCount,
    counts: () => ({
      disciplines: disciplines.size,
      institutions: institutions.size,
      examSittings: examSittings.size,
      blueprints: blueprints.size,
      blueprintModules: blueprintModules.size,
      questions: questions.length,
      mockExams: mockExams.length,
    }),
  };
}

test('seedCatalogBundle seeds Wave-1 catalog and sample mock exam idempotently', async () => {
  const seedPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  const rawBundle: unknown = JSON.parse(readFileSync(seedPath, 'utf8'));
  const mem = createInMemorySeedPrisma();

  const firstRun = await seedCatalogBundle(mem.prisma, rawBundle);
  assert.equal(firstRun.disciplinesUpserted, 6);
  assert.equal(firstRun.institutionsUpserted, 6);
  assert.equal(firstRun.examSittingsUpserted, 1);
  assert.equal(firstRun.blueprintsUpserted, 6);
  assert.equal(firstRun.blueprintModulesUpserted, 24);
  assert.equal(firstRun.mockExamsCreated, 1);
  assert.equal(firstRun.questionsCreated, 4);
  assert.deepEqual(mem.counts(), {
    disciplines: 6,
    institutions: 6,
    examSittings: 1,
    blueprints: 6,
    blueprintModules: 24,
    questions: 4,
    mockExams: 1,
  });

  // Re-running is idempotent and creates zero duplicate mock exams/questions
  const secondRun = await seedCatalogBundle(mem.prisma, rawBundle);
  assert.equal(secondRun.mockExamsCreated, 0);
  assert.equal(secondRun.questionsCreated, 0);
  assert.deepEqual(mem.counts(), {
    disciplines: 6,
    institutions: 6,
    examSittings: 1,
    blueprints: 6,
    blueprintModules: 24,
    questions: 4,
    mockExams: 1,
  });
});

test('seedCatalogBundle rejects invalid blueprint weight sums before opening DB transaction', async () => {
  const seedPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  const rawBundle = JSON.parse(readFileSync(seedPath, 'utf8')) as Record<string, unknown>;
  const badBlueprints = structuredClone(rawBundle['blueprints']) as Array<{
    modules: Array<{ weightPercent: number }>;
  }>;
  const firstBp = badBlueprints[0];
  assert.ok(firstBp !== undefined && firstBp.modules[0] !== undefined);
  firstBp.modules[0].weightPercent = 10; // Breaks 100% sum

  const mem = createInMemorySeedPrisma();
  await assert.rejects(
    async () => {
      await seedCatalogBundle(mem.prisma, { ...rawBundle, blueprints: badBlueprints });
    },
    (err: unknown) => err instanceof ContentSchemaValidationError,
  );
  assert.equal(mem.getTxCount(), 0);
});
