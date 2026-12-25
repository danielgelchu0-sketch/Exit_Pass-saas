import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWorkerConfig,
  redactConnectionCredentials,
  startWorker,
  type WorkerBoss,
  type WorkerLogger,
} from './index.ts';
import {
  PAYMENT_RECONCILIATION_CRON,
  PAYMENT_RECONCILIATION_QUEUE,
  type PaymentReconciliationService,
} from './reconciliation/reconciliation-service.ts';

test('parseWorkerConfig validates DATABASE_URL, LOG_LEVEL, NODE_ENV, and Chapa options', () => {
  const cfg = parseWorkerConfig({
    DATABASE_URL: 'postgresql://exitpass:secret@localhost:5432/exitpass',
    LOG_LEVEL: 'debug',
    NODE_ENV: 'test',
    CHAPA_BASE_URL: 'https://api.chapa.co/v1/',
    CHAPA_SECRET_KEY: 'CHASECK_TEST_123',
    CHAPA_TIMEOUT_MS: '5000',
  });
  assert.equal(cfg.databaseUrl, 'postgresql://exitpass:secret@localhost:5432/exitpass');
  assert.equal(cfg.logLevel, 'debug');
  assert.equal(cfg.nodeEnv, 'test');
  assert.equal(cfg.chapaBaseUrl, 'https://api.chapa.co/v1');
  assert.equal(cfg.chapaSecretKey, 'CHASECK_TEST_123');
  assert.equal(cfg.chapaTimeoutMs, 5000);
  assert.equal(cfg.paymentsLive, true);

  assert.throws(() => parseWorkerConfig({}), /DATABASE_URL is required/);
  assert.throws(() => parseWorkerConfig({ DATABASE_URL: 'http://localhost:5432/db' }), /postgres/);
  assert.throws(
    () =>
      parseWorkerConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        LOG_LEVEL: 'verbose',
      }),
    /Invalid LOG_LEVEL/,
  );
  assert.throws(
    () =>
      parseWorkerConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        CHAPA_BASE_URL: 'ftp://api.chapa.co/v1',
      }),
    /CHAPA_BASE_URL must use http/,
  );
  assert.throws(
    () =>
      parseWorkerConfig({
        DATABASE_URL: 'postgresql://localhost:5432/db',
        CHAPA_TIMEOUT_MS: '100',
      }),
    /CHAPA_TIMEOUT_MS out of range/,
  );
});

test('parseWorkerConfig treats payments as not live without key, with placeholder, or launch flag', () => {
  const base = {
    DATABASE_URL: 'postgresql://exitpass:secret@localhost:5432/exitpass',
    LOG_LEVEL: 'debug',
    NODE_ENV: 'test',
  };

  assert.equal(
    parseWorkerConfig({ ...base, CHAPA_SECRET_KEY: 'CHASECK_TEST_123' }).paymentsLive,
    true,
  );
  assert.equal(parseWorkerConfig(base).paymentsLive, false);
  assert.equal(parseWorkerConfig({ ...base, CHAPA_SECRET_KEY: '' }).paymentsLive, false);
  assert.equal(
    parseWorkerConfig({ ...base, CHAPA_SECRET_KEY: 'CHAPA_SECRET_KEY' }).paymentsLive,
    false,
  );
  assert.equal(
    parseWorkerConfig({ ...base, CHAPA_SECRET_KEY: 'CHASECK_TEST-placeholder' }).paymentsLive,
    false,
  );
  assert.equal(
    parseWorkerConfig({
      ...base,
      CHAPA_SECRET_KEY: 'CHASECK_LIVE_KEY',
      PAYMENTS_LAUNCHING_SOON: 'true',
    }).paymentsLive,
    false,
  );
  assert.equal(
    parseWorkerConfig({
      ...base,
      CHAPA_SECRET_KEY: 'CHASECK_LIVE_KEY',
      PAYMENTS_LAUNCHING_SOON: 'false',
    }).paymentsLive,
    true,
  );
});

test('redactConnectionCredentials strips Postgres user/password from error messages', () => {
  const scrubbed = redactConnectionCredentials(
    'connect failed for postgresql://exitpass:supersecret@db.internal:5432/exitpass',
  );
  assert.ok(!scrubbed.includes('supersecret'));
  assert.ok(scrubbed.includes('postgresql://[REDACTED]@db.internal:5432/exitpass'));
});

test('startWorker registers 2-minute reconciliation cron, forwards errors safely, and stops idempotently', async () => {
  let started = false;
  let stopCalls = 0;
  let runOnceCalls = 0;
  let createdQueue: { name: string; options?: { policy?: string } } | undefined;
  let scheduled: { name: string; cron: string } | undefined;
  let workHandler: (() => Promise<unknown>) | undefined;
  let errorHandler: ((err: Error) => void) | undefined;
  const infoLogs: Record<string, unknown>[] = [];
  const errorLogs: Record<string, unknown>[] = [];

  const stubBoss: WorkerBoss = {
    on(event, listener) {
      if (event === 'error') {
        errorHandler = listener;
      }
      return this;
    },
    async start() {
      started = true;
    },
    async stop(options) {
      assert.equal(options?.graceful, true);
      stopCalls += 1;
    },
    async createQueue(name, options) {
      createdQueue = options !== undefined ? { name, options } : { name };
    },
    async schedule(name, cron) {
      scheduled = { name, cron };
    },
    async work(name, handler) {
      assert.equal(name, PAYMENT_RECONCILIATION_QUEUE);
      workHandler = handler;
      return 'worker-1';
    },
  };

  const stubReconciliationService: PaymentReconciliationService = {
    async runOnce() {
      runOnceCalls += 1;
      return {
        staleChecked: 1,
        expiredChecked: 0,
        activated: 1,
        failed: 0,
        disputed: 0,
        expired: 0,
        deferred: 0,
        errors: 0,
      };
    },
  };

  const logger: WorkerLogger = {
    info: (payload) => infoLogs.push(payload),
    error: (payload) => errorLogs.push(payload),
  };

  const handle = await startWorker({
    env: { DATABASE_URL: 'postgresql://user:pass@localhost:5432/exitpass' },
    createBoss: () => stubBoss,
    logger,
    reconciliationService: stubReconciliationService,
  });

  assert.equal(started, true);
  assert.deepEqual(createdQueue, {
    name: PAYMENT_RECONCILIATION_QUEUE,
    options: { policy: 'singleton' },
  });
  assert.deepEqual(scheduled, {
    name: PAYMENT_RECONCILIATION_QUEUE,
    cron: PAYMENT_RECONCILIATION_CRON,
  });
  assert.equal(infoLogs[0]?.['event'], 'worker_started');
  assert.equal(infoLogs[0]?.['reconciliationCron'], '*/2 * * * *');

  await workHandler?.();
  assert.equal(runOnceCalls, 1);

  errorHandler?.(
    new Error('failed connecting to postgresql://user:secretpass@localhost:5432/exitpass'),
  );
  assert.equal(errorLogs.length, 1);
  assert.equal(
    String(errorLogs[0]?.['message']).includes('secretpass'),
    false,
    'credential leaked in error log',
  );

  await handle.stop();
  await handle.stop();
  assert.equal(stopCalls, 1);
});
