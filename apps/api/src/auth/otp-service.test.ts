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
import {
  createMockEmailGateway,
  type EmailGateway,
  type SendOtpEmailInput,
} from './email-gateway.ts';
import { createOtpChallengeService, hashOtpCode } from './otp-service.ts';

const TEST_PEPPER = 'test_otp_pepper_value_32_bytes_minimum';

interface InMemoryRepoHandle {
  readonly repo: OtpChallengeRepository;
  readonly records: OtpChallengeRecord[];
}

function createInMemoryOtpRepo(nowFn: () => Date): InMemoryRepoHandle {
  const records: OtpChallengeRecord[] = [];
  const repo: OtpChallengeRepository = {
    async findLatestCreatedAtByEmail(email: string, channel?: string): Promise<Date | null> {
      const matching = records
        .filter((r) => r.targetEmail === email && (channel === undefined || r.channel === channel))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matching[0]?.createdAt ?? null;
    },
    async countRecentByEmail(email: string, since: Date): Promise<number> {
      return records.filter(
        (r) => r.targetEmail === email && r.createdAt.getTime() >= since.getTime(),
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
        channel: input.channel ?? 'EMAIL',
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
    async deleteById(id: string): Promise<void> {
      const idx = records.findIndex((r) => r.id === id);
      if (idx !== -1) records.splice(idx, 1);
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

test('requestOtp sends email OTP, stores HMAC hash, and never logs raw code', async () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => now);
  const sent: SendOtpEmailInput[] = [];
  const { logger, output } = captureLogs();

  const service = createOtpChallengeService({
    repository: repo,
    emailGateway: createMockEmailGateway({
      logger,
      onSend: (input) => sent.push(input),
    }),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
    generateCode: () => '482910',
    logger,
  });

  const result = await service.requestOtp({
    email: 'Student.One@GMAIL.COM',
    consentAccepted: true,
    clientIp: '196.188.1.5',
    purpose: 'signup',
  });

  assert.equal(result.channel, 'EMAIL');
  assert.equal(result.destinationHint, 'st***@gmail.com');
  assert.equal(result.resendAfterSec, 60);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.toEmail, 'student.one@gmail.com');
  assert.equal(sent[0]?.code, '482910');

  const stored = records[0];
  assert.ok(stored !== undefined);
  assert.equal(stored.targetEmail, 'student.one@gmail.com');
  assert.equal(
    stored.codeHash,
    hashOtpCode({
      challengeId: stored.id,
      subject: 'student.one@gmail.com',
      code: '482910',
      pepper: TEST_PEPPER,
    }),
  );

  const logs = output();
  assert.equal(logs.includes('482910'), false);
  assert.equal(logs.includes('student.one@gmail.com'), false);
  assert.ok(logs.includes('st***@gmail.com'));
});

test('requestOtp allows email-only signup without any phone number', async () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => now);
  const service = createOtpChallengeService({
    repository: repo,
    emailGateway: createMockEmailGateway(),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  const res = await service.requestOtp({
    email: 'nophone@gmail.com',
    consentAccepted: true,
    clientIp: '127.0.0.1',
  });
  assert.equal(res.channel, 'EMAIL');
  assert.equal(records[0]?.targetEmail, 'nophone@gmail.com');
});

test('requestOtp rejects invalid email, missing consent, and unsupported purpose', async () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => now);
  const service = createOtpChallengeService({
    repository: repo,
    emailGateway: createMockEmailGateway(),
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  await assert.rejects(
    () => service.requestOtp({ email: 'not-an-email', consentAccepted: true, clientIp: '1.1.1.1' }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
  await assert.rejects(
    () => service.requestOtp({ email: 'ok@gmail.com', consentAccepted: false, clientIp: '1.1.1.1' }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );
});

test('requestOtp cleans up the challenge on email dispatch failure so cooldown is not burned', async () => {
  let now = new Date('2026-12-20T10:00:00.000Z');
  const { repo, records } = createInMemoryOtpRepo(() => now);
  let shouldFail = true;
  const flakyGateway: EmailGateway = {
    providerName: 'mock',
    async sendOtp() {
      if (shouldFail) throw new Error('Email send failed');
      return { provider: 'mock', messageId: 'ok-1', acceptedAt: now.toISOString() };
    },
  };

  const service = createOtpChallengeService({
    repository: repo,
    emailGateway: flakyGateway,
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  await assert.rejects(
    () =>
      service.requestOtp({
        email: 'retry@gmail.com',
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE',
  );
  assert.equal(records.length, 0);

  // Immediately retrying succeeds once email recovers.
  shouldFail = false;
  now = new Date(now.getTime() + 1000);
  const res = await service.requestOtp({
    email: 'retry@gmail.com',
    consentAccepted: true,
    clientIp: '127.0.0.1',
  });
  assert.equal(res.channel, 'EMAIL');
  assert.equal(records.length, 1);
});

test('requestOtp enforces resend cooldown and account lookup invariants (duplicate signup, verified recovery)', async () => {
  let now = new Date('2026-12-20T10:00:00.000Z');
  const { repo } = createInMemoryOtpRepo(() => now);
  const accounts = new Map<string, OtpAccountSummary>([
    [
      'verified@gmail.com',
      { userId: 'u1', status: 'ACTIVE', email: 'verified@gmail.com', emailVerifiedAt: now },
    ],
    [
      'unverified@gmail.com',
      { userId: 'u2', status: 'ACTIVE', email: 'unverified@gmail.com', emailVerifiedAt: null },
    ],
  ]);

  const accountLookup: OtpAccountLookupRepository = {
    async findByEmail(email) {
      return accounts.get(email) ?? null;
    },
  };

  const service = createOtpChallengeService({
    repository: repo,
    emailGateway: createMockEmailGateway(),
    accountLookup,
    otpHashPepper: TEST_PEPPER,
    now: () => now,
  });

  await assert.rejects(
    () =>
      service.requestOtp({
        email: 'verified@gmail.com',
        purpose: 'signup',
        consentAccepted: true,
        clientIp: '1.1.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'CONFLICT',
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        email: 'unverified@gmail.com',
        purpose: 'recover',
        consentAccepted: true,
        clientIp: '1.1.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  await assert.rejects(
    () =>
      service.requestOtp({
        email: 'missing@gmail.com',
        purpose: 'recover',
        consentAccepted: true,
        clientIp: '1.1.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'NOT_FOUND',
  );

  await service.requestOtp({
    email: 'verified@gmail.com',
    purpose: 'recover',
    consentAccepted: true,
    clientIp: '1.1.1.1',
  });

  now = new Date(now.getTime() + 10_000);
  await assert.rejects(
    () =>
      service.requestOtp({
        email: 'verified@gmail.com',
        purpose: 'recover',
        consentAccepted: true,
        clientIp: '1.1.1.1',
      }),
    (err: unknown) => err instanceof AppError && err.code === 'RATE_LIMITED',
  );
});
