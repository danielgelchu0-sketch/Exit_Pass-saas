import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import type {
  AuthenticatedUserView,
  CreateBoundDeviceSessionInput,
  PasswordLoginIdentity,
  PasswordLoginRepository,
} from './auth-repository.ts';
import { createPasswordLoginService } from './login-service.ts';
import { hashPassword } from './password-service.ts';
import { createTokenService } from './token-service.ts';

function buildUser(overrides: Partial<AuthenticatedUserView> = {}): AuthenticatedUserView {
  return {
    id: 'user-1',
    role: 'LEARNER',
    status: 'ACTIVE',
    displayName: 'Abebe',
    disciplineId: null,
    institutionId: null,
    freeMocksUsed: 0,
    dataSaverPref: false,
    phone: '',
    email: 'abebe@example.com',
    emailVerified: true,
    ...overrides,
  };
}

function createFakeLoginRepo(identity: PasswordLoginIdentity | null): PasswordLoginRepository {
  return {
    async findPasswordLoginIdentityByEmail(email: string): Promise<PasswordLoginIdentity | null> {
      if (identity === null || identity.user.email !== email) {
        return null;
      }
      return identity;
    },
    async createSessionForBoundDevice(input: CreateBoundDeviceSessionInput) {
      if (identity === null) {
        throw new Error('unexpected missing identity');
      }
      const device = identity.activeDevices.find(
        (d) => d.deviceFingerprint === input.deviceFingerprint,
      );
      if (device === undefined) {
        throw new AppError('FORBIDDEN', 'Device not bound', { reason: 'DEVICE_NOT_BOUND' });
      }
      return {
        user: identity.user,
        deviceId: device.id,
        sessionId: 'session-1',
      };
    },
  };
}

test('loginWithPassword signs in on registered device with email and password', async () => {
  const storedHash = await hashPassword('Haramaya@2026');
  const repo = createFakeLoginRepo({
    user: buildUser(),
    passwordHash: storedHash,
    activeDevices: [{ id: 'device-1', deviceFingerprint: 'phone-fp-1' }],
  });
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  const service = createPasswordLoginService({
    repository: repo,
    tokenService,
    otpHashPepper: 'test-pepper',
    now: () => new Date('2026-12-14T10:00:00Z'),
  });

  const result = await service.loginWithPassword({
    email: 'abebe@example.com',
    password: 'Haramaya@2026',
    deviceFingerprint: 'phone-fp-1',
    platformLabel: 'Android Chrome',
    clientIp: '127.0.0.1',
  });

  assert.equal(result.user.id, 'user-1');
  assert.ok(result.accessToken.length > 10);
  assert.ok(result.refreshToken.length > 10);
});

test('loginWithPassword blocks a second device even when email and password are correct', async () => {
  const storedHash = await hashPassword('Haramaya@2026');
  const repo = createFakeLoginRepo({
    user: buildUser(),
    passwordHash: storedHash,
    activeDevices: [{ id: 'device-1', deviceFingerprint: 'phone-fp-1' }],
  });
  const service = createPasswordLoginService({
    repository: repo,
    tokenService: createTokenService({ jwtSecret: 'test-jwt-secret-123456' }),
    otpHashPepper: 'test-pepper',
  });

  await assert.rejects(
    () =>
      service.loginWithPassword({
        email: 'abebe@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'other-phone-fp-2',
        platformLabel: 'iPhone Safari',
        clientIp: '127.0.0.1',
      }),
    (error: unknown) => error instanceof AppError && error.code === 'FORBIDDEN',
  );
});

test('loginWithPassword rejects wrong passwords and throttles after 5 attempts', async () => {
  const storedHash = await hashPassword('Haramaya@2026');
  const repo = createFakeLoginRepo({
    user: buildUser(),
    passwordHash: storedHash,
    activeDevices: [{ id: 'device-1', deviceFingerprint: 'phone-fp-1' }],
  });
  const service = createPasswordLoginService({
    repository: repo,
    tokenService: createTokenService({ jwtSecret: 'test-jwt-secret-123456' }),
    otpHashPepper: 'test-pepper',
  });

  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(
      () =>
        service.loginWithPassword({
          email: 'abebe@example.com',
          password: 'WrongPassword123',
          deviceFingerprint: 'phone-fp-1',
          platformLabel: 'Android Chrome',
          clientIp: `10.0.0.${i + 1}`,
        }),
      (error: unknown) => error instanceof AppError && error.code === 'UNAUTHORIZED',
    );
  }

  await assert.rejects(
    () =>
      service.loginWithPassword({
        email: 'abebe@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'phone-fp-1',
        platformLabel: 'Android Chrome',
        clientIp: '10.0.0.99',
      }),
    (error: unknown) => error instanceof AppError && error.code === 'RATE_LIMITED',
  );
});

test('loginWithPassword prompts OTP password setup if account has no passwordHash yet', async () => {
  const repo = createFakeLoginRepo({
    user: buildUser(),
    passwordHash: null,
    activeDevices: [{ id: 'device-1', deviceFingerprint: 'phone-fp-1' }],
  });
  const service = createPasswordLoginService({
    repository: repo,
    tokenService: createTokenService({ jwtSecret: 'test-jwt-secret-123456' }),
    otpHashPepper: 'test-pepper',
  });

  await assert.rejects(
    () =>
      service.loginWithPassword({
        email: 'abebe@example.com',
        password: 'Haramaya@2026',
        deviceFingerprint: 'phone-fp-1',
        platformLabel: 'Android Chrome',
        clientIp: '127.0.0.1',
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'UNAUTHORIZED' &&
      error.details?.reason === 'PASSWORD_NOT_SET',
  );
});
