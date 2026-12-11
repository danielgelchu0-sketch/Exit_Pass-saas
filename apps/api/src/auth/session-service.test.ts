import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import type { UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createLogger } from '../observability/logger.ts';
import type {
  RefreshSessionRepository,
  RevokeSessionFamilyInput,
  RevokeSessionFamilyResult,
  RotateRefreshSessionInput,
  RotateRefreshSessionResult,
} from './auth-repository.ts';
import { createSlidingWindowRateLimiter } from './rate-limiter.ts';
import { createAuthSessionService } from './session-service.ts';
import { createTokenService } from './token-service.ts';

const TEST_PEPPER = 'test_otp_pepper_value_32_bytes_minimum';
const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';

interface StoredUser {
  id: string;
  role: UserRole;
  status: UserStatus;
}

interface StoredDevice {
  id: string;
  userId: string;
  deviceFingerprint: string;
  revokedAt: Date | null;
  lastSeenAt: Date;
}

interface StoredSession {
  id: string;
  userId: string;
  deviceId: string;
  tokenFamilyId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

function createInMemorySessionRepo() {
  const users: StoredUser[] = [];
  const devices: StoredDevice[] = [];
  const sessions: StoredSession[] = [];

  const repository: RefreshSessionRepository = {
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

      const user = users.find((u) => u.id === session.userId);
      if (user === undefined || user.status !== 'ACTIVE') {
        return {
          status: 'USER_INACTIVE',
          userId: session.userId,
        };
      }

      const device = devices.find((d) => d.id === session.deviceId);
      if (device === undefined || device.revokedAt !== null) {
        return {
          status: 'DEVICE_REVOKED',
          userId: session.userId,
          deviceId: session.deviceId,
        };
      }

      if (device.deviceFingerprint !== input.deviceFingerprint) {
        return {
          status: 'DEVICE_MISMATCH',
          userId: session.userId,
          deviceId: session.deviceId,
        };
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

  function seedSession(opts: {
    tokenService: ReturnType<typeof createTokenService>;
    now: Date;
    userStatus?: UserStatus;
    deviceFingerprint?: string;
    deviceRevokedAt?: Date | null;
    expiresAt?: Date;
    revokedAt?: Date | null;
    tokenFamilyId?: string;
  }): {
    userId: string;
    deviceId: string;
    tokenFamilyId: string;
    sessionId: string;
    refreshToken: string;
  } {
    const userId = randomUUID();
    const deviceId = randomUUID();
    const tokenFamilyId = opts.tokenFamilyId ?? randomUUID();
    const sessionId = randomUUID();
    const refreshToken = opts.tokenService.generateRefreshToken();

    users.push({
      id: userId,
      role: 'LEARNER',
      status: opts.userStatus ?? 'ACTIVE',
    });
    devices.push({
      id: deviceId,
      userId,
      deviceFingerprint: opts.deviceFingerprint ?? 'fp-device-1',
      revokedAt: opts.deviceRevokedAt ?? null,
      lastSeenAt: opts.now,
    });
    sessions.push({
      id: sessionId,
      userId,
      deviceId,
      tokenFamilyId,
      refreshTokenHash: opts.tokenService.hashRefreshToken(refreshToken),
      expiresAt: opts.expiresAt ?? new Date(opts.now.getTime() + 86_400_000),
      revokedAt: opts.revokedAt ?? null,
    });

    return { userId, deviceId, tokenFamilyId, sessionId, refreshToken };
  }

  return { repository, users, devices, sessions, seedSession };
}

test('refreshSession rotates token across generations and never logs raw tokens', async () => {
  let currentTime = new Date('2026-04-01T10:00:00.000Z');
  const logChunks: string[] = [];
  const logger = createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb): void {
        logChunks.push(chunk.toString());
        cb();
      },
    }),
    'info',
  );

  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const repo = createInMemorySessionRepo();
  const seeded = repo.seedSession({ tokenService, now: currentTime });

  const service = createAuthSessionService({
    repository: repo.repository,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    logger,
  });

  currentTime = new Date('2026-04-01T10:05:00.000Z');
  const firstRotation = await service.refreshSession({
    refreshToken: seeded.refreshToken,
    deviceFingerprint: 'fp-device-1',
    clientIp: '196.188.1.10',
  });

  assert.notEqual(firstRotation.refreshToken, seeded.refreshToken);
  const claims = tokenService.verifyAccessToken(firstRotation.accessToken, currentTime);
  assert.equal(claims.sub, seeded.userId);
  assert.equal(claims.deviceId, seeded.deviceId);
  assert.equal(claims.exp - claims.iat, 900);

  assert.equal(repo.sessions.length, 2);
  assert.ok(repo.sessions[0]?.revokedAt !== null);
  assert.equal(repo.sessions[1]?.revokedAt, null);
  assert.equal(repo.sessions[1]?.tokenFamilyId, seeded.tokenFamilyId);
  assert.equal(repo.devices[0]?.lastSeenAt.toISOString(), currentTime.toISOString());

  currentTime = new Date('2026-04-01T10:10:00.000Z');
  const secondRotation = await service.refreshSession({
    refreshToken: firstRotation.refreshToken,
    deviceFingerprint: 'fp-device-1',
    clientIp: '196.188.1.10',
  });
  assert.notEqual(secondRotation.refreshToken, firstRotation.refreshToken);
  assert.equal(repo.sessions.length, 3);

