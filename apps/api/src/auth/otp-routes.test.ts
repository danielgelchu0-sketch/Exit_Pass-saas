import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { loadApiConfig } from '../config.ts';
import type {
  CreateOtpChallengeInput,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from './otp-repository.ts';
import { createOtpChallengeService } from './otp-service.ts';
import { createMockSmsGateway } from './sms-gateway.ts';

function createTestRepo(): OtpChallengeRepository {
  const records: OtpChallengeRecord[] = [];
  return {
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
      const rec: OtpChallengeRecord = {
        ...input,
        attemptCount: 0,
        consumedAt: null,
        createdAt: new Date(),
      };
      records.push(rec);
      return rec;
    },
  };
}

function createTestApp() {
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const otpService = createOtpChallengeService({
    repository: createTestRepo(),
    smsGateway: createMockSmsGateway(),
    otpHashPepper: config.otpHashPepper,
    otpTtlSec: config.otpTtlSec,
    resendCooldownSec: config.otpCooldownSec,
  });
  return buildApp({
    config,
    checkDbHealth: async () => true,
    otpService,
  });
}

test('POST /v1/auth/otp/request returns 202 and enforces 60s cooldown with Retry-After', async () => {
  const app = await createTestApp();
  try {
    const okRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0911234567',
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
  const app = await createTestApp();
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
