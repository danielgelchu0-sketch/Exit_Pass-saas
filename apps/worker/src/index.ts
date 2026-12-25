import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PgBoss } from 'pg-boss';
import { createPrismaClient } from '@exit-pass/api/db';
import { createLogger } from '@exit-pass/api/observability/logger';
import {
  createChapaHttpGateway,
  createNotLiveChapaGateway,
  createPaymentService,
  createPrismaPaymentRepository,
  isPaymentsLaunchingSoon,
  isPaymentsLive,
  DEFAULT_CHAPA_API_BASE_URL,
  DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS,
} from '@exit-pass/api/payments';
import {
  createLocalFilesystemOfflinePackObjectStore,
  createOfflinePackService,
  createPrismaOfflinePackRepository,
  createS3OfflinePackObjectStore,
  type OfflinePackService,
} from '@exit-pass/api/offline-packs';
import {
  createOfflinePackBuildJobHandler,
  OFFLINE_PACK_BUILD_QUEUE,
  type OfflinePackBuildBossJob,
} from './offline-packs/build-job.ts';
import { createPrismaReconciliationRepository } from './reconciliation/reconciliation-repository.ts';
import {
  createPaymentReconciliationService,
  PAYMENT_RECONCILIATION_CRON,
  PAYMENT_RECONCILIATION_QUEUE,
  type PaymentReconciliationService,
} from './reconciliation/reconciliation-service.ts';

export const PACKAGE_NAME = 'worker' as const;

export const DEV_ONLY_WORKER_OFFLINE_PACK_MASTER_KEY =
  'dev_only_offline_pack_master_key_not_for_production';
export const DEFAULT_WORKER_OFFLINE_PACK_STORAGE_DIR = '.data/offline-packs';

export type WorkerNodeEnv = 'development' | 'test' | 'production';
export type WorkerOfflinePackStorageMode = 'local' | 's3';

export interface WorkerConfig {
  readonly databaseUrl: string;
  readonly logLevel: string;
  readonly nodeEnv: WorkerNodeEnv;
  readonly chapaBaseUrl: string;
  readonly chapaSecretKey: string | undefined;
  readonly chapaTimeoutMs: number;
  readonly paymentsLaunchingSoon: boolean;
  readonly paymentsLive: boolean;
  readonly offlinePackMasterKey: string | undefined;
  readonly offlinePackStorageMode: WorkerOfflinePackStorageMode;
  readonly offlinePackStorageDir: string;
  readonly s3Endpoint: string | undefined;
  readonly s3Region: string | undefined;
  readonly s3Bucket: string | undefined;
  readonly s3AccessKeyId: string | undefined;
  readonly s3SecretAccessKey: string | undefined;
}

export interface WorkerLogger {
  info(payload: Record<string, unknown>, message?: string): void;
  warn?(payload: Record<string, unknown>, message?: string): void;
  error(payload: Record<string, unknown>, message?: string): void;
}

export interface WorkerBoss {
  on(event: 'error', listener: (err: Error) => void): unknown;
  start(): Promise<unknown>;
  stop(options?: { graceful?: boolean; timeout?: number }): Promise<void>;
  createQueue(
    name: string,
    options?: { readonly policy?: 'singleton' | 'standard' },
  ): Promise<void>;
  schedule(name: string, cron: string, data?: object | null): Promise<void>;
  work(
    name: string,
    handler: (jobs?: readonly OfflinePackBuildBossJob[]) => Promise<unknown>,
  ): Promise<string>;
}

export interface WorkerHandle {
  readonly boss: WorkerBoss;
  readonly reconciliationService: PaymentReconciliationService;
  readonly offlinePackService?: OfflinePackService | undefined;
  stop(): Promise<void>;
}

export interface StartWorkerOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly createBoss?: (connectionString: string) => WorkerBoss;
  readonly logger?: WorkerLogger;
  readonly reconciliationService?: PaymentReconciliationService;
  readonly offlinePackService?: OfflinePackService;
}

const VALID_NODE_ENVS = new Set(['development', 'test', 'production']);
const VALID_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

/** Scrub any Postgres credentials from error strings before logging. */
export function redactConnectionCredentials(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@');
}

function parseChapaBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return DEFAULT_CHAPA_API_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid CHAPA_BASE_URL: "${raw}"`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`CHAPA_BASE_URL must use http:// or https://: "${raw}"`);
  }

  return trimmed.replace(/\/+$/, '');
}

function parseChapaTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim().length === 0) {
    return DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid CHAPA_TIMEOUT_MS: "${raw}"`);
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1000 || value > 30_000) {
    throw new Error(`CHAPA_TIMEOUT_MS out of range (1000-30000): "${raw}"`);
  }
  return value;
}

function parseOptionalString(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : undefined;
}

function parseOfflinePackStorageMode(raw: string | undefined): WorkerOfflinePackStorageMode {
  const value = raw?.trim().toLowerCase() || 'local';
  if (value !== 'local' && value !== 's3') {
    throw new Error(`Invalid OFFLINE_PACK_STORAGE_MODE: "${raw}"`);
  }
  return value;
}

function parseOptionalHttpUrl(raw: string | undefined, varName: string): string | undefined {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${varName}: "${raw}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${varName} must use http:// or https://: "${raw}"`);
  }
  return trimmed.replace(/\/+$/, '');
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

  const rawEnv = env['NODE_ENV']?.trim() || 'development';
  if (!VALID_NODE_ENVS.has(rawEnv)) {
    throw new Error(`Invalid NODE_ENV: "${rawEnv}"`);
  }
  const nodeEnv = rawEnv as WorkerNodeEnv;

  const logLevel = env['LOG_LEVEL']?.trim() || 'info';
  if (!VALID_LOG_LEVELS.has(logLevel)) {
    throw new Error(`Invalid LOG_LEVEL: ${logLevel}`);
  }

  const rawSecretKey = env['CHAPA_SECRET_KEY']?.trim();
  const paymentsLaunchingSoon = isPaymentsLaunchingSoon(env['PAYMENTS_LAUNCHING_SOON']);

  return {
    databaseUrl: rawDbUrl,
    logLevel,
    nodeEnv,
    chapaBaseUrl: parseChapaBaseUrl(env['CHAPA_BASE_URL']),
    chapaSecretKey:
      rawSecretKey !== undefined && rawSecretKey.length > 0 ? rawSecretKey : undefined,
    chapaTimeoutMs: parseChapaTimeoutMs(env['CHAPA_TIMEOUT_MS']),
    paymentsLaunchingSoon,
    paymentsLive: isPaymentsLive({ chapaSecretKey: rawSecretKey, paymentsLaunchingSoon }),
    offlinePackMasterKey: parseOptionalString(env['OFFLINE_PACK_MASTER_KEY']),
    offlinePackStorageMode: parseOfflinePackStorageMode(env['OFFLINE_PACK_STORAGE_MODE']),
    offlinePackStorageDir:
      env['OFFLINE_PACK_STORAGE_DIR']?.trim() || DEFAULT_WORKER_OFFLINE_PACK_STORAGE_DIR,
    s3Endpoint: parseOptionalHttpUrl(env['S3_ENDPOINT'], 'S3_ENDPOINT'),
    s3Region: parseOptionalString(env['S3_REGION']),
    s3Bucket: parseOptionalString(env['S3_BUCKET']),
    s3AccessKeyId: parseOptionalString(env['S3_ACCESS_KEY_ID']),
    s3SecretAccessKey: parseOptionalString(env['S3_SECRET_ACCESS_KEY']),
  };
}

