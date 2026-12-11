import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { loadApiConfig } from '../config.ts';
import type {
  CatalogRepository,
  DisciplineCatalogItem,
  InstitutionCatalogItem,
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
      id: '55555555-5555-4555-8555-555555555555',
      name: 'Archived College',
      shortCode: 'ARC',
      type: 'PRIVATE',
      region: 'Oromia',
      isActive: false,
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
