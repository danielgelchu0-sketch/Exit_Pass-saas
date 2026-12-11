import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PgBoss } from 'pg-boss';

export const PACKAGE_NAME = 'worker' as const;

export interface WorkerConfig {
  readonly databaseUrl: string;
  readonly logLevel: string;
}

export interface WorkerLogger {
  info(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
}

export interface WorkerBoss {
  on(event: 'error', listener: (err: Error) => void): unknown;
  start(): Promise<unknown>;
  stop(options?: { graceful?: boolean; timeout?: number }): Promise<void>;
}

export interface WorkerHandle {
  readonly boss: WorkerBoss;
  stop(): Promise<void>;
}

export interface StartWorkerOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly createBoss?: (connectionString: string) => WorkerBoss;
  readonly logger?: WorkerLogger;
}

const VALID_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

/** Scrub any Postgres credentials from error strings before logging. */
export function redactConnectionCredentials(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@');
}

export function parseWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const rawDbUrl = env['DATABASE_URL']?.trim();
  if (rawDbUrl === undefined || rawDbUrl.length === 0) {
    throw new Error('DATABASE_URL is required for worker startup');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawDbUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use postgres:// or postgresql:// protocol');
  }

  const logLevel = env['LOG_LEVEL']?.trim() || 'info';
  if (!VALID_LOG_LEVELS.has(logLevel)) {
    throw new Error(`Invalid LOG_LEVEL: ${logLevel}`);
  }

  return {
    databaseUrl: rawDbUrl,
    logLevel,
  };
}

function createDefaultLogger(): WorkerLogger {
  const emit = (level: string, payload: Record<string, unknown>): void => {
    const line = JSON.stringify({
      service: 'exit-pass-worker',
      level,
      time: new Date().toISOString(),
      ...payload,
    });
    if (level === 'error') {
      console.error(line);
    } else {
      console.log(line);
    }
  };

  return {
    info: (payload): void => emit('info', payload),
    error: (payload): void => emit('error', payload),
  };
}

export async function startWorker(options: StartWorkerOptions = {}): Promise<WorkerHandle> {
  const config = parseWorkerConfig(options.env);
  const logger = options.logger ?? createDefaultLogger();
  const boss: WorkerBoss = options.createBoss
    ? options.createBoss(config.databaseUrl)
    : new PgBoss({ connectionString: config.databaseUrl });

  boss.on('error', (err: Error) => {
    logger.error({
      event: 'pg_boss_error',
      message: redactConnectionCredentials(err.message),
    });
  });

  await boss.start();
  logger.info({ event: 'worker_started', logLevel: config.logLevel });

  let stopped = false;
  return {
    boss,
    stop: async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      await boss.stop({ graceful: true, timeout: 10_000 });
      logger.info({ event: 'worker_stopped' });
    },
  };
}

async function runCli(): Promise<void> {
  await import('dotenv/config');
  const handle = await startWorker();

  const shutdown = async (signal: string): Promise<void> => {
    console.log(
      JSON.stringify({
        service: 'exit-pass-worker',
        level: 'info',
        event: 'shutdown_signal',
        signal,
      }),
    );
    await handle.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

const isMainModule =
  process.argv[1] !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMainModule) {
  runCli().catch((err: unknown) => {
    const message =
      err instanceof Error ? redactConnectionCredentials(err.message) : 'Unknown error';
    console.error(
      JSON.stringify({
        service: 'exit-pass-worker',
        level: 'fatal',
        event: 'worker_boot_failed',
        message,
      }),
    );
    process.exit(1);
  });
}
