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
  assert.equal(cfg.otpTtlSec, 300);
  assert.equal(cfg.otpCooldownSec, 60);
  assert.equal(cfg.emailProvider, 'mock');
  assert.equal(cfg.resendApiKey, undefined);
  assert.equal(cfg.emailFrom, undefined);
  assert.ok(cfg.otpHashPepper.length > 0);
  assert.ok(cfg.jwtSecret.length > 0);
  assert.equal(cfg.accessTokenTtlSec, 900);
  assert.equal(cfg.refreshTokenTtlSec, 2_592_000);
  assert.equal(cfg.chapaBaseUrl, 'https://api.chapa.co/v1');
  assert.equal(cfg.chapaSecretKey, undefined);
  assert.equal(cfg.chapaWebhookSecret, undefined);
  assert.equal(cfg.chapaTimeoutMs, 8000);
});

test('loadApiConfig gates payments on a configured live Chapa key', () => {
  const productionBase = {
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'production',
    CORS_ALLOWED_ORIGINS: 'https://app.exitpass.et',
    OTP_HASH_PEPPER: 'prod_pepper',
    JWT_SECRET: 'prod_jwt_secret_value_32_bytes_min',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test_placeholder',
    EMAIL_FROM: 'Exit_Pass <exitpass@gmail.com>',
  };

  const live = loadApiConfig({ ...productionBase, CHAPA_SECRET_KEY: 'CHASECK_live_real_key' });
  assert.equal(live.paymentsLaunchingSoon, false);
  assert.equal(live.paymentsLive, true);

  assert.equal(loadApiConfig(productionBase).paymentsLive, false);
  assert.equal(loadApiConfig({ ...productionBase, CHAPA_SECRET_KEY: '' }).paymentsLive, false);
  assert.equal(
    loadApiConfig({ ...productionBase, CHAPA_SECRET_KEY: 'CHAPA_SECRET_KEY' }).paymentsLive,
    false,
  );
  assert.equal(
    loadApiConfig({ ...productionBase, CHAPA_SECRET_KEY: 'CHASECK_TEST-placeholder' }).paymentsLive,
    false,
  );
  assert.equal(
    loadApiConfig({
      ...productionBase,
      CHAPA_SECRET_KEY: 'CHASECK_live_real_key',
      PAYMENTS_LAUNCHING_SOON: 'true',
    }).paymentsLive,
    false,
  );
  assert.equal(
    loadApiConfig({
      ...productionBase,
      CHAPA_SECRET_KEY: 'CHASECK_live_real_key',
      PAYMENTS_LAUNCHING_SOON: '1',
    }).paymentsLive,
    false,
  );
  assert.equal(
    loadApiConfig({
      ...productionBase,
      CHAPA_SECRET_KEY: 'CHASECK_live_real_key',
      PAYMENTS_LAUNCHING_SOON: 'maybe',
    }).paymentsLive,
    true,
  );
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
    OTP_HASH_PEPPER: 'prod_pepper_secret_value',
    OTP_TTL_SEC: '240',
    OTP_COOLDOWN_SEC: '90',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test_placeholder',
    EMAIL_FROM: 'Exit_Pass <exitpass@gmail.com>',
    JWT_SECRET: 'prod_jwt_secret_value_32_bytes_min',
    ACCESS_TOKEN_TTL_SEC: '600',
    REFRESH_TOKEN_TTL_SEC: '604800',
    CHAPA_BASE_URL: 'https://api.chapa.co/v1/',
    CHAPA_SECRET_KEY: 'CHASECK_TEST-placeholder',
    CHAPA_TIMEOUT_MS: '5000',
  });

  assert.equal(cfg.port, 8080);
  assert.equal(cfg.host, '127.0.0.1');
  assert.equal(cfg.nodeEnv, 'production');
  assert.equal(cfg.logLevel, 'warn');
  assert.deepEqual(cfg.corsAllowedOrigins, ['https://exitpass.et', 'https://admin.exitpass.et']);
  assert.deepEqual(cfg.cspConnectSrc, ['https://api.exitpass.et']);
  assert.equal(cfg.otpHashPepper, 'prod_pepper_secret_value');
  assert.equal(cfg.otpTtlSec, 240);
  assert.equal(cfg.otpCooldownSec, 90);
  assert.equal(cfg.jwtSecret, 'prod_jwt_secret_value_32_bytes_min');
  assert.equal(cfg.accessTokenTtlSec, 600);
  assert.equal(cfg.refreshTokenTtlSec, 604800);
  assert.equal(cfg.chapaBaseUrl, 'https://api.chapa.co/v1');
  assert.equal(cfg.chapaSecretKey, 'CHASECK_TEST-placeholder');
  assert.equal(cfg.chapaTimeoutMs, 5000);
  assert.equal(cfg.emailProvider, 'resend');
  assert.equal(cfg.resendApiKey, 're_test_placeholder');
  assert.equal(cfg.emailFrom, 'Exit_Pass <exitpass@gmail.com>');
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
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://exitpass.et',
      }),
    /EMAIL_PROVIDER=resend is required in production/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        EMAIL_PROVIDER: 'sendgrid',
      }),
    /Unsupported EMAIL_PROVIDER/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        EMAIL_PROVIDER: 'resend',
      }),
    /RESEND_API_KEY is required/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_placeholder',
      }),
    /EMAIL_FROM is required/,
  );

  const resendCfg = loadApiConfig({
    DATABASE_URL: 'postgresql://localhost:5432/db',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test_key_placeholder',
    EMAIL_FROM: 'Exit_Pass <exitpass@gmail.com>',
  });
  assert.equal(resendCfg.emailProvider, 'resend');
  assert.equal(resendCfg.resendApiKey, 're_test_key_placeholder');
  assert.equal(resendCfg.emailFrom, 'Exit_Pass <exitpass@gmail.com>');

  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        OTP_TTL_SEC: '10',
      }),
    /OTP_TTL_SEC out of range/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://exitpass.et',
        OTP_HASH_PEPPER: 'prod_pepper',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_placeholder',
        EMAIL_FROM: 'Exit_Pass <exitpass@gmail.com>',
      }),
    /JWT_SECRET is required in production/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        ACCESS_TOKEN_TTL_SEC: '901',
      }),
    /ACCESS_TOKEN_TTL_SEC out of range/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        CHAPA_BASE_URL: 'not-a-url',
      }),
    /Invalid CHAPA_BASE_URL/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        CHAPA_TIMEOUT_MS: '500',
      }),
    /CHAPA_TIMEOUT_MS out of range/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        OFFLINE_PACK_STORAGE_MODE: 'gcs',
      }),
    /Invalid OFFLINE_PACK_STORAGE_MODE/,
  );
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        S3_ENDPOINT: 'ftp://minio:9000',
      }),
    /S3_ENDPOINT must use http/,
  );
});

