import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import { createTokenService } from './token-service.ts';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';

test('createTokenService signs and verifies HS256 access JWT with 15m TTL', () => {
  const service = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const now = new Date('2026-12-11T10:00:00.000Z');
  const token = service.signAccessToken({
    userId: 'user-123',
    role: 'LEARNER',
    deviceId: 'device-456',
    now,
  });

  const claims = service.verifyAccessToken(token, new Date('2026-12-11T10:14:59.000Z'));
  assert.equal(claims.sub, 'user-123');
  assert.equal(claims.role, 'LEARNER');
  assert.equal(claims.deviceId, 'device-456');
  assert.equal(claims.exp - claims.iat, 900);
  assert.ok(claims.jti.length > 0);
});

test('verifyAccessToken rejects expired, tampered, and malformed tokens', () => {
  const service = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const issuedAt = new Date('2026-12-11T10:00:00.000Z');
  const token = service.signAccessToken({
    userId: 'user-123',
    role: 'LEARNER',
    deviceId: 'device-456',
    now: issuedAt,
  });

  assert.throws(
    () => service.verifyAccessToken(token, new Date('2026-12-11T10:15:00.000Z')),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  const parts = token.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      sub: 'user-123',
      role: 'SUPER_ADMIN',
      deviceId: 'device-456',
      iat: Math.floor(issuedAt.getTime() / 1000),
      exp: Math.floor(issuedAt.getTime() / 1000) + 900,
      jti: 'jti-1',
    }),
  ).toString('base64url');
  const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

  assert.throws(
    () => service.verifyAccessToken(tamperedToken, issuedAt),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  assert.throws(
    () => service.verifyAccessToken('not-a-jwt', issuedAt),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
});

test('refresh token generation produces high-entropy opaque tokens with deterministic SHA-256 hashes', () => {
  const service = createTokenService({ jwtSecret: TEST_JWT_SECRET });
  const t1 = service.generateRefreshToken();
  const t2 = service.generateRefreshToken();

  assert.notEqual(t1, t2);
  assert.ok(t1.length >= 40);
  assert.equal(service.hashRefreshToken(t1), service.hashRefreshToken(t1));
  assert.notEqual(service.hashRefreshToken(t1), t1);
  assert.equal(service.hashRefreshToken(t1).length, 64);
});

test('createTokenService enforces NFR-007 15m max access token TTL', () => {
  assert.throws(
    () => createTokenService({ jwtSecret: TEST_JWT_SECRET, accessTokenTtlSec: 901 }),
    /accessTokenTtlSec/,
  );
  assert.throws(() => createTokenService({ jwtSecret: '   ' }), /jwtSecret/);
});