  const logs = logChunks.join('');
  assert.ok(!logs.includes(seeded.refreshToken));
  assert.ok(!logs.includes(firstRotation.refreshToken));
  assert.ok(!logs.includes(secondRotation.refreshToken));
  assert.ok(!logs.includes(firstRotation.accessToken));
});

test('reusing a rotated refresh token revokes the entire token_family_id and returns 401', async () => {
  let currentTime = new Date('2026-04-01T10:00:00.000Z');
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const repo = createInMemorySessionRepo();
  const seeded = repo.seedSession({ tokenService, now: currentTime });

  const service = createAuthSessionService({
    repository: repo.repository,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
  });

  currentTime = new Date('2026-04-01T10:01:00.000Z');
  const rotated1 = await service.refreshSession({
    refreshToken: seeded.refreshToken,
    deviceFingerprint: 'fp-device-1',
    clientIp: '196.188.1.10',
  });

  currentTime = new Date('2026-04-01T10:02:00.000Z');
  const rotated2 = await service.refreshSession({
    refreshToken: rotated1.refreshToken,
    deviceFingerprint: 'fp-device-1',
    clientIp: '196.188.1.10',
  });

  // Replay the original (already rotated) refresh token.
  currentTime = new Date('2026-04-01T10:03:00.000Z');
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: seeded.refreshToken,
        deviceFingerprint: 'fp-device-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 401 && err.code === 'UNAUTHORIZED',
  );

  // Entire family is now revoked, so the newest token (rotated2) must also fail with 401.
  assert.ok(repo.sessions.every((s) => s.revokedAt !== null));
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: rotated2.refreshToken,
        deviceFingerprint: 'fp-device-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 401 && err.code === 'UNAUTHORIZED',
  );
});

test('refreshSession rejects unknown, expired, inactive-user, revoked-device, and mismatched-device requests', async () => {
  const now = new Date('2026-04-01T10:00:00.000Z');
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const repo = createInMemorySessionRepo();
  const service = createAuthSessionService({
    repository: repo.repository,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  // Unknown token -> 401
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: 'non-existent-refresh-token',
        deviceFingerprint: 'fp-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  // Expired token -> 401
  const expired = repo.seedSession({
    tokenService,
    now,
    expiresAt: new Date(now.getTime() - 1000),
  });
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: expired.refreshToken,
        deviceFingerprint: 'fp-device-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  // Suspended user -> 403
  const suspended = repo.seedSession({
    tokenService,
    now,
    userStatus: 'SUSPENDED',
  });
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: suspended.refreshToken,
        deviceFingerprint: 'fp-device-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // Revoked device -> 403
  const revokedDev = repo.seedSession({
    tokenService,
    now,
    deviceRevokedAt: new Date(now.getTime() - 5000),
  });
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: revokedDev.refreshToken,
        deviceFingerprint: 'fp-device-1',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // Device fingerprint mismatch -> 403 (and leaves original session intact)
  const valid = repo.seedSession({ tokenService, now, deviceFingerprint: 'fp-trusted' });
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: valid.refreshToken,
        deviceFingerprint: 'fp-attacker',
        clientIp: '196.188.1.10',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
  const validSession = repo.sessions.find((s) => s.id === valid.sessionId);
  assert.equal(validSession?.revokedAt, null);
});

test('refreshSession enforces 20/min IP rate limit and logoutSession is idempotent per owner', async () => {
  const now = new Date('2026-04-01T10:00:00.000Z');
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const repo = createInMemorySessionRepo();
  const seeded = repo.seedSession({ tokenService, now });
  const otherUser = repo.seedSession({ tokenService, now });

  const service = createAuthSessionService({
    repository: repo.repository,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    refreshIpRateLimiter: createSlidingWindowRateLimiter({ maxRequests: 2, windowSec: 60 }),
    now: () => now,
  });

  // Cross-user logout rejected with 401
  await assert.rejects(
    async () =>
      service.logoutSession({
        userId: otherUser.userId,
        deviceId: otherUser.deviceId,
        refreshToken: seeded.refreshToken,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  // Owner logout succeeds and is idempotent on repeat call
  await service.logoutSession({
    userId: seeded.userId,
    deviceId: seeded.deviceId,
    refreshToken: seeded.refreshToken,
  });
  await service.logoutSession({
    userId: seeded.userId,
    deviceId: seeded.deviceId,
    refreshToken: seeded.refreshToken,
  });
  assert.ok(repo.sessions.find((s) => s.id === seeded.sessionId)?.revokedAt !== null);

  // IP rate limit triggers 429 on 3rd attempt in window
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: 'unknown-1',
        deviceFingerprint: 'fp-1',
        clientIp: '196.188.1.20',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: 'unknown-2',
        deviceFingerprint: 'fp-1',
        clientIp: '196.188.1.20',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  await assert.rejects(
    async () =>
      service.refreshSession({
        refreshToken: 'unknown-3',
        deviceFingerprint: 'fp-1',
        clientIp: '196.188.1.20',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 429,
  );
});
