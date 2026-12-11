import type { PrismaClient } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import type { AuthenticatedUserView } from '../auth/auth-repository.ts';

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
  readonly disciplineId?: string | undefined;
  readonly institutionId?: string | undefined;
  readonly dataSaverPref?: boolean | undefined;
}

export interface ProfileRepository {
  findDisciplineById(id: string): Promise<DisciplineLookup | null>;
  findInstitutionById(id: string): Promise<InstitutionLookup | null>;
  updateLearnerProfile(
    userId: string,
    data: UpdateLearnerProfileData,
  ): Promise<AuthenticatedUserView>;
}

/** Prisma-backed repository for reading and updating learner profile preferences. */
export function createPrismaProfileRepository(
  prisma: Pick<PrismaClient, 'discipline' | 'institution' | 'user'>,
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
        disciplineId?: string;
        institutionId?: string;
        dataSaverPref?: boolean;
      } = {};

      if (data.displayName !== undefined) {
        updatePayload.displayName = data.displayName;
      }
      if (data.disciplineId !== undefined) {
        updatePayload.disciplineId = data.disciplineId;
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
        institutionId: updated.institutionId,
        freeMocksUsed: updated.freeMocksUsed,
        dataSaverPref: updated.dataSaverPref,
        phone: updated.phoneIdentity?.e164Phone ?? '',
      };
    },
  };
}
