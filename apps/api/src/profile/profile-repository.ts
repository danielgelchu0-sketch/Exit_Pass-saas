import type {
  AttemptMode,
  AttemptStatus,
  EntitlementStatus,
  OrderStatus,
  PrismaClient,
  UserRole,
} from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import type { AuthenticatedUserView } from '../auth/auth-repository.ts';
import { isSingleOperatorAdminRole } from '../auth/auth-guard.ts';

export const DEFAULT_DISCIPLINE_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_SELF_SERVICE_DISCIPLINE_SWITCHES = 1;

export interface DisciplineLookup {
  readonly id: string;
  readonly isLaunched: boolean;
}

export interface InstitutionLookup {
  readonly id: string;
  readonly isActive: boolean;
}

export interface UpdateLearnerProfileData {
  readonly displayName?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly disciplineId?: string | undefined;
  readonly institutionId?: string | undefined;
  readonly dataSaverPref?: boolean | undefined;
}

export interface DisciplineSwitchEvaluationInput {
  readonly role: UserRole;
  readonly currentDisciplineId: string | null;
  readonly nextDisciplineId: string;
  readonly disciplineSelectedAt: Date | null;
  readonly disciplineSwitchesUsed: number;
  readonly attemptsInCurrentDiscipline: number;
  readonly now: Date;
}

export interface DisciplineSwitchOutcome {
  readonly kind: 'NO_CHANGE' | 'FIRST_SELECTION' | 'GRACE_FIX' | 'SWITCH_CONSUMED' | 'ADMIN_FREE';
  readonly disciplineSelectedAt: Date | null;
  readonly disciplineSwitchesUsed: number;
  readonly lastDisciplineSwitchAt?: Date | undefined;
}

/**
 * Evaluates whether a user may set or switch their active Exit_Pass department.
 * Learners get 1st-time free selection, unlimited typo fixes within 24h while having 0 attempts
 * in the current department, and 1 self-service switch afterward. Operators remain unrestricted.
 */
export function evaluateDisciplineSwitch(
  input: DisciplineSwitchEvaluationInput,
): DisciplineSwitchOutcome {
  if (input.nextDisciplineId === input.currentDisciplineId) {
    return {
      kind: 'NO_CHANGE',
      disciplineSelectedAt: input.disciplineSelectedAt,
      disciplineSwitchesUsed: input.disciplineSwitchesUsed,
    };
  }

  if (isSingleOperatorAdminRole(input.role)) {
    return {
      kind: 'ADMIN_FREE',
      disciplineSelectedAt: input.disciplineSelectedAt ?? input.now,
      disciplineSwitchesUsed: input.disciplineSwitchesUsed,
    };
  }

  if (input.currentDisciplineId === null) {
    return {
      kind: 'FIRST_SELECTION',
      disciplineSelectedAt: input.now,
      disciplineSwitchesUsed: input.disciplineSwitchesUsed,
    };
  }

  const inGraceWindow =
    input.disciplineSelectedAt !== null &&
    input.now.getTime() - input.disciplineSelectedAt.getTime() <=
      DEFAULT_DISCIPLINE_GRACE_WINDOW_MS;

  if (inGraceWindow && input.attemptsInCurrentDiscipline === 0) {
    return {
      kind: 'GRACE_FIX',
      disciplineSelectedAt: input.disciplineSelectedAt,
      disciplineSwitchesUsed: input.disciplineSwitchesUsed,
    };
  }

  if (input.disciplineSwitchesUsed >= MAX_SELF_SERVICE_DISCIPLINE_SWITCHES) {
    throw new AppError(
      'FORBIDDEN',
      'You have already used your department change. Message @Exit_pass on Telegram if you transferred departments.',
      {
        reason: 'DISCIPLINE_LOCKED',
        maxSwitches: MAX_SELF_SERVICE_DISCIPLINE_SWITCHES,
      },
    );
  }

  return {
    kind: 'SWITCH_CONSUMED',
    disciplineSelectedAt: input.now,
    disciplineSwitchesUsed: input.disciplineSwitchesUsed + 1,
    lastDisciplineSwitchAt: input.now,
  };
}

