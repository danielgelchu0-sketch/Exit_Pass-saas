import type { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';

export interface AuthenticatedUserView {
  readonly id: string;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly displayName: string | null;
  readonly disciplineId: string | null;
  readonly institutionId: string | null;
  readonly freeMocksUsed: number;
  readonly dataSaverPref: boolean;
  readonly phone: string;
}

export interface CompleteOtpVerificationInput {
  readonly challengeId: string;
  readonly e164Phone: string;
  readonly maxAttempts: number;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly tokenFamilyId: string;
  readonly refreshTokenHash: string;
  readonly refreshExpiresAt: Date;
  readonly now: Date;
  readonly maxActiveDevices: number;
}

export interface CompleteOtpVerificationResult {
  readonly user: AuthenticatedUserView;
  readonly deviceId: string;
  readonly sessionId: string;
}

export interface RotateRefreshSessionInput {
  readonly refreshTokenHash: string;
  readonly deviceFingerprint: string;
  readonly newRefreshTokenHash: string;
  readonly newRefreshExpiresAt: Date;
  readonly now: Date;
}

export type RotateRefreshSessionResult =
  | {
      readonly status: 'ROTATED';
      readonly userId: string;
      readonly role: UserRole;
      readonly deviceId: string;
      readonly sessionId: string;
      readonly tokenFamilyId: string;
    }
  | {
      readonly status: 'NOT_FOUND';
    }
  | {
      readonly status: 'EXPIRED';
      readonly userId: string;
      readonly deviceId: string;
      readonly sessionId: string;
      readonly tokenFamilyId: string;
    }
  | {
      readonly status: 'REPLAY_REVOKED';
      readonly userId: string;
      readonly deviceId: string;
      readonly sessionId: string;
      readonly tokenFamilyId: string;
    }
  | {
      readonly status: 'USER_INACTIVE';
      readonly userId: string;
    }
  | {
      readonly status: 'DEVICE_REVOKED';
      readonly userId: string;
      readonly deviceId: string;
    }
  | {
      readonly status: 'DEVICE_MISMATCH';
      readonly userId: string;
      readonly deviceId: string;
    };

export interface RevokeSessionFamilyInput {
  readonly refreshTokenHash: string;
  readonly userId: string;
  readonly now: Date;
}

export type RevokeSessionFamilyResult =
  | {
      readonly status: 'REVOKED';
      readonly sessionId: string;
      readonly tokenFamilyId: string;
      readonly alreadyRevoked: boolean;
    }
  | {
      readonly status: 'NOT_FOUND';
    }
  | {
      readonly status: 'OWNER_MISMATCH';
    };

export interface AuthSessionRepository {
  completeOtpVerification(
    input: CompleteOtpVerificationInput,
  ): Promise<CompleteOtpVerificationResult>;
}

export interface RefreshSessionRepository {
  rotateRefreshSession(input: RotateRefreshSessionInput): Promise<RotateRefreshSessionResult>;
  revokeSessionFamily(input: RevokeSessionFamilyInput): Promise<RevokeSessionFamilyResult>;
}

/** Prisma-backed transactional repository for OTP verification, device binding, and refresh session lifecycle. */
export function createPrismaAuthSessionRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): AuthSessionRepository & RefreshSessionRepository {
  return {
    async completeOtpVerification(
      input: CompleteOtpVerificationInput,
    ): Promise<CompleteOtpVerificationResult> {
      return prisma.$transaction(async (tx) => {
        const consumed = await tx.otpChallenge.updateMany({
          where: {
            id: input.challengeId,
            consumedAt: null,
            expiresAt: { gt: input.now },
            attemptCount: { lt: input.maxAttempts },
          },
          data: {
            consumedAt: input.now,
          },
        });

        if (consumed.count !== 1) {
          throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
        }

        const existingIdentity = await tx.phoneIdentity.findUnique({
          where: { e164Phone: input.e164Phone },
          include: { user: true },
        });

        let userRecord: {
          id: string;
          role: UserRole;
          status: UserStatus;
          displayName: string | null;
          disciplineId: string | null;
          institutionId: string | null;
          freeMocksUsed: number;
          dataSaverPref: boolean;
        };

        if (existingIdentity !== null) {
          if (existingIdentity.user.status !== 'ACTIVE') {
            throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
          }

          if (existingIdentity.verifiedAt === null) {
            await tx.phoneIdentity.update({
              where: { id: existingIdentity.id },
              data: { verifiedAt: input.now },
            });
          }

          if (existingIdentity.user.consentAt === null) {
            await tx.user.update({
              where: { id: existingIdentity.user.id },
              data: { consentAt: input.now },
            });
          }

          userRecord = existingIdentity.user;
        } else {
          userRecord = await tx.user.create({
            data: {
              role: 'LEARNER',
              status: 'ACTIVE',
              consentAt: input.now,
              phoneIdentity: {
                create: {
                  e164Phone: input.e164Phone,
                  verifiedAt: input.now,
                },
              },
            },
          });
        }

        const existingDevice = await tx.device.findUnique({
          where: {
            userId_deviceFingerprint: {
              userId: userRecord.id,
              deviceFingerprint: input.deviceFingerprint,
            },
          },
        });

        let deviceId: string;
        if (existingDevice !== null && existingDevice.revokedAt === null) {
          const updatedDevice = await tx.device.update({
            where: { id: existingDevice.id },
            data: {
              lastSeenAt: input.now,
              platformLabel: input.platformLabel,
            },
          });
          deviceId = updatedDevice.id;
        } else {
          const activeDeviceCount = await tx.device.count({
            where: {
              userId: userRecord.id,
              revokedAt: null,
            },
          });

          if (activeDeviceCount >= input.maxActiveDevices) {
            throw new AppError(
              'FORBIDDEN',
              `Maximum of ${input.maxActiveDevices} active devices reached for this account`,
              { maxDevices: input.maxActiveDevices },
            );
          }

          if (existingDevice !== null) {
            const reactivatedDevice = await tx.device.update({
              where: { id: existingDevice.id },
              data: {
                revokedAt: null,
                lastSeenAt: input.now,
                platformLabel: input.platformLabel,
              },
            });
            deviceId = reactivatedDevice.id;
          } else {
            const createdDevice = await tx.device.create({
              data: {
                userId: userRecord.id,
                deviceFingerprint: input.deviceFingerprint,
                platformLabel: input.platformLabel,
                lastSeenAt: input.now,
              },
            });
            deviceId = createdDevice.id;
          }
        }

        const session = await tx.session.create({
          data: {
            userId: userRecord.id,
            deviceId,
            tokenFamilyId: input.tokenFamilyId,
            refreshTokenHash: input.refreshTokenHash,
            expiresAt: input.refreshExpiresAt,
          },
        });

        return {
          user: {
            id: userRecord.id,
            role: userRecord.role,
            status: userRecord.status,
            displayName: userRecord.displayName,
            disciplineId: userRecord.disciplineId,
            institutionId: userRecord.institutionId,
            freeMocksUsed: userRecord.freeMocksUsed,
            dataSaverPref: userRecord.dataSaverPref,
            phone: input.e164Phone,
          },
          deviceId,
          sessionId: session.id,
        };
      });
    },

    async rotateRefreshSession(
      input: RotateRefreshSessionInput,
    ): Promise<RotateRefreshSessionResult> {
      return prisma.$transaction(async (tx) => {
        const session = await tx.session.findUnique({
          where: { refreshTokenHash: input.refreshTokenHash },
          include: {
            user: true,
            device: true,
          },
        });

        if (session === null) {
          return { status: 'NOT_FOUND' };
        }

        if (session.revokedAt !== null) {
          await tx.session.updateMany({
            where: {
              tokenFamilyId: session.tokenFamilyId,
              revokedAt: null,
            },
            data: { revokedAt: input.now },
          });
          return {
            status: 'REPLAY_REVOKED',
            userId: session.userId,
            deviceId: session.deviceId,
            sessionId: session.id,
            tokenFamilyId: session.tokenFamilyId,
          };
        }

        if (session.expiresAt.getTime() <= input.now.getTime()) {
          return {
            status: 'EXPIRED',
            userId: session.userId,
            deviceId: session.deviceId,
            sessionId: session.id,
            tokenFamilyId: session.tokenFamilyId,
          };
        }

        if (session.user.status !== 'ACTIVE') {
          return {
            status: 'USER_INACTIVE',
            userId: session.userId,
          };
        }

        if (session.device.revokedAt !== null) {
          return {
            status: 'DEVICE_REVOKED',
            userId: session.userId,
            deviceId: session.deviceId,
          };
        }

        if (session.device.deviceFingerprint !== input.deviceFingerprint) {
          return {
            status: 'DEVICE_MISMATCH',
            userId: session.userId,
            deviceId: session.deviceId,
          };
        }

        const rotated = await tx.session.updateMany({
          where: {
            id: session.id,
            revokedAt: null,
            expiresAt: { gt: input.now },
          },
          data: { revokedAt: input.now },
        });

        if (rotated.count !== 1) {
          await tx.session.updateMany({
            where: {
              tokenFamilyId: session.tokenFamilyId,
              revokedAt: null,
            },
            data: { revokedAt: input.now },
          });
          return {
            status: 'REPLAY_REVOKED',
            userId: session.userId,
            deviceId: session.deviceId,
            sessionId: session.id,
            tokenFamilyId: session.tokenFamilyId,
          };
        }

        await tx.device.update({
          where: { id: session.deviceId },
          data: { lastSeenAt: input.now },
        });

        const nextSession = await tx.session.create({
          data: {
            userId: session.userId,
            deviceId: session.deviceId,
            tokenFamilyId: session.tokenFamilyId,
            refreshTokenHash: input.newRefreshTokenHash,
            expiresAt: input.newRefreshExpiresAt,
          },
        });

        return {
          status: 'ROTATED',
          userId: session.userId,
          role: session.user.role,
          deviceId: session.deviceId,
          sessionId: nextSession.id,
          tokenFamilyId: session.tokenFamilyId,
        };
      });
    },

    async revokeSessionFamily(input: RevokeSessionFamilyInput): Promise<RevokeSessionFamilyResult> {
      return prisma.$transaction(async (tx) => {
        const session = await tx.session.findUnique({
          where: { refreshTokenHash: input.refreshTokenHash },
        });

        if (session === null) {
          return { status: 'NOT_FOUND' };
        }

        if (session.userId !== input.userId) {
          return { status: 'OWNER_MISMATCH' };
        }

        const updated = await tx.session.updateMany({
          where: {
            tokenFamilyId: session.tokenFamilyId,
            userId: input.userId,
            revokedAt: null,
          },
          data: { revokedAt: input.now },
        });

        return {
          status: 'REVOKED',
          sessionId: session.id,
          tokenFamilyId: session.tokenFamilyId,
          alreadyRevoked: updated.count === 0 && session.revokedAt !== null,
        };
      });
    },
  };
}
