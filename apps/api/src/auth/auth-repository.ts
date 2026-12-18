import type { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { isSingleOperatorAdminRole } from './auth-guard.ts';
import { SIGNUP_EMAIL_PROOF_TTL_MS } from './otp-repository.ts';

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
  readonly e164Phone: string;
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
  readonly requireVerifiedSignupEmail?: boolean | undefined;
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
  readonly e164Phone: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly tokenFamilyId: string;
  readonly refreshTokenHash: string;
  readonly refreshExpiresAt: Date;
  readonly now: Date;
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
  findPasswordLoginIdentity(e164Phone: string): Promise<PasswordLoginIdentity | null>;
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
  prisma: Pick<PrismaClient, '$transaction' | 'phoneIdentity' | 'device'>,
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

        if (input.requireVerifiedSignupEmail === true) {
          if (input.signupEmail === undefined || input.signupEmail === null) {
            throw new AppError('UNAUTHORIZED', 'A verified email address is required to sign up');
          }
          const emailProofs = await tx.otpChallenge.findMany({
            where: {
              e164Phone: input.e164Phone,
              channel: 'EMAIL',
              targetEmail: input.signupEmail,
              purpose: 'signup',
              consumedAt: { not: null },
              createdAt: {
                gte: new Date(input.now.getTime() - SIGNUP_EMAIL_PROOF_TTL_MS),
              },
            },
            orderBy: { createdAt: 'desc' },
          });
          if (!emailProofs.some((proof) => proof.attemptCount < proof.maxAttempts)) {
            throw new AppError(
              'UNAUTHORIZED',
              'Verify your email address again before creating your account',
              { reason: 'SIGNUP_EMAIL_NOT_VERIFIED' },
            );
          }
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
          email: string | null;
          emailVerifiedAt: Date | null;
          disciplineId: string | null;
          institutionId: string | null;
          freeMocksUsed: number;
          dataSaverPref: boolean;
          disciplineSelectedAt: Date | null;
          disciplineSwitchesUsed: number;
          lastDeviceSwitchAt: Date | null;
        };

        if (existingIdentity !== null) {
          if (existingIdentity.user.status !== 'ACTIVE') {
            throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
          }

          if (existingIdentity.verifiedAt === null || input.passwordHash !== undefined) {
            await tx.phoneIdentity.update({
              where: { id: existingIdentity.id },
              data: {
                ...(existingIdentity.verifiedAt === null ? { verifiedAt: input.now } : {}),
                ...(input.passwordHash !== undefined ? { passwordHash: input.passwordHash } : {}),
              },
            });
          }

          const shouldMarkExistingEmailVerified =
            input.emailVerifiedAt !== undefined &&
            input.emailVerifiedAt !== null &&
            input.signupEmail !== undefined &&
            input.signupEmail !== null &&
            existingIdentity.user.email === input.signupEmail &&
            existingIdentity.user.emailVerifiedAt === null;

          if (existingIdentity.user.consentAt === null || shouldMarkExistingEmailVerified) {
            await tx.user.update({
              where: { id: existingIdentity.user.id },
              data: {
                ...(existingIdentity.user.consentAt === null ? { consentAt: input.now } : {}),
                ...(shouldMarkExistingEmailVerified && input.emailVerifiedAt !== undefined
                  ? { emailVerifiedAt: input.emailVerifiedAt }
                  : {}),
              },
            });
          }

          userRecord = {
            ...existingIdentity.user,
            ...(shouldMarkExistingEmailVerified && input.emailVerifiedAt !== undefined
              ? { emailVerifiedAt: input.emailVerifiedAt }
              : {}),
          };
        } else {
          userRecord = await tx.user.create({
            data: {
              role: 'LEARNER',
              status: 'ACTIVE',
              consentAt: input.now,
              email: input.signupEmail ?? null,
              emailVerifiedAt: input.emailVerifiedAt ?? null,
              phoneIdentity: {
                create: {
                  e164Phone: input.e164Phone,
                  passwordHash: input.passwordHash ?? null,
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
            phone: input.e164Phone,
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

    async findPasswordLoginIdentity(e164Phone: string): Promise<PasswordLoginIdentity | null> {
      const identity = await prisma.phoneIdentity.findUnique({
        where: { e164Phone },
        include: {
          user: {
            include: {
              devices: {
                where: { revokedAt: null },
                select: {
                  id: true,
                  deviceFingerprint: true,
                },
              },
            },
          },
        },
      });

      if (identity === null) {
        return null;
      }

      return {
        user: {
          id: identity.user.id,
          role: identity.user.role,
          status: identity.user.status,
          displayName: identity.user.displayName,
          disciplineId: identity.user.disciplineId,
          disciplineSelectedAt: identity.user.disciplineSelectedAt?.toISOString() ?? null,
          disciplineSwitchesUsed: identity.user.disciplineSwitchesUsed,
          institutionId: identity.user.institutionId,
          freeMocksUsed: identity.user.freeMocksUsed,
          dataSaverPref: identity.user.dataSaverPref,
          phone: identity.e164Phone,
          email: identity.user.email,
          emailVerified: identity.user.emailVerifiedAt !== null,
        },
        passwordHash: identity.passwordHash,
        activeDevices: identity.user.devices,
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
            'This account is registered to another phone. Only 1 device is allowed per account. Use Forgot Password / Switch Device to move your account here.',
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
            phone: input.e164Phone,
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
