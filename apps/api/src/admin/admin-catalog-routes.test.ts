import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import {
  type AdminBlueprintRecord,
  type AdminCatalogRepository,
  type AdminDisciplineRecord,
  type AdminExamSittingRecord,
  type AdminPriceVersionRecord,
  type AdminProductWithPricesRecord,
} from './admin-catalog-repository.ts';
import { createAdminCatalogService } from './admin-catalog-service.ts';
import { AppError } from '@exit-pass/shared';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';

function testConfig() {
  return loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
}

function createFakeAdminCatalogRepo(): AdminCatalogRepository {
  let seq = 0;
  const nextId = () => {
    seq += 1;
    return `10000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
  };

  const disciplines: AdminDisciplineRecord[] = [];
  const blueprints: AdminBlueprintRecord[] = [];
  const sittings: AdminExamSittingRecord[] = [];
  const products: AdminProductWithPricesRecord[] = [];
  const nowIso = '2026-12-13T10:00:00.000Z';

  return {
    async listDisciplines() {
      return [...disciplines];
    },
    async createDiscipline(input) {
      if (disciplines.some((d) => d.code === input.code)) {
        throw new AppError('CONFLICT', `Discipline code "${input.code}" already exists`);
      }
      const created: AdminDisciplineRecord = {
        id: nextId(),
        code: input.code,
        name: input.name,
        amharicName: input.amharicName,
        isLaunched: input.isLaunched,
        examQuestionCount: input.examQuestionCount,
        examDurationMinutes: input.examDurationMinutes,
        permittedAidsJson: input.permittedAidsJson,
        createdAt: nowIso,
      };
      disciplines.push(created);
      return created;
    },
    async updateDiscipline(input) {
      const idx = disciplines.findIndex((d) => d.id === input.disciplineId);
      if (idx < 0) throw new AppError('NOT_FOUND', 'Discipline not found');
      const prev = disciplines[idx];
      if (prev === undefined) throw new AppError('NOT_FOUND', 'Discipline not found');
      const updated: AdminDisciplineRecord = {
        ...prev,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.amharicName !== undefined ? { amharicName: input.amharicName } : {}),
        ...(input.isLaunched !== undefined ? { isLaunched: input.isLaunched } : {}),
        ...(input.examQuestionCount !== undefined
          ? { examQuestionCount: input.examQuestionCount }
          : {}),
        ...(input.examDurationMinutes !== undefined
          ? { examDurationMinutes: input.examDurationMinutes }
          : {}),
        ...(input.permittedAidsJson !== undefined
          ? { permittedAidsJson: input.permittedAidsJson }
          : {}),
      };
      disciplines[idx] = updated;
      return updated;
    },

    async listBlueprints(disciplineId) {
      return disciplineId === undefined
        ? [...blueprints]
        : blueprints.filter((b) => b.disciplineId === disciplineId);
    },
    async getBlueprintById(blueprintId) {
      return blueprints.find((b) => b.id === blueprintId) ?? null;
    },
    async createBlueprint(input) {
      const disc = disciplines.find((d) => d.id === input.disciplineId);
      if (!disc) throw new AppError('NOT_FOUND', 'Discipline not found');
      const bpId = nextId();
      const versionNumber =
        input.versionNumber ??
        blueprints.filter((b) => b.disciplineId === input.disciplineId).length + 1;
      const created: AdminBlueprintRecord = {
        id: bpId,
        disciplineId: input.disciplineId,
        disciplineCode: disc.code,
        disciplineName: disc.name,
        versionNumber,
        sourceRef: input.sourceRef,
        reviewStatus: input.reviewStatus,
        effectiveFrom: input.effectiveFrom?.toISOString() ?? null,
        createdAt: nowIso,
        modules: input.modules.map((m) => ({
          id: nextId(),
          blueprintId: bpId,
          code: m.code,
          title: m.title,
          amharicTitle: m.amharicTitle,
          weightPercent: m.weightPercent,
          sortOrder: m.sortOrder,
        })),
      };
      blueprints.push(created);
      return created;
    },
    async updateBlueprint(input) {
      const idx = blueprints.findIndex((b) => b.id === input.blueprintId);
      if (idx < 0) throw new AppError('NOT_FOUND', 'Blueprint not found');
      const prev = blueprints[idx];
      if (prev === undefined) throw new AppError('NOT_FOUND', 'Blueprint not found');
      const updated: AdminBlueprintRecord = {
        ...prev,
        ...(input.sourceRef !== undefined ? { sourceRef: input.sourceRef } : {}),
        ...(input.reviewStatus !== undefined ? { reviewStatus: input.reviewStatus } : {}),
        ...(input.effectiveFrom !== undefined
          ? { effectiveFrom: input.effectiveFrom?.toISOString() ?? null }
          : {}),
        ...(input.modules !== undefined
          ? {
              modules: input.modules.map((m) => ({
                id: nextId(),
                blueprintId: prev.id,
                code: m.code,
                title: m.title,
                amharicTitle: m.amharicTitle,
                weightPercent: m.weightPercent,
                sortOrder: m.sortOrder,
              })),
            }
          : {}),
      };
      blueprints[idx] = updated;
      return updated;
    },

    async listExamSittings() {
      return [...sittings];
    },
    async getExamSittingById(sittingId) {
      return sittings.find((s) => s.id === sittingId) ?? null;
    },
    async createExamSitting(input) {
      if (sittings.some((s) => s.code === input.code)) {
        throw new AppError('CONFLICT', `Exam sitting code "${input.code}" already exists`);
      }
      const created: AdminExamSittingRecord = {
        id: nextId(),
        code: input.code,
        label: input.label,
        examWindowStart: input.examWindowStart.toISOString(),
        examWindowEnd: input.examWindowEnd.toISOString(),
        passValidFrom: input.passValidFrom.toISOString(),
        passValidUntil: input.passValidUntil.toISOString(),
        passMarkPercent: input.passMarkPercent,
        isActive: input.isActive,
        createdAt: nowIso,
      };
      sittings.push(created);
      return created;
    },
    async updateExamSitting(input) {
      const idx = sittings.findIndex((s) => s.id === input.sittingId);
      if (idx < 0) throw new AppError('NOT_FOUND', 'Exam sitting not found');
      const prev = sittings[idx];
      if (prev === undefined) throw new AppError('NOT_FOUND', 'Exam sitting not found');
      const updated: AdminExamSittingRecord = {
        ...prev,
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.examWindowStart !== undefined
          ? { examWindowStart: input.examWindowStart.toISOString() }
          : {}),
        ...(input.examWindowEnd !== undefined
          ? { examWindowEnd: input.examWindowEnd.toISOString() }
          : {}),
        ...(input.passValidFrom !== undefined
          ? { passValidFrom: input.passValidFrom.toISOString() }
          : {}),
        ...(input.passValidUntil !== undefined
          ? { passValidUntil: input.passValidUntil.toISOString() }
          : {}),
        ...(input.passMarkPercent !== undefined ? { passMarkPercent: input.passMarkPercent } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      };
      sittings[idx] = updated;
      return updated;
    },

    async listProductsWithPrices() {
      return [...products];
    },
    async createProduct(input) {
      if (!sittings.some((s) => s.id === input.examSittingId)) {
        throw new AppError('NOT_FOUND', 'Exam sitting not found');
      }
      const created: AdminProductWithPricesRecord = {
        id: nextId(),
        code: input.code,
        name: input.name,
        type: 'SEASON_PASS',
        disciplineId: input.disciplineId,
        examSittingId: input.examSittingId,
        isActive: input.isActive,
        createdAt: nowIso,
        priceVersions: [],
      };
      products.push(created);
      return created;
    },
    async updateProduct(input) {
      const idx = products.findIndex((p) => p.id === input.productId);
      if (idx < 0) throw new AppError('NOT_FOUND', 'Product not found');
      const prev = products[idx];
      if (prev === undefined) throw new AppError('NOT_FOUND', 'Product not found');
      const updated: AdminProductWithPricesRecord = {
        ...prev,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      };
      products[idx] = updated;
      return updated;
    },
    async createPriceVersion(input) {
      const idx = products.findIndex((p) => p.id === input.productId);
      if (idx < 0) throw new AppError('NOT_FOUND', 'Product not found');
      const prod = products[idx];
      if (prod === undefined) throw new AppError('NOT_FOUND', 'Product not found');
      const created: AdminPriceVersionRecord = {
        id: nextId(),
        productId: input.productId,
        currency: 'ETB',
        amountMinor: input.amountMinor,
        taxMinor: input.taxMinor,
        isTaxInclusive: input.isTaxInclusive,
        effectiveFrom: input.effectiveFrom.toISOString(),
        effectiveUntil: input.effectiveUntil?.toISOString() ?? null,
        createdAt: nowIso,
      };
      products[idx] = {
        ...prod,
        priceVersions: [created, ...prod.priceVersions],
      };
      return created;
    },
  };
}

test('admin routes enforce 401/403 and support full catalog, sitting, and ETB pricing workflow', async () => {
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET, accessTokenTtlSec: 900 });
  const now = new Date();
  const adminCatalogService = createAdminCatalogService({
    repository: createFakeAdminCatalogRepo(),
    now: () => now,
  });

  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    tokenService,
    adminCatalogService,
  });

  try {
    const learnerToken = tokenService.signAccessToken({
      userId: 'learner-1',
      role: 'LEARNER',
      deviceId: 'dev-1',
      now,
    });
    const adminToken = tokenService.signAccessToken({
      userId: 'admin-1',
      role: 'OPS_ADMIN',
      deviceId: 'dev-admin',
      now,
    });

    // 1. Unauthenticated -> 401
    const unauthRes = await app.inject({ method: 'GET', url: '/v1/admin/disciplines' });
    assert.equal(unauthRes.statusCode, 401);

    // 2. Learner -> 403 FORBIDDEN even before body validation
    const learnerRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/pricing',
      headers: { authorization: `Bearer ${learnerToken}` },
      payload: {},
    });
    assert.equal(learnerRes.statusCode, 403);

    // 3. Create and launch a discipline
    const discRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/disciplines',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: 'MGMT',
        name: 'Management',
        isLaunched: false,
        examQuestionCount: 100,
        examDurationMinutes: 120,
      },
    });
    assert.equal(discRes.statusCode, 201);
    const createdDisc = discRes.json<{ discipline: AdminDisciplineRecord }>().discipline;

    const launchRes = await app.inject({
      method: 'PATCH',
      url: `/v1/admin/disciplines/${createdDisc.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isLaunched: true },
    });
    assert.equal(launchRes.statusCode, 200);
    assert.equal(
      launchRes.json<{ discipline: AdminDisciplineRecord }>().discipline.isLaunched,
      true,
    );

    // 4. Blueprint 100% weight check and edit
    const badBpRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/blueprints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        disciplineId: createdDisc.id,
        sourceRef: 'https://moe.gov.et/mgmt.pdf',
        modules: [{ code: 'ORG', title: 'Org Behavior', weightPercent: 75 }],
      },
    });
    assert.equal(badBpRes.statusCode, 400);

    const bpRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/blueprints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        disciplineId: createdDisc.id,
        sourceRef: 'https://moe.gov.et/mgmt.pdf',
        modules: [
          { code: 'ORG', title: 'Organizational Behavior', weightPercent: 50 },
          { code: 'OPS', title: 'Operations', weightPercent: 50 },
        ],
      },
    });
    assert.equal(bpRes.statusCode, 201);
    const bp = bpRes.json<{ blueprint: AdminBlueprintRecord }>().blueprint;

    const patchBpRes = await app.inject({
      method: 'PATCH',
      url: `/v1/admin/blueprints/${bp.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        modules: [
          { code: 'ORG', title: 'Organizational Behavior', weightPercent: 60 },
          { code: 'OPS', title: 'Operations', weightPercent: 40 },
        ],
      },
    });
    assert.equal(patchBpRes.statusCode, 200);

    // 5. Create exam sitting & reject duplicate code
    const sittingRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/sittings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: 'EAES_2027_JUNE',
        label: '2027 June National Exit Exam',
        examWindowStart: '2027-06-14T08:00:00+03:00',
        examWindowEnd: '2027-06-25T18:00:00+03:00',
        passValidFrom: '2026-12-01T00:00:00+03:00',
        passValidUntil: '2027-07-15T23:59:59+03:00',
        passMarkPercent: 50,
      },
    });
    assert.equal(sittingRes.statusCode, 201);
    const sittingBody = sittingRes.json<{ sittingId: string; sitting: AdminExamSittingRecord }>();
    assert.ok(sittingBody.sittingId.length > 0);

    const dupSittingRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/sittings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: 'EAES_2027_JUNE',
        label: 'Duplicate',
        examWindowStart: '2027-06-14T08:00:00+03:00',
        examWindowEnd: '2027-06-25T18:00:00+03:00',
        passValidFrom: '2026-12-01T00:00:00+03:00',
        passValidUntil: '2027-07-15T23:59:59+03:00',
      },
    });
    assert.equal(dupSittingRes.statusCode, 409);

    // 6. Create product & publish ETB PriceVersion; unknown product -> 404
    const missingProdPriceRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/pricing',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        productId: '99999999-9999-4999-8999-999999999999',
        amountMinor: 29900,
        taxMinor: 3900,
        isTaxInclusive: true,
        effectiveFrom: '2026-12-13T10:00:00+03:00',
      },
    });
    assert.equal(missingProdPriceRes.statusCode, 404);

    const prodRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/products',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: 'SEASON_PASS_MGMT_2027',
        name: 'Management Season Pass 2027',
        disciplineId: createdDisc.id,
        examSittingId: sittingBody.sittingId,
      },
    });
    assert.equal(prodRes.statusCode, 201);
    const prodId = prodRes.json<{ product: AdminProductWithPricesRecord }>().product.id;

    const priceRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/pricing',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        productId: prodId,
        amountMinor: 29900,
        taxMinor: 3900,
        isTaxInclusive: true,
        effectiveFrom: '2026-12-13T10:00:00+03:00',
      },
    });
    assert.equal(priceRes.statusCode, 201);
    const priceBody = priceRes.json<{
      priceVersionId: string;
      priceVersion: AdminPriceVersionRecord;
    }>();
    assert.ok(priceBody.priceVersionId.length > 0);
    assert.equal(priceBody.priceVersion.amountMinor, 29900);
    assert.equal(priceBody.priceVersion.currency, 'ETB');
  } finally {
    await app.close();
  }
});
