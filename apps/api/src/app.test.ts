import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { buildApp } from './app.ts';
import { createTokenService } from './auth/token-service.ts';
import { loadApiConfig } from './config.ts';
import { createLogger } from './observability/logger.ts';

function testConfig() {
  return loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
    CORS_ALLOWED_ORIGINS: 'https://app.exitpass.et',
    CSP_CONNECT_SRC: 'https://api.exitpass.et',
  });
}

test('GET /health returns 200 with strict CSP and CORS headers when DB is healthy', async () => {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb): void {
      chunks.push(chunk.toString());
      cb();
    },
  });

  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    logger: createLogger(stream, 'info'),
  });

  try {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: {
        origin: 'https://app.exitpass.et',
      },
    });

    assert.equal(res.statusCode, 200);
    const body = res.json<{ status: string; db: string; timestamp: string }>();
    assert.equal(body.status, 'ok');
    assert.equal(body.db, 'ok');
    assert.ok(Date.parse(body.timestamp) > 0);

    assert.equal(res.headers['access-control-allow-origin'], 'https://app.exitpass.et');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    const csp = String(res.headers['content-security-policy'] ?? '');
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(csp.includes("object-src 'none'"));
    assert.ok(csp.includes('https://api.exitpass.et'));

    assert.ok(chunks.join('').includes('exit-pass-api'));
  } finally {
    await app.close();
  }
});

test('GET /health returns 503 when DB health check fails and rejects disallowed CORS origin', async () => {
  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => false,
  });

  try {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: {
        origin: 'https://evil.example.com',
      },
    });

    assert.equal(res.statusCode, 503);
    const body = res.json<{ status: string; db: string }>();
    assert.equal(body.status, 'degraded');
    assert.equal(body.db, 'error');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  } finally {
    await app.close();
  }
});

test('preHandler rejects valid JWT immediately when isDeviceActive returns false', async () => {
  const tokenService = createTokenService({ jwtSecret: 'test-jwt-secret-123456' });
  let deviceActive = true;
  const app = await buildApp({
    config: testConfig(),
    checkDbHealth: async () => true,
    tokenService,
    isDeviceActive: async () => deviceActive,
  });

  app.get('/v1/test-protected', async () => ({ ok: true }));

  try {
    const accessToken = tokenService.signAccessToken({
      userId: 'user-1',
      role: 'LEARNER',
      deviceId: 'device-1',
    });

    const firstRes = await app.inject({
      method: 'GET',
      url: '/v1/test-protected',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(firstRes.statusCode, 200);

    deviceActive = false;
    const revokedRes = await app.inject({
      method: 'GET',
      url: '/v1/test-protected',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(revokedRes.statusCode, 401);
  } finally {
    await app.close();
  }
});
