import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  EntitlementStatus,
  LicenceStatus,
  OfflinePackStatus,
  PrismaClient,
  ReviewStatus,
  UserStatus,
} from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { createSlidingWindowRateLimiter } from '../auth/rate-limiter.ts';
import {
  decryptOfflinePackPayload,
  derivePackCek,
  sha256Hex,
  unwrapCekForDevice,
} from './pack-crypto.ts';
import { createInMemoryOfflinePackObjectStore } from './pack-object-store.ts';
import { createPrismaOfflinePackRepository } from './pack-repository.ts';
import { createOfflinePackService } from './pack-service.ts';

const MASTER_KEY = 'unit-test-master-key-for-offline-packs';
const ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PAID_USER_ID = '11111111-1111-4111-8111-111111111111';
const FREE_USER_ID = '22222222-2222-4222-8222-222222222222';
const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const BLUEPRINT_ID = '44444444-4444-4444-8444-444444444444';
const MODULE_ID = '55555555-5555-4555-8555-555555555555';
const MOCK_EXAM_ID = '66666666-6666-4666-8666-666666666666';
const PAID_DEVICE_ID = '77777777-7777-4777-8777-777777777771';
const REVOKED_DEVICE_ID = '77777777-7777-4777-8777-777777777772';
const OTHER_DEVICE_ID = '77777777-7777-4777-8777-777777777773';
const ENTITLEMENT_ID = '88888888-8888-4888-8888-888888888888';

interface StoredPack {
  id: string;
  disciplineId: string;
  packVersion: number;
  objectKey: string;
  sha256Checksum: string;
  sizeBytes: number;
  questionCount: number;
  status: OfflinePackStatus;
  createdAt: Date;
}

