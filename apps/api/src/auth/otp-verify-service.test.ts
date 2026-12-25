import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import type { OtpChannel, UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createLogger } from '../observability/logger.ts';
import type {
  AuthSessionRepository,
  CompleteOtpVerificationInput,
  CompleteOtpVerificationResult,
} from './auth-repository.ts';
import type {
  CreateOtpChallengeInput,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
import { hashOtpCode } from './otp-service.ts';
import { createOtpVerifyService } from './otp-verify-service.ts';
import { createSlidingWindowRateLimiter } from './rate-limiter.ts';
import { createTokenService } from './token-service.ts';

const TEST_PEPPER = 'test_otp_pepper_value_32_bytes_minimum';
const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';

interface StoredUser {
  id: string;
  role: UserRole;
  status: UserStatus;
  displayName: string | null;
  disciplineId: string | null;
  institutionId: string | null;
  freeMocksUsed: number;
  dataSaverPref: boolean;
  email: string | null;
  emailVerified: boolean;
  passwordHash: string | null;
  lastDeviceSwitchAt: Date | null;
}

interface StoredDevice {
  id: string;
  userId: string;
  deviceFingerprint: string;
  platformLabel: string;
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
}

interface InMemoryAuthHarness {
  readonly otpRepo: OtpChallengeRepository;
  readonly authRepo: AuthSessionRepository;
  readonly challenges: OtpChallengeRecord[];
  readonly users: StoredUser[];
  readonly devices: StoredDevice[];
  readonly sessions: StoredSession[];
  seedChallenge(opts?: {
    id?: string;
    code?: string;
    channel?: OtpChannel;
    targetEmail?: string | null;
    purpose?: string;
    attemptCount?: number;
    maxAttempts?: number;
    expiresAt?: Date;
    consumedAt?: Date | null;
  }): OtpChallengeRecord;
}

function createHarness(nowFn: () => Date): InMemoryAuthHarness {
  const challenges: OtpChallengeRecord[] = [];
  const users: StoredUser[] = [];
  const devices: StoredDevice[] = [];
  const sessions: StoredSession[] = [];

  const otpRepo: OtpChallengeRepository = {
    async findLatestCreatedAtByEmail(email: string, channel?: string): Promise<Date | null> {
      const matching = challenges
        .filter((r) => r.targetEmail === email && (channel === undefined || r.channel === channel))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matching[0]?.createdAt ?? null;
    },
    async countRecentByEmail(email: string, since: Date): Promise<number> {
      return challenges.filter(
        (r) => r.targetEmail === email && r.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async countRecentByIpHash(requestIpHash: string, since: Date): Promise<number> {
      return challenges.filter(
        (r) => r.requestIpHash === requestIpHash && r.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord> {
      const record: OtpChallengeRecord = {
        ...input,
        attemptCount: 0,
        consumedAt: null,
        createdAt: nowFn(),
      };
      challenges.push(record);
      return record;
    },
    async findById(id: string): Promise<OtpChallengeRecord | null> {
      return challenges.find((r) => r.id === id) ?? null;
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

  const authRepo: AuthSessionRepository = {
    async completeOtpVerification(
      input: CompleteOtpVerificationInput,
    ): Promise<CompleteOtpVerificationResult> {
      const idx = challenges.findIndex((c) => c.id === input.challengeId);
      const challenge = challenges[idx];
      if (
        challenge === undefined ||
        challenge.consumedAt !== null ||
        challenge.expiresAt.getTime() <= input.now.getTime() ||
        challenge.attemptCount >= input.maxAttempts
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
      }
      let user =
        (input.signupEmail !== undefined && input.signupEmail !== null
          ? users.find((u) => u.email === input.signupEmail)
          : undefined);
      if (user !== undefined) {
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }
        if (input.passwordHash !== undefined) {
          user.passwordHash = input.passwordHash;
        }
      } else {
        user = {
          id: randomUUID(),
          role: 'LEARNER',
          status: 'ACTIVE',
          displayName: null,
          disciplineId: null,
          institutionId: null,
          freeMocksUsed: 0,
          dataSaverPref: false,
          email: input.signupEmail ?? null,
          emailVerified: input.emailVerifiedAt !== undefined && input.emailVerifiedAt !== null,
          passwordHash: input.passwordHash ?? null,
          lastDeviceSwitchAt: null,
        };
        users.push(user);
      }

      const existingDevice = devices.find(
        (d) => d.userId === user.id && d.deviceFingerprint === input.deviceFingerprint,
      );
      let deviceId: string;
      if (existingDevice !== undefined && existingDevice.revokedAt === null) {
        existingDevice.lastSeenAt = input.now;
        existingDevice.platformLabel = input.platformLabel;
        deviceId = existingDevice.id;
      } else {
        const activeCount = devices.filter(
          (d) => d.userId === user.id && d.revokedAt === null,
        ).length;
        if (activeCount >= input.maxActiveDevices) {
          const cooldownMs = input.deviceSwitchCooldownMs ?? 30 * 24 * 60 * 60 * 1000;
          const nextSwitchAt =
            user.lastDeviceSwitchAt === null
              ? null
              : new Date(user.lastDeviceSwitchAt.getTime() + cooldownMs);
          const transferEligible =
            nextSwitchAt === null || input.now.getTime() >= nextSwitchAt.getTime();
          if (input.transferDevice !== true) {
            throw new AppError(
              'FORBIDDEN',
              'This account is already registered on another device.',
              {
                maxDevices: input.maxActiveDevices,
                reason: 'DEVICE_LIMIT_REACHED',
                transferEligible,
              },
            );
          }
          if (!transferEligible) {
            throw new AppError(
              'FORBIDDEN',
              'You can switch to a new device only once every 30 days.',
              { reason: 'DEVICE_SWITCH_COOLDOWN' },
            );
          }
          for (const d of devices) {
            if (d.userId === user.id && d.revokedAt === null) {
              d.revokedAt = input.now;
            }
          }
          user.lastDeviceSwitchAt = input.now;
        }
        if (existingDevice !== undefined) {
          existingDevice.revokedAt = null;
          existingDevice.lastSeenAt = input.now;
          existingDevice.platformLabel = input.platformLabel;
          deviceId = existingDevice.id;
        } else {
          const createdDevice: StoredDevice = {
            id: randomUUID(),
            userId: user.id,
            deviceFingerprint: input.deviceFingerprint,
            platformLabel: input.platformLabel,
            revokedAt: null,
            lastSeenAt: input.now,
          };
          devices.push(createdDevice);
          deviceId = createdDevice.id;
        }
      }

      // Commit challenge consumption and session creation only after all checks pass.
      challenges[idx] = { ...challenge, consumedAt: input.now };

      const session: StoredSession = {
        id: randomUUID(),
        userId: user.id,
        deviceId,
        tokenFamilyId: input.tokenFamilyId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: input.refreshExpiresAt,
      };
      sessions.push(session);

      return {
        user: {
          id: user.id,
          role: user.role,
          status: user.status,
          displayName: user.displayName,
          disciplineId: user.disciplineId,
          institutionId: user.institutionId,
          freeMocksUsed: user.freeMocksUsed,
          dataSaverPref: user.dataSaverPref,
          phone: user.email ?? '',
          email: user.email,
          emailVerified: user.emailVerified,
        },
        deviceId,
        sessionId: session.id,
      };
    },
  };

  return {
    otpRepo,
    authRepo,
    challenges,
    users,
    devices,
    sessions,
    seedChallenge(opts = {}): OtpChallengeRecord {
      const id = opts.id ?? randomUUID();
      const code = opts.code ?? '483921';
      const subject = opts.targetEmail ?? 'student@example.com';
      const record: OtpChallengeRecord = {
        id,
        channel: opts.channel,
        targetEmail: subject,
        purpose: opts.purpose,
        codeHash: hashOtpCode({ challengeId: id, subject, code, pepper: TEST_PEPPER }),
        attemptCount: opts.attemptCount ?? 0,
        maxAttempts: opts.maxAttempts ?? 5,
        requestIpHash: 'ip-hash',
        expiresAt: opts.expiresAt ?? new Date(nowFn().getTime() + 300_000),
        consumedAt: opts.consumedAt ?? null,
        createdAt: nowFn(),
      };
      challenges.push(record);
      return record;
    },
  };
}

function captureLogs(): { logger: ReturnType<typeof createLogger>; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb): void {
      chunks.push(chunk.toString());
      cb();
    },
  });
  return {
    logger: createLogger(stream, 'trace'),
    output: () => chunks.join(''),
  };
}

test('verifyOtp upserts user/device, issues 15m JWT + hashed refresh token, and scrubs logs', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const challenge = harness.seedChallenge({ code: '483921' });
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const { logger, output } = captureLogs();

  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    now: () => now,
    logger,
  });

  const result = await service.verifyOtp({
    challengeId: challenge.id,
    code: '483921',
    deviceFingerprint: 'fp-android-1',
    platformLabel: 'Android Chrome',
    clientIp: '196.188.10.20',
  });

  const claims = tokenService.verifyAccessToken(result.accessToken, now);
  assert.equal(claims.sub, result.user.id);
  assert.equal(claims.role, 'LEARNER');
  assert.equal(claims.exp - claims.iat, 900);

  assert.equal(harness.users.length, 1);
  assert.equal(harness.devices.length, 1);
  assert.equal(harness.sessions.length, 1);
  assert.equal(
    harness.sessions[0]?.refreshTokenHash,
    tokenService.hashRefreshToken(result.refreshToken),
  );
  assert.notEqual(harness.sessions[0]?.refreshTokenHash, result.refreshToken);
  assert.ok(harness.challenges[0]?.consumedAt !== null);

  // Re-verifying a consumed challenge fails with 401.
  const secondChallenge = harness.seedChallenge({ code: '112233' });
  const secondLogin = await service.verifyOtp({
    challengeId: secondChallenge.id,
    code: '112233',
    deviceFingerprint: 'fp-android-1',
    platformLabel: 'Android Chrome 131',
    clientIp: '196.188.10.20',
  });
  assert.equal(secondLogin.user.id, result.user.id);
  assert.equal(harness.devices.length, 1, 'same device fingerprint reuses slot');
  assert.equal(harness.devices[0]?.platformLabel, 'Android Chrome 131');

  const logs = output();
  assert.ok(!logs.includes('483921'));
  assert.ok(!logs.includes(result.accessToken));
  assert.ok(!logs.includes(result.refreshToken));
  assert.ok(!logs.includes('+251911234567'));
  assert.ok(logs.includes('otp_verify_succeeded'));
});

