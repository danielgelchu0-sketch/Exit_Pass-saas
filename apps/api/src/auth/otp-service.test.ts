import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { AppError } from '@exit-pass/shared';
import { createLogger } from '../observability/logger.ts';
import type {
  CreateOtpChallengeInput,
  OtpAccountLookupRepository,
  OtpAccountSummary,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
import { createMockEmailGateway, type SendOtpEmailInput } from './email-gateway.ts';
import { createOtpChallengeService, hashOtpCode } from './otp-service.ts';
import { createMockSmsGateway, type SendOtpSmsInput, type SmsGateway } from './sms-gateway.ts';

const TEST_PEPPER = 'test_otp_pepper_value_32_bytes_minimum';

interface InMemoryRepoHandle {
  readonly repo: OtpChallengeRepository;
  readonly records: OtpChallengeRecord[];
}

function createInMemoryOtpRepo(nowFn: () => Date): InMemoryRepoHandle {
  const records: OtpChallengeRecord[] = [];
  const repo: OtpChallengeRepository = {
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
      const record: OtpChallengeRecord = {
        id: input.id,
        e164Phone: input.e164Phone,
        channel: input.channel ?? 'SMS',
        targetEmail: input.targetEmail ?? null,
        purpose: input.purpose ?? 'signup',
        codeHash: input.codeHash,
        attemptCount: 0,
        maxAttempts: input.maxAttempts,
        requestIpHash: input.requestIpHash,
        expiresAt: input.expiresAt,
        consumedAt: null,
        createdAt: nowFn(),
      };
      records.push(record);
      return record;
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
      if (current === undefined) {
        throw new Error(`Challenge not found: ${id}`);
      }
      const updated: OtpChallengeRecord = {
        ...current,
        attemptCount: current.attemptCount + 1,
      };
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
  return { repo, records };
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

test('requestOtp hashes OTP before DB insert, dispatches SMS, and never logs raw OTP or phone', async () => {
  const currentTime = new Date('2026-12-11T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => currentTime);
  const { logger, output } = captureLogs();
  const dispatched: SendOtpSmsInput[] = [];
  const smsGateway = createMockSmsGateway({
    logger,
    onSend: (msg) => dispatched.push(msg),
  });

  const service = createOtpChallengeService({
    repository: repo,
    smsGateway,
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    generateCode: () => '483921',
    logger,
  });

  const result = await service.requestOtp({
    phone: '0911234567',
    email: 'dawit@gmail.com',
    consentAccepted: true,
    clientIp: '196.188.10.20',
    purpose: 'recover',
  });

  assert.equal(result.resendAfterSec, 60);
  assert.equal(result.expiresAt, '2026-12-11T10:05:00.000Z');
  assert.equal(records.length, 1);

  const stored = records[0];
  assert.ok(stored !== undefined);
  assert.equal(stored.id, result.challengeId);
  assert.equal(stored.e164Phone, '+251911234567');
  assert.notEqual(stored.codeHash, '483921');
  assert.equal(
    stored.codeHash,
    hashOtpCode({
      challengeId: stored.id,
      e164Phone: '+251911234567',
      code: '483921',
      pepper: TEST_PEPPER,
    }),
  );

  assert.equal(dispatched.length, 1);
  assert.deepEqual(dispatched[0], {
    toE164: '+251911234567',
    code: '483921',
    expiresInMinutes: 5,
  });

  const logs = output();
  assert.ok(!logs.includes('483921'), 'raw OTP must never be logged');
  assert.ok(!logs.includes('+251911234567'), 'unmasked E.164 phone must never be logged');
  assert.ok(!logs.includes('0911234567'), 'raw phone must never be logged');
  assert.ok(logs.includes('+2519****4567'), 'masked phone should appear in telemetry');
});

test('requestOtp rejects invalid phone format or missing consent with 400 VALIDATION_ERROR', async () => {
  const currentTime = new Date('2026-12-11T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => currentTime);
  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway(),
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
  });

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '+251911234567',
        consentAccepted: false,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '+14155552671',
        email: 'dawit@gmail.com',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0711234567',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0711234567',
        email: 'bad..dot@gmail.com',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0711234567',
        email: 'student@localhost',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 400,
  );

  assert.equal(records.length, 0);
});

test('requestOtp enforces 60s per-phone cooldown and 3/15m per-phone limit', async () => {
  let currentTime = new Date('2026-12-11T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => currentTime);
  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway(),
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
  });

  await service.requestOtp({
    phone: '0911234567',
    email: 'dawit@gmail.com',
    consentAccepted: true,
    clientIp: '10.0.0.1',
    purpose: 'recover',
  });

  currentTime = new Date('2026-12-11T10:00:45.000Z');
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '+251911234567',
        email: 'dawit@gmail.com',
        consentAccepted: true,
        clientIp: '10.0.0.2',
        purpose: 'recover',
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 429 &&
      err.code === 'RATE_LIMITED' &&
      err.details?.['retryAfterSec'] === 15,
  );

  currentTime = new Date('2026-12-11T10:01:00.000Z');
  await service.requestOtp({
    phone: '0911234567',
    email: 'dawit@gmail.com',
    consentAccepted: true,
    clientIp: '10.0.0.1',
    purpose: 'recover',
  });

  currentTime = new Date('2026-12-11T10:02:05.000Z');
  await service.requestOtp({
    phone: '0911234567',
    email: 'dawit@gmail.com',
    consentAccepted: true,
    clientIp: '10.0.0.1',
    purpose: 'recover',
  });

  // 4th request within 15 minutes fails even after 60s cooldown elapsed.
  currentTime = new Date('2026-12-11T10:03:10.000Z');
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911234567',
        email: 'dawit@gmail.com',
        consentAccepted: true,
        clientIp: '10.0.0.1',
        purpose: 'recover',
      }),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 429 && err.code === 'RATE_LIMITED',
  );
});

