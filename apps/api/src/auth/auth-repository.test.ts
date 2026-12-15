import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createPrismaAuthSessionRepository } from './auth-repository.ts';

interface MockUserRow {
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
  consentAt: Date | null;
}

interface MockDeviceRow {
  id: string;
  userId: string;
  deviceFingerprint: string;
  platformLabel: string | null;
  revokedAt: Date | null;
  lastSeenAt: Date;
}

function createFakeAuthPrisma(
  user: MockUserRow,
  initialDevices: MockDeviceRow[],
): {
  prisma: PrismaClient;
  devices: MockDeviceRow[];
} {
  const devices: MockDeviceRow[] = [...initialDevices];
  const challenge = {
    id: 'ch-1',
    e164Phone: '+251911000001',
    channel: 'SMS' as const,
    targetEmail: null as string | null,
    purpose: 'signup',
    codeHash: 'hash',
    attemptCount: 0,
    maxAttempts: 5,
    requestIpHash: 'ip',
    expiresAt: new Date('2026-12-16T00:00:00Z'),
    consumedAt: null as Date | null,
    createdAt: new Date('2026-12-15T00:00:00Z'),
  };

  const tx = {
    otpChallenge: {
      updateMany: async () => {
        challenge.consumedAt = new Date();
        return { count: 1 };
      },
    },
    phoneIdentity: {
      findUnique: async () => ({
        id: 'pi-1',
        userId: user.id,
        e164Phone: '+251911000001',
        passwordHash: null,
        verifiedAt: new Date('2026-12-10T00:00:00Z'),
        user,
      }),
      update: async () => undefined,
    },
    user: {
      findUnique: async () => ({ ...user }),
      update: async ({ data }: { data: Partial<MockUserRow> }) => {
        Object.assign(user, data);
        return { ...user };
      },
    },
    device: {
      findUnique: async ({
        where,
      }: {
        where: { userId_deviceFingerprint: { userId: string; deviceFingerprint: string } };
      }) =>
        devices.find(
          (d) =>
            d.userId === where.userId_deviceFingerprint.userId &&
            d.deviceFingerprint === where.userId_deviceFingerprint.deviceFingerprint,
        ) ?? null,
      count: async ({ where }: { where: { userId: string; revokedAt: null } }) =>
        devices.filter((d) => d.userId === where.userId && d.revokedAt === null).length,
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockDeviceRow> }) => {
        const found = devices.find((d) => d.id === where.id);
        if (found === undefined) throw new Error('Device not found');
        Object.assign(found, data);
        return { ...found };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { userId: string; revokedAt: null };
        data: { revokedAt: Date };
      }) => {
        let count = 0;
        for (const d of devices) {
          if (d.userId === where.userId && d.revokedAt === null) {
            d.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          deviceFingerprint: string;
          platformLabel: string;
          lastSeenAt: Date;
        };
      }) => {
        const created: MockDeviceRow = {
          id: `dev-${devices.length + 1}`,
          userId: data.userId,
          deviceFingerprint: data.deviceFingerprint,
          platformLabel: data.platformLabel,
          revokedAt: null,
          lastSeenAt: data.lastSeenAt,
        };
        devices.push(created);
        return created;
      },
    },
    session: {
      updateMany: async () => ({ count: 0 }),
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          deviceId: string;
          tokenFamilyId: string;
          refreshTokenHash: string;
          expiresAt: Date;
        };
      }) => ({
        id: 'sess-1',
        ...data,
      }),
    },
    offlinePackLease: {
      updateMany: async () => ({ count: 0 }),
    },
  };

  const prisma = {
    $transaction: async <T>(fn: (client: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  } as unknown as PrismaClient;

  return { prisma, devices };
}

test('createPrismaAuthSessionRepository allows multi-device login for SUPER_ADMIN and OPS_ADMIN without revoking old devices', async () => {
  for (const role of ['SUPER_ADMIN', 'OPS_ADMIN'] as const) {
    const user: MockUserRow = {
      id: `u-${role}`,
      role,
      status: 'ACTIVE',
      displayName: 'Operator',
      email: 'ops@exitpass.et',
      emailVerifiedAt: new Date('2026-12-10T00:00:00Z'),
      disciplineId: null,
      institutionId: null,
      freeMocksUsed: 0,
      dataSaverPref: false,
      disciplineSelectedAt: null,
      disciplineSwitchesUsed: 0,
      lastDeviceSwitchAt: null,
      consentAt: new Date('2026-12-10T00:00:00Z'),
    };
    const { prisma, devices } = createFakeAuthPrisma(user, [
      {
        id: 'dev-1',
        userId: user.id,
        deviceFingerprint: 'old-device',
        platformLabel: 'Desktop',
        revokedAt: null,
        lastSeenAt: new Date('2026-12-10T00:00:00Z'),
      },
    ]);
    const repo = createPrismaAuthSessionRepository(prisma);
    const now = new Date('2026-12-15T10:00:00Z');

    const pwdSession = await repo.createSessionForBoundDevice({
      userId: user.id,
      e164Phone: '+251911000001',
      deviceFingerprint: 'new-tunnel-origin',
      platformLabel: 'Mobile Chrome',
      tokenFamilyId: 'fam-1',
      refreshTokenHash: 'hash-1',
      refreshExpiresAt: new Date('2027-01-15T00:00:00Z'),
      now,
    });
    assert.equal(pwdSession.deviceId, 'dev-2');
    assert.equal(devices.filter((d) => d.revokedAt === null).length, 2);

    const otpSession = await repo.completeOtpVerification({
      challengeId: 'ch-1',
      e164Phone: '+251911000001',
      maxAttempts: 5,
      deviceFingerprint: 'third-device',
      platformLabel: 'Tablet',
      tokenFamilyId: 'fam-2',
      refreshTokenHash: 'hash-2',
      refreshExpiresAt: new Date('2027-01-15T00:00:00Z'),
      now,
      maxActiveDevices: 1,
    });
    assert.equal(otpSession.deviceId, 'dev-3');
    assert.equal(devices.filter((d) => d.revokedAt === null).length, 3);
  }
});

test('createPrismaAuthSessionRepository keeps strict 1-device lock for LEARNER', async () => {
  const user: MockUserRow = {
    id: 'u-learner',
    role: 'LEARNER',
    status: 'ACTIVE',
    displayName: 'Dawit',
    email: 'dawit@example.com',
    emailVerifiedAt: new Date('2026-12-10T00:00:00Z'),
    disciplineId: null,
    institutionId: null,
    freeMocksUsed: 0,
    dataSaverPref: false,
    disciplineSelectedAt: null,
    disciplineSwitchesUsed: 0,
    lastDeviceSwitchAt: null,
    consentAt: new Date('2026-12-10T00:00:00Z'),
  };
  const { prisma } = createFakeAuthPrisma(user, [
    {
      id: 'dev-1',
      userId: user.id,
      deviceFingerprint: 'old-device',
      platformLabel: 'Android Chrome',
      revokedAt: null,
      lastSeenAt: new Date('2026-12-10T00:00:00Z'),
    },
  ]);
  const repo = createPrismaAuthSessionRepository(prisma);

  await assert.rejects(
    async () =>
      repo.createSessionForBoundDevice({
        userId: user.id,
        e164Phone: '+251911000001',
        deviceFingerprint: 'second-device',
        platformLabel: 'Desktop Chrome',
        tokenFamilyId: 'fam-1',
        refreshTokenHash: 'hash-1',
        refreshExpiresAt: new Date('2027-01-15T00:00:00Z'),
        now: new Date('2026-12-15T10:00:00Z'),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );
});
