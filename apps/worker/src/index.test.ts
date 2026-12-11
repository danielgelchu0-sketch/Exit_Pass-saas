import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWorkerConfig,
  redactConnectionCredentials,
  startWorker,
  type WorkerBoss,
  type WorkerLogger,
} from './index.ts';

test('parseWorkerConfig validates DATABASE_URL and LOG_LEVEL', () => {
  const cfg = parseWorkerConfig({
    DATABASE_URL: 'postgresql://exitpass:secret@localhost:5432/exitpass',
    LOG_LEVEL: 'debug',
  });
  assert.equal(cfg.databaseUrl, 'postgresql://exitpass:secret@localhost:5432/exitpass');
  assert.equal(cfg.logLevel, 'debug');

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
});

test('redactConnectionCredentials strips Postgres user/password from error messages', () => {
  const scrubbed = redactConnectionCredentials(
    'connect failed for postgresql://exitpass:supersecret@db.internal:5432/exitpass',
  );
  assert.ok(!scrubbed.includes('supersecret'));
  assert.ok(scrubbed.includes('postgresql://[REDACTED]@db.internal:5432/exitpass'));
});

test('startWorker starts pg-boss, forwards error events safely, and stops idempotently', async () => {
  let started = false;
  let stopCalls = 0;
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
  };

  const logger: WorkerLogger = {
    info: (payload) => infoLogs.push(payload),
    error: (payload) => errorLogs.push(payload),
  };

  const handle = await startWorker({
    env: { DATABASE_URL: 'postgresql://user:pass@localhost:5432/exitpass' },
    createBoss: () => stubBoss,
    logger,
  });

  assert.equal(started, true);
  assert.equal(infoLogs[0]?.['event'], 'worker_started');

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
