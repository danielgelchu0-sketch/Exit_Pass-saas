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
  findById(id: string): Promise<OtpChallengeRecord | null>;
  incrementAttemptCount(id: string): Promise<OtpChallengeRecord>;
  lockChallenge(id: string, lockedAt: Date): Promise<void>;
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

    async findById(id: string): Promise<OtpChallengeRecord | null> {
      return prisma.otpChallenge.findUnique({
        where: { id },
      });
    },

    async incrementAttemptCount(id: string): Promise<OtpChallengeRecord> {
      return prisma.otpChallenge.update({
        where: { id },
        data: { attemptCount: { increment: 1 } },
      });
    },

    async lockChallenge(id: string, lockedAt: Date): Promise<void> {
      await prisma.otpChallenge.updateMany({
        where: { id, consumedAt: null },
        data: { consumedAt: lockedAt },
      });
    },
  };
}
