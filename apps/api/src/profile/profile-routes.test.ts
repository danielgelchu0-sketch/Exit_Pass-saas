import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import type { AuthenticatedUserView } from '../auth/auth-repository.ts';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import type {
  DisciplineLookup,
  InstitutionLookup,
  ProfileRepository,
  UpdateLearnerProfileData,
} from './profile-repository.ts';
import { createProfileService } from './profile-service.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const LAUNCHED_DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const UNLAUNCHED_DISCIPLINE_ID = '44444444-4444-4444-8444-444444444444';
const ACTIVE_INSTITUTION_ID = '55555555-5555-4555-8555-555555555555';
const INACTIVE_INSTITUTION_ID = '66666666-6666-4666-8666-666666666666';
const MISSING_UUID = '99999999-9999-4999-8999-999999999999';

function createTestProfileSetup(maxPerMin = 30) {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });

  const disciplines = new Map<string, DisciplineLookup>([
    [LAUNCHED_DISCIPLINE_ID, { id: LAUNCHED_DISCIPLINE_ID, isLaunched: true }],
    [UNLAUNCHED_DISCIPLINE_ID, { id: UNLAUNCHED_DISCIPLINE_ID, isLaunched: false }],
  ]);

  const institutions = new Map<string, InstitutionLookup>([
    [ACTIVE_INSTITUTION_ID, { id: ACTIVE_INSTITUTION_ID, isActive: true }],
    [INACTIVE_INSTITUTION_ID, { id: INACTIVE_INSTITUTION_ID, isActive: false }],
  ]);

  let currentUser: AuthenticatedUserView = {
    id: USER_ID,
    role: 'LEARNER',
    status: 'ACTIVE',
    displayName: null,
    disciplineId: null,
    institutionId: null,
    freeMocksUsed: 0,
    dataSaverPref: false,
    phone: '',
    email: 'dawit@example.com',
    emailVerified: true,
  };

  const repository: ProfileRepository = {
    async findDisciplineById(id: string) {
      return disciplines.get(id) ?? null;
    },
    async findInstitutionById(id: string) {
      return institutions.get(id) ?? null;
    },
    async updateLearnerProfile(userId: string, data: UpdateLearnerProfileData) {
      if (userId !== currentUser.id) {
        throw new AppError('NOT_FOUND', 'User profile not found');
      }
      currentUser = {
        ...currentUser,
        ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
        ...(data.disciplineId !== undefined ? { disciplineId: data.disciplineId } : {}),
        ...(data.institutionId !== undefined ? { institutionId: data.institutionId } : {}),
        ...(data.dataSaverPref !== undefined ? { dataSaverPref: data.dataSaverPref } : {}),
      };
      return currentUser;
    },
    async exportUserData(userId: string, now = new Date()) {
      if (userId !== currentUser.id) {
        throw new AppError('NOT_FOUND', 'User profile not found');
      }
      if (currentUser.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }
      return {
        exportedAt: now.toISOString(),
        profile: currentUser,
        attempts: [],
        orders: [],
        entitlements: [],
      };
    },
    async eraseUserAccount(userId: string, confirmationEmail: string, now = new Date()) {
      if (userId !== currentUser.id) {
        throw new AppError('NOT_FOUND', 'User profile not found');
      }
      if (currentUser.status === 'ERASED') {
        throw new AppError('CONFLICT', 'Account has already been deleted');
      }
      if (currentUser.email !== confirmationEmail) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Confirmation email does not match this account.',
        );
      }
      currentUser = {
        ...currentUser,
        status: 'ERASED',
        displayName: null,
        disciplineId: null,
        institutionId: null,
        phone: '',
        email: null,
      };
      return {
        ticketId: 'audit-erasure-1',
        status: 'ERASED',
        erasedAt: now.toISOString(),
      };
    },
  };

  const profileService = createProfileService({
    repository,
    userRateLimiter: createSlidingWindowRateLimiter({
      maxRequests: maxPerMin,
      windowSec: 60,
    }),
  });

  return {
    tokenService,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      tokenService,
      profileService,
    }),
  };
}

