import { PrismaClient } from '@prisma/client';

export type DatabaseHealthCheck = () => Promise<boolean>;

export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: databaseUrl,
      },
    },
  });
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