interface StoredLease {
  id: string;
  userId: string;
  deviceId: string;
  offlinePackId: string;
  entitlementId: string;
  wrappedCek: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export function createOfflinePackTestHarness(options?: {
  readonly now?: () => Date;
  readonly maxPackBytes?: number;
  readonly enqueueBuildJob?: (input: {
    readonly disciplineId: string;
    readonly actorUserId: string;
  }) => Promise<string>;
}) {
  let currentNow = new Date('2026-12-12T10:00:00.000Z');
  const nowFn = options?.now ?? (() => currentNow);

  const users = new Map<string, { id: string; status: UserStatus; disciplineId: string | null }>([
    [ADMIN_USER_ID, { id: ADMIN_USER_ID, status: 'ACTIVE', disciplineId: DISCIPLINE_ID }],
    [PAID_USER_ID, { id: PAID_USER_ID, status: 'ACTIVE', disciplineId: DISCIPLINE_ID }],
    [FREE_USER_ID, { id: FREE_USER_ID, status: 'ACTIVE', disciplineId: DISCIPLINE_ID }],
  ]);

  const disciplines = new Map<
    string,
    { id: string; code: string; name: string; isLaunched: boolean }
  >([
    [DISCIPLINE_ID, { id: DISCIPLINE_ID, code: 'CS', name: 'Computer Science', isLaunched: true }],
  ]);

  const entitlements: Array<{
    id: string;
    userId: string;
    status: EntitlementStatus;
    validFrom: Date;
    validUntil: Date;
    createdAt: Date;
  }> = [
    {
      id: ENTITLEMENT_ID,
      userId: PAID_USER_ID,
      status: 'ACTIVE',
      validFrom: new Date('2026-12-01T00:00:00.000Z'),
      validUntil: new Date('2027-01-15T00:00:00.000Z'),
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    },
  ];

  const devices = new Map<
    string,
    { id: string; userId: string; deviceFingerprint: string; revokedAt: Date | null }
  >([
    [
      PAID_DEVICE_ID,
      {
        id: PAID_DEVICE_ID,
        userId: PAID_USER_ID,
        deviceFingerprint: 'fp-paid-android-1',
        revokedAt: null,
      },
    ],
    [
      REVOKED_DEVICE_ID,
      {
        id: REVOKED_DEVICE_ID,
        userId: PAID_USER_ID,
        deviceFingerprint: 'fp-revoked-android-2',
        revokedAt: new Date('2026-12-10T00:00:00.000Z'),
      },
    ],
    [
      OTHER_DEVICE_ID,
      {
        id: OTHER_DEVICE_ID,
        userId: FREE_USER_ID,
        deviceFingerprint: 'fp-free-android-3',
        revokedAt: null,
      },
    ],
  ]);

  const questions: Array<{
    id: string;
    disciplineId: string;
    blueprintModuleId: string;
    versionNumber: number;
    stemMarkdown: string;
    stemRenderedHtml: string | null;
    mediaObjectKey: string | null;
    mediaAltText: string | null;
    licenceStatus: LicenceStatus;
    reviewStatus: ReviewStatus;
    createdAt: Date;
    options: Array<{
      id: string;
      optionIndex: number;
      label: string;
      bodyMarkdown: string;
      bodyRenderedHtml: string | null;
      isCorrect: boolean;
    }>;
    explanation: {
      rationaleMarkdown: string;
      rationaleHtml: string | null;
      amharicConceptNotes: string | null;
      reviewStatus: ReviewStatus;
      amharicReviewStatus: ReviewStatus;
    } | null;
  }> = [
    {
      id: '99999999-9999-4999-8999-999999999901',
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 2,
      stemMarkdown: 'Published verified question stem',
      stemRenderedHtml: '<p>Published verified question stem</p>',
      mediaObjectKey: null,
      mediaAltText: null,
      licenceStatus: 'ORIGINAL_OWNED',
      reviewStatus: 'PUBLISHED',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      options: [
        {
          id: '99999999-9999-4999-8999-999999999911',
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Correct choice',
          bodyRenderedHtml: '<p>Correct choice</p>',
          isCorrect: true,
        },
        {
          id: '99999999-9999-4999-8999-999999999912',
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'Incorrect choice',
          bodyRenderedHtml: '<p>Incorrect choice</p>',
          isCorrect: false,
        },
      ],
      explanation: {
        rationaleMarkdown: 'Verified published rationale',
        rationaleHtml: '<p>Verified published rationale</p>',
        amharicConceptNotes: 'Draft amharic should stay hidden',
        reviewStatus: 'PUBLISHED',
        amharicReviewStatus: 'DRAFT',
      },
    },
    {
      id: '99999999-9999-4999-8999-999999999902',
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Unverified licence must never appear in offline pack',
      stemRenderedHtml: null,
      mediaObjectKey: null,
      mediaAltText: null,
      licenceStatus: 'UNVERIFIED',
      reviewStatus: 'PUBLISHED',
      createdAt: new Date('2026-12-02T00:00:00.000Z'),
      options: [
        {
          id: '99999999-9999-4999-8999-999999999921',
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Opt A',
          bodyRenderedHtml: null,
          isCorrect: true,
        },
      ],
      explanation: null,
    },
    {
      id: '99999999-9999-4999-8999-999999999903',
      disciplineId: DISCIPLINE_ID,
      blueprintModuleId: MODULE_ID,
      versionNumber: 1,
      stemMarkdown: 'Draft question must never appear in offline pack',
      stemRenderedHtml: null,
      mediaObjectKey: null,
      mediaAltText: null,
      licenceStatus: 'ORIGINAL_OWNED',
      reviewStatus: 'DRAFT',
      createdAt: new Date('2026-12-03T00:00:00.000Z'),
      options: [
        {
          id: '99999999-9999-4999-8999-999999999931',
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'Opt A',
          bodyRenderedHtml: null,
          isCorrect: true,
        },
      ],
      explanation: null,
    },
  ];

  const packs: StoredPack[] = [];
  const leases: StoredLease[] = [];
  const auditLogs: Array<{
    actorUserId: string;
    action: string;
    targetType: string;
    targetId: string;
    afterJson?: unknown;
  }> = [];

  const txStub = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return users.get(args.where.id) ?? null;
      },
    },
    discipline: {
      async findUnique(args: { where: { id: string } }) {
        return disciplines.get(args.where.id) ?? null;
      },
    },
    entitlement: {
      async updateMany(args: {
        where: { userId: string; status: EntitlementStatus; validUntil: { lte: Date } };
        data: { status: EntitlementStatus };
      }) {
        let count = 0;
        for (const ent of entitlements) {
          if (
            ent.userId === args.where.userId &&
            ent.status === args.where.status &&
            ent.validUntil.getTime() <= args.where.validUntil.lte.getTime()
          ) {
            ent.status = args.data.status;
            count += 1;
          }
        }
        return { count };
      },
      async findFirst(args: {
        where: {
          userId: string;
          status: EntitlementStatus;
          validFrom: { lte: Date };
          validUntil: { gt: Date };
        };
      }) {
        const matches = entitlements
          .filter(
            (e) =>
              e.userId === args.where.userId &&
              e.status === args.where.status &&
              e.validFrom.getTime() <= args.where.validFrom.lte.getTime() &&
              e.validUntil.getTime() > args.where.validUntil.gt.getTime(),
          )
          .sort((a, b) => b.validUntil.getTime() - a.validUntil.getTime());
        return matches[0] ?? null;
      },
    },
    device: {
      async findUnique(args: { where: { id: string } }) {
        return devices.get(args.where.id) ?? null;
      },
    },
    blueprint: {
      async findFirst(args: { where: { disciplineId: string; reviewStatus: ReviewStatus } }) {
        if (args.where.disciplineId !== DISCIPLINE_ID || args.where.reviewStatus !== 'PUBLISHED') {
          return null;
        }
        return {
          id: BLUEPRINT_ID,
          versionNumber: 1,
          modules: [
            {
              id: MODULE_ID,
              code: 'OS',
              title: 'Operating Systems',
              amharicTitle: null,
              weightPercent: 100,
              sortOrder: 0,
            },
          ],
        };
      },
    },
    mockExam: {
      async findMany(args: { where: { disciplineId: string; reviewStatus: ReviewStatus } }) {
        if (args.where.disciplineId !== DISCIPLINE_ID || args.where.reviewStatus !== 'PUBLISHED') {
          return [];
        }
        return [
          {
            id: MOCK_EXAM_ID,
            blueprintId: BLUEPRINT_ID,
            title: 'Mock Exam 1',
            isFreeEligible: true,
            durationMinutes: 120,
            questionCount: 2,
            items: [
              { questionId: '99999999-9999-4999-8999-999999999901', sortOrder: 0 },
              { questionId: '99999999-9999-4999-8999-999999999902', sortOrder: 1 },
            ],
          },
        ];
      },
    },
    question: {
      async findMany(args: {
        where: {
          disciplineId: string;
          reviewStatus: ReviewStatus;
          licenceStatus: { in: readonly LicenceStatus[] };
        };
      }) {
        return questions.filter(
          (q) =>
            q.disciplineId === args.where.disciplineId &&
            q.reviewStatus === args.where.reviewStatus &&
            args.where.licenceStatus.in.includes(q.licenceStatus),
        );
      },
    },
    offlinePack: {
      async findMany(args: { where: { disciplineId: string; status: OfflinePackStatus } }) {
        return packs
          .filter(
            (p) => p.disciplineId === args.where.disciplineId && p.status === args.where.status,
          )
          .sort((a, b) => b.packVersion - a.packVersion);
      },
      async findFirst(args: { where: { disciplineId: string } }) {
        const sorted = packs
          .filter((p) => p.disciplineId === args.where.disciplineId)
          .sort((a, b) => b.packVersion - a.packVersion);
        return sorted[0] ?? null;
      },
      async findUnique(args: { where: { id: string } }) {
        return packs.find((p) => p.id === args.where.id) ?? null;
      },
      async updateMany(args: {
        where: { disciplineId: string; status: OfflinePackStatus };
        data: { status: OfflinePackStatus };
      }) {
        let count = 0;
        for (const p of packs) {
          if (p.disciplineId === args.where.disciplineId && p.status === args.where.status) {
            p.status = args.data.status;
            count += 1;
          }
        }
        return { count };
      },
      async create(args: { data: Omit<StoredPack, 'createdAt'> }) {
        const created: StoredPack = {
          ...args.data,
          createdAt: nowFn(),
        };
        packs.push(created);
        return created;
      },
    },
    offlinePackLease: {
      async findFirst(args: {
        where: {
          userId: string;
          deviceId: string;
          offlinePackId: string;
          entitlementId: string;
          revokedAt: null;
          expiresAt: { gt: Date };
        };
      }) {
        const matches = leases
          .filter(
            (l) =>
              l.userId === args.where.userId &&
              l.deviceId === args.where.deviceId &&
              l.offlinePackId === args.where.offlinePackId &&
              l.entitlementId === args.where.entitlementId &&
              l.revokedAt === null &&
              l.expiresAt.getTime() > args.where.expiresAt.gt.getTime(),
          )
          .sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime());
        return matches[0] ?? null;
      },
      async create(args: {
        data: {
          userId: string;
          deviceId: string;
          offlinePackId: string;
          entitlementId: string;
          wrappedCek: string;
          expiresAt: Date;
        };
      }) {
        const created: StoredLease = {
          id: randomUUID(),
          ...args.data,
          revokedAt: null,
          createdAt: nowFn(),
        };
        leases.push(created);
        return created;
      },
    },
    auditLog: {
      async create(args: {
        data: {
          actorUserId: string;
          action: string;
          targetType: string;
          targetId: string;
          afterJson?: unknown;
        };
      }) {
        auditLogs.push(args.data);
        return args.data;
      },
    },
  };

  const prismaStub = {
    async $transaction<T>(fn: (tx: typeof txStub) => Promise<T>): Promise<T> {
      return fn(txStub);
    },
  } as unknown as Pick<PrismaClient, '$transaction'>;

  const objectStore = createInMemoryOfflinePackObjectStore();
  const repository = createPrismaOfflinePackRepository(prismaStub);
  const service = createOfflinePackService({
    repository,
    objectStore,
    masterKey: MASTER_KEY,
    enqueueBuildJob: options?.enqueueBuildJob,
    maxPackBytes: options?.maxPackBytes,
    now: nowFn,
  });

  return {
    service,
    objectStore,
    packs,
    leases,
    entitlements,
    auditLogs,
    questions,
    setNow(next: Date) {
      currentNow = next;
    },
  };
}