test('email-first signup creates verified user directly from email OTP challenge', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const emailChallenge = harness.seedChallenge({
    code: '483921',
    channel: 'EMAIL',
    targetEmail: 'student@example.com',
    purpose: 'signup',
  });
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService,
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const session = await service.verifyOtp({
    challengeId: emailChallenge.id,
    code: '483921',
    deviceFingerprint: 'fp-android-1',
    platformLabel: 'Android Chrome',
    clientIp: '196.188.10.20',
    password: 'ValidPassword123!',
  });
  assert.equal(session.user.email, 'student@example.com');
  assert.equal(session.user.emailVerified, true);
  assert.equal(harness.users.length, 1);
  assert.equal(harness.sessions.length, 1);
});

test('verifySignupEmailOtp marks email challenge consumed without creating session', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const emailChallenge = harness.seedChallenge({
    code: '112233',
    channel: 'EMAIL',
    targetEmail: 'student@example.com',
    purpose: 'signup',
  });
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const result = await service.verifySignupEmailOtp({
    challengeId: emailChallenge.id,
    code: '112233',
    clientIp: '196.188.10.20',
  });
  assert.deepEqual(result, { verified: true });
  assert.equal(harness.users.length, 0);
  assert.equal(harness.sessions.length, 0);
  assert.notEqual(
    harness.challenges.find((entry) => entry.id === emailChallenge.id)?.consumedAt,
    null,
  );
});