export interface UserDataExportPayload {
  readonly exportedAt: string;
  readonly profile: AuthenticatedUserView;
  readonly attempts: ReadonlyArray<{
    readonly id: string;
    readonly disciplineId: string;
    readonly mode: AttemptMode;
    readonly status: AttemptStatus;
    readonly startedAt: string;
    readonly submittedAt: string | null;
    readonly scoreCorrect: number | null;
    readonly scoreTotal: number | null;
    readonly scorePercent: number | null;
  }>;
  readonly orders: ReadonlyArray<{
    readonly id: string;
    readonly status: OrderStatus;
    readonly currency: string;
    readonly totalAmountMinor: number;
    readonly createdAt: string;
  }>;
  readonly entitlements: ReadonlyArray<{
    readonly id: string;
    readonly status: EntitlementStatus;
    readonly validFrom: string;
    readonly validUntil: string;
  }>;
}

export interface EraseUserAccountResult {
  readonly ticketId: string;
  readonly status: 'ERASED';
  readonly erasedAt: string;
}

export interface ProfileRepository {
  findDisciplineById(id: string): Promise<DisciplineLookup | null>;
  findInstitutionById(id: string): Promise<InstitutionLookup | null>;
  updateLearnerProfile(
    userId: string,
    data: UpdateLearnerProfileData,
    now?: Date,
  ): Promise<AuthenticatedUserView>;
  exportUserData(userId: string, now?: Date): Promise<UserDataExportPayload>;
  eraseUserAccount(
    userId: string,
    confirmationE164Phone: string,
    now?: Date,
  ): Promise<EraseUserAccountResult>;
}