test('loadApiConfig parses offline pack storage defaults and explicit S3 options', () => {
  const defaultCfg = loadApiConfig({
    DATABASE_URL: 'postgresql://localhost:5432/db',
  });
  assert.equal(defaultCfg.offlinePackStorageMode, 'local');
  assert.equal(defaultCfg.offlinePackStorageDir, '.data/offline-packs');
  assert.equal(defaultCfg.offlinePackMasterKey, undefined);

  const s3Cfg = loadApiConfig({
    DATABASE_URL: 'postgresql://localhost:5432/db',
    OFFLINE_PACK_MASTER_KEY: 'prod-master-key-32-bytes',
    OFFLINE_PACK_STORAGE_MODE: 's3',
    S3_ENDPOINT: 'http://localhost:9000/',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'exitpass-local',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
  });
  assert.equal(s3Cfg.offlinePackMasterKey, 'prod-master-key-32-bytes');
  assert.equal(s3Cfg.offlinePackStorageMode, 's3');
  assert.equal(s3Cfg.s3Endpoint, 'http://localhost:9000');
  assert.equal(s3Cfg.s3Bucket, 'exitpass-local');
});

test('loadApiConfig validates Resend settings and production email provider', () => {
  assert.throws(
    () =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_placeholder',
      }),
    /EMAIL_FROM is required/,
  );

  const cfg = loadApiConfig({
    DATABASE_URL: 'postgresql://localhost:5432/db',
    NODE_ENV: 'production',
    CORS_ALLOWED_ORIGINS: 'https://exitpass.et',
    OTP_HASH_PEPPER: 'prod_pepper',
    JWT_SECRET: 'prod_jwt_secret_value_32_bytes_min',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test_placeholder',
    EMAIL_FROM: 'Exit_Pass <exitpass@gmail.com>',
  });
  assert.equal(cfg.emailProvider, 'resend');
  assert.equal(cfg.resendApiKey, 're_test_placeholder');
  assert.equal(cfg.emailFrom, 'Exit_Pass <exitpass@gmail.com>');
});
