import type { OtpChannel, PrismaClient } from '@prisma/client';

export type OtpPurpose = 'signup' | 'recover' | 'delete';

export interface CreateOtpChallengeInput {
  readonly id: string;
  readonly channel?: OtpChannel | undefined;
  readonly targetEmail?: string | null | undefined;
  readonly purpose?: OtpPurpose | undefined;
  readonly codeHash: string;
  readonly maxAttempts: number;
  readonly requestIpHash: string;
  readonly expiresAt: Date;
}

export interface OtpChallengeRecord {
  readonly id: string;
  readonly channel?: OtpChannel | undefined;
  readonly targetEmail?: string | null | undefined;
  readonly purpose?: string | undefined;
  readonly codeHash: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly requestIpHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly createdAt: Date;
}

export interface OtpAccountSummary {
  readonly userId: string;
  readonly status: string;
  readonly email: string | null;
  readonly emailVerifiedAt: Date | null;
}

export interface OtpAccountLookupRepository {
  findByEmail(email: string): Promise<OtpAccountSummary | null>;
}

export interface OtpChallengeRepository {
  findLatestCreatedAtByEmail(email: string, channel?: OtpChannel): Promise<Date | null>;
  countRecentByEmail(email: string, since: Date): Promise<number>;
  countRecentByIpHash(requestIpHash: string, since: Date): Promise<number>;
  create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord>;
  findById(id: string): Promise<OtpChallengeRecord | null>;
  consumeChallenge(id: string, now: Date, maxAttempts: number): Promise<boolean>;
  incrementAttemptCount(id: string): Promise<OtpChallengeRecord>;
  lockChallenge(id: string, lockedAt: Date): Promise<void>;
  deleteById?(id: string): Promise<void>;
}

/** Prisma-backed repository for `otp_challenges`. */
export function createPrismaOtpChallengeRepository(
  prisma: Pick<PrismaClient, 'otpChallenge'>,
): OtpChallengeRepository {
  return {
    async findLatestCreatedAtByEmail(email: string, channel?: OtpChannel): Promise<Date | null> {
      const latest = await prisma.otpChallenge.findFirst({
        where: { targetEmail: email, ...(channel !== undefined ? { channel } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      return latest?.createdAt ?? null;
    },

    async countRecentByEmail(email: string, since: Date): Promise<number> {
      return prisma.otpChallenge.count({
        where: {
          targetEmail: email,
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
          channel: input.channel ?? 'EMAIL',
          targetEmail: input.targetEmail ?? null,
          purpose: input.purpose ?? 'signup',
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

    async consumeChallenge(id: string, now: Date, maxAttempts: number): Promise<boolean> {
      const consumed = await prisma.otpChallenge.updateMany({
        where: {
          id,
          consumedAt: null,
          expiresAt: { gt: now },
          attemptCount: { lt: maxAttempts },
        },
        data: { consumedAt: now },
      });
      return consumed.count === 1;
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

    async deleteById(id: string): Promise<void> {
      await prisma.otpChallenge.deleteMany({
        where: { id },
      });
    },
  };
}

/** Prisma-backed account lookup for email-first OTP auth. */
export function createPrismaOtpAccountLookupRepository(
  prisma: Pick<PrismaClient, 'user'>,
): OtpAccountLookupRepository {
  return {
    async findByEmail(email: string): Promise<OtpAccountSummary | null> {
      const user = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          status: true,
          email: true,
          emailVerifiedAt: true,
        },
      });
      if (user === null) {
        return null;
      }
      return {
        userId: user.id,
        status: user.status,
email: user.email,
        emailVerifiedAt: user.emailVerifiedAt,
      };
    },
  };
}
