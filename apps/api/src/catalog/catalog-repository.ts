import type { InstitutionType, Prisma, PrismaClient, ProductType } from '@prisma/client';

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

export interface ProductPriceView {
  readonly priceVersionId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
}

export interface ProductCatalogItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: ProductType;
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
  readonly price: ProductPriceView;
}

export interface ExamSittingCatalogItem {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: string;
  readonly examWindowEnd: string;
  readonly passValidFrom: string;
  readonly passValidUntil: string;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
}

export interface ListDisciplinesFilter {
  readonly launchedOnly: boolean;
}

export interface ListInstitutionsFilter {
  readonly type?: InstitutionType | undefined;
}

export interface ListProductsFilter {
  readonly disciplineId?: string | undefined;
  readonly now: Date;
}

export interface ListProductsRepoResult {
  readonly products: readonly ProductCatalogItem[];
  readonly sittings: readonly ExamSittingCatalogItem[];
}

export interface CatalogRepository {
  listDisciplines(filter: ListDisciplinesFilter): Promise<readonly DisciplineCatalogItem[]>;
  listInstitutions(filter: ListInstitutionsFilter): Promise<readonly InstitutionCatalogItem[]>;
  listProducts(filter: ListProductsFilter): Promise<ListProductsRepoResult>;
}

/** Prisma-backed repository for public academic and product catalog queries. */
export function createPrismaCatalogRepository(
  prisma: Pick<PrismaClient, 'discipline' | 'institution' | 'product' | 'examSitting'>,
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
      return [...rows].sort((a, b) => {
        const aIsHaramaya = a.shortCode === 'HRU' || a.name === 'Haramaya University';
        const bIsHaramaya = b.shortCode === 'HRU' || b.name === 'Haramaya University';
        if (aIsHaramaya !== bIsHaramaya) {
          return aIsHaramaya ? -1 : 1;
        }
        return 0;
      });
    },

    async listProducts(filter: ListProductsFilter): Promise<ListProductsRepoResult> {
      const [productRows, sittingRows] = await Promise.all([
        prisma.product.findMany({
          where: {
            isActive: true,
            type: 'SEASON_PASS',
            examSitting: {
              isActive: true,
              passValidUntil: { gt: filter.now },
            },
            ...(filter.disciplineId !== undefined
              ? {
                  OR: [{ disciplineId: filter.disciplineId }, { disciplineId: null }],
                }
              : {}),
          },
          orderBy: [{ createdAt: 'asc' }],
          include: {
            priceVersions: {
              where: {
                effectiveFrom: { lte: filter.now },
                OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: filter.now } }],
              },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
          },
        }),
        prisma.examSitting.findMany({
          where: {
            isActive: true,
            passValidUntil: { gt: filter.now },
          },
          orderBy: { examWindowStart: 'asc' },
        }),
      ]);

      const products: ProductCatalogItem[] = [];
      for (const product of productRows) {
        const activePrice = product.priceVersions[0];
        if (activePrice === undefined) {
          continue;
        }
        products.push({
          id: product.id,
          code: product.code,
          name: product.name,
          type: product.type,
          disciplineId: product.disciplineId,
          examSittingId: product.examSittingId,
          isActive: product.isActive,
          price: {
            priceVersionId: activePrice.id,
            currency: activePrice.currency,
            amountMinor: activePrice.amountMinor,
            taxMinor: activePrice.taxMinor,
            isTaxInclusive: activePrice.isTaxInclusive,
            effectiveFrom: activePrice.effectiveFrom.toISOString(),
            effectiveUntil: activePrice.effectiveUntil?.toISOString() ?? null,
          },
        });
      }

      const sittings: ExamSittingCatalogItem[] = sittingRows.map((s) => ({
        id: s.id,
        code: s.code,
        label: s.label,
        examWindowStart: s.examWindowStart.toISOString(),
        examWindowEnd: s.examWindowEnd.toISOString(),
        passValidFrom: s.passValidFrom.toISOString(),
        passValidUntil: s.passValidUntil.toISOString(),
        passMarkPercent: s.passMarkPercent,
        isActive: s.isActive,
      }));

      return { products, sittings };
    },
  };
}
