import type { OtpChannel, PrismaClient } from '@prisma/client';

export type OtpPurpose = 'signup' | 'signup_phone' | 'recover' | 'delete';
export const SIGNUP_EMAIL_PROOF_TTL_MS = 15 * 60 * 1000;

export interface CreateOtpChallengeInput {
  readonly id: string;
  readonly e164Phone: string;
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
  readonly e164Phone: string;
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
  findByPhone(e164Phone: string): Promise<OtpAccountSummary | null>;
  isEmailRegisteredToOtherPhone(email: string, e164Phone: string): Promise<boolean>;
}

export interface OtpChallengeRepository {
  findLatestCreatedAtByPhone(e164Phone: string, channel?: OtpChannel): Promise<Date | null>;
  countRecentByPhone(e164Phone: string, since: Date): Promise<number>;
  countRecentByIpHash(requestIpHash: string, since: Date): Promise<number>;
  create(input: CreateOtpChallengeInput): Promise<OtpChallengeRecord>;
  findById(id: string): Promise<OtpChallengeRecord | null>;
  findRecentVerifiedSignupEmail(
    e164Phone: string,
    email: string,
    since: Date,
  ): Promise<OtpChallengeRecord | null>;
  consumeChallenge(id: string, now: Date, maxAttempts: number): Promise<boolean>;
  incrementAttemptCount(id: string): Promise<OtpChallengeRecord>;
  lockChallenge(id: string, lockedAt: Date): Promise<void>;
}

/** Prisma-backed repository for `otp_challenges`. */
export function createPrismaOtpChallengeRepository(
  prisma: Pick<PrismaClient, 'otpChallenge'>,
): OtpChallengeRepository {
  return {
    async findLatestCreatedAtByPhone(
      e164Phone: string,
      channel?: OtpChannel,
    ): Promise<Date | null> {
      const latest = await prisma.otpChallenge.findFirst({
        where: { e164Phone, ...(channel !== undefined ? { channel } : {}) },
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
          channel: input.channel ?? 'SMS',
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

    async findRecentVerifiedSignupEmail(
      e164Phone: string,
      email: string,
      since: Date,
    ): Promise<OtpChallengeRecord | null> {
      const candidates = await prisma.otpChallenge.findMany({
        where: {
          e164Phone,
          channel: 'EMAIL',
          targetEmail: email,
          purpose: 'signup',
          consumedAt: { not: null },
          createdAt: { gte: since },
        },
        orderBy: { createdAt: 'desc' },
      });
      return candidates.find((candidate) => candidate.attemptCount < candidate.maxAttempts) ?? null;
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
  };
}

/** Prisma-backed account lookup for hybrid OTP channel routing and registered-email recovery. */
export function createPrismaOtpAccountLookupRepository(
  prisma: Pick<PrismaClient, 'phoneIdentity' | 'user'>,
): OtpAccountLookupRepository {
  return {
    async findByPhone(e164Phone: string): Promise<OtpAccountSummary | null> {
      const identity = await prisma.phoneIdentity.findUnique({
        where: { e164Phone },
        select: {
          user: {
            select: {
              id: true,
              status: true,
              email: true,
              emailVerifiedAt: true,
            },
          },
        },
      });
      if (identity === null) {
        return null;
      }
      return {
        userId: identity.user.id,
        status: identity.user.status,
        email: identity.user.email,
        emailVerifiedAt: identity.user.emailVerifiedAt,
      };
    },

    async isEmailRegisteredToOtherPhone(email: string, e164Phone: string): Promise<boolean> {
      const existing = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          phoneIdentity: { select: { e164Phone: true } },
        },
      });
      return existing !== null && existing.phoneIdentity?.e164Phone !== e164Phone;
    },
  };
}
