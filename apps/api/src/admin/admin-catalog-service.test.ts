import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import {
  createPrismaAdminCatalogRepository,
  type AdminCatalogRepository,
} from './admin-catalog-repository.ts';
import { createAdminCatalogService } from './admin-catalog-service.ts';

function createInMemoryAdminCatalogDb() {
  let seq = 0;
  const nextUuid = () => {
    seq += 1;
    return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
  };

  const disciplines: Array<{
    id: string;
    code: string;
    name: string;
    amharicName: string | null;
    isLaunched: boolean;
    examQuestionCount: number | null;
    examDurationMinutes: number | null;
    permittedAidsJson: unknown;
    createdAt: Date;
  }> = [];

  const blueprints: Array<{
    id: string;
    disciplineId: string;
    versionNumber: number;
    sourceRef: string;
    reviewStatus:
      'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';
    effectiveFrom: Date | null;
    createdAt: Date;
  }> = [];

  const blueprintModules: Array<{
    id: string;
    blueprintId: string;
    code: string;
    title: string;
    amharicTitle: string | null;
    weightPercent: number;
    sortOrder: number;
  }> = [];

  const referencedModuleIds = new Set<string>();

  const examSittings: Array<{
    id: string;
    code: string;
    label: string;
    examWindowStart: Date;
    examWindowEnd: Date;
    passValidFrom: Date;
    passValidUntil: Date;
    passMarkPercent: number;
    isActive: boolean;
    createdAt: Date;
  }> = [];

  const products: Array<{
    id: string;
    code: string;
    name: string;
    type: 'SEASON_PASS' | 'GROUP_SEAT_PACK';
    disciplineId: string | null;
    examSittingId: string;
    isActive: boolean;
    createdAt: Date;
  }> = [];

  const priceVersions: Array<{
    id: string;
    productId: string;
    currency: string;
    amountMinor: number;
    taxMinor: number;
    isTaxInclusive: boolean;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    createdAt: Date;
  }> = [];

  const orders: Array<{
    id: string;
    productId: string;
    priceVersionId: string;
    totalAmountMinor: number;
  }> = [];

  const auditLogs: Array<{
    actorUserId: string;
    action: string;
    targetType: string;
    targetId: string;
    beforeJson?: unknown;
    afterJson?: unknown;
  }> = [];

  const now = new Date('2026-12-13T10:00:00.000Z');

  const txClient = {
    discipline: {
      async findUnique(args: { where: { id?: string; code?: string } }) {
        if (args.where.id !== undefined) {
          return disciplines.find((d) => d.id === args.where.id) ?? null;
        }
        if (args.where.code !== undefined) {
          return disciplines.find((d) => d.code === args.where.code) ?? null;
        }
        return null;
      },
      async create(args: {
        data: {
          code: string;
          name: string;
          amharicName: string | null;
          isLaunched: boolean;
          examQuestionCount: number | null;
          examDurationMinutes: number | null;
          permittedAidsJson: unknown;
        };
      }) {
        if (disciplines.some((d) => d.code === args.data.code)) {
          const err = new Error('Unique constraint') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row = {
          id: nextUuid(),
          code: args.data.code,
          name: args.data.name,
          amharicName: args.data.amharicName,
          isLaunched: args.data.isLaunched,
          examQuestionCount: args.data.examQuestionCount,
          examDurationMinutes: args.data.examDurationMinutes,
          permittedAidsJson:
            typeof args.data.permittedAidsJson === 'object' &&
            args.data.permittedAidsJson !== null &&
            'constructor' in args.data.permittedAidsJson &&
            args.data.permittedAidsJson.constructor?.name === 'NullTypes'
              ? null
              : args.data.permittedAidsJson,
          createdAt: now,
        };
        // Normalize Prisma.DbNull
        if (String(row.permittedAidsJson) === 'DbNull') {
          row.permittedAidsJson = null;
        }
        disciplines.push(row);
        return row;
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const row = disciplines.find((d) => d.id === args.where.id);
        if (!row) throw new Error('Missing discipline');
        if (typeof args.data['name'] === 'string') row.name = args.data['name'];
        if (args.data['amharicName'] !== undefined) {
          row.amharicName = args.data['amharicName'] as string | null;
        }
        if (typeof args.data['isLaunched'] === 'boolean') row.isLaunched = args.data['isLaunched'];
        if (args.data['examQuestionCount'] !== undefined) {
          row.examQuestionCount = args.data['examQuestionCount'] as number | null;
        }
        if (args.data['examDurationMinutes'] !== undefined) {
          row.examDurationMinutes = args.data['examDurationMinutes'] as number | null;
        }
        if (args.data['permittedAidsJson'] !== undefined) {
          row.permittedAidsJson =
            String(args.data['permittedAidsJson']) === 'DbNull'
              ? null
              : args.data['permittedAidsJson'];
        }
        return row;
      },
    },
    blueprint: {
      async findFirst(args: { where: { disciplineId: string } }) {
        const matching = blueprints
          .filter((b) => b.disciplineId === args.where.disciplineId)
          .sort((a, b) => b.versionNumber - a.versionNumber);
        return matching[0] ?? null;
      },
      async findUnique(args: { where: { id: string } }) {
        const bp = blueprints.find((b) => b.id === args.where.id);
        if (!bp) return null;
        const disc = disciplines.find((d) => d.id === bp.disciplineId);
        if (disc === undefined) throw new Error('Missing discipline');
        const mods = blueprintModules
          .filter((m) => m.blueprintId === bp.id)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        return { ...bp, discipline: { code: disc.code, name: disc.name }, modules: mods };
      },
      async create(args: {
        data: {
          disciplineId: string;
          versionNumber: number;
          sourceRef: string;
          reviewStatus:
            'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';
          effectiveFrom: Date | null;
          modules: {
            create: Array<{
              code: string;
              title: string;
              amharicTitle: string | null;
              weightPercent: number;
              sortOrder: number;
            }>;
          };
        };
      }) {
        if (
          blueprints.some(
            (b) =>
              b.disciplineId === args.data.disciplineId &&
              b.versionNumber === args.data.versionNumber,
          )
        ) {
          const err = new Error('Unique constraint') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const bp = {
          id: nextUuid(),
          disciplineId: args.data.disciplineId,
          versionNumber: args.data.versionNumber,
          sourceRef: args.data.sourceRef,
          reviewStatus: args.data.reviewStatus,
          effectiveFrom: args.data.effectiveFrom,
          createdAt: now,
        };
        blueprints.push(bp);
        for (const m of args.data.modules.create) {
          blueprintModules.push({
            id: nextUuid(),
            blueprintId: bp.id,
            code: m.code,
            title: m.title,
            amharicTitle: m.amharicTitle,
            weightPercent: m.weightPercent,
            sortOrder: m.sortOrder,
          });
        }
        const disc = disciplines.find((d) => d.id === bp.disciplineId);
        if (disc === undefined) throw new Error('Missing discipline');
        const mods = blueprintModules.filter((m) => m.blueprintId === bp.id);
        return { ...bp, discipline: { code: disc.code, name: disc.name }, modules: mods };
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const bp = blueprints.find((b) => b.id === args.where.id);
        if (!bp) throw new Error('Missing blueprint');
        if (typeof args.data['sourceRef'] === 'string') bp.sourceRef = args.data['sourceRef'];
        if (typeof args.data['reviewStatus'] === 'string') {
          bp.reviewStatus = args.data['reviewStatus'] as typeof bp.reviewStatus;
        }
        if (args.data['effectiveFrom'] !== undefined) {
          bp.effectiveFrom = args.data['effectiveFrom'] as Date | null;
        }
        const disc = disciplines.find((d) => d.id === bp.disciplineId);
        if (disc === undefined) throw new Error('Missing discipline');
        const mods = blueprintModules
          .filter((m) => m.blueprintId === bp.id)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        return { ...bp, discipline: { code: disc.code, name: disc.name }, modules: mods };
      },
    },
    blueprintModule: {
      async delete(args: { where: { id: string } }) {
        const idx = blueprintModules.findIndex((m) => m.id === args.where.id);
        if (idx >= 0) blueprintModules.splice(idx, 1);
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const mod = blueprintModules.find((m) => m.id === args.where.id);
        if (mod === undefined) throw new Error('Missing blueprint module');
        if (typeof args.data['title'] === 'string') mod.title = args.data['title'];
        if (args.data['amharicTitle'] !== undefined) {
          mod.amharicTitle = args.data['amharicTitle'] as string | null;
        }
        if (typeof args.data['weightPercent'] === 'number') {
          mod.weightPercent = args.data['weightPercent'];
        }
        if (typeof args.data['sortOrder'] === 'number') mod.sortOrder = args.data['sortOrder'];
        return mod;
      },
      async create(args: {
        data: {
          blueprintId: string;
          code: string;
          title: string;
          amharicTitle: string | null;
          weightPercent: number;
          sortOrder: number;
        };
      }) {
        const row = { id: nextUuid(), ...args.data };
        blueprintModules.push(row);
        return row;
      },
    },
    question: {
      async count(args: { where: { blueprintModuleId: string } }) {
        return referencedModuleIds.has(args.where.blueprintModuleId) ? 1 : 0;
      },
    },
    masterySnapshot: {
      async count() {
        return 0;
      },
    },
    examSitting: {
      async findUnique(args: { where: { id: string } }) {
        return examSittings.find((s) => s.id === args.where.id) ?? null;
      },
      async create(args: { data: Omit<(typeof examSittings)[number], 'id' | 'createdAt'> }) {
        if (examSittings.some((s) => s.code === args.data.code)) {
          const err = new Error('Unique constraint') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row = { id: nextUuid(), ...args.data, createdAt: now };
        examSittings.push(row);
        return row;
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const row = examSittings.find((s) => s.id === args.where.id);
        if (row === undefined) throw new Error('Missing sitting');
        Object.assign(row, args.data);
        return row;
      },
    },
    product: {
      async findUnique(args: { where: { id: string } }) {
        const prod = products.find((p) => p.id === args.where.id);
        if (!prod) return null;
        const pvs = priceVersions
          .filter((pv) => pv.productId === prod.id)
          .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
        return { ...prod, priceVersions: pvs };
      },
      async create(args: {
        data: {
          code: string;
          name: string;
          type: 'SEASON_PASS' | 'GROUP_SEAT_PACK';
          disciplineId: string | null;
          examSittingId: string;
          isActive: boolean;
        };
      }) {
        if (products.some((p) => p.code === args.data.code)) {
          const err = new Error('Unique constraint') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row = { id: nextUuid(), ...args.data, createdAt: now };
        products.push(row);
        return { ...row, priceVersions: [] };
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const prod = products.find((p) => p.id === args.where.id);
        if (prod === undefined) throw new Error('Missing product');
        Object.assign(prod, args.data);
        const pvs = priceVersions
          .filter((pv) => pv.productId === prod.id)
          .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
        return { ...prod, priceVersions: pvs };
      },
    },
    priceVersion: {
      async updateMany(args: {
        where: { productId: string; effectiveUntil: null; effectiveFrom: { lt: Date } };
        data: { effectiveUntil: Date };
      }) {
        let count = 0;
        for (const pv of priceVersions) {
          if (
            pv.productId === args.where.productId &&
            pv.effectiveUntil === null &&
            pv.effectiveFrom.getTime() < args.where.effectiveFrom.lt.getTime()
          ) {
            pv.effectiveUntil = args.data.effectiveUntil;
            count += 1;
          }
        }
        return { count };
      },
      async create(args: {
        data: {
          productId: string;
          currency: string;
          amountMinor: number;
          taxMinor: number;
          isTaxInclusive: boolean;
          effectiveFrom: Date;
          effectiveUntil: Date | null;
        };
      }) {
        const row = { id: nextUuid(), ...args.data, createdAt: now };
        priceVersions.push(row);
        return row;
      },
    },
    auditLog: {
      async create(args: { data: (typeof auditLogs)[number] }) {
        auditLogs.push(args.data);
        return args.data;
      },
    },
  };

  const prisma = {
    async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
    discipline: {
      async findMany() {
        return [...disciplines];
      },
    },
    blueprint: {
      async findMany(args: { where?: { disciplineId?: string } }) {
        return blueprints
          .filter((b) =>
            args.where?.disciplineId !== undefined
              ? b.disciplineId === args.where.disciplineId
              : true,
          )
          .map((bp) => ({
            ...bp,
            discipline: (() => {
              const disc = disciplines.find((d) => d.id === bp.disciplineId);
              if (disc === undefined) throw new Error('Missing discipline');
              return { code: disc.code, name: disc.name };
            })(),
            modules: blueprintModules
              .filter((m) => m.blueprintId === bp.id)
              .sort((a, b) => a.sortOrder - b.sortOrder),
          }));
      },
      async findUnique(args: { where: { id: string } }) {
        return txClient.blueprint.findUnique(args);
      },
    },
    examSitting: {
      async findMany() {
        return [...examSittings];
      },
      async findUnique(args: { where: { id: string } }) {
        return txClient.examSitting.findUnique(args);
      },
    },
    product: {
      async findMany() {
        return products.map((p) => ({
          ...p,
          priceVersions: priceVersions
            .filter((pv) => pv.productId === p.id)
            .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime()),
        }));
      },
    },
  };

  const repository: AdminCatalogRepository = createPrismaAdminCatalogRepository(
    prisma as unknown as Parameters<typeof createPrismaAdminCatalogRepository>[0],
  );

  return {
    repository,
    disciplines,
    blueprints,
    blueprintModules,
    referencedModuleIds,
    examSittings,
    products,
    priceVersions,
    orders,
    auditLogs,
  };
}

const ADMIN_CTX = {
  actorUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  actorRole: 'SUPER_ADMIN',
} as const;

const OPS_CTX = {
  actorUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  actorRole: 'OPS_ADMIN',
} as const;

test('admin catalog service rejects non-admin roles with 403 FORBIDDEN', async () => {
  const db = createInMemoryAdminCatalogDb();
  const service = createAdminCatalogService({ repository: db.repository });

  for (const role of ['LEARNER', 'GROUP_ADMIN', 'CONTENT_AUTHOR', 'CONTENT_REVIEWER'] as const) {
    await assert.rejects(
      () => service.listDisciplines({ actorUserId: 'u1', actorRole: role }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'FORBIDDEN',
    );
    await assert.rejects(
      () =>
        service.createExamSitting(
          { actorUserId: 'u1', actorRole: role },
          {
            code: 'EAES_2027',
            label: '2027 Exit Exam',
            examWindowStart: '2027-06-14T08:00:00+03:00',
            examWindowEnd: '2027-06-25T18:00:00+03:00',
            passValidFrom: '2026-12-01T00:00:00+03:00',
            passValidUntil: '2027-07-15T23:59:59+03:00',
          },
        ),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'FORBIDDEN',
    );
  }
});

test('admin can create and launch a discipline and writes immutable AuditLog entries', async () => {
  const db = createInMemoryAdminCatalogDb();
  const service = createAdminCatalogService({ repository: db.repository });

  const created = await service.createDiscipline(ADMIN_CTX, {
    code: 'ACCT',
    name: 'Accounting and Finance',
    amharicName: 'አካውንቲንግ እና ፋይናንስ',
    isLaunched: false,
    examQuestionCount: 100,
    examDurationMinutes: 120,
    permittedAidsJson: { calculator: 'basic' },
  });
  assert.equal(created.code, 'ACCT');
  assert.equal(created.isLaunched, false);

  await assert.rejects(
    () =>
      service.createDiscipline(ADMIN_CTX, {
        code: 'ACCT',
        name: 'Duplicate',
        isLaunched: false,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'CONFLICT',
  );

  const launched = await service.updateDiscipline(OPS_CTX, created.id, {
    isLaunched: true,
    examQuestionCount: 120,
  });
  assert.equal(launched.isLaunched, true);
  assert.equal(launched.examQuestionCount, 120);

  assert.equal(db.auditLogs.length, 2);
  assert.equal(db.auditLogs[0]?.action, 'ADMIN_DISCIPLINE_CREATED');
  assert.equal(db.auditLogs[1]?.action, 'ADMIN_DISCIPLINE_UPDATED');
});

test('admin blueprints enforce strict 100% module weights and protect referenced modules', async () => {
  const db = createInMemoryAdminCatalogDb();
  const service = createAdminCatalogService({ repository: db.repository });

  const disc = await service.createDiscipline(ADMIN_CTX, {
    code: 'CS',
    name: 'Computer Science',
    isLaunched: true,
    examQuestionCount: 100,
    examDurationMinutes: 120,
  });

  await assert.rejects(
    () =>
      service.createBlueprint(ADMIN_CTX, {
        disciplineId: disc.id,
        sourceRef: 'https://moe.gov.et/cs-blueprint.pdf',
        modules: [
          { code: 'ALG', title: 'Algorithms', weightPercent: 40 },
          { code: 'NET', title: 'Networks', weightPercent: 50 },
        ],
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 400 &&
      err.message.includes('sum strictly to 100%'),
  );

  const bp = await service.createBlueprint(ADMIN_CTX, {
    disciplineId: disc.id,
    sourceRef: 'https://moe.gov.et/cs-blueprint.pdf',
    reviewStatus: 'PUBLISHED',
    modules: [
      { code: 'ALG', title: 'Algorithms', weightPercent: 60 },
      { code: 'NET', title: 'Networks', weightPercent: 40 },
    ],
  });
  assert.equal(bp.versionNumber, 1);
  assert.equal(bp.modules.length, 2);

  // Simulate a question referencing the ALG module
  const algModule = bp.modules.find((m) => m.code === 'ALG');
  assert.ok(algModule !== undefined);
  db.referencedModuleIds.add(algModule.id);

  // Removing referenced module fails with 409 CONFLICT
  await assert.rejects(
    () =>
      service.updateBlueprint(ADMIN_CTX, bp.id, {
        modules: [{ code: 'NET', title: 'Networks', weightPercent: 100 }],
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'CONFLICT',
  );

  // Editing weights to sum to 100% while keeping referenced module succeeds
  const updated = await service.updateBlueprint(ADMIN_CTX, bp.id, {
    modules: [
      { code: 'ALG', title: 'Algorithms & DS', weightPercent: 50, sortOrder: 0 },
      { code: 'NET', title: 'Computer Networks', weightPercent: 30, sortOrder: 1 },
      { code: 'DB', title: 'Database Systems', weightPercent: 20, sortOrder: 2 },
    ],
  });
  assert.equal(updated.modules.length, 3);
  assert.equal(
    updated.modules.reduce((acc, m) => acc + m.weightPercent, 0),
    100,
  );
});

test('admin exam sittings validate Africa/Addis_Ababa date ranges and unique codes', async () => {
  const db = createInMemoryAdminCatalogDb();
  const service = createAdminCatalogService({ repository: db.repository });

  // Invalid date range: passValidUntil precedes examWindowEnd
  await assert.rejects(
    () =>
      service.createExamSitting(ADMIN_CTX, {
        code: 'EAES_2027_JUNE',
        label: '2027 June Sitting',
        examWindowStart: '2027-06-14T08:00:00+03:00',
        examWindowEnd: '2027-06-25T18:00:00+03:00',
        passValidFrom: '2026-12-01T00:00:00+03:00',
        passValidUntil: '2027-06-20T00:00:00+03:00',
        passMarkPercent: 50,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  const sitting = await service.createExamSitting(ADMIN_CTX, {
    code: 'EAES_2027_JUNE',
    label: '2027 June Sitting',
    examWindowStart: '2027-06-14T08:00:00+03:00',
    examWindowEnd: '2027-06-25T18:00:00+03:00',
    passValidFrom: '2026-12-01T00:00:00+03:00',
    passValidUntil: '2027-07-15T23:59:59+03:00',
    passMarkPercent: 50,
  });
  assert.equal(sitting.code, 'EAES_2027_JUNE');

  await assert.rejects(
    () =>
      service.createExamSitting(ADMIN_CTX, {
        code: 'EAES_2027_JUNE',
        label: 'Duplicate',
        examWindowStart: '2027-06-14T08:00:00+03:00',
        examWindowEnd: '2027-06-25T18:00:00+03:00',
        passValidFrom: '2026-12-01T00:00:00+03:00',
        passValidUntil: '2027-07-15T23:59:59+03:00',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'CONFLICT',
  );

  const updated = await service.updateExamSitting(OPS_CTX, sitting.id, {
    label: '2027 June National Exit Exam',
    passMarkPercent: 55,
  });
  assert.equal(updated.label, '2027 June National Exit Exam');
  assert.equal(updated.passMarkPercent, 55);
});

test('admin pricing creates new PriceVersion rows in ETB santim without altering historical orders', async () => {
  const db = createInMemoryAdminCatalogDb();
  const service = createAdminCatalogService({ repository: db.repository });

  const sitting = await service.createExamSitting(ADMIN_CTX, {
    code: 'EAES_2027_JUNE',
    label: '2027 June Sitting',
    examWindowStart: '2027-06-14T08:00:00+03:00',
    examWindowEnd: '2027-06-25T18:00:00+03:00',
    passValidFrom: '2026-12-01T00:00:00+03:00',
    passValidUntil: '2027-07-15T23:59:59+03:00',
  });

  const product = await service.createProduct(ADMIN_CTX, {
    code: 'SEASON_PASS_ALL_2027',
    name: '2027 Season Pass',
    examSittingId: sitting.id,
  });

  // Rejects non-integer / negative / zero / invalid tax ETB minor units
  for (const badPayload of [
    {
      productId: product.id,
      amountMinor: 299.5,
      taxMinor: 0,
      isTaxInclusive: true,
      effectiveFrom: '2026-12-01T00:00:00Z',
    },
    {
      productId: product.id,
      amountMinor: 0,
      taxMinor: 0,
      isTaxInclusive: true,
      effectiveFrom: '2026-12-01T00:00:00Z',
    },
    {
      productId: product.id,
      amountMinor: 10000,
      taxMinor: 12000,
      isTaxInclusive: true,
      effectiveFrom: '2026-12-01T00:00:00Z',
    },
  ]) {
    await assert.rejects(
      () => service.createPriceVersion(ADMIN_CTX, badPayload),
      (err: unknown) => err instanceof AppError && err.statusCode === 400,
    );
  }

  const pv1 = await service.createPriceVersion(ADMIN_CTX, {
    productId: product.id,
    amountMinor: 29900,
    taxMinor: 3900,
    isTaxInclusive: true,
    effectiveFrom: '2026-12-01T00:00:00+03:00',
  });
  assert.equal(pv1.amountMinor, 29900);
  assert.equal(pv1.currency, 'ETB');

  // Historical order referencing pv1
  db.orders.push({
    id: 'order-1',
    productId: product.id,
    priceVersionId: pv1.id,
    totalAmountMinor: 29900,
  });

  const pv2 = await service.createPriceVersion(OPS_CTX, {
    productId: product.id,
    amountMinor: 34900,
    taxMinor: 4552,
    isTaxInclusive: true,
    effectiveFrom: '2027-01-01T00:00:00+03:00',
  });
  assert.equal(pv2.amountMinor, 34900);
  assert.notEqual(pv2.id, pv1.id);

  // Original price version keeps its amountMinor and closed effectiveUntil; past order untouched
  const storedPv1 = db.priceVersions.find((p) => p.id === pv1.id);
  assert.ok(storedPv1 !== undefined);
  assert.equal(storedPv1.amountMinor, 29900);
  assert.equal(
    storedPv1.effectiveUntil?.toISOString(),
    new Date('2027-01-01T00:00:00+03:00').toISOString(),
  );
  assert.equal(db.orders[0]?.totalAmountMinor, 29900);
  assert.equal(db.orders[0]?.priceVersionId, pv1.id);

  assert.ok(db.auditLogs.some((log) => log.action === 'ADMIN_PRICE_VERSION_CREATED'));
});
