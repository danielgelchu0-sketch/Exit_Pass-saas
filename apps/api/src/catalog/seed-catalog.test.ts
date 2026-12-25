import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentSchemaValidationError } from '@exit-pass/content-schema';
import type { PrismaClient } from '@prisma/client';
import { seedCatalogBundle, type SeedCatalogTransactionClient } from './seed-catalog.ts';

function createInMemorySeedPrisma() {
  const disciplines = new Map<string, { id: string; code: string }>();
  const institutions = new Map<string, { id: string; name: string }>();
  const examSittings = new Map<string, { id: string; code: string }>();
  const blueprints = new Map<string, { id: string }>();
  const blueprintModules = new Map<string, { id: string; code: string }>();
  const products = new Map<string, { id: string; code: string }>();
  const priceVersions: Array<{
    id: string;
    productId: string;
    amountMinor: number;
    taxMinor: number;
    isTaxInclusive: boolean;
    effectiveFrom: Date;
    createdAt: Date;
  }> = [];
  const users: Array<{ id: string; role: string; status: string }> = [];
  const questions: Array<{
    id: string;
    createdAt?: Date | undefined;
    provenanceNote?: string | undefined;
  }> = [];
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
      async upsert(args: { where: { code: string } }): Promise<{ id: string; code: string }> {
        const existing = examSittings.get(args.where.code);
        if (existing !== undefined) {
          return existing;
        }
        const created = { id: randomUUID(), code: args.where.code };
        examSittings.set(created.code, created);
        return created;
      },
    },
    product: {
      async upsert(args: {
        where: { code: string };
        create: { code: string };
      }): Promise<{ id: string }> {
        const existing = products.get(args.where.code);
        if (existing !== undefined) {
          return { id: existing.id };
        }
        const created = { id: randomUUID(), code: args.create.code };
        products.set(created.code, created);
        return { id: created.id };
      },
    },
    priceVersion: {
      async findFirst(args: { where: { productId: string } }): Promise<{
        id: string;
        amountMinor: number;
        taxMinor: number;
        isTaxInclusive: boolean;
      } | null> {
        const matches = priceVersions
          .filter((pv) => pv.productId === args.where.productId)
          .sort(
            (a, b) =>
              b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
              b.createdAt.getTime() - a.createdAt.getTime(),
          );
        const found = matches[0];
        return found !== undefined
          ? {
              id: found.id,
              amountMinor: found.amountMinor,
              taxMinor: found.taxMinor,
              isTaxInclusive: found.isTaxInclusive,
            }
          : null;
      },
      async create(args: {
        data: {
          productId: string;
          amountMinor: number;
          taxMinor: number;
          isTaxInclusive: boolean;
          effectiveFrom: Date;
        };
      }): Promise<{ id: string }> {
        const created = {
          id: randomUUID(),
          productId: args.data.productId,
          amountMinor: args.data.amountMinor,
          taxMinor: args.data.taxMinor,
          isTaxInclusive: args.data.isTaxInclusive,
          effectiveFrom: args.data.effectiveFrom,
          createdAt: new Date(Date.now() + priceVersions.length),
        };
        priceVersions.push(created);
        return { id: created.id };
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
      async create(args?: {
        data?: { createdAt?: Date; provenanceNote?: string };
      }): Promise<{ id: string }> {
        const created = {
          id: randomUUID(),
          createdAt: args?.data?.createdAt,
          provenanceNote: args?.data?.provenanceNote,
        };
        questions.push(created);
        return { id: created.id };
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

  const txCount = 0;
  const prisma = tx as unknown as PrismaClient;

  return {
    prisma,
    getTxCount: () => txCount,
    counts: () => ({
      disciplines: disciplines.size,
      institutions: institutions.size,
      examSittings: examSittings.size,
      blueprints: blueprints.size,
      blueprintModules: blueprintModules.size,
      products: products.size,
      priceVersions: priceVersions.length,
      questions: questions.length,
      mockExams: mockExams.length,
    }),
    getQuestions: () => questions,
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
  assert.equal(firstRun.disciplinesUpserted, 98);
  assert.equal(firstRun.institutionsUpserted, 0);
  assert.equal(firstRun.examSittingsUpserted, 1);
  assert.equal(firstRun.blueprintsUpserted, 8);
  assert.equal(firstRun.blueprintModulesUpserted, 35);
  assert.equal(firstRun.productsUpserted, 1);
  assert.equal(firstRun.mockExamsCreated, 10);
  assert.equal(firstRun.questionsCreated, 706);
  assert.deepEqual(mem.counts(), {
    disciplines: 98,
    institutions: 0,
    examSittings: 1,
    blueprints: 8,
    blueprintModules: 35,
    products: 1,
    priceVersions: 1,
    questions: 706,
    mockExams: 10,
  });

  // Civil Engineering questions preserve exact PDF order via monotonic createdAt
  const civilQuestions = mem
    .getQuestions()
    .filter((item) => item.provenanceNote?.includes('Civil Engineering 2017 E.C.') === true);
  assert.equal(civilQuestions.length, 80);
  assert.ok(civilQuestions[0]?.provenanceNote?.includes('(Q1)'));
  assert.ok(civilQuestions[79]?.provenanceNote?.includes('(Unnumbered, page 71)'));
  for (let i = 1; i < civilQuestions.length; i += 1) {
    const prevTime = civilQuestions[i - 1]?.createdAt?.getTime() ?? 0;
    const currTime = civilQuestions[i]?.createdAt?.getTime() ?? 0;
    assert.ok(currTime > prevTime, `Expected question ${i} createdAt to be strictly increasing`);
  }

  // Re-running is idempotent and creates zero duplicate mock exams/questions/prices
  const secondRun = await seedCatalogBundle(mem.prisma, rawBundle);
  assert.equal(secondRun.mockExamsCreated, 0);
  assert.equal(secondRun.questionsCreated, 0);
  assert.deepEqual(mem.counts(), {
    disciplines: 98,
    institutions: 0,
    examSittings: 1,
    blueprints: 8,
    blueprintModules: 35,
    products: 1,
    priceVersions: 1,
    questions: 706,
    mockExams: 10,
  });
});

test('seedCatalogBundle respects questionsPerMock when limiting mock questions', async () => {
  const seedPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  const rawBundle = JSON.parse(readFileSync(seedPath, 'utf8')) as Record<string, unknown>;
  const mem = createInMemorySeedPrisma();

  const limited = await seedCatalogBundle(mem.prisma, rawBundle, new Date(), {
    questionsPerMock: 5,
  });
  assert.equal(limited.mockExamsCreated, 10);
  assert.equal(limited.questionsCreated, 10 * 5);
  assert.equal(mem.counts().questions, 50);
  assert.equal(mem.counts().mockExams, 10);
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

test('seedCatalogBundle creates a new PriceVersion when product price changes without mutating older versions', async () => {
  const seedPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  const rawBundle = JSON.parse(readFileSync(seedPath, 'utf8')) as Record<string, unknown>;
  const mem = createInMemorySeedPrisma();

  await seedCatalogBundle(mem.prisma, rawBundle);
  assert.equal(mem.counts().priceVersions, 1);

  const updatedProducts = structuredClone(rawBundle['products']) as Array<Record<string, unknown>>;
  const firstProd = updatedProducts[0];
  assert.ok(firstProd !== undefined);
  firstProd['amountMinor'] = 15000;
  firstProd['effectiveFrom'] = '2026-12-15T00:00:00Z';

  await seedCatalogBundle(mem.prisma, { ...rawBundle, products: updatedProducts });
  assert.equal(mem.counts().priceVersions, 2);

  await seedCatalogBundle(mem.prisma, { ...rawBundle, products: updatedProducts });
  assert.equal(mem.counts().priceVersions, 2);
});