test('requestOtp enforces 10/15m per-IP limit across distinct phone numbers', async () => {
  const currentTime = new Date('2026-12-11T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => currentTime);
  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway(),
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
  });

  for (let i = 0; i < 10; i++) {
    await service.requestOtp({
      phone: `091123450${i}`,
      email: `student${i}@gmail.com`,
      consentAccepted: true,
      clientIp: '196.188.99.99',
      purpose: 'recover',
    });
  }

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0711234599',
        email: 'student99@gmail.com',
        consentAccepted: true,
        clientIp: '196.188.99.99',
        purpose: 'recover',
      }),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 429 && err.code === 'RATE_LIMITED',
  );
});

test('requestOtp returns 503 SERVICE_UNAVAILABLE without leaking OTP when SMS gateway fails', async () => {
  const currentTime = new Date('2026-12-11T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => currentTime);
  const { logger, output } = captureLogs();
  const failingGateway: SmsGateway = {
    providerName: 'mock',
    async sendOtp(): Promise<never> {
      throw new Error('upstream timeout');
    },
  };

  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: failingGateway,
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    generateCode: () => '991122',
    logger,
  });

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '+251711234567',
        email: 'safari.student@gmail.com',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );

  const logs = output();
  assert.ok(!logs.includes('991122'));
  assert.ok(!logs.includes('+251711234567'));
});

test('signup starts with an email verification code when both gateways are available', async () => {
  const currentTime = new Date('2026-12-15T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => currentTime);
  const smsSent: SendOtpSmsInput[] = [];
  const emailsSent: SendOtpEmailInput[] = [];
  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway({ onSend: (message) => smsSent.push(message) }),
    emailGateway: createMockEmailGateway({ onSend: (message) => emailsSent.push(message) }),
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    generateCode: () => '314159',
  });

  const result = await service.requestOtp({
    phone: '0911998877',
    email: 'student@example.com',
    consentAccepted: true,
    purpose: 'signup',
    clientIp: '196.188.1.1',
  });

  assert.equal(result.channel, 'EMAIL');
  assert.equal(smsSent.length, 0);
  assert.equal(emailsSent.length, 1);
});