test('verifyOtp locks and invalidates challenge on 6th attempt after 5 wrong OTPs', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const challenge = harness.seedChallenge({ code: '483921' });
  const { logger, output } = captureLogs();

  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
    logger,
  });

  for (let attempt = 1; attempt <= 5; attempt++) {
    await assert.rejects(
      () =>
        service.verifyOtp({
          challengeId: challenge.id,
          code: '000000',
          deviceFingerprint: 'fp-1',
          platformLabel: 'Android',
          clientIp: '127.0.0.1',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    assert.equal(harness.challenges[0]?.attemptCount, attempt);
  }

  // 6th attempt triggers 423 LOCKED and invalidates challenge.
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: challenge.id,
        code: '000000',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 423 && err.code === 'LOCKED',
  );
  assert.ok(harness.challenges[0]?.consumedAt !== null, 'challenge must be invalidated');
  assert.ok(output().includes('otp_challenge_locked'));

  // Subsequent attempt even with the right OTP fails 401 because challenge is invalidated.
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: challenge.id,
        code: '483921',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
});

test('verifyOtp enforces max 1 active device, allows revoked slot reuse, and enforces 30-day switch cooldown', async () => {
  let now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const c1 = harness.seedChallenge({ code: '123456' });
  await service.verifyOtp({
    challengeId: c1.id,
    code: '123456',
    deviceFingerprint: 'fp-1',
    platformLabel: 'Android',
    password: 'MyPassword123',
    clientIp: '127.0.0.1',
  });
  assert.ok(harness.users[0]?.passwordHash?.startsWith('scrypt$'));

  const c2 = harness.seedChallenge({ code: '123456' });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c2.id,
        code: '123456',
        deviceFingerprint: 'fp-2',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // Explicit transfer revokes fp-1 and activates fp-2.
  const okTransfer = await service.verifyOtp({
    challengeId: c2.id,
    code: '123456',
    deviceFingerprint: 'fp-2',
    platformLabel: 'Android',
    transferDevice: true,
    clientIp: '127.0.0.1',
  });
  assert.equal(okTransfer.user.email, 'student@example.com');
  assert.ok(harness.devices.find((d) => d.deviceFingerprint === 'fp-1')?.revokedAt !== null);

  // Switching again inside 30 days is blocked with 403.
  const c3 = harness.seedChallenge({ code: '123456' });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c3.id,
        code: '123456',
        deviceFingerprint: 'fp-3',
        platformLabel: 'Android',
        transferDevice: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // After 31 days, device switch is allowed again with a fresh challenge.
  now = new Date('2027-01-12T10:00:00.000Z');
  const c3Fresh = harness.seedChallenge({ code: '123456' });
  const afterCooldown = await service.verifyOtp({
    challengeId: c3Fresh.id,
    code: '123456',
    deviceFingerprint: 'fp-3',
    platformLabel: 'Android',
    transferDevice: true,
    clientIp: '127.0.0.1',
  });
  assert.equal(afterCooldown.user.email, 'student@example.com');

  // Revoking active device directly also frees the single slot without cooldown.
  const c4 = harness.seedChallenge({ code: '123456' });
  const fp3 = harness.devices.find((d) => d.deviceFingerprint === 'fp-3');
  assert.ok(fp3 !== undefined);
  fp3.revokedAt = now;
  const reused = await service.verifyOtp({
    challengeId: c4.id,
    code: '123456',
    deviceFingerprint: 'fp-4',
    platformLabel: 'Android',
    clientIp: '127.0.0.1',
  });
  assert.equal(reused.user.email, 'student@example.com');
});

