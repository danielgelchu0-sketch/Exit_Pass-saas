import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import { loadApiConfig } from '../config.ts';
import { createPasswordLoginService } from './login-service.ts';
import { hashPassword } from './password-service.ts';
import { createTokenService } from './token-service.ts';

test('POST /v1/auth/login returns 200 with tokens for bound device and 403 for different device', async () => {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const storedHash = await hashPassword('Haramaya@2026');
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });

  const loginService = createPasswordLoginService({
    repository: {
      async findPasswordLoginIdentityByEmail(email: string) {
        if (email !== 'dawit@example.com') {
          return null;
        }
        return {
          user: {
            id: 'user-1',
            role: 'LEARNER',
            status: 'ACTIVE',
            displayName: 'Dawit',
            disciplineId: null,
            institutionId: null,
            freeMocksUsed: 0,
            dataSaverPref: false,
            phone: '+251911223344',
            email,
            emailVerified: true,
          },
          passwordHash: storedHash,
          activeDevices: [{ id: 'dev-1', deviceFingerprint: 'bound-fp-1' }],
        };
      },
      async createSessionForBoundDevice(input) {
        if (input.deviceFingerprint !== 'bound-fp-1') {
          throw new AppError('FORBIDDEN', 'Wrong device');
        }
        return {
          user: {
            id: 'user-1',
            role: 'LEARNER',
            status: 'ACTIVE',
            displayName: 'Dawit',
            disciplineId: null,
            institutionId: null,
            freeMocksUsed: 0,
            dataSaverPref: false,
            phone: '+251911223344',
            email: 'dawit@example.com',
            emailVerified: true,
          },
          deviceId: 'dev-1',
          sessionId: 'sess-1',
        };
      },
    },
    tokenService,
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    loginService,
  });

  try {
    const okRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'dawit@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'bound-fp-1',
        platformLabel: 'Android Chrome',
      },
    });
    assert.equal(okRes.statusCode, 200);
    const body = okRes.json<{ accessToken: string; refreshToken: string; user: { id: string } }>();
    assert.equal(body.user.id, 'user-1');
    assert.ok(body.accessToken.length > 0);
    assert.ok(body.refreshToken.length > 0);

    const wrongDeviceRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'dawit@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'other-fp-2',
        platformLabel: 'Desktop Chrome',
      },
    });
    assert.equal(wrongDeviceRes.statusCode, 403);

    const checkoutOnlyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'dawit@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'other-fp-2',
        platformLabel: 'Desktop Chrome',
        checkoutOnly: true,
      },
    });
    assert.equal(checkoutOnlyRes.statusCode, 200);
    const checkoutBody = checkoutOnlyRes.json<{
      accessToken: string;
      refreshToken: string;
      user: { id: string };
    }>();
    assert.equal(checkoutBody.user.id, 'user-1');
    assert.equal(checkoutBody.refreshToken, '');
    const claims = tokenService.verifyAccessToken(checkoutBody.accessToken);
    assert.equal(claims.scope, 'checkout_only');
    assert.equal(claims.deviceId, 'checkout-only');
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/login exempts SUPER_ADMIN and OPS_ADMIN from single-device lock', async () => {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const storedHash = await hashPassword('Admin@2026!!');
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });

  const loginService = createPasswordLoginService({
    repository: {
      async findPasswordLoginIdentityByEmail(email: string) {
        if (email === 'founder@example.com') {
          return {
            user: {
              id: 'admin-1',
              role: 'SUPER_ADMIN',
              status: 'ACTIVE',
              displayName: 'Founder',
              disciplineId: null,
              institutionId: null,
              freeMocksUsed: 0,
              dataSaverPref: false,
              phone: '+251911000001',
              email,
              emailVerified: true,
            },
            passwordHash: storedHash,
            activeDevices: [{ id: 'dev-admin-1', deviceFingerprint: 'admin-fp-1' }],
          };
        }
        if (email === 'ops@example.com') {
          return {
            user: {
              id: 'ops-1',
              role: 'OPS_ADMIN',
              status: 'ACTIVE',
              displayName: 'Ops',
              disciplineId: null,
              institutionId: null,
              freeMocksUsed: 0,
              dataSaverPref: false,
              phone: '+251911000002',
              email,
              emailVerified: true,
            },
            passwordHash: storedHash,
            activeDevices: [{ id: 'dev-ops-1', deviceFingerprint: 'ops-fp-1' }],
          };
        }
        return null;
      },
      async createSessionForBoundDevice(input) {
        return {
          user: {
            id: input.userId,
            role: input.userId === 'admin-1' ? 'SUPER_ADMIN' : 'OPS_ADMIN',
            status: 'ACTIVE',
            displayName: input.userId === 'admin-1' ? 'Founder' : 'Ops',
            disciplineId: null,
            institutionId: null,
            freeMocksUsed: 0,
            dataSaverPref: false,
            phone: input.userId === 'admin-1' ? '+251911000001' : '+251911000002',
            email: input.userId === 'admin-1' ? 'founder@example.com' : 'ops@example.com',
            emailVerified: true,
          },
          deviceId: `dev-${input.deviceFingerprint}`,
          sessionId: 'sess-new',
        };
      },
    },
    tokenService,
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    loginService,
  });

  try {
    const superAdminRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'founder@example.com',
        password: 'Admin@2026!!',
        deviceFingerprint: 'tunnel-fp-2',
        platformLabel: 'Mobile Chrome',
      },
    });
    assert.equal(superAdminRes.statusCode, 200);

    const opsAdminRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'ops@example.com',
        password: 'Admin@2026!!',
        deviceFingerprint: 'laptop-fp-3',
        platformLabel: 'Linux Chrome',
      },
    });
    assert.equal(opsAdminRes.statusCode, 200);
  } finally {
    await app.close();
  }
});
