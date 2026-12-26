import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient, UserRole } from '@prisma/client';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import {
  createPrismaCatalogRepository,
  type BlueprintModuleCatalogItem,
  type CatalogRepository,
  type DisciplineCatalogItem,
  type ExamSittingCatalogItem,
  type InstitutionCatalogItem,
  type ProductCatalogItem,
} from './catalog-repository.ts';
import { createCatalogService } from './catalog-service.ts';

function createTestCatalogRepos(): CatalogRepository {
  const disciplines: DisciplineCatalogItem[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      code: 'CS',
      name: 'Computer Science',
      amharicName: 'ኮምፒውተር ሳይንስ',
      isLaunched: true,
      examQuestionCount: 100,
      examDurationMinutes: 120,
      permittedAidsJson: { calculator: false },
      publishedExamCount: 4,
      publishedQuestionCount: 300,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      code: 'LAW',
      name: 'Law',
      amharicName: null,
      isLaunched: false,
      examQuestionCount: 100,
      examDurationMinutes: 120,
      permittedAidsJson: null,
      publishedExamCount: 0,
      publishedQuestionCount: 0,
    },
  ];

  const institutions: InstitutionCatalogItem[] = [
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Addis Ababa University',
      shortCode: 'AAU',
      type: 'PUBLIC',
      region: 'Addis Ababa',
      isActive: true,
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'St. Mary University',
      shortCode: 'SMU',
      type: 'PRIVATE',
      region: 'Addis Ababa',
      isActive: true,
    },
    {
      id: '55555555-5555-5555-8555-555555555555',
      name: 'Archived College',
      shortCode: 'ARC',
      type: 'PRIVATE',
      region: 'Oromia',
      isActive: false,
    },
  ];

  const blueprintModules: BlueprintModuleCatalogItem[] = [
    {
      id: '10101010-1010-4101-8101-101010101010',
      blueprintId: 'bp-1',
      code: 'CS_01',
      title: 'Algorithms',
      amharicTitle: null,
      weightPercent: 30,
      sortOrder: 1,
      questionCount: 45,
    },
    {
      id: '10101010-1010-4101-8101-101010101011',
      blueprintId: 'bp-1',
      code: 'CS_02',
      title: 'Database Systems',
      amharicTitle: 'የዲስናባስ መረጃ ስርዓት',
      weightPercent: 25,
      sortOrder: 2,
      questionCount: 30,
    },
  ];

  return {
    async listDisciplines(filter) {
      return filter.launchedOnly ? disciplines.filter((d) => d.isLaunched) : disciplines;
    },
    async listInstitutions(filter) {
      return institutions.filter(
        (i) => i.isActive && (filter.type === undefined || i.type === filter.type),
      );
    },
    async listProducts(filter) {
      const sitting: ExamSittingCatalogItem = {
        id: '66666666-6666-4666-8666-666666666666',
        code: 'EAES_2027_JUNE',
        label: '2027 National Exit Exam',
        examWindowStart: '2027-06-14T05:00:00.000Z',
        examWindowEnd: '2027-06-25T15:00:00.000Z',
        passValidFrom: '2026-12-01T00:00:00.000Z',
        passValidUntil: '2027-07-15T20:59:59.000Z',
        passMarkPercent: 50,
        isActive: true,
      };
      const allProducts: ProductCatalogItem[] = [
        {
          id: '77777777-7777-4777-8777-777777777771',
          code: 'SEASON_PASS_GLOBAL',
          name: '2027 Season Pass',
          type: 'SEASON_PASS',
          disciplineId: null,
          examSittingId: sitting.id,
          isActive: true,
          price: {
            priceVersionId: '88888888-8888-4888-8888-888888888881',
            currency: 'ETB',
            amountMinor: 29900,
            taxMinor: 3900,
            isTaxInclusive: true,
            effectiveFrom: '2026-12-01T00:00:00.000Z',
            effectiveUntil: null,
          },
        },
        {
          id: '77777777-7777-4777-8777-777777777772',
          code: 'SEASON_PASS_CS',
          name: 'CS Season Pass',
          type: 'SEASON_PASS',
          disciplineId: '11111111-1111-4111-8111-111111111111',
          examSittingId: sitting.id,
          isActive: true,
          price: {
            priceVersionId: '88888888-8888-4888-8888-888888888882',
            currency: 'ETB',
            amountMinor: 24900,
            taxMinor: 3248,
            isTaxInclusive: true,
            effectiveFrom: '2026-12-01T00:00:00.000Z',
            effectiveUntil: null,
          },
        },
      ];
      return {
        products:
          filter.disciplineId === undefined
            ? allProducts
            : allProducts.filter(
                (p) => p.disciplineId === null || p.disciplineId === filter.disciplineId,
              ),
        sittings: [sitting],
      };
    },
    async listBlueprintModules(filter) {
      const modules =
        filter.disciplineId === '11111111-1111-4111-8111-111111111111'
          ? blueprintModules
          : [];
      return { modules };
    },
  };
}

function createTestConfig() {
  return loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
}

