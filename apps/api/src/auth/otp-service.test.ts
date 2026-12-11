import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { AppError } from '@exit-pass/shared';
import { createLogger } from '../observability/logger.ts';
import type {
  CreateOtpChallengeInput,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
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
    async findLatestCreatedAtByPhone(e164Phone: string): Promise<Date | null> {
      const matching = records
        .filter((r) => r.e164Phone === e164Phone)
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
    consentAccepted: true,
    clientIp: '196.188.10.20',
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
    consentAccepted: true,
    clientIp: '10.0.0.1',
  });

  currentTime = new Date('2026-12-11T10:00:45.000Z');
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '+251911234567',
        consentAccepted: true,
        clientIp: '10.0.0.2',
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
    consentAccepted: true,
    clientIp: '10.0.0.1',
  });

  currentTime = new Date('2026-12-11T10:02:05.000Z');
  await service.requestOtp({
    phone: '0911234567',
    consentAccepted: true,
    clientIp: '10.0.0.1',
  });

  // 4th request within 15 minutes fails even after 60s cooldown elapsed.
  currentTime = new Date('2026-12-11T10:03:10.000Z');
  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0911234567',
        consentAccepted: true,
        clientIp: '10.0.0.1',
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
      consentAccepted: true,
      clientIp: '196.188.99.99',
    });
  }

  await assert.rejects(
    () =>
      service.requestOtp({
        phone: '0711234599',
        consentAccepted: true,
        clientIp: '196.188.99.99',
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
        consentAccepted: true,
        clientIp: '127.0.0.1',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );

  const logs = output();
  assert.ok(!logs.includes('991122'));
  assert.ok(!logs.includes('+251711234567'));
});
