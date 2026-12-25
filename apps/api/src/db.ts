import { PrismaClient } from '@prisma/client';

export type DatabaseHealthCheck = () => Promise<boolean>;

export interface DbConnectionConfig {
  readonly connectionLimit: number;
  readonly poolTimeoutSec: number;
  readonly maxRetries: number;
  readonly retryBaseDelayMs: number;
}

export const DEFAULT_DB_CONNECTION_CONFIG: DbConnectionConfig = {
  connectionLimit: 10,
  poolTimeoutSec: 30,
  maxRetries: 5,
  retryBaseDelayMs: 2000,
};

export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: databaseUrl,
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectWithRetry(
  prisma: PrismaClient,
  config: DbConnectionConfig = DEFAULT_DB_CONNECTION_CONFIG,
): Promise<void> {
  let lastError: unknown = undefined;
  for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
    try {
      await prisma.$connect();
      return;
    } catch (err: unknown) {
      lastError = err;
      if (attempt === config.maxRetries) {
        break;
      }
      const delay = config.retryBaseDelayMs * Math.pow(2, attempt);
      await sleep(Math.min(delay, 30000));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to connect to database after retries');
}

export function createDatabaseHealthCheck(
  prisma: Pick<PrismaClient, '$queryRaw'>,
): DatabaseHealthCheck {
  return async (): Promise<boolean> => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  };
}
