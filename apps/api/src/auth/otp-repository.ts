import type { PrismaClient } from '@prisma/client';

export interface CreateOtpChallengeInput {
  readonly id: string;
  readonly e164Phone: string;
  readonly codeHash: string;
  readonly maxAttempts: number;
  readonly requestIpHash: string;
  readonly expiresAt: Date;
}

export interface OtpChallengeRecord {
  readonly id: string;
  readonly e164Phone: string;
  readonly codeHash: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly requestIpHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly createdAt: Date;
}

export interface OtpChallengeRepository {
  findLatestCreatedAtByPhone(e164Phone: string): Promise<Date | null>;
  countRecentByPhone(e164Phone: string, since: Date): Promise<number>;
  countRecentByIpHash(requestIpHash: string, since: Date): Promise<number>;
  create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord>;
}

/** Prisma-backed repository for `otp_challenges`. */
export function createPrismaOtpChallengeRepository(
  prisma: Pick<PrismaClient, 'otpChallenge'>,
): OtpChallengeRepository {
  return {
    async findLatestCreatedAtByPhone(e164Phone: string): Promise<Date | null> {
      const latest = await prisma.otpChallenge.findFirst({
        where: { e164Phone },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      return latest?.createdAt ?? null;
    },

    async countRecentByPhone(e164Phone: string, since: Date): Promise<number> {
      return prisma.otpChallenge.count({
        where: {
          e164Phone,
          createdAt: { gte: since },
        },
      });
    },

    async countRecentByIpHash(requestIpHash: string, since: Date): Promise<number> {
      return prisma.otpChallenge.count({
        where: {
          requestIpHash,
          createdAt: { gte: since },
        },
      });
    },

    async create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord> {
      return prisma.otpChallenge.create({
        data: {
          id: input.id,
          e164Phone: input.e164Phone,
          codeHash: input.codeHash,
          maxAttempts: input.maxAttempts,
          requestIpHash: input.requestIpHash,
          expiresAt: input.expiresAt,
        },
      });
    },
  };
}
