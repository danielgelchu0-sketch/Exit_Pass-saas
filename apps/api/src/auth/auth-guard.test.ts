import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import {
  assertSingleOperatorAdmin,
  authenticateAdminRequest,
  authenticateRequest,
  extractBearerToken,
  isSingleOperatorAdminRole,
} from './auth-guard.ts';
import { createTokenService } from './token-service.ts';

const TEST_JWT_SECRET = 'test_jwt_secret_value_at_least_32_bytes_long';

test('extractBearerToken parses valid Bearer headers and rejects malformed ones', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('  bearer   token_123  '), 'token_123');

  for (const invalid of [undefined, '', 'Basic abc', 'Bearer ', 'Bearer a b']) {
    assert.throws(
      () => extractBearerToken(invalid),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 401 && err.code === 'UNAUTHORIZED',
    );
  }
});

test('authenticateRequest verifies JWT claims and rejects expired tokens with 401', () => {
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET, accessTokenTtlSec: 900 });
  const issuedAt = new Date('2026-04-01T10:00:00.000Z');
  const jwt = tokenService.signAccessToken({
    userId: 'user-1',
    role: 'LEARNER',
    deviceId: 'device-1',
    now: issuedAt,
  });

  const claims = authenticateRequest(
    { headers: { authorization: `Bearer ${jwt}` } },
    tokenService,
    new Date('2026-04-01T10:05:00.000Z'),
  );
  assert.equal(claims.sub, 'user-1');
  assert.equal(claims.deviceId, 'device-1');
  assert.equal(claims.role, 'LEARNER');

  assert.throws(
    () =>
      authenticateRequest(
        { headers: { authorization: `Bearer ${jwt}` } },
        tokenService,
        new Date('2026-04-01T10:15:01.000Z'),
      ),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
});

test('authenticateAdminRequest allows SUPER_ADMIN and OPS_ADMIN and rejects non-admin roles with 403', () => {
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET, accessTokenTtlSec: 900 });
  const issuedAt = new Date('2026-04-01T10:00:00.000Z');
  const checkNow = new Date('2026-04-01T10:05:00.000Z');

  assert.equal(isSingleOperatorAdminRole('SUPER_ADMIN'), true);
  assert.equal(isSingleOperatorAdminRole('OPS_ADMIN'), true);
  assert.equal(isSingleOperatorAdminRole('LEARNER'), false);

  for (const allowedRole of ['SUPER_ADMIN', 'OPS_ADMIN'] as const) {
    assert.doesNotThrow(() => assertSingleOperatorAdmin(allowedRole));
    const jwt = tokenService.signAccessToken({
      userId: `admin-${allowedRole}`,
      role: allowedRole,
      deviceId: 'device-admin',
      now: issuedAt,
    });
    const claims = authenticateAdminRequest(
      { headers: { authorization: `Bearer ${jwt}` } },
      tokenService,
      checkNow,
    );
    assert.equal(claims.role, allowedRole);
  }

  for (const forbiddenRole of [
    'LEARNER',
    'GROUP_ADMIN',
    'CONTENT_AUTHOR',
    'CONTENT_REVIEWER',
  ] as const) {
    assert.throws(
      () => assertSingleOperatorAdmin(forbiddenRole),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'FORBIDDEN',
    );

    const jwt = tokenService.signAccessToken({
      userId: `user-${forbiddenRole}`,
      role: forbiddenRole,
      deviceId: 'device-user',
      now: issuedAt,
    });
    assert.throws(
      () =>
        authenticateAdminRequest(
          { headers: { authorization: `Bearer ${jwt}` } },
          tokenService,
          checkNow,
        ),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'FORBIDDEN',
    );
  }

  assert.throws(
    () => authenticateAdminRequest({ headers: {} }, tokenService, checkNow),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 401 && err.code === 'UNAUTHORIZED',
  );
});

test('authenticateRequest restricts checkout_only tokens to checkout/order/entitlement routes', () => {
  const tokenService = createTokenService({ jwtSecret: TEST_JWT_SECRET, accessTokenTtlSec: 900 });
  const issuedAt = new Date('2026-04-01T10:00:00.000Z');
  const checkNow = new Date('2026-04-01T10:05:00.000Z');

  const jwt = tokenService.signAccessToken({
    userId: 'user-1',
    role: 'LEARNER',
    deviceId: 'checkout-only',
    scope: 'checkout_only',
    now: issuedAt,
  });

  const allowed = authenticateRequest(
    { headers: { authorization: `Bearer ${jwt}` }, method: 'POST', url: '/v1/orders' },
    tokenService,
    checkNow,
  );
  assert.equal(allowed.scope, 'checkout_only');

  assert.throws(
    () =>
      authenticateRequest(
        {
          headers: { authorization: `Bearer ${jwt}` },
          method: 'POST',
          url: '/v1/exams/attempts',
        },
        tokenService,
        checkNow,
      ),
    (err: unknown) => err instanceof AppError && err.statusCode === 403 && err.code === 'FORBIDDEN',
  );
});