/** Prisma-backed repository for reading and updating learner profile preferences. */
export function createPrismaProfileRepository(
  prisma: Pick<
    PrismaClient,
    '$transaction' | 'discipline' | 'institution' | 'user' | 'attempt' | 'order' | 'entitlement'
  >,
): ProfileRepository {
  return {
    async findDisciplineById(id: string): Promise<DisciplineLookup | null> {
      return prisma.discipline.findUnique({
        where: { id },
        select: {
          id: true,
          isLaunched: true,
        },
      });
    },

    async findInstitutionById(id: string): Promise<InstitutionLookup | null> {
      return prisma.institution.findUnique({
        where: { id },
        select: {
          id: true,
          isActive: true,
        },
      });
    },

    async updateLearnerProfile(
      userId: string,
      data: UpdateLearnerProfileData,
      now: Date = new Date(),
    ): Promise<AuthenticatedUserView> {
      const existing = await prisma.user.findUnique({
        where: { id: userId },
        include: { phoneIdentity: true },
      });

      if (existing === null) {
        throw new AppError('NOT_FOUND', 'User profile not found');
      }
      if (existing.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }

      const updatePayload: {
        displayName?: string | null;
        email?: string | null;
        emailVerifiedAt?: Date | null;
        disciplineId?: string;
        disciplineSelectedAt?: Date | null;
        disciplineSwitchesUsed?: number;
        lastDisciplineSwitchAt?: Date;
        institutionId?: string;
        dataSaverPref?: boolean;
      } = {};

      if (data.displayName !== undefined) {
        updatePayload.displayName = data.displayName;
      }

      if (data.email !== undefined && data.email !== existing.email) {
        if (data.email !== null) {
          const emailOwner = await prisma.user.findUnique({
            where: { email: data.email },
            select: { id: true },
          });
          if (emailOwner !== null && emailOwner.id !== userId) {
            throw new AppError(
              'CONFLICT',
              'This email address is already linked to another Exit_Pass account.',
            );
          }
        }
        updatePayload.email = data.email;
        updatePayload.emailVerifiedAt = null;
      }

      if (data.disciplineId !== undefined && data.disciplineId !== existing.disciplineId) {
        const attemptsInCurrentDiscipline =
          existing.disciplineId === null
            ? 0
            : await prisma.attempt.count({
                where: {
                  userId,
                  disciplineId: existing.disciplineId,
                },
              });

        const outcome = evaluateDisciplineSwitch({
          role: existing.role,
          currentDisciplineId: existing.disciplineId,
          nextDisciplineId: data.disciplineId,
          disciplineSelectedAt: existing.disciplineSelectedAt,
          disciplineSwitchesUsed: existing.disciplineSwitchesUsed,
          attemptsInCurrentDiscipline,
          now,
        });

        updatePayload.disciplineId = data.disciplineId;
        updatePayload.disciplineSelectedAt = outcome.disciplineSelectedAt;
        updatePayload.disciplineSwitchesUsed = outcome.disciplineSwitchesUsed;
        if (outcome.lastDisciplineSwitchAt !== undefined) {
          updatePayload.lastDisciplineSwitchAt = outcome.lastDisciplineSwitchAt;
        }
      }

      if (data.institutionId !== undefined) {
        updatePayload.institutionId = data.institutionId;
      }
      if (data.dataSaverPref !== undefined) {
        updatePayload.dataSaverPref = data.dataSaverPref;
      }

      const updated =
        Object.keys(updatePayload).length === 0
          ? existing
          : await prisma.user.update({
              where: { id: userId },
              data: updatePayload,
              include: { phoneIdentity: true },
            });

      return {
        id: updated.id,
        role: updated.role,
        status: updated.status,
        displayName: updated.displayName,
        disciplineId: updated.disciplineId,
        disciplineSelectedAt: updated.disciplineSelectedAt?.toISOString() ?? null,
        disciplineSwitchesUsed: updated.disciplineSwitchesUsed,
        institutionId: updated.institutionId,
        freeMocksUsed: updated.freeMocksUsed,
        dataSaverPref: updated.dataSaverPref,
        phone: updated.phoneIdentity?.e164Phone ?? '',
        email: updated.email,
        emailVerified: updated.emailVerifiedAt !== null,
      };
    },

    async exportUserData(userId: string, now: Date = new Date()): Promise<UserDataExportPayload> {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { phoneIdentity: true },
      });
      if (user === null) {
        throw new AppError('NOT_FOUND', 'User profile not found');
      }
      if (user.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }

      const [attempts, orders, entitlements] = await Promise.all([
        prisma.attempt.findMany({
          where: { userId },
          orderBy: { startedAt: 'desc' },
          take: 200,
          select: {
            id: true,
            disciplineId: true,
            mode: true,
            status: true,
            startedAt: true,
            submittedAt: true,
            scoreCorrect: true,
            scoreTotal: true,
            scorePercent: true,
          },
        }),
        prisma.order.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            status: true,
            currency: true,
            totalAmountMinor: true,
            createdAt: true,
          },
        }),
        prisma.entitlement.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            status: true,
            validFrom: true,
            validUntil: true,
          },
        }),
      ]);

      return {
        exportedAt: now.toISOString(),
        profile: {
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
          phone: user.phoneIdentity?.e164Phone ?? '',
          email: user.email,
          emailVerified: user.emailVerifiedAt !== null,
        },
        attempts: attempts.map((a) => ({
          id: a.id,
          disciplineId: a.disciplineId,
          mode: a.mode,
          status: a.status,
          startedAt: a.startedAt.toISOString(),
          submittedAt: a.submittedAt?.toISOString() ?? null,
          scoreCorrect: a.scoreCorrect,
          scoreTotal: a.scoreTotal,
          scorePercent: a.scorePercent,
        })),
        orders: orders.map((o) => ({
          id: o.id,
          status: o.status,
          currency: o.currency,
          totalAmountMinor: o.totalAmountMinor,
          createdAt: o.createdAt.toISOString(),
        })),
        entitlements: entitlements.map((e) => ({
          id: e.id,
          status: e.status,
          validFrom: e.validFrom.toISOString(),
          validUntil: e.validUntil.toISOString(),
        })),
      };
    },

    async eraseUserAccount(
      userId: string,
      confirmationE164Phone: string,
      now: Date = new Date(),
    ): Promise<EraseUserAccountResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: { phoneIdentity: true },
        });
        if (user === null) {
          throw new AppError('NOT_FOUND', 'User profile not found');
        }
        if (user.status === 'ERASED') {
          throw new AppError('CONFLICT', 'Account has already been deleted');
        }
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }
        if (user.phoneIdentity === null || user.phoneIdentity.e164Phone !== confirmationE164Phone) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Confirmation phone number does not match this account.',
          );
        }

        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.device.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.offlinePackLease.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.phoneIdentity.deleteMany({
          where: { userId },
        });
        await tx.user.update({
          where: { id: userId },
          data: {
            status: 'ERASED',
            displayName: null,
            email: null,
            emailVerifiedAt: null,
            disciplineId: null,
            institutionId: null,
            consentAt: null,
          },
        });

        const audit = await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: 'USER_ERASURE_EXECUTED',
            targetType: 'USER',
            targetId: userId,
            reason: 'FR-028 self-service account deletion',
            afterJson: { status: 'ERASED' },
          },
          select: { id: true },
        });

        return {
          ticketId: audit.id,
          status: 'ERASED',
          erasedAt: now.toISOString(),
        };
      });
    },
  };
}