test('requestOtp hybrid Option C: signup uses EMAIL, ignores attacker email on recover, and toggles to SMS', async () => {
  const currentTime = new Date('2026-12-15T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => currentTime);
  const emailsSent: SendOtpEmailInput[] = [];
  const smsSent: SendOtpSmsInput[] = [];

  const accounts = new Map<string, OtpAccountSummary>([
    [
      '+251911223344',
      {
        userId: 'user-alice',
        status: 'ACTIVE',
        email: 'alice.real@gmail.com',
        emailVerifiedAt: currentTime,
      },
    ],
    [
      '+251911223355',
      {
        userId: 'user-legacy',
        status: 'ACTIVE',
        email: null,
        emailVerifiedAt: null,
      },
    ],
  ]);

  const accountLookup: OtpAccountLookupRepository = {
    async findByPhone(e164Phone: string): Promise<OtpAccountSummary | null> {
      return accounts.get(e164Phone) ?? null;
    },
    async isEmailRegisteredToOtherPhone(email: string, e164Phone: string): Promise<boolean> {
      for (const [phone, summary] of accounts.entries()) {
        if (phone !== e164Phone && summary.email === email) {
          return true;
        }
      }
      return false;
    },
  };

  const service = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway({ onSend: (msg) => smsSent.push(msg) }),
    emailGateway: createMockEmailGateway({ onSend: (msg) => emailsSent.push(msg) }),
    accountLookup,
    authRecoveryOtpChannel: 'email',
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    generateCode: () => '314159',
  });

  // 1. Signup always requires an email address.
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911998877',
        consentAccepted: true,
        purpose: 'signup',
        clientIp: '196.188.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  // 2. Existing phone cannot overwrite email via signup
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911223344',
        email: 'attacker@evil.example',
        consentAccepted: true,
        purpose: 'signup',
        clientIp: '196.188.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409,
  );

  // 3. New signup verifies email before issuing the phone code.
  const signupRes = await service.requestOtp({
    phone: '0911998877',
    email: 'Dawit.Student@Gmail.com',
    consentAccepted: true,
    purpose: 'signup',
    clientIp: '196.188.1.1',
  });
  assert.equal(signupRes.channel, 'EMAIL');
  assert.equal(signupRes.destinationHint, 'da***@gmail.com');
  assert.equal(emailsSent.length, 1);
  assert.equal(emailsSent[0]?.toEmail, 'dawit.student@gmail.com');
  assert.equal(smsSent.length, 0);
  assert.equal(records.at(-1)?.channel, 'EMAIL');
  assert.equal(records.at(-1)?.targetEmail, 'dawit.student@gmail.com');

  const verifiedEmailChallenge = records.at(-1);
  assert.ok(verifiedEmailChallenge !== undefined);
  assert.equal(
    await repo.consumeChallenge(
      verifiedEmailChallenge.id,
      currentTime,
      verifiedEmailChallenge.maxAttempts,
    ),
    true,
  );
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911998877',
        email: 'different.student@gmail.com',
        consentAccepted: true,
        purpose: 'signup_phone',
        clientIp: '196.188.1.1',
      }),
    (err: unknown) =>
      err instanceof AppError && err.details?.['reason'] === 'SIGNUP_EMAIL_NOT_VERIFIED',
  );
  const phoneCode = await service.requestOtp({
    phone: '0911998877',
    email: 'dawit.student@gmail.com',
    consentAccepted: true,
    purpose: 'signup_phone',
    clientIp: '196.188.1.1',
  });
  assert.equal(phoneCode.channel, 'SMS');
  assert.equal(smsSent.length, 1);

  // 4. Recover sends STRICTLY to Alice's registered email, ignoring attacker-supplied email
  const recoverRes = await service.requestOtp({
    phone: '0911223344',
    email: 'attacker@evil.example',
    consentAccepted: true,
    purpose: 'recover',
    clientIp: '196.188.1.2',
  });
  assert.equal(recoverRes.channel, 'EMAIL');
  assert.equal(recoverRes.destinationHint, 'al***@gmail.com');
  assert.equal(emailsSent.length, 2);
  assert.equal(emailsSent[1]?.toEmail, 'alice.real@gmail.com');
  assert.equal(records.at(-1)?.targetEmail, 'alice.real@gmail.com');

  // 5. Recover rejects legacy account without email when AUTH_RECOVERY_OTP_CHANNEL=email
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911223355',
        consentAccepted: true,
        purpose: 'recover',
        clientIp: '196.188.1.3',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // 6. AUTH_RECOVERY_OTP_CHANNEL=auto falls back to SMS for legacy account without email
  const autoService = createOtpChallengeService({
    repository: repo,
    smsGateway: createMockSmsGateway({ onSend: (msg) => smsSent.push(msg) }),
    emailGateway: createMockEmailGateway({ onSend: (msg) => emailsSent.push(msg) }),
    accountLookup,
    authRecoveryOtpChannel: 'auto',
    otpHashPepper: TEST_PEPPER,
    now: () => currentTime,
    generateCode: () => '271828',
  });

  const legacyRecover = await autoService.requestOtp({
    phone: '0911223355',
    consentAccepted: true,
    purpose: 'recover',
    clientIp: '196.188.1.4',
  });
  assert.equal(legacyRecover.channel, 'SMS');
  assert.equal(smsSent.length, 2);
  assert.equal(smsSent[1]?.toE164, '+251911223355');
});
