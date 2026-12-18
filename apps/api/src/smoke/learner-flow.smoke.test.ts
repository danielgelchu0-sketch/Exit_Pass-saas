import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttemptMode,
  AttemptStatus,
  EntitlementStatus,
  InstitutionType,
  OrderStatus,
  PaymentStatus,
  ProductType,
  ReadinessBand,
  UserStatus,
} from '@prisma/client';
import { AppError, CURRENCY_ETB } from '@exit-pass/shared';
import { buildApp } from '../app.ts';
import type {
  AuthSessionRepository,
  AuthenticatedUserView,
  CompleteOtpVerificationInput,
  CompleteOtpVerificationResult,
} from '../auth/auth-repository.ts';
import type {
  CreateOtpChallengeInput,
  OtpChallengeRecord,
  OtpChallengeRepository,
} from '../auth/otp-repository.ts';
import { createOtpChallengeService } from '../auth/otp-service.ts';
import { createOtpVerifyService } from '../auth/otp-verify-service.ts';
import { createMockEmailGateway } from '../auth/email-gateway.ts';
import { createMockSmsGateway } from '../auth/sms-gateway.ts';
import { createTokenService } from '../auth/token-service.ts';
import type { CatalogRepository } from '../catalog/catalog-repository.ts';
import { createCatalogService } from '../catalog/catalog-service.ts';
import { loadApiConfig } from '../config.ts';
import type { EntitlementRepository } from '../entitlements/entitlement-repository.ts';
import { createEntitlementService } from '../entitlements/entitlement-service.ts';
import {
  DEFAULT_PASS_MARK_PERCENT,
  FREE_LIFETIME_TIMED_MOCK_LIMIT,
  FREE_LIFETIME_WHOLE_PRACTICE_LIMIT,
  type AttemptDeliveryItem,
  type AttemptReviewItem,
  type ExamRepository,
  type ModuleBreakdownItem,
} from '../exams/exam-repository.ts';
import { createExamService } from '../exams/exam-service.ts';
import {
  decryptOfflinePackPayload,
  derivePackCek,
  unwrapCekForDevice,
  wrapCekForDevice,
} from '../offline-packs/pack-crypto.ts';
import { createInMemoryOfflinePackObjectStore } from '../offline-packs/pack-object-store.ts';
import {
  MAX_OFFLINE_LEASE_TTL_MS,
  type OfflinePackRepository,
} from '../offline-packs/pack-repository.ts';
import { createOfflinePackService } from '../offline-packs/pack-service.ts';
import type { OrderRepository } from '../orders/order-repository.ts';
import { createOrderService } from '../orders/order-service.ts';
import { createChapaHttpGateway } from '../payments/chapa-gateway.ts';
import type { PaymentRepository } from '../payments/payment-repository.ts';
import { createPaymentService } from '../payments/payment-service.ts';
import type { ProfileRepository } from '../profile/profile-repository.ts';
import { createProfileService } from '../profile/profile-service.ts';
import { computeBlueprintReadiness } from '../readiness/readiness-calculator.ts';
import type { ReadinessRepository } from '../readiness/readiness-repository.ts';
import { createReadinessService } from '../readiness/readiness-service.ts';
import type { SyncAttemptEventInput, SyncRepository } from '../sync/sync-repository.ts';
import { createSyncService } from '../sync/sync-service.ts';

const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333331';
const INSTITUTION_ID = '44444444-4444-4444-8444-444444444441';
const BLUEPRINT_ID = '55555555-5555-4555-8555-555555555551';
const MODULE_A_ID = '66666666-6666-4666-8666-666666666661';
const MODULE_B_ID = '66666666-6666-4666-8666-666666666662';
const MOCK_1_ID = '77777777-7777-4777-8777-777777777771';
const MOCK_2_ID = '77777777-7777-4777-8777-777777777772';
const MOCK_3_ID = '77777777-7777-4777-8777-777777777773';
const Q1_ID = '88888888-8888-4888-8888-888888888881';
const Q1_OPT_A_ID = '88888888-8888-4888-8888-8888888888a1';
const Q1_OPT_B_ID = '88888888-8888-4888-8888-8888888888b1';
const Q2_ID = '88888888-8888-4888-8888-888888888882';
const Q2_OPT_A_ID = '88888888-8888-4888-8888-8888888888a2';
const Q2_OPT_B_ID = '88888888-8888-4888-8888-8888888888b2';
const SITTING_ID = '99999999-9999-4999-8999-999999999991';
const PRODUCT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PRICE_VERSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const CHAPA_WEBHOOK_SECRET = 'smoke_chapa_webhook_secret_key';
const OFFLINE_MASTER_KEY = 'smoke_offline_pack_master_key_32bytes';

interface SmokeQuestion {
  readonly id: string;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly options: readonly {
    readonly id: string;
    readonly optionIndex: number;
    readonly label: string;
    readonly bodyMarkdown: string;
    readonly isCorrect: boolean;
  }[];
  readonly rationaleMarkdown: string;
}

interface SmokeAttempt {
  readonly id: string;
  readonly userId: string;
  readonly disciplineId: string;
  readonly mockExamId: string | null;
  readonly mode: AttemptMode;
  status: AttemptStatus;
  verificationStatus: 'VERIFIED_ONLINE' | 'UNVERIFIED_OFFLINE';
  readonly startedAt: Date;
  readonly expiresAt: Date | null;
  submittedAt: Date | null;
  scoreCorrect: number | null;
  scoreTotal: number | null;
  scorePercent: number | null;
  readonly questionIds: readonly string[];
  readonly responses: Map<
    string,
    {
      selectedOptionId: string | null;
      isFlagged: boolean;
      timeSpentSeconds: number;
      isCorrect: boolean | null;
    }
  >;
}

