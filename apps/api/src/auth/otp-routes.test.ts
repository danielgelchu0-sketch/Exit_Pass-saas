import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import { loadApiConfig } from '../config.ts';
import type {
  AuthSessionRepository,
  CompleteOtpVerificationInput,
  CompleteOtpVerificationResult,
} from './auth-repository.ts';
import type {
  CreateOtpChallengeInput,
  OtpAccountLookupRepository,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
import { createMockEmailGateway, type SendOtpEmailInput } from './email-gateway.ts';
import { createOtpChallengeService } from './otp-service.ts';
import { createOtpVerifyService } from './otp-verify-service.ts';
import { createMockSmsGateway } from './sms-gateway.ts';
import { createTokenService } from './token-service.ts';

function createTestRepos(): {
  otpRepo: OtpChallengeRepository;
  authRepo: AuthSessionRepository;
} {
  const records: OtpChallengeRecord[] = [];
  const users = new Map<string, CompleteOtpVerificationResult['user']>();
  const devices = new Map<string, Set<string>>();

  const otpRepo: OtpChallengeRepository = {
    async findLatestCreatedAtByPhone(e164Phone: string, channel?: string): Promise<Date | null> {
      const matching = records
        .filter(
          (r) => r.e164Phone === e164Phone && (channel === undefined || r.channel === channel),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matching[0]?.createdAt ?? null;
    },
    async countRecentByPhone(e164Phone: string, since: Date): Promise<number> {
      return records.filter(
        (r) => r.e164Phone === e164Phone && r.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async countRecentByIpHash(requestIpHash: string, since: Date): Promise<number> {
      return records.filter(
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
      records.push(rec);
      return rec;
    },
    async findById(id: string): Promise<OtpChallengeRecord | null> {
      return records.find((r) => r.id === id) ?? null;
    },
    async findRecentVerifiedSignupEmail(
      e164Phone: string,
      email: string,
      since: Date,
    ): Promise<OtpChallengeRecord | null> {
      return (
        records.find(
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
      const idx = records.findIndex((r) => r.id === id);
      const current = records[idx];
      if (
        current === undefined ||
        current.consumedAt !== null ||
        current.expiresAt.getTime() <= now.getTime() ||
        current.attemptCount >= maxAttempts
      ) {
        return false;
      }
      records[idx] = { ...current, consumedAt: now };
      return true;
    },
    async incrementAttemptCount(id: string): Promise<OtpChallengeRecord> {
      const idx = records.findIndex((r) => r.id === id);
      const current = records[idx];
      if (current === undefined) throw new Error(`Missing challenge ${id}`);
      const updated = { ...current, attemptCount: current.attemptCount + 1 };
      records[idx] = updated;
      return updated;
    },
    async lockChallenge(id: string, lockedAt: Date): Promise<void> {
      const idx = records.findIndex((r) => r.id === id);
      const current = records[idx];
      if (current !== undefined && current.consumedAt === null) {
        records[idx] = { ...current, consumedAt: lockedAt };
      }
    },
  };

  const authRepo: AuthSessionRepository = {
    async completeOtpVerification(
      input: CompleteOtpVerificationInput,
    ): Promise<CompleteOtpVerificationResult> {
      const idx = records.findIndex((r) => r.id === input.challengeId);
      const challenge = records[idx];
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
        !records.some(
          (r) =>
            r.e164Phone === input.e164Phone &&
            r.channel === 'EMAIL' &&
            r.targetEmail === input.signupEmail &&
            r.purpose === 'signup' &&
            r.consumedAt !== null &&
            r.attemptCount < r.maxAttempts,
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

      const userDevices = devices.get(user.id) ?? new Set<string>();
      if (!userDevices.has(input.deviceFingerprint) && userDevices.size >= input.maxActiveDevices) {
        throw new AppError('FORBIDDEN', 'Maximum active devices reached');
      }
      userDevices.add(input.deviceFingerprint);
      devices.set(user.id, userDevices);

      records[idx] = { ...challenge, consumedAt: input.now };
      return {
        user,
        deviceId: randomUUID(),
        sessionId: randomUUID(),
      };
    },
  };

  return { otpRepo, authRepo };
}

function createTestApp(fixedCode = '483921') {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const { otpRepo, authRepo } = createTestRepos();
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

  return {
    tokenService,
    appPromise: buildApp({
      config,
      checkDbHealth: async () => true,
      otpService,
      otpVerifyService,
    }),
  };
}

test('POST /v1/auth/otp/request returns 202 and enforces 60s cooldown with Retry-After', async () => {
  const { appPromise } = createTestApp();
  const app = await appPromise;
  try {
    const okRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0911234567',
        email: 'student1@gmail.com',
        consentAccepted: true,
      },
    });

    assert.equal(okRes.statusCode, 202);
    const body = okRes.json<{ challengeId: string; expiresAt: string; resendAfterSec: number }>();
    assert.ok(body.challengeId.length > 0);
    assert.ok(Date.parse(body.expiresAt) > Date.now());
    assert.equal(body.resendAfterSec, 60);

    const cooldownRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '+251911234567',
        email: 'student1@gmail.com',
        consentAccepted: true,
      },
    });

    assert.equal(cooldownRes.statusCode, 429);
    assert.ok(Number(cooldownRes.headers['retry-after']) >= 1);
    const errBody = cooldownRes.json<{ error: { code: string } }>();
    assert.equal(errBody.error.code, 'RATE_LIMITED');
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/otp/request rejects invalid payloads, unaccepted consent, and invalid phone with 400', async () => {
  const { appPromise } = createTestApp();
  const app = await appPromise;
  try {
    const cases: Record<string, unknown>[] = [
      { phone: 'invalid', consentAccepted: true },
      { phone: '0111234567', consentAccepted: true },
      { phone: '0911234567', consentAccepted: false },
      { phone: '', consentAccepted: true },
      { phone: '0911234567' },
      { phone: '0911234567', consentAccepted: 'yes' },
    ];

    for (const payload of cases) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/auth/otp/request',
        payload,
      });
      assert.equal(res.statusCode, 400, `expected 400 for ${JSON.stringify(payload)}`);
      const errBody = res.json<{ error: { code: string } }>();
      assert.equal(errBody.error.code, 'VALIDATION_ERROR');
    }
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/otp/verify issues 15m access JWT + refresh token and enforces single-use challenge', async () => {
  const { appPromise, tokenService } = createTestApp('483921');
  const app = await appPromise;
  try {
    const reqRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '0911234567', email: 'student1@gmail.com', consentAccepted: true },
    });
    assert.equal(reqRes.statusCode, 202);
    const emailChallengeId = reqRes.json<{ challengeId: string }>().challengeId;

    const emailVerifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify-email',
      payload: { challengeId: emailChallengeId, code: '483921' },
    });
    assert.equal(emailVerifyRes.statusCode, 200);
    assert.deepEqual(emailVerifyRes.json(), { verified: true });

    const phoneReqRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0911234567',
        email: 'student1@gmail.com',
        consentAccepted: true,
        purpose: 'signup_phone',
      },
    });
    assert.equal(phoneReqRes.statusCode, 202);
    const { challengeId } = phoneReqRes.json<{ challengeId: string }>();

    const verifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId,
        code: '483921',
        deviceFingerprint: 'fp-chrome-android-01',
        platformLabel: 'Android Chrome',
      },
    });
    assert.equal(verifyRes.statusCode, 200);
    const body = verifyRes.json<{
      accessToken: string;
      refreshToken: string;
      user: { id: string; role: string; phone: string };
    }>();
    assert.ok(body.accessToken.length > 0);
    assert.ok(body.refreshToken.length > 0);
    assert.equal(body.user.role, 'LEARNER');
    assert.equal(body.user.phone, '+251911234567');

    const claims = tokenService.verifyAccessToken(body.accessToken);
    assert.equal(claims.sub, body.user.id);
    assert.equal(claims.exp - claims.iat, 900);

    // Reusing the same challenge fails with 401.
    const replayRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId,
        code: '483921',
        deviceFingerprint: 'fp-chrome-android-01',
        platformLabel: 'Android Chrome',
      },
    });
    assert.equal(replayRes.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/otp/verify returns 423 on 6th attempt and rejects malformed bodies with 400', async () => {
  const { appPromise } = createTestApp('483921');
  const app = await appPromise;
  try {
    const badRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId: 'not-a-uuid',
        code: '123',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
      },
    });
    assert.equal(badRes.statusCode, 400);

    const reqRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '0911234568', email: 'student2@gmail.com', consentAccepted: true },
    });
    const { challengeId } = reqRes.json<{ challengeId: string }>();

    for (let i = 0; i < 5; i++) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/v1/auth/otp/verify',
        payload: {
          challengeId,
          code: '000000',
          deviceFingerprint: 'fp-1',
          platformLabel: 'Android',
        },
      });
      assert.equal(failRes.statusCode, 401);
    }

    const lockRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId,
        code: '000000',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
      },
    });
    assert.equal(lockRes.statusCode, 423);
    assert.equal(lockRes.json<{ error: { code: string } }>().error.code, 'LOCKED');

    // Valid code cannot succeed once challenge is invalidated by lockout.
    const postLockRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId,
        code: '483921',
        deviceFingerprint: 'fp-1',
        platformLabel: 'Android',
      },
    });
    assert.equal(postLockRes.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('POST /v1/auth/otp/request & verify route hybrid email signup and registered-email-only recovery', async () => {
  const { otpRepo, authRepo } = createTestRepos();
  const emailsSent: SendOtpEmailInput[] = [];
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });
  const now = new Date('2026-12-15T10:00:00.000Z');

  const registeredByPhone = new Map<string, { userId: string; email: string | null }>([
    ['+251911001122', { userId: 'u-existing', email: 'registered@gmail.com' }],
  ]);

  const accountLookup: OtpAccountLookupRepository = {
    async findByPhone(e164Phone: string) {
      const hit = registeredByPhone.get(e164Phone);
      if (hit === undefined) return null;
      return {
        userId: hit.userId,
        status: 'ACTIVE',
        email: hit.email,
        emailVerifiedAt: now,
      };
    },
    async isEmailRegisteredToOtherPhone(email: string, e164Phone: string) {
      for (const [phone, hit] of registeredByPhone.entries()) {
        if (phone !== e164Phone && hit.email === email) return true;
      }
      return false;
    },
  };

  const otpService = createOtpChallengeService({
    repository: otpRepo,
    smsGateway: createMockSmsGateway(),
    emailGateway: createMockEmailGateway({ onSend: (msg) => emailsSent.push(msg) }),
    accountLookup,
    authRecoveryOtpChannel: 'email',
    otpHashPepper: config.otpHashPepper,
    generateCode: () => '123456',
  });
  const otpVerifyService = createOtpVerifyService({
    otpRepository: otpRepo,
    authSessionRepository: authRepo,
    tokenService,
    otpHashPepper: config.otpHashPepper,
  });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    otpService,
    otpVerifyService,
  });

  try {
    const signupReq = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0922334455',
        email: 'newlearner@gmail.com',
        purpose: 'signup',
        consentAccepted: true,
      },
    });
    assert.equal(signupReq.statusCode, 202);
    const reqJson = signupReq.json<{
      challengeId: string;
      channel: string;
      destinationHint: string;
    }>();
    assert.equal(reqJson.channel, 'EMAIL');
    assert.equal(reqJson.destinationHint, 'ne***@gmail.com');
    assert.equal(emailsSent[0]?.toEmail, 'newlearner@gmail.com');

    const emailVerifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify-email',
      payload: {
        challengeId: reqJson.challengeId,
        code: '123456',
      },
    });
    assert.equal(emailVerifyRes.statusCode, 200);

    const phoneReq = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0922334455',
        email: 'newlearner@gmail.com',
        purpose: 'signup_phone',
        consentAccepted: true,
      },
    });
    assert.equal(phoneReq.statusCode, 202);
    assert.equal(phoneReq.json<{ channel: string }>().channel, 'SMS');

    const recoverReq = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0911001122',
        email: 'attacker@evil.example',
        purpose: 'recover',
        consentAccepted: true,
      },
    });
    assert.equal(recoverReq.statusCode, 202);
    const recoverJson = recoverReq.json<{ channel: string; destinationHint: string }>();
    assert.equal(recoverJson.channel, 'EMAIL');
    assert.equal(recoverJson.destinationHint, 're***@gmail.com');
    assert.equal(emailsSent[1]?.toEmail, 'registered@gmail.com');
  } finally {
    await app.close();
  }
});