test('GET /v1/catalog/disciplines filters launchedOnly and rejects invalid query params', async () => {
  const config = createTestConfig();
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
  });

  try {
    const allRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/disciplines',
    });
    assert.equal(allRes.statusCode, 200);
    assert.equal(allRes.json<{ disciplines: DisciplineCatalogItem[] }>().disciplines.length, 2);

    const launchedRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/disciplines?launchedOnly=true',
    });
    assert.equal(launchedRes.statusCode, 200);
    const launched = launchedRes.json<{ disciplines: DisciplineCatalogItem[] }>().disciplines;
    assert.equal(launched.length, 1);
    assert.equal(launched[0]?.code, 'CS');
    assert.equal(launched[0]?.amharicName, 'ኮምፒውተር ሳይንስ');

    const badRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/disciplines?launchedOnly=maybe',
    });
    assert.equal(badRes.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('GET /v1/catalog/institutions filters active institutions by type and rejects invalid type', async () => {
  const config = createTestConfig();
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
  });

  try {
    const allActiveRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/institutions',
    });
    assert.equal(allActiveRes.statusCode, 200);
    const allActive = allActiveRes.json<{ institutions: InstitutionCatalogItem[] }>().institutions;
    assert.equal(allActive.length, 2);
    assert.ok(allActive.every((i) => i.isActive));

    const publicRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/institutions?type=PUBLIC',
    });
    assert.equal(publicRes.statusCode, 200);
    const publicOnly = publicRes.json<{ institutions: InstitutionCatalogItem[] }>().institutions;
    assert.equal(publicOnly.length, 1);
    assert.equal(publicOnly[0]?.shortCode, 'AAU');

    const badRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/institutions?type=OTHER',
    });
    assert.equal(badRes.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('Catalog endpoints enforce 60/min rate limit with 429 and Retry-After', async () => {
  const config = createTestConfig();
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
    ipRateLimiter: createSlidingWindowRateLimiter({ maxRequests: 2, windowSec: 60 }),
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
  });

  try {
    assert.equal(
      (await app.inject({ method: 'GET', url: '/v1/catalog/disciplines' })).statusCode,
      200,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/v1/catalog/institutions' })).statusCode,
      200,
    );

    const limitedRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/disciplines',
    });
    assert.equal(limitedRes.statusCode, 429);
    assert.equal(limitedRes.json<{ error: { code: string } }>().error.code, 'RATE_LIMITED');
    assert.ok(Number(limitedRes.headers['retry-after']) >= 1);
  } finally {
    await app.close();
  }
});

test('GET /v1/catalog/products returns server ETB minor prices, filters by disciplineId, and rejects invalid UUID', async () => {
  const config = createTestConfig();
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
  });

  try {
    const allRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products',
    });
    assert.equal(allRes.statusCode, 200);
    const allBody = allRes.json<{
      products: readonly ProductCatalogItem[];
      sittings: readonly ExamSittingCatalogItem[];
    }>();
    assert.equal(allBody.products.length, 2);
    assert.equal(allBody.products[0]?.price.amountMinor, 29900);
    assert.equal(allBody.products[0]?.price.currency, 'ETB');
    assert.equal(allBody.sittings.length, 1);

    const filteredRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products?disciplineId=22222222-2222-4222-8222-222222222222',
    });
    assert.equal(filteredRes.statusCode, 200);
    const filteredBody = filteredRes.json<{ products: readonly ProductCatalogItem[] }>();
    assert.equal(filteredBody.products.length, 1);
    assert.equal(filteredBody.products[0]?.code, 'SEASON_PASS_GLOBAL');

    const badRes = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products?disciplineId=not-a-uuid',
    });
    assert.equal(badRes.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('createPrismaCatalogRepository.listProducts skips products without an active PriceVersion', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const prismaStub = {
    discipline: {},
    institution: {},
    product: {
      async findMany() {
        return [
          {
            id: 'prod-1',
            code: 'PASS_1',
            name: 'Season Pass',
            type: 'SEASON_PASS',
            disciplineId: null,
            examSittingId: 'sit-1',
            isActive: true,
            priceVersions: [
              {
                id: 'pv-1',
                currency: 'ETB',
                amountMinor: 29900,
                taxMinor: 3900,
                isTaxInclusive: true,
                effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
                effectiveUntil: null,
              },
            ],
          },
          {
            id: 'prod-no-price',
            code: 'PASS_NO_PRICE',
            name: 'No Active Price',
            type: 'SEASON_PASS',
            disciplineId: null,
            examSittingId: 'sit-1',
            isActive: true,
            priceVersions: [],
          },
        ];
      },
    },
    examSitting: {
      async findMany() {
        return [
          {
            id: 'sit-1',
            code: 'EAES_2027_JUNE',
            label: '2027 Sitting',
            examWindowStart: new Date('2027-06-14T05:00:00.000Z'),
            examWindowEnd: new Date('2027-06-25T15:00:00.000Z'),
            passValidFrom: new Date('2026-12-01T00:00:00.000Z'),
            passValidUntil: new Date('2027-07-15T20:59:59.000Z'),
            passMarkPercent: 50,
            isActive: true,
          },
        ];
      },
    },
    blueprint: {},
    blueprintModule: {},
    question: {},
  } as unknown as Pick<PrismaClient, 'discipline' | 'institution' | 'product' | 'examSitting' | 'blueprint' | 'blueprintModule' | 'question'>;

  const repo = createPrismaCatalogRepository(prismaStub);
  const result = await repo.listProducts({ now });
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0]?.id, 'prod-1');
  assert.equal(result.products[0]?.price.amountMinor, 29900);
  assert.equal(result.sittings.length, 1);
});