interface SmokeOrder {
  readonly id: string;
  readonly userId: string;
  readonly productId: string;
  readonly priceVersionId: string;
  readonly quantity: number;
  readonly currency: string;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly idempotencyKey: string | null;
  status: OrderStatus;
  paidAt: Date | null;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

interface SmokePayment {
  readonly id: string;
  readonly orderId: string;
  readonly txRef: string;
  checkoutUrl: string | null;
  status: PaymentStatus;
  providerRef: string | null;
  paymentChannel: string | null;
  verifiedAmountMinor: number | null;
  verifiedAt: Date | null;
  readonly createdAt: Date;
}

interface SmokeEntitlement {
  readonly id: string;
  readonly userId: string;
  readonly examSittingId: string;
  readonly sourceType: 'DIRECT_ORDER';
  readonly sourceOrderId: string;
  status: EntitlementStatus;
  readonly validFrom: Date;
  readonly validUntil: Date;
}

interface SmokePack {
  readonly id: string;
  readonly disciplineId: string;
  readonly packVersion: number;
  readonly objectKey: string;
  readonly sha256Checksum: string;
  readonly sizeBytes: number;
  readonly questionCount: number;
  readonly createdAt: Date;
}

interface SmokeSmokeHarness {
  readonly appPromise: ReturnType<typeof buildApp>;
  readonly getLatestOtpCode: () => string | undefined;
  readonly getChapaVerifyCalls: () => number;
  readonly offlinePackService: ReturnType<typeof createOfflinePackService>;
}

function createSmokeHarness(): SmokeSmokeHarness {
  const fixedNow = new Date('2026-12-13T12:00:00.000Z');
  const passValidFrom = new Date('2026-12-01T00:00:00.000Z');
  const passValidUntil = new Date('2027-07-01T23:59:59.000Z');

  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
    CORS_ALLOWED_ORIGINS: 'https://staging.exitpass.et',
    CSP_CONNECT_SRC: 'https://api-staging.exitpass.et',
    CHAPA_BASE_URL: 'https://api.chapa.co/v1',
    CHAPA_SECRET_KEY: 'CHASECK_TEST_SMOKE_ONLY',
    CHAPA_WEBHOOK_SECRET,
    OFFLINE_PACK_MASTER_KEY: OFFLINE_MASTER_KEY,
  });

  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });

  let latestOtpCode: string | undefined;
  let chapaVerifyCalls = 0;

  const otpChallenges: OtpChallengeRecord[] = [];
  const users = new Map<
    string,
    {
      id: string;
      phone: string;
      role: 'LEARNER';
      status: UserStatus;
      displayName: string | null;
      disciplineId: string | null;
      institutionId: string | null;
      freeMocksUsed: number;
      freeTutorUsed: number;
      dataSaverPref: boolean;
    }
  >();
  const devices = new Map<string, { id: string; userId: string }>();
  const attempts = new Map<string, SmokeAttempt>();
  const orders = new Map<string, SmokeOrder>();
  const payments = new Map<string, SmokePayment>();
  const entitlements: SmokeEntitlement[] = [];
  const packs: SmokePack[] = [];
  const syncSeenEvents = new Set<string>();
  const mastery = new Map<
    string,
    {
      blueprintModuleId: string;
      answeredCount: number;
      correctCount: number;
      includesOffline: boolean;
    }
  >();

  const questions: readonly SmokeQuestion[] = [
    {
      id: Q1_ID,
      blueprintModuleId: MODULE_A_ID,
      versionNumber: 1,
      stemMarkdown: 'What is the time complexity of binary search on $n$ sorted elements?',
      options: [
        {
          id: Q1_OPT_A_ID,
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'O(log n)',
          isCorrect: true,
        },
        {
          id: Q1_OPT_B_ID,
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'O(n^2)',
          isCorrect: false,
        },
      ],
      rationaleMarkdown: 'Binary search halves the search interval on every comparison.',
    },
    {
      id: Q2_ID,
      blueprintModuleId: MODULE_B_ID,
      versionNumber: 1,
      stemMarkdown: 'Which SQL clause filters grouped rows after `GROUP BY`?',
      options: [
        {
          id: Q2_OPT_A_ID,
          optionIndex: 0,
          label: 'A',
          bodyMarkdown: 'WHERE',
          isCorrect: false,
        },
        {
          id: Q2_OPT_B_ID,
          optionIndex: 1,
          label: 'B',
          bodyMarkdown: 'HAVING',
          isCorrect: true,
        },
      ],
      rationaleMarkdown: 'HAVING filters groups created by GROUP BY.',
    },
  ];
  const questionById = new Map(questions.map((q) => [q.id, q]));

  const mockExams = [
    {
      id: MOCK_1_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'CS Exit Exam Mock 1 (Free)',
      isFreeEligible: true,
      durationMinutes: 60,
      questionCount: 2,
    },
    {
      id: MOCK_2_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'CS Exit Exam Mock 2 (Free)',
      isFreeEligible: true,
      durationMinutes: 60,
      questionCount: 2,
    },
    {
      id: MOCK_3_ID,
      disciplineId: DISCIPLINE_ID,
      blueprintId: BLUEPRINT_ID,
      title: 'CS Exit Exam Mock 3 (Season Pass)',
      isFreeEligible: false,
      durationMinutes: 60,
      questionCount: 2,
    },
  ] as const;

  const moduleMeta = new Map([
    [MODULE_A_ID, { code: 'MOD_A', title: 'Algorithms', weightPercent: 50, sortOrder: 1 }],
    [MODULE_B_ID, { code: 'MOD_B', title: 'Databases', weightPercent: 50, sortOrder: 2 }],
  ]);

  const hasActiveEntitlement = (userId: string): SmokeEntitlement | undefined =>
    entitlements.find(
      (e) =>
        e.userId === userId &&
        e.status === 'ACTIVE' &&
        e.validFrom.getTime() <= fixedNow.getTime() &&
        e.validUntil.getTime() > fixedNow.getTime(),
    );

  const otpRepo: OtpChallengeRepository = {
    async findLatestCreatedAtByPhone(e164Phone: string, channel?: string) {
      return (
        otpChallenges
          .filter(
            (c) => c.e164Phone === e164Phone && (channel === undefined || c.channel === channel),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.createdAt ?? null
      );
    },
    async countRecentByPhone(e164Phone: string, since: Date) {
      return otpChallenges.filter(
        (c) => c.e164Phone === e164Phone && c.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async countRecentByIpHash(requestIpHash: string, since: Date) {
      return otpChallenges.filter(
        (c) => c.requestIpHash === requestIpHash && c.createdAt.getTime() >= since.getTime(),
      ).length;
    },
    async create(input: CreateOtpChallengeInput) {
      const rec: OtpChallengeRecord = {
        ...input,
        attemptCount: 0,
        consumedAt: null,
        createdAt: new Date(),
      };
      otpChallenges.push(rec);
      return rec;
    },
    async findById(id: string) {
      return otpChallenges.find((c) => c.id === id) ?? null;
    },
    async findRecentVerifiedSignupEmail(e164Phone: string, email: string, since: Date) {
      return (
        otpChallenges.find(
          (c) =>
            c.e164Phone === e164Phone &&
            c.channel === 'EMAIL' &&
            c.targetEmail === email &&
            c.purpose === 'signup' &&
            c.consumedAt !== null &&
            c.createdAt.getTime() >= since.getTime() &&
            c.attemptCount < c.maxAttempts,
        ) ?? null
      );
    },
    async consumeChallenge(id: string, now: Date, maxAttempts: number) {
      const idx = otpChallenges.findIndex((c) => c.id === id);
      const current = otpChallenges[idx];
      if (
        current === undefined ||
        current.consumedAt !== null ||
        current.expiresAt.getTime() <= now.getTime() ||
        current.attemptCount >= maxAttempts
      ) {
        return false;
      }
      otpChallenges[idx] = { ...current, consumedAt: now };
      return true;
    },
    async incrementAttemptCount(id: string) {
      const idx = otpChallenges.findIndex((c) => c.id === id);
      const current = otpChallenges[idx];
      if (current === undefined) throw new Error('Missing challenge');
      const next = { ...current, attemptCount: current.attemptCount + 1 };
      otpChallenges[idx] = next;
      return next;
    },
    async lockChallenge(id: string, lockedAt: Date) {
      const idx = otpChallenges.findIndex((c) => c.id === id);
      const current = otpChallenges[idx];
      if (current !== undefined) {
        otpChallenges[idx] = { ...current, consumedAt: lockedAt };
      }
    },
  };

  const authRepo: AuthSessionRepository = {
    async completeOtpVerification(
      input: CompleteOtpVerificationInput,
    ): Promise<CompleteOtpVerificationResult> {
      const idx = otpChallenges.findIndex((c) => c.id === input.challengeId);
      const challenge = otpChallenges[idx];
      if (challenge === undefined || challenge.consumedAt !== null) {
        throw new AppError('UNAUTHORIZED', 'Invalid challenge');
      }
      if (
        input.requireVerifiedSignupEmail === true &&
        !otpChallenges.some(
          (candidate) =>
            candidate.e164Phone === input.e164Phone &&
            candidate.channel === 'EMAIL' &&
            candidate.targetEmail === input.signupEmail &&
            candidate.purpose === 'signup' &&
            candidate.consumedAt !== null &&
            candidate.attemptCount < candidate.maxAttempts &&
            candidate.createdAt.getTime() >= input.now.getTime() - 15 * 60 * 1000,
        )
      ) {
        throw new AppError('UNAUTHORIZED', 'Email verification required');
      }
      otpChallenges[idx] = { ...challenge, consumedAt: input.now };
      let user = [...users.values()].find((u) => u.phone === input.e164Phone);
      if (user === undefined) {
        user = {
          id: randomUUID(),
          phone: input.e164Phone,
          role: 'LEARNER',
          status: 'ACTIVE',
          displayName: null,
          disciplineId: null,
          institutionId: null,
          freeMocksUsed: 0,
          freeTutorUsed: 0,
          dataSaverPref: false,
        };
        users.set(user.id, user);
      }
      const deviceId = randomUUID();
      devices.set(deviceId, { id: deviceId, userId: user.id });
      const userView: AuthenticatedUserView = {
        id: user.id,
        role: user.role,
        status: user.status,
        displayName: user.displayName,
        disciplineId: user.disciplineId,
        institutionId: user.institutionId,
        freeMocksUsed: user.freeMocksUsed,
        dataSaverPref: user.dataSaverPref,
        phone: user.phone,
      };
      return {
        user: userView,
        deviceId,
        sessionId: randomUUID(),
      };
    },
  };

  const catalogRepo: CatalogRepository = {
    async listDisciplines() {
      return [
        {
          id: DISCIPLINE_ID,
          code: 'CS',
          name: 'Computer Science',
          amharicName: 'ኮምፒውተር ሳይንስ',
          isLaunched: true,
          examQuestionCount: 100,
          examDurationMinutes: 120,
          permittedAidsJson: { scratchpad: true },
        },
      ];
    },
    async listInstitutions() {
      return [
        {
          id: INSTITUTION_ID,
          name: 'Addis Ababa University',
          shortCode: 'AAU',
          type: 'PUBLIC' as InstitutionType,
          region: 'Addis Ababa',
          isActive: true,
        },
      ];
    },
    async listProducts() {
      return {
        products: [
          {
            id: PRODUCT_ID,
            code: 'CS-2026-SEASON-PASS',
            name: 'Computer Science Season Pass',
            type: 'SEASON_PASS' as ProductType,
            disciplineId: DISCIPLINE_ID,
            examSittingId: SITTING_ID,
            isActive: true,
            price: {
              priceVersionId: PRICE_VERSION_ID,
              currency: CURRENCY_ETB,
              amountMinor: 29_900,
              taxMinor: 3_900,
              isTaxInclusive: true,
              effectiveFrom: passValidFrom.toISOString(),
              effectiveUntil: null,
            },
          },
        ],
        sittings: [
          {
            id: SITTING_ID,
            code: '2026-JUNE',
            label: '2026 June Exit Exam Sitting',
            examWindowStart: '2026-06-15T06:00:00.000Z',
            examWindowEnd: '2026-06-30T18:00:00.000Z',
            passValidFrom: passValidFrom.toISOString(),
            passValidUntil: passValidUntil.toISOString(),
            passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
            isActive: true,
          },
        ],
      };
    },
  };

  const profileRepo: ProfileRepository = {
    async findDisciplineById(id: string) {
      return id === DISCIPLINE_ID ? { id, isLaunched: true } : null;
    },
    async findInstitutionById(id: string) {
      return id === INSTITUTION_ID ? { id, isActive: true } : null;
    },
    async updateLearnerProfile(userId, data) {
      const user = users.get(userId);
      if (user === undefined) throw new AppError('NOT_FOUND', 'User not found');
      if (data.displayName !== undefined) user.displayName = data.displayName;
      if (data.disciplineId !== undefined) user.disciplineId = data.disciplineId;
      if (data.institutionId !== undefined) user.institutionId = data.institutionId;
      if (data.dataSaverPref !== undefined) user.dataSaverPref = data.dataSaverPref;
      return {
        id: user.id,
        role: user.role,
        status: user.status,
        displayName: user.displayName,
        disciplineId: user.disciplineId,
        institutionId: user.institutionId,
        freeMocksUsed: user.freeMocksUsed,
        dataSaverPref: user.dataSaverPref,
        phone: user.phone,
      };
    },
    async exportUserData(userId, now = new Date()) {
      const user = users.get(userId);
      if (user === undefined) throw new AppError('NOT_FOUND', 'User not found');
      return {
        exportedAt: now.toISOString(),
        profile: {
          id: user.id,
          role: user.role,
          status: user.status,
          displayName: user.displayName,
          disciplineId: user.disciplineId,
          institutionId: user.institutionId,
          freeMocksUsed: user.freeMocksUsed,
          dataSaverPref: user.dataSaverPref,
          phone: user.phone,
        },
        attempts: [],
        orders: [],
        entitlements: [],
      };
    },
    async eraseUserAccount(userId, confirmationE164Phone, now = new Date()) {
      const user = users.get(userId);
      if (user === undefined) throw new AppError('NOT_FOUND', 'User not found');
      if (user.phone !== confirmationE164Phone) {
        throw new AppError('VALIDATION_ERROR', 'Confirmation phone mismatch');
      }
      user.status = 'ERASED';
      return {
        ticketId: 'smoke-erasure-1',
        status: 'ERASED',
        erasedAt: now.toISOString(),
      };
    },
  };

  const entitlementRepo: EntitlementRepository = {
    async getMyEntitlements(userId: string) {
      const user = users.get(userId);
      if (user === undefined) throw new AppError('FORBIDDEN', 'Missing user');
      const active = entitlements
        .filter((e) => e.userId === userId && e.status === 'ACTIVE')
        .map((e) => ({
          id: e.id,
          examSittingId: e.examSittingId,
          examSittingCode: '2026-JUNE',
          examSittingLabel: '2026 June Exit Exam Sitting',
          passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
          sourceType: e.sourceType,
          sourceOrderId: e.sourceOrderId,
          status: e.status,
          validFrom: e.validFrom.toISOString(),
          validUntil: e.validUntil.toISOString(),
        }));
      return {
        active,
        expired: [],
        freeMocksRemaining: Math.max(0, FREE_LIFETIME_TIMED_MOCK_LIMIT - user.freeMocksUsed),
        freeTutorRemaining: Math.max(0, FREE_LIFETIME_WHOLE_PRACTICE_LIMIT - user.freeTutorUsed),
      };
    },
  };

  const examRepo: ExamRepository = {
    async listMockExams(input) {
      const user = users.get(input.userId);
      if (user === undefined) throw new AppError('NOT_FOUND', 'User not found');
      return {
        mocks: [...mockExams],
        freeMocksRemaining: Math.max(0, FREE_LIFETIME_TIMED_MOCK_LIMIT - user.freeMocksUsed),
        hasActivePass: hasActiveEntitlement(input.userId) !== undefined,
      };
    },
    async createAttempt(input) {
      const user = users.get(input.userId);
      if (user === undefined) throw new AppError('NOT_FOUND', 'User not found');
      const paid = hasActiveEntitlement(input.userId) !== undefined;
      if (input.mode === 'TUTOR' && !paid) {
        const mock = mockExams.find((m) => m.id === input.mockExamId);
        if (
          mock === undefined ||
          !mock.isFreeEligible ||
          user.freeTutorUsed >= FREE_LIFETIME_WHOLE_PRACTICE_LIMIT
        ) {
          throw new AppError('ENTITLEMENT_REQUIRED', 'Season Pass required');
        }
        user.freeTutorUsed += 1;
      }
      if (input.mode === 'TIMED' && !paid) {
        const mock = mockExams.find((m) => m.id === input.mockExamId);
        if (mock === undefined) throw new AppError('NOT_FOUND', 'Mock not found');
        if (!mock.isFreeEligible || user.freeMocksUsed >= FREE_LIFETIME_TIMED_MOCK_LIMIT) {
          throw new AppError('ENTITLEMENT_REQUIRED', 'Free mocks exhausted');
        }
        user.freeMocksUsed += 1;
      }
      const attemptId = randomUUID();
      const startedAt = new Date(fixedNow);
      const expiresAt =
        input.mode === 'TIMED' ? new Date(startedAt.getTime() + 60 * 60 * 1000) : null;
      attempts.set(attemptId, {
        id: attemptId,
        userId: input.userId,
        disciplineId: user.disciplineId ?? DISCIPLINE_ID,
        mockExamId: input.mockExamId ?? null,
        mode: input.mode,
        status: 'IN_PROGRESS',
        verificationStatus: 'VERIFIED_ONLINE',
        startedAt,
        expiresAt,
        submittedAt: null,
        scoreCorrect: null,
        scoreTotal: null,
        scorePercent: null,
        questionIds: [Q1_ID, Q2_ID],
        responses: new Map(),
      });
      return {
        attemptId,
        startedAt: startedAt.toISOString(),
        expiresAt: expiresAt?.toISOString() ?? null,
        mode: input.mode,
      };
    },
    async getAttemptItems(input) {
      const attempt = attempts.get(input.attemptId);
      if (attempt === undefined || attempt.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Attempt not found');
      }
      const items: AttemptDeliveryItem[] = attempt.questionIds.map((qId, index) => {
        const q = questionById.get(qId);
        if (q === undefined) throw new AppError('NOT_FOUND', 'Question not found');
        const saved = attempt.responses.get(qId);
        return {
          questionId: q.id,
          sortOrder: index + 1,
          blueprintModuleId: q.blueprintModuleId,
          versionNumber: q.versionNumber,
          stemMarkdown: q.stemMarkdown,
          stemRenderedHtml: null,
          mediaObjectKey: null,
          mediaAltText: null,
          selectedOptionId: saved?.selectedOptionId ?? null,
          isFlagged: saved?.isFlagged ?? false,
          options: q.options.map((opt) => ({
            id: opt.id,
            optionIndex: opt.optionIndex,
            label: opt.label,
            bodyMarkdown: opt.bodyMarkdown,
            bodyRenderedHtml: null,
          })),
        };
      });
      return {
        attemptId: attempt.id,
        mode: attempt.mode,
        status: attempt.status,
        totalCount: items.length,
        offset: input.offset,
        limit: input.limit,
        items,
      };
    },
    async saveAttemptResponses(input) {
      const attempt = attempts.get(input.attemptId);
      if (attempt === undefined || attempt.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Attempt not found');
      }
      for (const item of input.responses) {
        const q = questionById.get(item.questionId);
        if (q === undefined) throw new AppError('NOT_FOUND', 'Question not found');
        const correctOpt = q.options.find((o) => o.isCorrect);
        attempt.responses.set(item.questionId, {
          selectedOptionId: item.selectedOptionId,
          isFlagged: item.isFlagged,
          timeSpentSeconds: item.timeSpentSeconds,
          isCorrect:
            item.selectedOptionId !== null ? item.selectedOptionId === correctOpt?.id : null,
        });
      }
      return { savedCount: input.responses.length, serverTime: fixedNow.toISOString() };
    },
    async submitAttempt(input) {
      const attempt = attempts.get(input.attemptId);
      if (attempt === undefined || attempt.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Attempt not found');
      }
      let scoreCorrect = 0;
      for (const qId of attempt.questionIds) {
        const q = questionById.get(qId);
        if (q === undefined) throw new AppError('NOT_FOUND', 'Question not found');
        const saved = attempt.responses.get(qId);
        const correctOpt = q.options.find((o) => o.isCorrect);
        if (saved?.selectedOptionId !== null && saved?.selectedOptionId === correctOpt?.id) {
          scoreCorrect += 1;
        }
        if (saved?.selectedOptionId !== null && saved?.selectedOptionId !== undefined) {
          const prev = mastery.get(q.blueprintModuleId) ?? {
            blueprintModuleId: q.blueprintModuleId,
            answeredCount: 0,
            correctCount: 0,
            includesOffline: false,
          };
          prev.answeredCount += 1;
          if (saved.selectedOptionId === correctOpt?.id) prev.correctCount += 1;
          mastery.set(q.blueprintModuleId, prev);
        }
      }
      const scoreTotal = attempt.questionIds.length;
      const scorePercent = Math.round((scoreCorrect / scoreTotal) * 100);
      attempt.status = 'SUBMITTED';
      attempt.submittedAt = fixedNow;
      attempt.scoreCorrect = scoreCorrect;
      attempt.scoreTotal = scoreTotal;
      attempt.scorePercent = scorePercent;
      return {
        attemptId: attempt.id,
        status: attempt.status,
        scoreCorrect,
        scoreTotal,
        scorePercent,
        passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
        passed: scorePercent >= DEFAULT_PASS_MARK_PERCENT,
      };
    },
    async getAttemptResult(input) {
      const attempt = attempts.get(input.attemptId);
      if (attempt === undefined || attempt.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Attempt not found');
      }
      const itemsWithRationales: AttemptReviewItem[] = attempt.questionIds.map((qId, idx) => {
        const q = questionById.get(qId);
        if (q === undefined) throw new AppError('NOT_FOUND', 'Question not found');
        const saved = attempt.responses.get(qId);
        const correctOpt = q.options.find((o) => o.isCorrect);
        if (correctOpt === undefined)
          throw new AppError('INTERNAL_ERROR', 'Missing correct option');
        const isCorrect = saved?.selectedOptionId === correctOpt.id;
        return {
          questionId: q.id,
          sortOrder: idx + 1,
          blueprintModuleId: q.blueprintModuleId,
          versionNumber: q.versionNumber,
          stemMarkdown: q.stemMarkdown,
          stemRenderedHtml: null,
          mediaObjectKey: null,
          mediaAltText: null,
          selectedOptionId: saved?.selectedOptionId ?? null,
          correctOptionId: correctOpt.id,
          isCorrect,
          isFlagged: saved?.isFlagged ?? false,
          timeSpentSeconds: saved?.timeSpentSeconds ?? 0,
          options: q.options.map((o) => ({
            id: o.id,
            optionIndex: o.optionIndex,
            label: o.label,
            bodyMarkdown: o.bodyMarkdown,
            bodyRenderedHtml: null,
            isCorrect: o.isCorrect,
          })),
          explanation: {
            rationaleMarkdown: q.rationaleMarkdown,
            rationaleHtml: null,
            amharicConceptNotes: null,
          },
        };
      });
      const moduleBreakdown: ModuleBreakdownItem[] = itemsWithRationales.map((item) => {
        const meta = moduleMeta.get(item.blueprintModuleId);
        if (meta === undefined) throw new AppError('NOT_FOUND', 'Module not found');
        return {
          blueprintModuleId: item.blueprintModuleId,
          code: meta.code,
          title: meta.title,
          amharicTitle: null,
          totalCount: 1,
          correctCount: item.isCorrect ? 1 : 0,
          accuracyPercent: item.isCorrect ? 100 : 0,
        };
      });
      const scorePercent = attempt.scorePercent ?? 0;
      return {
        attempt: {
          id: attempt.id,
          mode: attempt.mode,
          status: attempt.status,
          verificationStatus: attempt.verificationStatus,
          startedAt: attempt.startedAt.toISOString(),
          expiresAt: attempt.expiresAt?.toISOString() ?? null,
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          scoreCorrect: attempt.scoreCorrect ?? 0,
          scoreTotal: attempt.scoreTotal ?? 0,
          scorePercent,
        },
        passed: scorePercent >= DEFAULT_PASS_MARK_PERCENT,
        passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
        moduleBreakdown,
        itemsWithRationales,
      };
    },
  };

  const orderRepo: OrderRepository = {
    async createOrder(input) {
      const id = randomUUID();
      const expiresAt = new Date(input.now.getTime() + 24 * 60 * 60 * 1000);
      const order: SmokeOrder = {
        id,
        userId: input.userId,
        productId: input.productId,
        priceVersionId: PRICE_VERSION_ID,
        quantity: input.quantity,
        currency: CURRENCY_ETB,
        totalAmountMinor: 29_900 * input.quantity,
        taxAmountMinor: 3_900 * input.quantity,
        idempotencyKey: input.idempotencyKey,
        status: 'PENDING',
        paidAt: null,
        expiresAt,
        createdAt: input.now,
      };
      orders.set(id, order);
      return {
        orderId: order.id,
        productId: order.productId,
        priceVersionId: order.priceVersionId,
        quantity: order.quantity,
        status: order.status,
        totalAmountMinor: order.totalAmountMinor,
        taxAmountMinor: order.taxAmountMinor,
        currency: order.currency,
        expiresAt: order.expiresAt.toISOString(),
        createdAt: order.createdAt.toISOString(),
      };
    },
    async getOrderById(input) {
      const order = orders.get(input.orderId);
      if (order === undefined || order.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Order not found');
      }
      const payment = [...payments.values()].find((p) => p.orderId === order.id);
      const ent = entitlements.find((e) => e.sourceOrderId === order.id);
      return {
        orderId: order.id,
        productId: order.productId,
        productName: 'Computer Science Season Pass',
        status: order.status,
        totalAmountMinor: order.totalAmountMinor,
        currency: order.currency,
        txRef: payment?.txRef ?? null,
        paymentStatus: payment?.status ?? null,
        entitlementStatus: ent?.status ?? null,
        entitlementValidUntil: ent?.validUntil.toISOString() ?? null,
        paidAt: order.paidAt?.toISOString() ?? null,
        expiresAt: order.expiresAt.toISOString(),
        createdAt: order.createdAt.toISOString(),
      };
    },
    async listMyOrders(input) {
      const userOrders = [...orders.values()].filter((o) => o.userId === input.userId);
      return {
        orders: userOrders.map((o) => {
          const payment = [...payments.values()].find((p) => p.orderId === o.id);
          return {
            orderId: o.id,
            productId: o.productId,
            productName: 'Computer Science Season Pass',
            status: o.status,
            totalAmountMinor: o.totalAmountMinor,
            currency: o.currency,
            txRef: payment?.txRef ?? null,
            paymentStatus: payment?.status ?? null,
            paidAt: o.paidAt?.toISOString() ?? null,
            expiresAt: o.expiresAt.toISOString(),
            createdAt: o.createdAt.toISOString(),
          };
        }),
        nextCursor: null,
      };
    },
  };

  const paymentRepo: PaymentRepository = {
    async reservePaymentAttempt(input) {
      const order = orders.get(input.orderId);
      if (order === undefined || order.userId !== input.userId) {
        throw new AppError('NOT_FOUND', 'Order not found');
      }
      const paymentId = randomUUID();
      const txRef = `EP-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
      payments.set(txRef, {
        id: paymentId,
        orderId: order.id,
        txRef,
        checkoutUrl: null,
        status: 'INITIATED',
        providerRef: null,
        paymentChannel: null,
        verifiedAmountMinor: null,
        verifiedAt: null,
        createdAt: input.now,
      });
      return {
        kind: 'created',
        paymentId,
        txRef,
        expectedAmountMinor: order.totalAmountMinor,
        currency: CURRENCY_ETB,
        productName: 'Computer Science Season Pass',
        customerFirstName: 'Abebe',
        customerLastName: 'Kebede',
        phoneNumber: users.get(input.userId)?.phone,
      };
    },
    async saveCheckoutUrl(paymentId, checkoutUrl) {
      const payment = [...payments.values()].find((p) => p.id === paymentId);
      if (payment === undefined) throw new AppError('NOT_FOUND', 'Payment not found');
      payment.checkoutUrl = checkoutUrl;
      return {
        txRef: payment.txRef,
        checkoutUrl,
        paymentStatus: payment.status,
      };
    },
    async markPaymentInitFailed(paymentId) {
      const payment = [...payments.values()].find((p) => p.id === paymentId);
      if (payment !== undefined) payment.status = 'FAILED';
    },
    async findPaymentForVerification(txRef) {
      const payment = payments.get(txRef);
      if (payment === undefined) return null;
      const order = orders.get(payment.orderId);
      if (order === undefined) return null;
      return {
        paymentId: payment.id,
        orderId: order.id,
        userId: order.userId,
        txRef: payment.txRef,
        paymentStatus: payment.status,
        orderStatus: order.status,
        expectedAmountMinor: order.totalAmountMinor,
        currency: order.currency,
        productType: 'SEASON_PASS',
        examSittingId: SITTING_ID,
        passValidFrom,
        passValidUntil,
      };
    },
    async recordPaymentEvent() {
      return { eventId: randomUUID() };
    },
    async markPaymentEventProcessed() {
      return;
    },
    async activateVerifiedPayment(input) {
      const order = orders.get(input.orderId);
      const payment = [...payments.values()].find((p) => p.id === input.paymentId);
      if (order === undefined || payment === undefined) {
        return { outcome: 'order_not_pending' };
      }
      if (order.status === 'PAID') {
        return { outcome: 'already_processed' };
      }
      order.status = 'PAID';
      order.paidAt = input.now;
      payment.status = 'VERIFIED_PAID';
      payment.verifiedAmountMinor = input.verifiedAmountMinor;
      payment.providerRef = input.providerRef ?? null;
      payment.paymentChannel = input.paymentChannel ?? null;
      payment.verifiedAt = input.now;

      const entitlementId = randomUUID();
      entitlements.push({
        id: entitlementId,
        userId: input.userId,
        examSittingId: input.examSittingId,
        sourceType: 'DIRECT_ORDER',
        sourceOrderId: order.id,
        status: 'ACTIVE',
        validFrom: input.passValidFrom,
        validUntil: input.passValidUntil,
      });
      return { outcome: 'activated', entitlementId };
    },
    async markVerificationFailed() {
      return true;
    },
    async markOrderDisputed() {
      return true;
    },
  };

  const offlinePackRepo: OfflinePackRepository = {
    async listPacksForEntitledUser(input) {
      if (hasActiveEntitlement(input.userId) === undefined) {
        throw new AppError('ENTITLEMENT_REQUIRED', 'Season Pass required');
      }
      return {
        packs: packs.map((p) => ({
          id: p.id,
          disciplineId: p.disciplineId,
          packVersion: p.packVersion,
          objectKey: p.objectKey,
          sha256Checksum: p.sha256Checksum,
          sizeBytes: p.sizeBytes,
          questionCount: p.questionCount,
          createdAt: p.createdAt.toISOString(),
        })),
      };
    },
    async issuePackLease(input) {
      const ent = hasActiveEntitlement(input.userId);
      if (ent === undefined) {
        throw new AppError('ENTITLEMENT_REQUIRED', 'Season Pass required');
      }
      const pack = packs.find((p) => p.id === input.packId);
      if (pack === undefined) throw new AppError('NOT_FOUND', 'Pack not found');
      const leaseExpiry = new Date(
        Math.min(input.now.getTime() + MAX_OFFLINE_LEASE_TTL_MS, ent.validUntil.getTime()),
      );
      const expiresAtIso = leaseExpiry.toISOString();
      const cek = derivePackCek(input.masterKey, {
        packId: pack.id,
        disciplineId: pack.disciplineId,
        packVersion: pack.packVersion,
      });
      const wrappedCek = wrapCekForDevice({
        packCek: cek,
        userId: input.userId,
        deviceId: input.deviceId,
        deviceFingerprint: 'smoke-pixel-android-10',
        packId: pack.id,
        expiresAt: expiresAtIso,
      });
      return {
        leaseId: randomUUID(),
        wrappedCek,
        expiresAt: expiresAtIso,
        serverUtc: input.now.toISOString(),
        entitlementValidUntil: ent.validUntil.toISOString(),
      };
    },
    async getPackDownloadMetaForEntitledUser(input) {
      if (hasActiveEntitlement(input.userId) === undefined) {
        throw new AppError('ENTITLEMENT_REQUIRED', 'Season Pass required');
      }
      const pack = packs.find((p) => p.id === input.packId);
      if (pack === undefined) throw new AppError('NOT_FOUND', 'Pack not found');
      return {
        packId: pack.id,
        objectKey: pack.objectKey,
        sha256Checksum: pack.sha256Checksum,
        sizeBytes: pack.sizeBytes,
      };
    },
    async assertDisciplineExists(disciplineId) {
      return { id: disciplineId };
    },
    async recordBuildRequestedAudit() {
      return;
    },
    async loadPackBuildSource(disciplineId) {
      return {
        disciplineId,
        disciplineCode: 'CS',
        disciplineName: 'Computer Science',
        nextPackVersion: packs.length + 1,
        blueprint: {
          id: BLUEPRINT_ID,
          versionNumber: 1,
          modules: [
            {
              id: MODULE_A_ID,
              code: 'MOD_A',
              title: 'Algorithms',
              amharicTitle: null,
              weightPercent: 50,
              sortOrder: 1,
            },
            {
              id: MODULE_B_ID,
              code: 'MOD_B',
              title: 'Databases',
              amharicTitle: null,
              weightPercent: 50,
              sortOrder: 2,
            },
          ],
        },
        mockExams: mockExams.map((m) => ({
          id: m.id,
          blueprintId: m.blueprintId,
          title: m.title,
          isFreeEligible: m.isFreeEligible,
          durationMinutes: m.durationMinutes,
          questionCount: m.questionCount,
          items: [
            { questionId: Q1_ID, sortOrder: 1 },
            { questionId: Q2_ID, sortOrder: 2 },
          ],
        })),
        questions: questions.map((q) => ({
          id: q.id,
          blueprintModuleId: q.blueprintModuleId,
          versionNumber: q.versionNumber,
          stemMarkdown: q.stemMarkdown,
          stemRenderedHtml: null,
          mediaObjectKey: null,
          mediaAltText: null,
          options: q.options.map((o) => ({
            id: o.id,
            optionIndex: o.optionIndex,
            label: o.label,
            bodyMarkdown: o.bodyMarkdown,
            bodyRenderedHtml: null,
            isCorrect: o.isCorrect,
          })),
          explanation: {
            rationaleMarkdown: q.rationaleMarkdown,
            rationaleHtml: null,
            amharicConceptNotes: null,
          },
        })),
      };
    },
    async recordBuiltPack(input) {
      const record: SmokePack = {
        id: input.packId,
        disciplineId: input.disciplineId,
        packVersion: input.packVersion,
        objectKey: input.objectKey,
        sha256Checksum: input.sha256Checksum,
        sizeBytes: input.sizeBytes,
        questionCount: input.questionCount,
        createdAt: fixedNow,
      };
      packs.push(record);
      return {
        packId: record.id,
        disciplineId: record.disciplineId,
        packVersion: record.packVersion,
        objectKey: record.objectKey,
        sha256Checksum: record.sha256Checksum,
        sizeBytes: record.sizeBytes,
        questionCount: record.questionCount,
        createdAt: record.createdAt.toISOString(),
      };
    },
  };

  const syncRepo: SyncRepository = {
    async syncAttemptEvents(input) {
      if (hasActiveEntitlement(input.userId) === undefined) {
        throw new AppError('ENTITLEMENT_REQUIRED', 'Season Pass required');
      }
      const ackedIds: string[] = [];
      const sorted = [...input.events].sort((a, b) => {
        const order: Record<SyncAttemptEventInput['eventType'], number> = {
          ATTEMPT_STARTED: 0,
          RESPONSE_SAVED: 1,
          ATTEMPT_SUBMITTED: 2,
        };
        return order[a.eventType] - order[b.eventType];
      });

      for (const ev of sorted) {
        const dedupeKey = `${input.deviceId}:${ev.clientEventId}`;
        if (syncSeenEvents.has(dedupeKey)) {
          ackedIds.push(ev.clientEventId);
          continue;
        }
        syncSeenEvents.add(dedupeKey);
        if (ev.eventType === 'ATTEMPT_STARTED') {
          const mode = ev.payload['mode'] === 'TUTOR' ? 'TUTOR' : 'TIMED';
          attempts.set(ev.attemptId, {
            id: ev.attemptId,
            userId: input.userId,
            disciplineId: DISCIPLINE_ID,
            mockExamId:
              typeof ev.payload['mockExamId'] === 'string' ? ev.payload['mockExamId'] : null,
            mode,
            status: 'IN_PROGRESS',
            verificationStatus: 'UNVERIFIED_OFFLINE',
            startedAt: ev.clientOccurredAt,
            expiresAt: null,
            submittedAt: null,
            scoreCorrect: null,
            scoreTotal: null,
            scorePercent: null,
            questionIds: [Q1_ID, Q2_ID],
            responses: new Map(),
          });
        } else if (ev.eventType === 'RESPONSE_SAVED') {
          const attempt = attempts.get(ev.attemptId);
          const qId = String(ev.payload['questionId']);
          const selected =
            typeof ev.payload['selectedOptionId'] === 'string'
              ? ev.payload['selectedOptionId']
              : null;
          if (attempt !== undefined) {
            attempt.responses.set(qId, {
              selectedOptionId: selected,
              isFlagged: Boolean(ev.payload['isFlagged']),
              timeSpentSeconds: Number(ev.payload['timeSpentSeconds'] ?? 0),
              isCorrect: null,
            });
          }
        } else if (ev.eventType === 'ATTEMPT_SUBMITTED') {
          const attempt = attempts.get(ev.attemptId);
          if (attempt !== undefined && attempt.status === 'IN_PROGRESS') {
            let correct = 0;
            let total = 0;
            for (const [qId, resp] of attempt.responses.entries()) {
              const q = questionById.get(qId);
              if (q === undefined) continue;
              total += 1;
              const rightOpt = q.options.find((o) => o.isCorrect);
              const isCorrect = resp.selectedOptionId === rightOpt?.id;
              if (isCorrect) correct += 1;
              const prev = mastery.get(q.blueprintModuleId) ?? {
                blueprintModuleId: q.blueprintModuleId,
                answeredCount: 0,
                correctCount: 0,
                includesOffline: false,
              };
              prev.answeredCount += 1;
              if (isCorrect) prev.correctCount += 1;
              prev.includesOffline = true;
              mastery.set(q.blueprintModuleId, prev);
            }
            attempt.status = 'SUBMITTED';
            attempt.submittedAt = ev.clientOccurredAt;
            attempt.scoreCorrect = correct;
            attempt.scoreTotal = total;
            attempt.scorePercent = total > 0 ? Math.round((correct / total) * 100) : 0;
          }
        }
        ackedIds.push(ev.clientEventId);
      }

      return { ackedIds, rejected: [] };
    },
  };

  const readinessRepo: ReadinessRepository = {
    async getMyReadiness(input) {
      const completedMocksCount = [...attempts.values()].filter(
        (a) =>
          a.userId === input.userId &&
          a.mode === 'TIMED' &&
          (a.status === 'SUBMITTED' || a.status === 'EXPIRED_SUBMITTED'),
      ).length;
      const modA = mastery.get(MODULE_A_ID);
      const modB = mastery.get(MODULE_B_ID);
      const computed = computeBlueprintReadiness({
        modules: [
          {
            blueprintModuleId: MODULE_A_ID,
            code: 'MOD_A',
            title: 'Algorithms',
            amharicTitle: null,
            weightPercent: 50,
            sortOrder: 1,
            answeredCount: modA?.answeredCount ?? 0,
            correctCount: modA?.correctCount ?? 0,
            includesOffline: modA?.includesOffline ?? false,
          },
          {
            blueprintModuleId: MODULE_B_ID,
            code: 'MOD_B',
            title: 'Databases',
            amharicTitle: null,
            weightPercent: 50,
            sortOrder: 2,
            answeredCount: modB?.answeredCount ?? 0,
            correctCount: modB?.correctCount ?? 0,
            includesOffline: modB?.includesOffline ?? false,
          },
        ],
        completedMocksCount,
        passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
      });
      return {
        disciplineId: DISCIPLINE_ID,
        blueprintId: BLUEPRINT_ID,
        band: computed.band as ReadinessBand,
        minimumSampleMet: computed.minimumSampleMet,
        completedMocksCount: computed.completedMocksCount,
        totalAnsweredCount: computed.totalAnsweredCount,
        passMarkPercent: DEFAULT_PASS_MARK_PERCENT,
        topWeakModules: computed.topWeakModules,
        modules: computed.modules,
        methodSummary: computed.methodSummary,
        includesOffline: computed.includesOffline,
        computedAt: fixedNow.toISOString(),
      };
    },
  };

  const chapaGateway = createChapaHttpGateway({
    secretKey: config.chapaSecretKey ?? 'CHASECK_TEST_SMOKE_ONLY',
    baseUrl: config.chapaBaseUrl,
    fetchImpl: async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/transaction/initialize')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { tx_ref: string };
        return new Response(
          JSON.stringify({
            message: 'Hosted Link',
            status: 'success',
            data: {
              checkout_url: `https://checkout.chapa.co/checkout/payment/${parsed.tx_ref}`,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('/transaction/verify/')) {
        chapaVerifyCalls += 1;
        const txRef = urlStr.split('/transaction/verify/')[1] ?? '';
        const payment = payments.get(txRef);
        const order = payment !== undefined ? orders.get(payment.orderId) : undefined;
        return new Response(
          JSON.stringify({
            message: 'Payment details',
            status: 'success',
            data: {
              tx_ref: txRef,
              status: 'success',
              amount: ((order?.totalAmountMinor ?? 29_900) / 100).toFixed(2),
              currency: CURRENCY_ETB,
              reference: 'CHAPA_SANDBOX_REF_01',
              method: 'telebirr',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    },
  });

  const offlinePackService = createOfflinePackService({
    repository: offlinePackRepo,
    objectStore: createInMemoryOfflinePackObjectStore(),
    masterKey: OFFLINE_MASTER_KEY,
    now: () => fixedNow,
  });

  const appPromise = buildApp({
    config,
    checkDbHealth: async () => true,
    tokenService,
    otpService: createOtpChallengeService({
      repository: otpRepo,
      smsGateway: createMockSmsGateway({
        onSend: (msg) => {
          latestOtpCode = msg.code;
        },
      }),
      emailGateway: createMockEmailGateway({
        onSend: (msg) => {
          latestOtpCode = msg.code;
        },
      }),
      otpHashPepper: config.otpHashPepper,
    }),
    otpVerifyService: createOtpVerifyService({
      otpRepository: otpRepo,
      authSessionRepository: authRepo,
      tokenService,
      otpHashPepper: config.otpHashPepper,
    }),
    catalogService: createCatalogService({
      repository: catalogRepo,
      otpHashPepper: config.otpHashPepper,
    }),
    profileService: createProfileService({ repository: profileRepo }),
    entitlementService: createEntitlementService({
      repository: entitlementRepo,
      now: () => fixedNow,
    }),
    examService: createExamService({ repository: examRepo, now: () => fixedNow }),
    orderService: createOrderService({ repository: orderRepo, now: () => fixedNow }),
    paymentService: createPaymentService({
      repository: paymentRepo,
      chapaGateway,
      allowedReturnOrigins: config.corsAllowedOrigins,
      chapaWebhookSecret: CHAPA_WEBHOOK_SECRET,
      now: () => fixedNow,
    }),
    offlinePackService,
    syncService: createSyncService({ repository: syncRepo, now: () => fixedNow }),
    readinessService: createReadinessService({
      repository: readinessRepo,
      now: () => fixedNow,
    }),
  });

  return {
    appPromise,
    getLatestOtpCode: () => latestOtpCode,
    getChapaVerifyCalls: () => chapaVerifyCalls,
    offlinePackService,
  };
}

test('P8-02 end-to-end learner flow: OTP login -> free timed mock and full-practice trial -> paywall -> Chapa sandbox verify -> offline pack & sync -> readiness', async () => {
  const harness = createSmokeHarness();
  const app = await harness.appPromise;

  try {
    // 1. Health & public catalog
    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(healthRes.statusCode, 200);

    // 2. OTP Login
    const otpReqRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '0911234567', email: 'smoke.student@gmail.com', consentAccepted: true },
    });
    assert.equal(otpReqRes.statusCode, 202);
    const emailChallengeId = otpReqRes.json<{ challengeId: string }>().challengeId;
    const emailCode = harness.getLatestOtpCode();
    assert.ok(emailCode !== undefined && /^\d{6}$/.test(emailCode));

    const emailVerifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify-email',
      payload: {
        challengeId: emailChallengeId,
        code: emailCode,
      },
    });
    assert.equal(emailVerifyRes.statusCode, 200);

    const phoneReqRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: {
        phone: '0911234567',
        email: 'smoke.student@gmail.com',
        purpose: 'signup_phone',
        consentAccepted: true,
      },
    });
    assert.equal(phoneReqRes.statusCode, 202);
    const { challengeId } = phoneReqRes.json<{ challengeId: string }>();
    const otpCode = harness.getLatestOtpCode();
    assert.ok(otpCode !== undefined && /^\d{6}$/.test(otpCode));

    const otpVerifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: {
        challengeId,
        code: otpCode,
        deviceFingerprint: 'smoke-pixel-android-10',
        platformLabel: 'Android Chrome 360x800',
      },
    });
    assert.equal(otpVerifyRes.statusCode, 200);
    const authBody = otpVerifyRes.json<{
      accessToken: string;
      user: { id: string };
    }>();
    const accessToken = authBody.accessToken;
    const userId = authBody.user.id;
    const payloadSegment = accessToken.split('.')[1] ?? '';
    const jwtClaims = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8')) as {
      deviceId: string;
    };
    const deviceId = jwtClaims.deviceId;
    const authHeaders = { authorization: `Bearer ${accessToken}` };

    // 3. Onboarding profile setup
    const profileRes = await app.inject({
      method: 'PATCH',
      url: '/v1/me/profile',
      headers: authHeaders,
      payload: {
        displayName: 'Abebe Kebede',
        disciplineId: DISCIPLINE_ID,
        institutionId: INSTITUTION_ID,
        dataSaverPref: true,
      },
    });
    assert.equal(profileRes.statusCode, 200);

    // 4. Free Mock #1 (TIMED) -> Passed (100% >= 50%)
    const start1 = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: authHeaders,
      payload: { mode: 'TIMED', mockExamId: MOCK_1_ID },
    });
    assert.equal(start1.statusCode, 201);
    const attempt1Id = start1.json<{ attemptId: string }>().attemptId;

    const items1 = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attempt1Id}/items?offset=0&limit=10`,
      headers: authHeaders,
    });
    assert.equal(items1.statusCode, 200);
    const delivery1 = items1.json<{
      items: Array<{ options: Array<{ isCorrect?: boolean }> }>;
    }>();
    // Answer keys must NEVER be leaked during TIMED mode
    for (const item of delivery1.items) {
      for (const opt of item.options) {
        assert.equal(opt.isCorrect, undefined);
      }
    }

    const save1 = await app.inject({
      method: 'PUT',
      url: `/v1/exams/attempts/${attempt1Id}/responses`,
      headers: authHeaders,
      payload: {
        responses: [
          {
            questionId: Q1_ID,
            selectedOptionId: Q1_OPT_A_ID,
            isFlagged: false,
            timeSpentSeconds: 20,
          },
          {
            questionId: Q2_ID,
            selectedOptionId: Q2_OPT_B_ID,
            isFlagged: true,
            timeSpentSeconds: 25,
          },
        ],
      },
    });
    assert.equal(save1.statusCode, 200);

    const submit1 = await app.inject({
      method: 'POST',
      url: `/v1/exams/attempts/${attempt1Id}/submit`,
      headers: authHeaders,
    });
    assert.equal(submit1.statusCode, 200);
    const submit1Body = submit1.json<{ scorePercent: number; passed: boolean }>();
    assert.equal(submit1Body.scorePercent, 100);
    assert.equal(submit1Body.passed, true);

    const review1 = await app.inject({
      method: 'GET',
      url: `/v1/exams/attempts/${attempt1Id}/result`,
      headers: authHeaders,
    });
    assert.equal(review1.statusCode, 200);
    assert.equal(review1.json<{ passed: boolean }>().passed, true);

    // 5. One full mock is free in Practice Mode.
    const practiceTrial = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: authHeaders,
      payload: { mode: 'TUTOR', mockExamId: MOCK_2_ID },
    });
    assert.equal(practiceTrial.statusCode, 201);

    // Topic practice and another full mock practice require a Season Pass.
    const blockedPractice = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: authHeaders,
      payload: { mode: 'TUTOR', mockExamId: MOCK_1_ID },
    });
    assert.equal(blockedPractice.statusCode, 403);
    assert.equal(
      blockedPractice.json<{ error: { code: string } }>().error.code,
      'ENTITLEMENT_REQUIRED',
    );

    // 6. The second timed mock also requires a Season Pass.
    const blocked2 = await app.inject({
      method: 'POST',
      url: '/v1/exams/attempts',
      headers: authHeaders,
      payload: { mode: 'TIMED', mockExamId: MOCK_2_ID },
    });
    assert.equal(blocked2.statusCode, 403);
    assert.equal(blocked2.json<{ error: { code: string } }>().error.code, 'ENTITLEMENT_REQUIRED');

    // 7. Chapa Sandbox Checkout + Signed Webhook + Server-side Verify-Before-Activate
    const productsRes = await app.inject({ method: 'GET', url: '/v1/catalog/products' });
    assert.equal(productsRes.statusCode, 200);
    const seasonPassId = productsRes.json<{ products: Array<{ id: string }> }>().products[0]?.id;
    assert.ok(seasonPassId !== undefined);

    const orderRes = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...authHeaders, 'idempotency-key': randomUUID() },
      payload: { productId: seasonPassId, quantity: 1, totalAmountMinor: 1 }, // tampered amount ignored
    });
    assert.equal(orderRes.statusCode, 201);
    const orderBody = orderRes.json<{ orderId: string; totalAmountMinor: number }>();
    assert.equal(orderBody.totalAmountMinor, 29_900);

    const initRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/initialize',
      headers: authHeaders,
      payload: {
        orderId: orderBody.orderId,
        returnUrl: `https://staging.exitpass.et/checkout/status?orderId=${orderBody.orderId}`,
      },
    });
    assert.equal(initRes.statusCode, 200);
    const { txRef, checkoutUrl } = initRes.json<{ txRef: string; checkoutUrl: string }>();
    assert.ok(checkoutUrl.startsWith('https://checkout.chapa.co/'));

    const webhookBody = JSON.stringify({ event: 'charge.success', tx_ref: txRef });
    const sig = createHmac('sha256', CHAPA_WEBHOOK_SECRET)
      .update(webhookBody, 'utf8')
      .digest('hex');
    const webhookRes = await app.inject({
      method: 'POST',
      url: '/v1/payments/chapa/webhook',
      headers: {
        'content-type': 'application/json',
        'chapa-signature': sig,
      },
      payload: webhookBody,
    });
    assert.equal(webhookRes.statusCode, 200);
    assert.equal(harness.getChapaVerifyCalls(), 1);

    const orderStatusRes = await app.inject({
      method: 'GET',
      url: `/v1/orders/${orderBody.orderId}`,
      headers: authHeaders,
    });
    assert.equal(orderStatusRes.statusCode, 200);
    const orderDetail = orderStatusRes.json<{ status: string; entitlementStatus: string }>();
    assert.equal(orderDetail.status, 'PAID');
    assert.equal(orderDetail.entitlementStatus, 'ACTIVE');

    // 8. Paid Offline Pack Download (EPPK v1 AES-GCM-256) + Lease + Client Decryption
    const builtPack = await harness.offlinePackService.buildPackForDiscipline({
      disciplineId: DISCIPLINE_ID,
    });

    const manifestRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs?disciplineId=${DISCIPLINE_ID}`,
      headers: authHeaders,
    });
    assert.equal(manifestRes.statusCode, 200);
    assert.equal(
      manifestRes.json<{ packs: Array<{ packId: string }> }>().packs[0]?.packId,
      builtPack.packId,
    );

    const leaseRes = await app.inject({
      method: 'POST',
      url: `/v1/offline/packs/${builtPack.packId}/lease`,
      headers: authHeaders,
      payload: { deviceId },
    });
    assert.equal(leaseRes.statusCode, 200);
    const leaseBody = leaseRes.json<{ wrappedCek: string; expiresAt: string }>();

    const downloadRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs/${builtPack.packId}/download`,
      headers: authHeaders,
    });
    assert.equal(downloadRes.statusCode, 200);
    const blob = downloadRes.rawPayload;
    assert.equal(blob.subarray(0, 4).toString('ascii'), 'EPPK');

    const cek = unwrapCekForDevice({
      wrappedCek: leaseBody.wrappedCek,
      userId,
      deviceId,
      deviceFingerprint: 'smoke-pixel-android-10',
      packId: builtPack.packId,
      expiresAt: leaseBody.expiresAt,
    });
    assert.deepEqual(
      cek,
      derivePackCek(OFFLINE_MASTER_KEY, {
        packId: builtPack.packId,
        disciplineId: DISCIPLINE_ID,
        packVersion: builtPack.packVersion,
      }),
    );
    const decryptedPack = decryptOfflinePackPayload(blob, cek, {
      packId: builtPack.packId,
      disciplineId: DISCIPLINE_ID,
      packVersion: builtPack.packVersion,
    });
    assert.equal(decryptedPack.questions.length, 2);

    // 9. Offline Topic Practice & Offline Timed Attempt -> Idempotent Online Sync
    const offlineAttemptId = randomUUID();
    const syncEvents = [
      {
        clientEventId: randomUUID(),
        attemptId: offlineAttemptId,
        eventType: 'ATTEMPT_STARTED',
        payload: { disciplineId: DISCIPLINE_ID, mode: 'TUTOR', blueprintModuleId: MODULE_A_ID },
        clientOccurredAt: '2026-12-13T11:30:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId: offlineAttemptId,
        eventType: 'RESPONSE_SAVED',
        payload: {
          questionId: Q1_ID,
          questionVersion: 1,
          selectedOptionId: Q1_OPT_A_ID,
          isFlagged: false,
          timeSpentSeconds: 18,
        },
        clientOccurredAt: '2026-12-13T11:31:00.000Z',
      },
      {
        clientEventId: randomUUID(),
        attemptId: offlineAttemptId,
        eventType: 'ATTEMPT_SUBMITTED',
        payload: { status: 'SUBMITTED', submittedAt: '2026-12-13T11:32:00.000Z' },
        clientOccurredAt: '2026-12-13T11:32:00.000Z',
      },
    ];

    const syncRes1 = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      headers: authHeaders,
      payload: { deviceId, events: syncEvents },
    });
    assert.equal(syncRes1.statusCode, 200);
    assert.equal(syncRes1.json<{ ackedIds: string[]; rejected: unknown[] }>().ackedIds.length, 3);

    // Duplicate retry must be idempotent
    const syncRes2 = await app.inject({
      method: 'POST',
      url: '/v1/sync/attempts',
      headers: authHeaders,
      payload: { deviceId, events: syncEvents },
    });
    assert.equal(syncRes2.statusCode, 200);
    assert.equal(syncRes2.json<{ ackedIds: string[] }>().ackedIds.length, 3);

    // 10. Readiness reflects the completed timed mock and offline synced topic practice
    const readinessRes = await app.inject({
      method: 'GET',
      url: '/v1/readiness/me',
      headers: authHeaders,
    });
    assert.equal(readinessRes.statusCode, 200);
    const readiness = readinessRes.json<{
      band: string;
      completedMocksCount: number;
      totalAnsweredCount: number;
      includesOffline: boolean;
      modules: Array<{ code: string; includesOffline: boolean }>;
    }>();
    assert.equal(readiness.completedMocksCount, 1);
    assert.equal(readiness.totalAnsweredCount, 3);
    assert.equal(readiness.includesOffline, true);
    assert.ok(['NOT_YET', 'BORDERLINE', 'ON_TRACK'].includes(readiness.band));
  } finally {
    await app.close();
  }
});
