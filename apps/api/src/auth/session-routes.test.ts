import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import { loadApiConfig } from '../config.ts';
import type {
  AuthSessionRepository,
  CompleteOtpVerificationInput,
  CompleteOtpVerificationResult,
  RefreshSessionRepository,
  RevokeSessionFamilyInput,
  RevokeSessionFamilyResult,
  RotateRefreshSessionInput,
  RotateRefreshSessionResult,
} from './auth-repository.ts';
import type {
  CreateOtpChallengeInput,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
import { createOtpChallengeService } from './otp-service.ts';
import { createOtpVerifyService } from './otp-verify-service.ts';
import { createMockEmailGateway } from './email-gateway.ts';
import { createAuthSessionService } from './session-service.ts';
import { createMockSmsGateway } from './sms-gateway.ts';
import { createTokenService } from './token-service.ts';

interface StoredSession {
  id: string;
  userId: string;
  deviceId: string;
  tokenFamilyId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

interface StoredDevice {
  id: string;
  userId: string;
  deviceFingerprint: string;
  platformLabel: string;
  revokedAt: Date | null;
  lastSeenAt: Date;
}

interface StoredUser {
  id: string;
  role: UserRole;
  status: UserStatus;
  displayName: string | null;
  disciplineId: string | null;
  institutionId: string | null;
  freeMocksUsed: number;
  dataSaverPref: boolean;
  phone: string;
}

function createTestRepos() {
  const challenges: OtpChallengeRecord[] = [];
  const users = new Map<string, StoredUser>();
  const devices: StoredDevice[] = [];
  const sessions: StoredSession[] = [];

  const otpRepo: OtpChallengeRepository = {
    async findLatestCreatedAtByPhone(e164Phone: string, channel?: string): Promise<Date | null> {
      const matching = challenges
        .filter(
          (r) => r.e164Phone === e164Phone && (channel === undefined || r.channel === channel),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matching[0]?.createdAt ?? null;
    },
    async countRecentByPhone(e164Phone: string, since: Date): Promise<number> {
      return challenges.filter(
        (r) => r.e164Phone === e164Phone && r.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async countRecentByIpHash(requestIpHash: string, since: Date): Promise<number> {
      return challenges.filter(
        (r) => r.requestIpHash === requestIpHash && r.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord> {
      const rec: OtpChallengeRecord = {
        ...input,
        attemptCount: 0,
        consumedAt: null,
        createdAt: new Date(),
      };
      recordsPush(rec);
      return rec;
    },
    async findById(id: string): Promise<OtpChallengeRecord | null> {
      return challenges.find((r) => r.id === id) ?? null;
    },
    async findRecentVerifiedSignupEmail(
      e164Phone: string,
      email: string,
      since: Date,
    ): Promise<OtpChallengeRecord | null> {
      return (
        challenges.find(
          (r) =>
            r.e164Phone === e164Phone &&
            r.channel === 'EMAIL' &&
            r.targetEmail === email &&
            r.purpose === 'signup' &&
            r.consumedAt !== null &&
            r.createdAt.getTime() >= since.getTime() &&
            r.attemptCount < r.maxAttempts,
        ) ?? null
      );
    },
    async consumeChallenge(id: string, now: Date, maxAttempts: number): Promise<boolean> {
      const idx = challenges.findIndex((r) => r.id === id);
      const current = challenges[idx];
      if (
        current === undefined ||
        current.consumedAt !== null ||
        current.expiresAt.getTime() <= now.getTime() ||
        current.attemptCount >= maxAttempts
      ) {
        return false;
      }
      challenges[idx] = { ...current, consumedAt: now };
      return true;
    },
    async incrementAttemptCount(id: string): Promise<OtpChallengeRecord> {
      const idx = challenges.findIndex((r) => r.id === id);
      const current = challenges[idx];
      if (current === undefined) throw new Error(`Missing challenge ${id}`);
      const updated = { ...current, attemptCount: current.attemptCount + 1 };
      challenges[idx] = updated;
      return updated;
    },
    async lockChallenge(id: string, lockedAt: Date): Promise<void> {
      const idx = challenges.findIndex((r) => r.id === id);
      const current = challenges[idx];
      if (current !== undefined && current.consumedAt === null) {
        challenges[idx] = { ...current, consumedAt: lockedAt };
      }
    },
  };

  function recordsPush(rec: OtpChallengeRecord): void {
    challenges.push(rec);
  }

  const authRepo: AuthSessionRepository & RefreshSessionRepository = {
    async completeOtpVerification(
      input: CompleteOtpVerificationInput,
    ): Promise<CompleteOtpVerificationResult> {
      const idx = challenges.findIndex((r) => r.id === input.challengeId);
      const challenge = challenges[idx];
      if (
        challenge === undefined ||
        challenge.consumedAt !== null ||
        challenge.expiresAt.getTime() <= input.now.getTime() ||
        challenge.attemptCount >= input.maxAttempts
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
      }
      if (
        input.requireVerifiedSignupEmail === true &&
        !challenges.some(
          (r) =>
            r.e164Phone === input.e164Phone &&
            r.channel === 'EMAIL' &&
            r.targetEmail === input.signupEmail &&
            r.purpose === 'signup' &&
            r.consumedAt !== null &&
            r.attemptCount < r.maxAttempts &&
            r.createdAt.getTime() >= input.now.getTime() - 15 * 60 * 1000,
        )
      ) {
        throw new AppError('UNAUTHORIZED', 'Email verification required');
      }

      let user = users.get(input.e164Phone);
      if (user === undefined) {
        user = {
          id: randomUUID(),
          role: 'LEARNER',
          status: 'ACTIVE',
          displayName: null,
          disciplineId: null,
          institutionId: null,
          freeMocksUsed: 0,
          dataSaverPref: false,
          phone: input.e164Phone,
        };
        users.set(input.e164Phone, user);
      }

      let device = devices.find(
        (d) => d.userId === user.id && d.deviceFingerprint === input.deviceFingerprint,
      );
      if (device === undefined) {
        const activeCount = devices.filter(
          (d) => d.userId === user.id && d.revokedAt === null,
        ).length;
        if (activeCount >= input.maxActiveDevices) {
          throw new AppError('FORBIDDEN', 'Maximum active devices reached');
        }
        device = {
          id: randomUUID(),
          userId: user.id,
          deviceFingerprint: input.deviceFingerprint,
          platformLabel: input.platformLabel,
          revokedAt: null,
          lastSeenAt: input.now,
        };
        devices.push(device);
      } else {
        device.revokedAt = null;
        device.lastSeenAt = input.now;
        device.platformLabel = input.platformLabel;
      }

      const sessionId = randomUUID();
      sessions.push({
        id: sessionId,
        userId: user.id,
        deviceId: device.id,
        tokenFamilyId: input.tokenFamilyId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: input.refreshExpiresAt,
        revokedAt: null,
      });

      challenges[idx] = { ...challenge, consumedAt: input.now };
      return {
        user,
        deviceId: device.id,
        sessionId,
      };
    },

    async rotateRefreshSession(
      input: RotateRefreshSessionInput,
    ): Promise<RotateRefreshSessionResult> {
      const session = sessions.find((s) => s.refreshTokenHash === input.refreshTokenHash);
      if (session === undefined) {
        return { status: 'NOT_FOUND' };
      }

      if (session.revokedAt !== null) {
        for (const s of sessions) {
          if (s.tokenFamilyId === session.tokenFamilyId && s.revokedAt === null) {
            s.revokedAt = input.now;
          }
        }
        return {
          status: 'REPLAY_REVOKED',
          userId: session.userId,
          deviceId: session.deviceId,
          sessionId: session.id,
          tokenFamilyId: session.tokenFamilyId,
        };
      }

      if (session.expiresAt.getTime() <= input.now.getTime()) {
        return {
          status: 'EXPIRED',
          userId: session.userId,
          deviceId: session.deviceId,
          sessionId: session.id,
          tokenFamilyId: session.tokenFamilyId,
        };
      }

      const user = Array.from(users.values()).find((u) => u.id === session.userId);
      if (user === undefined || user.status !== 'ACTIVE') {
        return { status: 'USER_INACTIVE', userId: session.userId };
      }

      const device = devices.find((d) => d.id === session.deviceId);
      if (device === undefined || device.revokedAt !== null) {
        return { status: 'DEVICE_REVOKED', userId: session.userId, deviceId: session.deviceId };
      }

      if (device.deviceFingerprint !== input.deviceFingerprint) {
        return { status: 'DEVICE_MISMATCH', userId: session.userId, deviceId: session.deviceId };
      }

      session.revokedAt = input.now;
      device.lastSeenAt = input.now;
      const nextSession: StoredSession = {
        id: randomUUID(),
        userId: session.userId,
        deviceId: session.deviceId,
        tokenFamilyId: session.tokenFamilyId,
        refreshTokenHash: input.newRefreshTokenHash,
        expiresAt: input.newRefreshExpiresAt,
        revokedAt: null,
      };
      sessions.push(nextSession);

      return {
        status: 'ROTATED',
        userId: user.id,
        role: user.role,
        deviceId: device.id,
        sessionId: nextSession.id,
        tokenFamilyId: session.tokenFamilyId,
      };
    },

    async revokeSessionFamily(input: RevokeSessionFamilyInput): Promise<RevokeSessionFamilyResult> {
      const session = sessions.find((s) => s.refreshTokenHash === input.refreshTokenHash);
      if (session === undefined) {
        return { status: 'NOT_FOUND' };
      }
      if (session.userId !== input.userId) {
        return { status: 'OWNER_MISMATCH' };
      }

      let updatedCount = 0;
      for (const s of sessions) {
        if (
          s.tokenFamilyId === session.tokenFamilyId &&
          s.userId === input.userId &&
          s.revokedAt === null
        ) {
          s.revokedAt = input.now;
          updatedCount += 1;
        }
      }

      return {
        status: 'REVOKED',
        sessionId: session.id,
        tokenFamilyId: session.tokenFamilyId,
        alreadyRevoked: updatedCount === 0 && session.revokedAt !== null,
      };
    },
  };

  return { otpRepo, authRepo, sessions };
}

function createTestApp(fixedCode = '483921') {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const { otpRepo, authRepo, sessions } = createTestRepos();
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });
  const otpService = createOtpChallengeService({
    repository: otpRepo,
    smsGateway: createMockSmsGateway(),
    emailGateway: createMockEmailGateway(),
    otpHashPepper: config.otpHashPepper,
    otpTtlSec: config.otpTtlSec,
    resendCooldownSec: config.otpCooldownSec,
    generateCode: () => fixedCode,
  });
  const otpVerifyService = createOtpVerifyService({
    otpRepository: otpRepo,
    authSessionRepository: authRepo,
    tokenService,
    otpHashPepper: config.otpHashPepper,
  });
  const sessionService = createAuthSessionService({
    repository: authRepo,
    tokenService,
    otpHashPepper: config.otpHashPepper,
  });

  return {
    tokenService,
    sessions,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      otpService,
      otpVerifyService,
      sessionService,
      tokenService,
    }),
  };
}

async function signInTestUser(
  app: Awaited<ReturnType<typeof buildApp>>,
  phone: string,
  deviceFingerprint = 'fp-chrome-android-01',
) {
  const reqRes = await app.inject({
    method: 'POST',
    url: '/v1/auth/otp/request',
    payload: { phone, email: 'session.test@gmail.com', consentAccepted: true },
  });
  assert.equal(reqRes.statusCode, 202);
  const emailChallengeId = reqRes.json<{ challengeId: string }>().challengeId;

  const emailVerifyRes = await app.inject({
    method: 'POST',
    url: '/v1/auth/otp/verify-email',
    payload: { challengeId: emailChallengeId, code: '483921' },
  });
  assert.equal(emailVerifyRes.statusCode, 200);

  const phoneReq = await app.inject({
    method: 'POST',
    url: '/v1/auth/otp/request',
    payload: {
      phone,
      email: 'session.test@gmail.com',
      consentAccepted: true,
      purpose: 'signup_phone',
    },
  });
  assert.equal(phoneReq.statusCode, 202);
  const { challengeId } = phoneReq.json<{ challengeId: string }>();

  const verifyRes = await app.inject({
    method: 'POST',
    url: '/v1/auth/otp/verify',
    payload: {
      challengeId,
      code: '483921',
      deviceFingerprint,
      platformLabel: 'Android Chrome',
    },
  });
  assert.equal(verifyRes.statusCode, 200);
  return verifyRes.json<{
    accessToken: string;
    refreshToken: string;
    user: { id: string };
  }>();
}

test('POST /v1/auth/refresh rotates refresh tokens and revokes token family on replay', async () => {
  const { appPromise, tokenService, sessions } = createTestApp();
  const app = await appPromise;
  try {
    const auth = await signInTestUser(app, '0911234567', 'fp-1');

    const refreshRes1 = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {
        refreshToken: auth.refreshToken,
        deviceFingerprint: 'fp-1',
      },
    });
    assert.equal(refreshRes1.statusCode, 200);
    const body1 = refreshRes1.json<{ accessToken: string; refreshToken: string }>();
    assert.notEqual(body1.refreshToken, auth.refreshToken);
    const claims1 = tokenService.verifyAccessToken(body1.accessToken);
    assert.equal(claims1.sub, auth.user.id);

    // Replaying the original (rotated) refresh token revokes the entire token family and returns 401.
    const replayRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {
        refreshToken: auth.refreshToken,
        deviceFingerprint: 'fp-1',
      },
    });
    assert.equal(replayRes.statusCode, 401);
    assert.equal(replayRes.json<{ error: { code: string } }>().error.code, 'UNAUTHORIZED');
    assert.ok(sessions.every((s) => s.revokedAt !== null));

    // Even the rotated child token is now rejected with 401.
    const childAfterReplay = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {
        refreshToken: body1.refreshToken,
        deviceFingerprint: 'fp-1',
      },
    });
    assert.equal(childAfterReplay.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/refresh rejects malformed payloads with 400 and mismatched devices with 403', async () => {
  const { appPromise } = createTestApp();
  const app = await appPromise;
  try {
    const badRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: '' },
    });
    assert.equal(badRes.statusCode, 400);

    const auth = await signInTestUser(app, '0911234568', 'fp-trusted');
    const mismatchRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {
        refreshToken: auth.refreshToken,
        deviceFingerprint: 'fp-other',
      },
    });
    assert.equal(mismatchRes.statusCode, 403);
    assert.equal(mismatchRes.json<{ error: { code: string } }>().error.code, 'FORBIDDEN');
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/logout requires Bearer JWT (401), returns 204 idempotently, and blocks subsequent refresh', async () => {
  const { appPromise } = createTestApp();
  const app = await appPromise;
  try {
    const auth = await signInTestUser(app, '0911234569', 'fp-1');
    const otherAuth = await signInTestUser(app, '0911234570', 'fp-2');

    // Missing Bearer token -> 401
    const unauthRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refreshToken: auth.refreshToken },
    });
    assert.equal(unauthRes.statusCode, 401);

    // Invalid Bearer token -> 401
    const badJwtRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { authorization: 'Bearer invalid.jwt.token' },
      payload: { refreshToken: auth.refreshToken },
    });
    assert.equal(badJwtRes.statusCode, 401);

    // Cross-user revoke attempt -> 401
    const crossUserRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { authorization: `Bearer ${otherAuth.accessToken}` },
      payload: { refreshToken: auth.refreshToken },
    });
    assert.equal(crossUserRes.statusCode, 401);

    // Valid logout -> 204 empty body
    const logoutRes1 = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { authorization: `Bearer ${auth.accessToken}` },
      payload: { refreshToken: auth.refreshToken },
    });
    assert.equal(logoutRes1.statusCode, 204);
    assert.equal(logoutRes1.body, '');

    // Repeat logout -> 204 (idempotent)
    const logoutRes2 = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { authorization: `Bearer ${auth.accessToken}` },
      payload: { refreshToken: auth.refreshToken },
    });
    assert.equal(logoutRes2.statusCode, 204);

    // Refresh after logout fails with 401
    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: {
        refreshToken: auth.refreshToken,
        deviceFingerprint: 'fp-1',
      },
    });
    assert.equal(refreshAfterLogout.statusCode, 401);
  } finally {
    await app.close();
  }
});
