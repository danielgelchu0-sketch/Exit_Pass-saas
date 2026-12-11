import type { InstitutionType, Prisma, PrismaClient } from '@prisma/client';

export interface DisciplineCatalogItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: Prisma.JsonValue | null;
}

export interface InstitutionCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly shortCode: string | null;
  readonly type: InstitutionType;
  readonly region: string | null;
  readonly isActive: boolean;
}

export interface ListDisciplinesFilter {
  readonly launchedOnly: boolean;
}

export interface ListInstitutionsFilter {
  readonly type?: InstitutionType | undefined;
}

export interface CatalogRepository {
  listDisciplines(filter: ListDisciplinesFilter): Promise<readonly DisciplineCatalogItem[]>;
  listInstitutions(filter: ListInstitutionsFilter): Promise<readonly InstitutionCatalogItem[]>;
}

/** Prisma-backed repository for public academic catalog queries. */
export function createPrismaCatalogRepository(
  prisma: Pick<PrismaClient, 'discipline' | 'institution'>,
): CatalogRepository {
  return {
    async listDisciplines(
      filter: ListDisciplinesFilter,
    ): Promise<readonly DisciplineCatalogItem[]> {
      const rows = await prisma.discipline.findMany({
        where: filter.launchedOnly ? { isLaunched: true } : {},
        orderBy: [{ isLaunched: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          amharicName: true,
          isLaunched: true,
          examQuestionCount: true,
          examDurationMinutes: true,
          permittedAidsJson: true,
        },
      });
      return rows;
    },

    async listInstitutions(
      filter: ListInstitutionsFilter,
    ): Promise<readonly InstitutionCatalogItem[]> {
      const rows = await prisma.institution.findMany({
        where: {
          isActive: true,
          ...(filter.type !== undefined ? { type: filter.type } : {}),
        },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          shortCode: true,
          type: true,
          region: true,
          isActive: true,
        },
      });
      return rows;
    },
  };
}