export async function startWorker(options: StartWorkerOptions = {}): Promise<WorkerHandle> {
  const config = parseWorkerConfig(options.env);
  const pinoLogger = createLogger(undefined, config.logLevel).child({
    service: 'exit-pass-worker',
  });
  const logger: WorkerLogger = options.logger ?? pinoLogger;
  if (!config.paymentsLive) {
    logger.warn?.(
      {
        event: 'payments_not_live',
        chapaSecretConfigured: config.chapaSecretKey !== undefined,
        paymentsLaunchingSoon: config.paymentsLaunchingSoon,
      },
      'Full Exam Access payments are not live yet; reconciliation will defer verification until a live CHAPA_SECRET_KEY is configured',
    );
  }

  let prisma: ReturnType<typeof createPrismaClient> | undefined;
  let reconciliationService = options.reconciliationService;
  let offlinePackService = options.offlinePackService;

  if (reconciliationService === undefined) {
    if (config.nodeEnv === 'production' && config.offlinePackMasterKey === undefined) {
      throw new Error('OFFLINE_PACK_MASTER_KEY is required in production');
    }

    prisma = createPrismaClient(config.databaseUrl);
    await prisma.$connect();

    const chapaGateway = config.paymentsLive
      ? createChapaHttpGateway({
          secretKey: config.chapaSecretKey ?? '',
          baseUrl: config.chapaBaseUrl,
          timeoutMs: config.chapaTimeoutMs,
          logger: pinoLogger,
        })
      : createNotLiveChapaGateway();

    const paymentRepository = createPrismaPaymentRepository(prisma);
    const paymentService = createPaymentService({
      repository: paymentRepository,
      chapaGateway,
      allowedReturnOrigins: [],
      paymentsLive: config.paymentsLive,
      logger: pinoLogger,
    });
    const reconciliationRepository = createPrismaReconciliationRepository(prisma);
    reconciliationService = createPaymentReconciliationService({
      repository: reconciliationRepository,
      paymentService,
      logger: pinoLogger,
    });

    if (offlinePackService === undefined) {
      const objectStore =
        config.offlinePackStorageMode === 's3'
          ? (() => {
              if (
                config.s3Endpoint === undefined ||
                config.s3Region === undefined ||
                config.s3Bucket === undefined ||
                config.s3AccessKeyId === undefined ||
                config.s3SecretAccessKey === undefined
              ) {
                throw new Error(
                  'S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when OFFLINE_PACK_STORAGE_MODE=s3',
                );
              }
              return createS3OfflinePackObjectStore({
                endpoint: config.s3Endpoint,
                region: config.s3Region,
                bucket: config.s3Bucket,
                accessKeyId: config.s3AccessKeyId,
                secretAccessKey: config.s3SecretAccessKey,
              });
            })()
          : createLocalFilesystemOfflinePackObjectStore({
              baseDir: config.offlinePackStorageDir,
            });
      offlinePackService = createOfflinePackService({
        repository: createPrismaOfflinePackRepository(prisma),
        objectStore,
        masterKey: config.offlinePackMasterKey ?? DEV_ONLY_WORKER_OFFLINE_PACK_MASTER_KEY,
        logger: pinoLogger,
      });
    }
  }

  const boss: WorkerBoss = options.createBoss
    ? options.createBoss(config.databaseUrl)
    : new PgBoss({ connectionString: config.databaseUrl });

  boss.on('error', (err: Error) => {
    logger.error({
      event: 'pg_boss_error',
      message: redactConnectionCredentials(err.message),
    });
  });

  try {
    await boss.start();
    await boss.createQueue(PAYMENT_RECONCILIATION_QUEUE, { policy: 'singleton' });
    await boss.work(PAYMENT_RECONCILIATION_QUEUE, async () => reconciliationService.runOnce());
    await boss.schedule(PAYMENT_RECONCILIATION_QUEUE, PAYMENT_RECONCILIATION_CRON);
    if (offlinePackService !== undefined) {
      await boss.createQueue(OFFLINE_PACK_BUILD_QUEUE, { policy: 'standard' });
      await boss.work(
        OFFLINE_PACK_BUILD_QUEUE,
        createOfflinePackBuildJobHandler({ offlinePackService, logger }),
      );
    }
  } catch (err: unknown) {
    await prisma?.$disconnect();
    throw err;
  }

  logger.info({
    event: 'worker_started',
    logLevel: config.logLevel,
    reconciliationQueue: PAYMENT_RECONCILIATION_QUEUE,
    reconciliationCron: PAYMENT_RECONCILIATION_CRON,
    offlinePackBuildQueue: offlinePackService !== undefined ? OFFLINE_PACK_BUILD_QUEUE : undefined,
  });

  let stopped = false;
  return {
    boss,
    reconciliationService,
    offlinePackService,
    stop: async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      try {
        await boss.stop({ graceful: true, timeout: 10_000 });
      } finally {
        await prisma?.$disconnect();
      }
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
