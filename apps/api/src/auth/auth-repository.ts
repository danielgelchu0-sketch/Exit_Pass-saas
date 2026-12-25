import type { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { isSingleOperatorAdminRole } from './auth-guard.ts';

export const DEFAULT_DEVICE_SWITCH_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUserView {
  readonly id: string;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly displayName: string | null;
  readonly disciplineId: string | null;
  readonly disciplineSelectedAt?: string | null | undefined;
  readonly disciplineSwitchesUsed?: number | undefined;
  readonly institutionId: string | null;
  readonly freeMocksUsed: number;
  readonly dataSaverPref: boolean;
  readonly phone: string;
  readonly email?: string | null | undefined;
  readonly emailVerified?: boolean | undefined;
}

export interface CompleteOtpVerificationInput {
  readonly challengeId: string;
  readonly maxAttempts: number;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly tokenFamilyId: string;
  readonly refreshTokenHash: string;
  readonly refreshExpiresAt: Date;
  readonly now: Date;
  readonly maxActiveDevices: number;
  readonly passwordHash?: string | undefined;
  readonly signupEmail?: string | null | undefined;
  readonly emailVerifiedAt?: Date | null | undefined;
  readonly transferDevice?: boolean | undefined;
  readonly deviceSwitchCooldownMs?: number | undefined;
}

export interface PasswordLoginIdentity {
  readonly user: AuthenticatedUserView;
  readonly passwordHash: string | null;
  readonly activeDevices: ReadonlyArray<{
    readonly id: string;
    readonly deviceFingerprint: string;
  }>;
}

export interface CreateBoundDeviceSessionInput {
  readonly userId: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly tokenFamilyId: string;
  readonly refreshTokenHash: string;
  readonly refreshExpiresAt: Date;
  readonly now: Date;
}

export interface AuthUserRecord {
  readonly id: string;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly emailVerifiedAt: Date | null;
  readonly contactPhone: string | null;
  readonly disciplineId: string | null;
  readonly institutionId: string | null;
  readonly freeMocksUsed: number;
  readonly dataSaverPref: boolean;
  readonly disciplineSelectedAt: Date | null;
  readonly disciplineSwitchesUsed: number;
  readonly lastDeviceSwitchAt: Date | null;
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

export interface PasswordLoginRepository {
  findPasswordLoginIdentityByEmail?(email: string): Promise<PasswordLoginIdentity | null>;
  createSessionForBoundDevice(
    input: CreateBoundDeviceSessionInput,
  ): Promise<CompleteOtpVerificationResult>;
}

export interface DeviceStatusRepository {
  isDeviceActive(deviceId: string, userId: string): Promise<boolean>;
}

export interface RefreshSessionRepository {
  rotateRefreshSession(input: RotateRefreshSessionInput): Promise<RotateRefreshSessionResult>;
  revokeSessionFamily(input: RevokeSessionFamilyInput): Promise<RevokeSessionFamilyResult>;
}

/** Prisma-backed transactional repository for OTP verification, password login, device binding, and refresh session lifecycle. */
export function createPrismaAuthSessionRepository(
  prisma: Pick<PrismaClient, '$transaction' | 'device' | 'user'>,
): AuthSessionRepository &
  RefreshSessionRepository &
  PasswordLoginRepository &
  DeviceStatusRepository {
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

        const userSelect = {
          id: true,
          role: true,
          status: true,
          displayName: true,
          email: true,
          emailVerifiedAt: true,
          contactPhone: true,
          disciplineId: true,
          institutionId: true,
          freeMocksUsed: true,
          dataSaverPref: true,
          disciplineSelectedAt: true,
          disciplineSwitchesUsed: true,
          lastDeviceSwitchAt: true,
          consentAt: true,
        } as const;

        const existingUserByEmail =
          input.signupEmail !== undefined && input.signupEmail !== null
            ? await tx.user.findUnique({
                where: { email: input.signupEmail },
                select: userSelect,
              })
            : null;

        let userRecord: AuthUserRecord;
        let resolvedPhone = '';

        if (existingUserByEmail !== null) {
          if (existingUserByEmail.status !== 'ACTIVE') {
            throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
          }

          const shouldMarkVerified =
            input.emailVerifiedAt !== undefined &&
            input.emailVerifiedAt !== null &&
            existingUserByEmail.emailVerifiedAt === null;

          const needsUpdate =
            existingUserByEmail.consentAt === null ||
            shouldMarkVerified ||
            input.passwordHash !== undefined;

          if (needsUpdate) {
            const updatedUser = await tx.user.update({
              where: { id: existingUserByEmail.id },
              select: userSelect,
              data: {
                ...(existingUserByEmail.consentAt === null ? { consentAt: input.now } : {}),
                ...(shouldMarkVerified && input.emailVerifiedAt !== undefined
                  ? { emailVerifiedAt: input.emailVerifiedAt }
                  : {}),
                ...(input.passwordHash !== undefined ? { passwordHash: input.passwordHash } : {}),
              },
            });
            userRecord = updatedUser;
            resolvedPhone = updatedUser.contactPhone ?? '';
          } else {
            userRecord = existingUserByEmail;
            resolvedPhone = existingUserByEmail.contactPhone ?? '';
          }
        } else {
          // Email-first account creation. contact_phone remains an optional support field only.
          userRecord = await tx.user.create({
            data: {
              role: 'LEARNER',
              status: 'ACTIVE',
              consentAt: input.now,
              email: input.signupEmail ?? null,
              emailVerifiedAt: input.emailVerifiedAt ?? null,
              passwordHash: input.passwordHash ?? null,
            },
          });
          resolvedPhone = userRecord.contactPhone ?? '';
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
          const isAdminOperator = isSingleOperatorAdminRole(userRecord.role);
          const activeDeviceCount = isAdminOperator
            ? 0
            : await tx.device.count({
                where: {
                  userId: userRecord.id,
                  revokedAt: null,
                },
              });

          if (!isAdminOperator && activeDeviceCount >= input.maxActiveDevices) {
            const cooldownMs = input.deviceSwitchCooldownMs ?? DEFAULT_DEVICE_SWITCH_COOLDOWN_MS;
            const nextSwitchAt =
              userRecord.lastDeviceSwitchAt === null
                ? null
                : new Date(userRecord.lastDeviceSwitchAt.getTime() + cooldownMs);
            const transferEligible =
              nextSwitchAt === null || input.now.getTime() >= nextSwitchAt.getTime();

            if (input.transferDevice !== true) {
              throw new AppError(
                'FORBIDDEN',
                input.maxActiveDevices === 1
                  ? 'This account is already registered on another device.'
                  : `Maximum of ${input.maxActiveDevices} active devices reached for this account`,
                {
                  reason: 'DEVICE_LIMIT_REACHED',
                  maxDevices: input.maxActiveDevices,
                  transferEligible,
                  ...(nextSwitchAt !== null ? { nextSwitchAt: nextSwitchAt.toISOString() } : {}),
                },
              );
            }

            if (!transferEligible && nextSwitchAt !== null) {
              throw new AppError(
                'FORBIDDEN',
                'You can switch to a new device only once every 30 days.',
                {
                  reason: 'DEVICE_SWITCH_COOLDOWN',
                  maxDevices: input.maxActiveDevices,
                  nextSwitchAt: nextSwitchAt.toISOString(),
                },
              );
            }

            // Revoke all previously active devices, their refresh sessions, and offline pack leases atomically.
            await tx.device.updateMany({
              where: {
                userId: userRecord.id,
                revokedAt: null,
              },
              data: { revokedAt: input.now },
            });
            await tx.session.updateMany({
              where: {
                userId: userRecord.id,
                revokedAt: null,
              },
              data: { revokedAt: input.now },
            });
            await tx.offlinePackLease.updateMany({
              where: {
                userId: userRecord.id,
                revokedAt: null,
              },
              data: { revokedAt: input.now },
            });
            await tx.user.update({
              where: { id: userRecord.id },
              data: { lastDeviceSwitchAt: input.now },
            });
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
            disciplineSelectedAt: userRecord.disciplineSelectedAt?.toISOString() ?? null,
            disciplineSwitchesUsed: userRecord.disciplineSwitchesUsed,
            institutionId: userRecord.institutionId,
            freeMocksUsed: userRecord.freeMocksUsed,
            dataSaverPref: userRecord.dataSaverPref,
            phone: resolvedPhone,
            email: userRecord.email,
            emailVerified: userRecord.emailVerifiedAt !== null,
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

    async findPasswordLoginIdentityByEmail(email: string): Promise<PasswordLoginIdentity | null> {
      const user = await prisma.user.findUnique({
        where: { email },
        include: {
          devices: {
            where: { revokedAt: null },
            select: {
              id: true,
              deviceFingerprint: true,
            },
          },
        },
      });

      if (user === null) {
        return null;
      }

      return {
        user: {
          id: user.id,
          role: user.role,
          status: user.status,
          displayName: user.displayName,
          disciplineId: user.disciplineId,
          disciplineSelectedAt: user.disciplineSelectedAt?.toISOString() ?? null,
          disciplineSwitchesUsed: user.disciplineSwitchesUsed,
          institutionId: user.institutionId,
          freeMocksUsed: user.freeMocksUsed,
          dataSaverPref: user.dataSaverPref,
          phone: user.contactPhone ?? '',
          email: user.email,
          emailVerified: user.emailVerifiedAt !== null,
        },
        passwordHash: user.passwordHash,
        activeDevices: user.devices,
      };
    },

    async createSessionForBoundDevice(
      input: CreateBoundDeviceSessionInput,
    ): Promise<CompleteOtpVerificationResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
        });
        if (user === null || user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }

        const boundDevice = await tx.device.findUnique({
          where: {
            userId_deviceFingerprint: {
              userId: input.userId,
              deviceFingerprint: input.deviceFingerprint,
            },
          },
        });

        const isAdminOperator = isSingleOperatorAdminRole(user.role);
        let deviceId: string;
        if (boundDevice !== null && boundDevice.revokedAt === null) {
          await tx.device.update({
            where: { id: boundDevice.id },
            data: {
              lastSeenAt: input.now,
              platformLabel: input.platformLabel,
            },
          });
          deviceId = boundDevice.id;
        } else if (isAdminOperator) {
          if (boundDevice !== null) {
            const reactivated = await tx.device.update({
              where: { id: boundDevice.id },
              data: {
                revokedAt: null,
                lastSeenAt: input.now,
                platformLabel: input.platformLabel,
              },
            });
            deviceId = reactivated.id;
          } else {
            const created = await tx.device.create({
              data: {
                userId: user.id,
                deviceFingerprint: input.deviceFingerprint,
                platformLabel: input.platformLabel,
                lastSeenAt: input.now,
              },
            });
            deviceId = created.id;
          }
        } else {
          throw new AppError(
            'FORBIDDEN',
            'This account is registered to another device. Only 1 device is allowed per account. Use Forgot Password / Switch Device to move your account here.',
            { reason: 'DEVICE_NOT_BOUND' },
          );
        }

        const session = await tx.session.create({
          data: {
            userId: user.id,
            deviceId,
            tokenFamilyId: input.tokenFamilyId,
            refreshTokenHash: input.refreshTokenHash,
            expiresAt: input.refreshExpiresAt,
          },
        });

        return {
          user: {
            id: user.id,
            role: user.role,
            status: user.status,
            displayName: user.displayName,
            disciplineId: user.disciplineId,
            disciplineSelectedAt: user.disciplineSelectedAt?.toISOString() ?? null,
            disciplineSwitchesUsed: user.disciplineSwitchesUsed,
            institutionId: user.institutionId,
            freeMocksUsed: user.freeMocksUsed,
            dataSaverPref: user.dataSaverPref,
            phone: user.contactPhone ?? '',
            email: user.email,
            emailVerified: user.emailVerifiedAt !== null,
          },
          deviceId,
          sessionId: session.id,
        };
      });
    },

    async isDeviceActive(deviceId: string, userId: string): Promise<boolean> {
      const device = await prisma.device.findFirst({
        where: {
          id: deviceId,
          userId,
          revokedAt: null,
          user: { status: 'ACTIVE' },
        },
        select: { id: true },
      });
      return device !== null;
    },
  };
}