test('createPrismaCatalogRepository.listInstitutions sorts Haramaya University first', async () => {
  const prismaStub = {
    discipline: {},
    institution: {
      async findMany() {
        return [
          {
            id: '1',
            name: 'Addis Ababa University',
            shortCode: 'AAU',
            type: 'PUBLIC',
            region: 'Addis Ababa',
            isActive: true,
          },
          {
            id: '2',
            name: 'Haramaya University',
            shortCode: 'HRU',
            type: 'PUBLIC',
            region: 'Oromia',
            isActive: true,
          },
          {
            id: '3',
            name: 'Hawassa University',
            shortCode: 'HU',
            type: 'PUBLIC',
            region: 'Sidama',
            isActive: true,
          },
        ];
      },
    },
    product: {},
    examSitting: {},
    blueprint: {},
    blueprintModule: {},
    question: {},
  } as unknown as Pick<PrismaClient, 'discipline' | 'institution' | 'product' | 'examSitting' | 'blueprint' | 'blueprintModule' | 'question'>;

  const repo = createPrismaCatalogRepository(prismaStub);
  const list = await repo.listInstitutions({});
  assert.equal(list[0]?.name, 'Haramaya University');
  assert.equal(list[0]?.shortCode, 'HRU');
  assert.equal(list[1]?.name, 'Addis Ababa University');
  assert.equal(list[2]?.name, 'Hawassa University');
});

test('GET /v1/catalog/blueprint-modules returns modules with question counts for a valid discipline', async () => {
  const config = createTestConfig();
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
    tokenService,
  });

  try {
    const validToken = await tokenService.signAccessToken({
      userId: 'user-1',
      role: 'LEARNER' as UserRole,
      deviceId: 'device-1',
    });

    const res = await app.inject({
      method: 'GET',
      url: '/v1/catalog/blueprint-modules?disciplineId=11111111-1111-4111-8111-111111111111',
      headers: { authorization: `Bearer ${validToken}` },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{ modules: readonly BlueprintModuleCatalogItem[] }>();
    assert.equal(body.modules.length, 2);
    assert.equal(body.modules[0]?.code, 'CS_01');
    assert.equal(body.modules[0]?.title, 'Algorithms');
    assert.equal(body.modules[0]?.weightPercent, 30);
    assert.equal(body.modules[0]?.questionCount, 45);
    assert.equal(body.modules[1]?.code, 'CS_02');
    assert.equal(body.modules[1]?.title, 'Database Systems');
    assert.equal(body.modules[1]?.weightPercent, 25);
    assert.equal(body.modules[1]?.questionCount, 30);
    assert.equal(body.modules[1]?.amharicTitle, 'የዲስናባስ መረጃ ስርዓት');
  } finally {
    await app.close();
  }
});

test('GET /v1/catalog/blueprint-modules requires authentication', async () => {
  const config = createTestConfig();
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
    tokenService,
  });

  try {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/catalog/blueprint-modules?disciplineId=11111111-1111-4111-8111-111111111111',
    });
    assert.equal(res.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('GET /v1/catalog/blueprint-modules rejects invalid disciplineId', async () => {
  const config = createTestConfig();
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
    tokenService,
  });

  try {
    const validToken = await tokenService.signAccessToken({
      userId: 'user-1',
      role: 'LEARNER' as UserRole,
      deviceId: 'device-1',
    });

    const res = await app.inject({
      method: 'GET',
      url: '/v1/catalog/blueprint-modules?disciplineId=not-a-uuid',
      headers: { authorization: `Bearer ${validToken}` },
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('GET /v1/catalog/blueprint-modules returns empty when discipline has no blueprint', async () => {
  const config = createTestConfig();
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  const catalogService = createCatalogService({
    repository: createTestCatalogRepos(),
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    catalogService,
    tokenService,
  });

  try {
    const validToken = await tokenService.signAccessToken({
      userId: 'user-1',
      role: 'LEARNER' as UserRole,
      deviceId: 'device-1',
    });

    const res = await app.inject({
      method: 'GET',
      url: '/v1/catalog/blueprint-modules?disciplineId=22222222-2222-4222-8222-222222222222',
      headers: { authorization: `Bearer ${validToken}` },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{ modules: readonly BlueprintModuleCatalogItem[] }>();
    assert.equal(body.modules.length, 0);
  } finally {
    await app.close();
  }
});