test('offline pack builder excludes unverified/draft questions and produces encrypted payload', async () => {
  const h = createOfflinePackTestHarness();
  const built = await h.service.buildPackForDiscipline({
    disciplineId: DISCIPLINE_ID,
    actorUserId: ADMIN_USER_ID,
  });

  assert.equal(built.packVersion, 1);
  assert.equal(built.questionCount, 1);
  assert.equal(h.auditLogs.length, 1);
  assert.equal(h.auditLogs[0]?.action, 'OFFLINE_PACK_BUILT');

  const storedBlob = await h.objectStore.getObject(built.objectKey);
  assert.ok(storedBlob !== null);
  assert.equal(sha256Hex(storedBlob), built.sha256Checksum);
  assert.equal(storedBlob.toString('utf8').includes('Published verified question stem'), false);
  assert.equal(storedBlob.toString('utf8').includes('isCorrect'), false);

  const cek = derivePackCek(MASTER_KEY, {
    packId: built.packId,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  const decrypted = decryptOfflinePackPayload(storedBlob, cek, {
    packId: built.packId,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  assert.equal(decrypted.questions.length, 1);
  assert.equal(
    decrypted.questions[0]?.explanation?.rationaleMarkdown,
    'Verified published rationale',
  );
  // Draft Amharic notes must not be included
  assert.equal(decrypted.questions[0]?.explanation?.amharicConceptNotes, null);
  // Mock exam items filtered to verified published questions only
  assert.equal(decrypted.mockExams[0]?.questionCount, 1);

  // Building v2 marks v1 DEPRECATED
  const builtV2 = await h.service.buildPackForDiscipline({
    disciplineId: DISCIPLINE_ID,
    actorUserId: ADMIN_USER_ID,
  });
  assert.equal(builtV2.packVersion, 2);
  assert.equal(h.packs.find((p) => p.id === built.packId)?.status, 'DEPRECATED');
  assert.equal(h.packs.find((p) => p.id === builtV2.packId)?.status, 'READY');
});

test('free-tier and expired users receive 403 ENTITLEMENT_REQUIRED on manifest, lease, and download', async () => {
  const h = createOfflinePackTestHarness();
  const built = await h.service.buildPackForDiscipline({
    disciplineId: DISCIPLINE_ID,
    actorUserId: ADMIN_USER_ID,
  });

  await assert.rejects(
    () => h.service.listPacks({ userId: FREE_USER_ID, disciplineId: DISCIPLINE_ID }),
    (err: unknown) => err instanceof AppError && err.code === 'ENTITLEMENT_REQUIRED',
  );
  await assert.rejects(
    () =>
      h.service.issueLease({
        userId: FREE_USER_ID,
        packId: built.packId,
        deviceId: OTHER_DEVICE_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'ENTITLEMENT_REQUIRED',
  );
  await assert.rejects(
    () => h.service.downloadEncryptedPack({ userId: FREE_USER_ID, packId: built.packId }),
    (err: unknown) => err instanceof AppError && err.code === 'ENTITLEMENT_REQUIRED',
  );

  // Advance server time past entitlement validUntil -> auto-expires and blocks
  h.setNow(new Date('2027-01-16T00:00:00.000Z'));
  await assert.rejects(
    () => h.service.listPacks({ userId: PAID_USER_ID, disciplineId: DISCIPLINE_ID }),
    (err: unknown) => err instanceof AppError && err.code === 'ENTITLEMENT_REQUIRED',
  );
  assert.equal(h.entitlements[0]?.status, 'EXPIRED');
});

test('paid user receives manifest, bounded 7d/validUntil lease, and decryptable encrypted pack', async () => {
  const h = createOfflinePackTestHarness();
  const built = await h.service.buildPackForDiscipline({
    disciplineId: DISCIPLINE_ID,
    actorUserId: ADMIN_USER_ID,
  });

  const manifest = await h.service.listPacks({ userId: PAID_USER_ID });
  assert.equal(manifest.packs.length, 1);
  assert.equal(manifest.packs[0]?.packId, built.packId);
  assert.equal(manifest.packs[0]?.sha256Checksum, built.sha256Checksum);

  // Lease #1 at 2026-12-12T10:00:00Z -> capped at +7 days (2026-12-19T10:00:00Z)
  const lease = await h.service.issueLease({
    userId: PAID_USER_ID,
    packId: built.packId,
    deviceId: PAID_DEVICE_ID,
  });
  assert.equal(lease.expiresAt, '2026-12-19T10:00:00.000Z');
  assert.equal(lease.entitlementValidUntil, '2027-01-15T00:00:00.000Z');

  // Immediate retry within 60s returns same lease idempotently
  const retryLease = await h.service.issueLease({
    userId: PAID_USER_ID,
    packId: built.packId,
    deviceId: PAID_DEVICE_ID,
  });
  assert.equal(retryLease.leaseId, lease.leaseId);

  // Download + unwrap + decrypt end-to-end
  const downloaded = await h.service.downloadEncryptedPack({
    userId: PAID_USER_ID,
    packId: built.packId,
  });
  assert.equal(sha256Hex(downloaded.data), built.sha256Checksum);

  const unwrappedCek = unwrapCekForDevice({
    wrappedCek: lease.wrappedCek,
    userId: PAID_USER_ID,
    deviceId: PAID_DEVICE_ID,
    deviceFingerprint: 'fp-paid-android-1',
    packId: built.packId,
    expiresAt: lease.expiresAt,
  });
  const decrypted = decryptOfflinePackPayload(downloaded.data, unwrappedCek, {
    packId: built.packId,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  assert.equal(decrypted.questions.length, 1);

  // Near end of Season Pass (2 days left) -> lease capped at entitlementValidUntil (< 7 days)
  h.setNow(new Date('2027-01-13T00:00:00.000Z'));
  const shortLease = await h.service.issueLease({
    userId: PAID_USER_ID,
    packId: built.packId,
    deviceId: PAID_DEVICE_ID,
  });
  assert.equal(shortLease.expiresAt, '2027-01-15T00:00:00.000Z');
});

test('lease rejects revoked/unowned devices and enforces 5/24h per-user rate limit', async () => {
  const h = createOfflinePackTestHarness();
  const built = await h.service.buildPackForDiscipline({
    disciplineId: DISCIPLINE_ID,
    actorUserId: ADMIN_USER_ID,
  });

  await assert.rejects(
    () =>
      h.service.issueLease({
        userId: PAID_USER_ID,
        packId: built.packId,
        deviceId: REVOKED_DEVICE_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  await assert.rejects(
    () =>
      h.service.issueLease({
        userId: PAID_USER_ID,
        packId: built.packId,
        deviceId: OTHER_DEVICE_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  // 5/24h rate limit enforcement
  let t = new Date('2026-12-12T10:00:00.000Z').getTime();
  const limiter = createSlidingWindowRateLimiter({ maxRequests: 5, windowSec: 86_400 });
  const rateLimitedService = createOfflinePackService({
    repository: createPrismaOfflinePackRepository({
      async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        return fn({
          user: {
            findUnique: async () => ({
              id: PAID_USER_ID,
              status: 'ACTIVE',
              disciplineId: DISCIPLINE_ID,
            }),
          },
          entitlement: {
            updateMany: async () => ({ count: 0 }),
            findFirst: async () => h.entitlements[0] ?? null,
          },
          offlinePack: { findUnique: async () => h.packs[0] ?? null },
          device: {
            findUnique: async () => ({
              id: PAID_DEVICE_ID,
              userId: PAID_USER_ID,
              deviceFingerprint: 'fp-paid-android-1',
              revokedAt: null,
            }),
          },
          offlinePackLease: {
            findFirst: async () => null,
            create: async (args: { data: { wrappedCek: string; expiresAt: Date } }) => ({
              id: randomUUID(),
              wrappedCek: args.data.wrappedCek,
              expiresAt: args.data.expiresAt,
            }),
          },
        });
      },
    } as unknown as Pick<PrismaClient, '$transaction'>),
    objectStore: h.objectStore,
    masterKey: MASTER_KEY,
    leaseRateLimiter: limiter,
    now: () => new Date(t),
  });

  for (let i = 0; i < 5; i += 1) {
    t += 1000;
    await rateLimitedService.issueLease({
      userId: PAID_USER_ID,
      packId: built.packId,
      deviceId: PAID_DEVICE_ID,
    });
  }

  await assert.rejects(
    () =>
      rateLimitedService.issueLease({
        userId: PAID_USER_ID,
        packId: built.packId,
        deviceId: PAID_DEVICE_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'RATE_LIMITED',
  );
});

test('builder enforces NFR-004 15 MB cap and admin RBAC', async () => {
  const h = createOfflinePackTestHarness({ maxPackBytes: 128 });
  await assert.rejects(
    () =>
      h.service.buildPackForDiscipline({
        disciplineId: DISCIPLINE_ID,
        actorUserId: ADMIN_USER_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_ERROR',
  );

  await assert.rejects(
    () =>
      h.service.requestPackBuild({
        actorUserId: PAID_USER_ID,
        actorRole: 'LEARNER',
        disciplineId: DISCIPLINE_ID,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
  );

  const enqueuedHarness = createOfflinePackTestHarness({
    enqueueBuildJob: async () => 'job-uuid-123',
  });
  const queued = await enqueuedHarness.service.requestPackBuild({
    actorUserId: ADMIN_USER_ID,
    actorRole: 'OPS_ADMIN',
    disciplineId: DISCIPLINE_ID,
  });
  assert.deepEqual(queued, { jobId: 'job-uuid-123', disciplineId: DISCIPLINE_ID });
  assert.equal(enqueuedHarness.auditLogs[0]?.action, 'OFFLINE_PACK_BUILD_REQUESTED');
});