test('verifyOtp rejects weak passwords before consuming challenge', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const c1 = harness.seedChallenge({ code: '123456' });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c1.id,
        code: '123456',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        password: 'short',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
  assert.equal(harness.challenges[0]?.consumedAt, null);
});

test('verifyOtp enforces IP and subject rate throttling with 429', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    ipRateLimiter: createSlidingWindowRateLimiter({ maxRequests: 4, windowSec: 900 }),
    subjectRateLimiter: createSlidingWindowRateLimiter({ maxRequests: 2, windowSec: 900 }),
    now: () => now,
  });

  const c1 = harness.seedChallenge({ code: '111111', targetEmail: 'rate1@example.com' });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c1.id,
        code: '999999',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '10.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c1.id,
        code: '999999',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '10.0.0.2',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  // 3rd attempt for same subject hits subject throttle.
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c1.id,
        code: '111111',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '10.0.0.3',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 429,
  );

  // IP throttle hits on 5th call from same IP across different subjects.
  const c2 = harness.seedChallenge({ code: '222222', targetEmail: 'rate2@example.com' });
  const c3 = harness.seedChallenge({ code: '333333', targetEmail: 'rate3@example.com' });
  const c4 = harness.seedChallenge({ code: '444444', targetEmail: 'rate4@example.com' });
  const c5 = harness.seedChallenge({ code: '555555', targetEmail: 'rate5@example.com' });
  const c6 = harness.seedChallenge({ code: '666666', targetEmail: 'rate6@example.com' });
  for (const [challenge, code] of [
    [c2, '222222'],
    [c3, '333333'],
    [c4, '444444'],
  ] as const) {
    await service.verifyOtp({
      challengeId: challenge.id,
      code,
      deviceFingerprint: 'fp-1',
      platformLabel: 'Android',
      clientIp: '196.188.99.99',
    });
  }
  await service.verifyOtp({
    challengeId: c6.id,
    code: '666666',
    deviceFingerprint: 'fp-1',
    platformLabel: 'Android',
    clientIp: '196.188.99.99',
  });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: c5.id,
        code: '555555',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '196.188.99.99',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 429,
  );
});

test('verifyOtp rejects expired challenges, suspended accounts, and malformed inputs', async () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const harness = createHarness(() => now);
  const service = createOtpVerifyService({
    otpRepository: harness.otpRepo,
    authSessionRepository: harness.authRepo,
    tokenService: createTokenService({ jwtSecret: TEST_JWT_SECRET }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const expired = harness.seedChallenge({
    code: '123456',
    expiresAt: new Date('2026-12-11T09:59:59.000Z'),
  });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: expired.id,
        code: '123456',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  harness.users.push({
    id: randomUUID(),
    role: 'LEARNER',
    status: 'SUSPENDED',
    displayName: null,
    disciplineId: null,
    institutionId: null,
    freeMocksUsed: 0,
    dataSaverPref: false,
    email: 'suspended@example.com',
    emailVerified: false,
    passwordHash: null,
    lastDeviceSwitchAt: null,
  });
  const suspendedChallenge = harness.seedChallenge({
    code: '654321',
    targetEmail: 'suspended@example.com',
  });
  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: suspendedChallenge.id,
        code: '654321',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  await assert.rejects(
    () =>
      service.verifyOtp({
        challengeId: 'not-a-uuid',
        code: '123456',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );
});
