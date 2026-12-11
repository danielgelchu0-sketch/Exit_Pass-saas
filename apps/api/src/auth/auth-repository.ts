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

export interface AuthSessionRepository {
  completeOtpVerification(
    input: CompleteOtpVerificationInput,
  ): Promise<CompleteOtpVerificationResult>;
}

/** Prisma-backed transactional repository for OTP verification, user upsert, device binding, and session creation. */
export function createPrismaAuthSessionRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): AuthSessionRepository {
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
  };
}
