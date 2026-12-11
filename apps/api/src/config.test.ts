import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApiConfig } from './config.ts';

test('loadApiConfig parses valid environment and applies safe defaults', () => {
  const cfg = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
  });

  assert.equal(cfg.port, 3000);
  assert.equal(cfg.host, '0.0.0.0');
  assert.equal(cfg.nodeEnv, 'development');
  assert.equal(cfg.logLevel, 'info');
  assert.deepEqual(cfg.corsAllowedOrigins, ['http://localhost:5173']);
  assert.deepEqual(cfg.cspConnectSrc, []);
});

test('loadApiConfig normalizes CORS and CSP origins and respects explicit port', () => {
  const cfg = loadApiConfig({
    DATABASE_URL: 'postgres://exitpass:dev@localhost:5432/exitpass',
    API_PORT: '8080',
    API_HOST: '127.0.0.1',
    NODE_ENV: 'production',
    LOG_LEVEL: 'warn',
    CORS_ALLOWED_ORIGINS: 'https://exitpass.et/, https://admin.exitpass.et',
    CSP_CONNECT_SRC: 'https://api.exitpass.et',
  });

  assert.equal(cfg.port, 8080);
  assert.equal(cfg.host, '127.0.0.1');
  assert.equal(cfg.nodeEnv, 'production');
  assert.equal(cfg.logLevel, 'warn');
  assert.deepEqual(cfg.corsAllowedOrigins, ['https://exitpass.et', 'https://admin.exitpass.et']);
  assert.deepEqual(cfg.cspConnectSrc, ['https://api.exitpass.et']);
});

test('loadApiConfig rejects invalid DATABASE_URL, port, or production CORS omission', () => {
  assert.throws(() => loadApiConfig({}), /DATABASE_URL is required/);
  assert.throws(() => loadApiConfig({ DATABASE_URL: 'mysql://localhost:3306/db' }), /postgres/);
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        API_PORT: '99999',
      }),
    /API_PORT/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        CORS_ALLOWED_ORIGINS: 'not-a-url',
      }),
    /CORS_ALLOWED_ORIGINS/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        NODE_ENV: 'production',
      }),
    /CORS_ALLOWED_ORIGINS is required in production/,
  );
});