test('PATCH /v1/me/profile requires Bearer JWT (401) and updates profile fields (200)', async () => {
  const { appPromise, tokenService } = createTestProfileSetup();
  const app = await appPromise;

  try {
    const unauthRes = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      payload: { disciplineId: LAUNCHED_DISCIPLINE_ID },
    });
    assert.equal(unauthRes.statusCode, 401);

    const accessToken = tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const updateRes = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        displayName: '  Abebe Kebede  ',
        disciplineId: LAUNCHED_DISCIPLINE_ID,
        institutionId: ACTIVE_INSTITUTION_ID,
        dataSaverPref: true,
      },
    });
    assert.equal(updateRes.statusCode, 200);
    const body = updateRes.json<{ user: AuthenticatedUserView }>();
    assert.equal(body.user.displayName, 'Abebe Kebede');
    assert.equal(body.user.disciplineId, LAUNCHED_DISCIPLINE_ID);
    assert.equal(body.user.institutionId, ACTIVE_INSTITUTION_ID);
    assert.equal(body.user.dataSaverPref, true);

    // Partial idempotent update preserving existing discipline/institution while clearing displayName
    const clearNameRes = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        displayName: null,
        dataSaverPref: false,
      },
    });
    assert.equal(clearNameRes.statusCode, 200);
    const clearedBody = clearNameRes.json<{ user: AuthenticatedUserView }>();
    assert.equal(clearedBody.user.displayName, null);
    assert.equal(clearedBody.user.disciplineId, LAUNCHED_DISCIPLINE_ID);
    assert.equal(clearedBody.user.institutionId, ACTIVE_INSTITUTION_ID);
    assert.equal(clearedBody.user.dataSaverPref, false);
  } finally {
    await app.close();
  }
});

test('PATCH /v1/me/profile rejects unknown (404), inactive/unlaunched (400), and malformed inputs (400)', async () => {
  const { appPromise, tokenService } = createTestProfileSetup();
  const app = await appPromise;

  try {
    const accessToken = tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const badUuid = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { disciplineId: 'not-a-uuid' },
    });
    assert.equal(badUuid.statusCode, 400);

    const blankName = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { displayName: '   ' },
    });
    assert.equal(blankName.statusCode, 400);

    const missingDiscipline = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { disciplineId: MISSING_UUID },
    });
    assert.equal(missingDiscipline.statusCode, 404);

    const unlaunchedDiscipline = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { disciplineId: UNLAUNCHED_DISCIPLINE_ID },
    });
    assert.equal(unlaunchedDiscipline.statusCode, 400);

    const missingInstitution = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { institutionId: MISSING_UUID },
    });
    assert.equal(missingInstitution.statusCode, 404);

    const inactiveInstitution = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { institutionId: INACTIVE_INSTITUTION_ID },
    });
    assert.equal(inactiveInstitution.statusCode, 400);

    const unknownField = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { role: 'SUPER_ADMIN' },
    });
    assert.equal(unknownField.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('PATCH /v1/me/profile enforces 30/min rate limit with 429', async () => {
  const { appPromise, tokenService } = createTestProfileSetup(2);
  const app = await appPromise;

  try {
    const accessToken = tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({
        method: 'PATCH',
        url: '/v1/me/profile',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { dataSaverPref: i % 2 === 0 },
      });
      assert.equal(ok.statusCode, 200);
    }

    const limited = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { dataSaverPref: true },
    });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.json<{ error: { code: string } }>().error.code, 'RATE_LIMITED');
  } finally {
    await app.close();
  }
});

test('GET /v1/me/export and POST /v1/me/erasure-request export data and wipe PII on matching email', async () => {
  const { appPromise, tokenService } = createTestProfileSetup();
  const app = await appPromise;

  try {
    const accessToken = tokenService.signAccessToken({
      userId: USER_ID,
      role: 'LEARNER',
      deviceId: DEVICE_ID,
    });

    const exportRes = await app.inject({
      method: 'GET',
      url: '/v1/me/export',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(exportRes.statusCode, 200);
    assert.equal(exportRes.json<{ profile: { id: string } }>().profile.id, USER_ID);

    const wrongEmailRes = await app.inject({
      method: 'POST',
      url: '/v1/me/erasure-request',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { confirmationEmail: 'wrong@example.com' },
    });
    assert.equal(wrongEmailRes.statusCode, 400);

    const okEraseRes = await app.inject({
      method: 'POST',
      url: '/v1/me/erasure-request',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { confirmationEmail: 'dawit@example.com' },
    });
    assert.equal(okEraseRes.statusCode, 202);
    const eraseBody = okEraseRes.json<{ ticketId: string; status: string }>();
    assert.equal(eraseBody.status, 'ERASED');
    assert.ok(eraseBody.ticketId.length > 0);
  } finally {
    await app.close();
  }
});
