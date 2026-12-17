import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  renderQuestionContentHtml,
  validateSeedCatalogBundle,
  type RenderedQuestionContent,
  type ValidatedSeedCatalogBundle,
} from '@exit-pass/content-schema';
import { normalizeEthiopianPhone } from '@exit-pass/shared';
import { createPrismaClient } from '../db.ts';

export interface SeedCatalogSummary {
  readonly disciplinesUpserted: number;
  readonly institutionsUpserted: number;
  readonly examSittingsUpserted: number;
  readonly blueprintsUpserted: number;
  readonly blueprintModulesUpserted: number;
  readonly productsUpserted: number;
  readonly mockExamsCreated: number;
  readonly questionsCreated: number;
}

export type SeedCatalogTransactionClient = Pick<
  Prisma.TransactionClient,
  | 'discipline'
  | 'institution'
  | 'examSitting'
  | 'blueprint'
  | 'blueprintModule'
  | 'product'
  | 'priceVersion'
  | 'user'
  | 'question'
  | 'mockExam'
>;

export interface SeedCatalogPrismaClient {
  $transaction<T>(
    fn: (tx: SeedCatalogTransactionClient) => Promise<T>,
    options?: { readonly maxWait?: number; readonly timeout?: number },
  ): Promise<T>;
}

const SEED_TRANSACTION_MAX_WAIT_MS = 10_000;
const SEED_TRANSACTION_TIMEOUT_MS = 120_000;

/**
 * Validate and idempotently seed/import a catalog & sample mock exam bundle into PostgreSQL.
 * Validates the entire bundle (including strict 100% blueprint module weights) before any DB write.
 */
export async function seedCatalogBundle(
  prisma: SeedCatalogPrismaClient,
  rawBundle: unknown,
  now: Date = new Date(),
): Promise<SeedCatalogSummary> {
  const bundle: ValidatedSeedCatalogBundle = validateSeedCatalogBundle(rawBundle);

  // Pre-render KaTeX before opening the database transaction so large bundles do not hold DB locks during CPU work.
  const preRenderedExams: ReadonlyArray<ReadonlyArray<RenderedQuestionContent>> =
    bundle.mockExams.map((exam) =>
      exam.questions.map((q) =>
        renderQuestionContentHtml({
          stemMarkdown: q.stemMarkdown,
          options: q.options,
          rationaleMarkdown: q.explanation.rationaleMarkdown,
        }),
      ),
    );

  return prisma.$transaction(
    async (tx) => {
      const disciplineIdByCode = new Map<string, string>();
      for (const disc of bundle.disciplines) {
        const permittedAidsValue =
          disc.permittedAidsJson === null
            ? Prisma.DbNull
            : (disc.permittedAidsJson as Prisma.InputJsonObject);

        const saved = await tx.discipline.upsert({
          where: { code: disc.code },
          update: {
            name: disc.name,
            amharicName: disc.amharicName,
            isLaunched: disc.isLaunched,
            examQuestionCount: disc.examQuestionCount,
            examDurationMinutes: disc.examDurationMinutes,
            permittedAidsJson: permittedAidsValue,
          },
          create: {
            code: disc.code,
            name: disc.name,
            amharicName: disc.amharicName,
            isLaunched: disc.isLaunched,
            examQuestionCount: disc.examQuestionCount,
            examDurationMinutes: disc.examDurationMinutes,
            permittedAidsJson: permittedAidsValue,
          },
          select: { id: true, code: true },
        });
        disciplineIdByCode.set(saved.code, saved.id);
      }

      for (const inst of bundle.institutions) {
        await tx.institution.upsert({
          where: { name: inst.name },
          update: {
            shortCode: inst.shortCode,
            type: inst.type,
            region: inst.region,
            isActive: inst.isActive,
          },
          create: {
            name: inst.name,
            shortCode: inst.shortCode,
            type: inst.type,
            region: inst.region,
            isActive: inst.isActive,
          },
        });
      }

      const sittingIdByCode = new Map<string, string>();
      for (const sitting of bundle.examSittings) {
        const savedSitting = await tx.examSitting.upsert({
          where: { code: sitting.code },
          update: {
            label: sitting.label,
            examWindowStart: sitting.examWindowStart,
            examWindowEnd: sitting.examWindowEnd,
            passValidFrom: sitting.passValidFrom,
            passValidUntil: sitting.passValidUntil,
            passMarkPercent: sitting.passMarkPercent,
            isActive: sitting.isActive,
          },
          create: {
            code: sitting.code,
            label: sitting.label,
            examWindowStart: sitting.examWindowStart,
            examWindowEnd: sitting.examWindowEnd,
            passValidFrom: sitting.passValidFrom,
            passValidUntil: sitting.passValidUntil,
            passMarkPercent: sitting.passMarkPercent,
            isActive: sitting.isActive,
          },
          select: { id: true, code: true },
        });
        sittingIdByCode.set(savedSitting.code, savedSitting.id);
      }

      for (const prod of bundle.products) {
        const examSittingId = sittingIdByCode.get(prod.sittingCode);
        if (examSittingId === undefined) {
          throw new Error(`Missing examSittingId for ${prod.sittingCode}`);
        }
        const disciplineId =
          prod.disciplineCode !== null
            ? (disciplineIdByCode.get(prod.disciplineCode) ?? null)
            : null;
        if (prod.disciplineCode !== null && disciplineId === null) {
          throw new Error(`Missing disciplineId for ${prod.disciplineCode}`);
        }

        const savedProduct = await tx.product.upsert({
          where: { code: prod.code },
          update: {
            name: prod.name,
            type: prod.type,
            disciplineId,
            examSittingId,
            isActive: prod.isActive,
          },
          create: {
            code: prod.code,
            name: prod.name,
            type: prod.type,
            disciplineId,
            examSittingId,
            isActive: prod.isActive,
          },
          select: { id: true },
        });

        const latestPrice = await tx.priceVersion.findFirst({
          where: { productId: savedProduct.id },
          orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            amountMinor: true,
            taxMinor: true,
            isTaxInclusive: true,
          },
        });
        if (
          latestPrice === null ||
          latestPrice.amountMinor !== prod.amountMinor ||
          latestPrice.taxMinor !== prod.taxMinor ||
          latestPrice.isTaxInclusive !== prod.isTaxInclusive
        ) {
          await tx.priceVersion.create({
            data: {
              productId: savedProduct.id,
              currency: 'ETB',
              amountMinor: prod.amountMinor,
              taxMinor: prod.taxMinor,
              isTaxInclusive: prod.isTaxInclusive,
              effectiveFrom: prod.effectiveFrom,
            },
          });
        }
      }

      const blueprintLookup = new Map<
        string,
        { readonly blueprintId: string; readonly moduleIdByCode: ReadonlyMap<string, string> }
      >();
      let blueprintModulesUpserted = 0;

      for (const bp of bundle.blueprints) {
        const disciplineId = disciplineIdByCode.get(bp.disciplineCode);
        if (disciplineId === undefined) {
          throw new Error(`Missing disciplineId for ${bp.disciplineCode}`);
        }

        const savedBp = await tx.blueprint.upsert({
          where: {
            disciplineId_versionNumber: {
              disciplineId,
              versionNumber: bp.versionNumber,
            },
          },
          update: {
            sourceRef: bp.sourceRef,
            reviewStatus: bp.reviewStatus,
            effectiveFrom: bp.effectiveFrom,
          },
          create: {
            disciplineId,
            versionNumber: bp.versionNumber,
            sourceRef: bp.sourceRef,
            reviewStatus: bp.reviewStatus,
            effectiveFrom: bp.effectiveFrom,
          },
          select: { id: true },
        });

        const moduleIdByCode = new Map<string, string>();
        for (const mod of bp.modules) {
          const savedMod = await tx.blueprintModule.upsert({
            where: {
              blueprintId_code: {
                blueprintId: savedBp.id,
                code: mod.code,
              },
            },
            update: {
              title: mod.title,
              amharicTitle: mod.amharicTitle,
              weightPercent: mod.weightPercent,
              sortOrder: mod.sortOrder,
            },
            create: {
              blueprintId: savedBp.id,
              code: mod.code,
              title: mod.title,
              amharicTitle: mod.amharicTitle,
              weightPercent: mod.weightPercent,
              sortOrder: mod.sortOrder,
            },
            select: { id: true, code: true },
          });
          moduleIdByCode.set(savedMod.code, savedMod.id);
          blueprintModulesUpserted += 1;
        }

        blueprintLookup.set(`${bp.disciplineCode}@${bp.versionNumber}`, {
          blueprintId: savedBp.id,
          moduleIdByCode,
        });
      }

      let mockExamsCreated = 0;
      let questionsCreated = 0;

      if (bundle.mockExams.length > 0) {
        let operatorUser = await tx.user.findFirst({
          where: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
          select: { id: true },
        });
        if (operatorUser === null) {
          operatorUser = await tx.user.create({
            data: {
              role: 'SUPER_ADMIN',
              status: 'ACTIVE',
              displayName: 'Exit_Pass Seed Operator',
            },
            select: { id: true },
          });
        }

        for (let examIdx = 0; examIdx < bundle.mockExams.length; examIdx += 1) {
          const exam = bundle.mockExams[examIdx];
          const renderedQuestions = preRenderedExams[examIdx];
          if (exam === undefined || renderedQuestions === undefined) {
            continue;
          }
          const disciplineId = disciplineIdByCode.get(exam.disciplineCode);
          const bpEntry = blueprintLookup.get(`${exam.disciplineCode}@${exam.blueprintVersion}`);
          if (disciplineId === undefined || bpEntry === undefined) {
            throw new Error(
              `Missing blueprint ${exam.disciplineCode}@${exam.blueprintVersion} for mock exam "${exam.title}"`,
            );
          }

          const existingExam = await tx.mockExam.findFirst({
            where: {
              disciplineId,
              blueprintId: bpEntry.blueprintId,
              title: exam.title,
            },
            select: { id: true },
          });

          if (existingExam !== null) {
            continue;
          }

          const createdQuestionIds: string[] = [];
          for (let qIdx = 0; qIdx < exam.questions.length; qIdx += 1) {
            const q = exam.questions[qIdx];
            const rendered = renderedQuestions[qIdx];
            if (q === undefined || rendered === undefined) {
              continue;
            }
            const blueprintModuleId = bpEntry.moduleIdByCode.get(q.moduleCode);
            if (blueprintModuleId === undefined) {
              throw new Error(`Missing module ${q.moduleCode} in blueprint`);
            }

            const createdQuestion = await tx.question.create({
              data: {
                disciplineId,
                blueprintModuleId,
                authorId: operatorUser.id,
                stemMarkdown: q.stemMarkdown,
                stemRenderedHtml: rendered.stemRenderedHtml,
                provenanceNote: q.provenanceNote,
                licenceStatus: q.licenceStatus,
                reviewStatus: q.reviewStatus,
                publishedAt: q.reviewStatus === 'PUBLISHED' ? now : null,
                createdAt: new Date(now.getTime() + createdQuestionIds.length),
                options: {
                  create: q.options.map((opt) => ({
                    optionIndex: opt.optionIndex,
                    label: opt.label,
                    bodyMarkdown: opt.bodyMarkdown,
                    bodyRenderedHtml:
                      rendered.optionRenderedHtmlByIndex.get(opt.optionIndex) ?? null,
                    isCorrect: opt.isCorrect,
                  })),
                },
                explanation: {
                  create: {
                    rationaleMarkdown: q.explanation.rationaleMarkdown,
                    rationaleHtml: rendered.rationaleHtml,
                    amharicConceptNotes: q.explanation.amharicConceptNotes,
                    reviewStatus: q.reviewStatus,
                    amharicReviewStatus:
                      q.explanation.amharicConceptNotes !== null ? q.reviewStatus : 'DRAFT',
                  },
                },
              },
              select: { id: true },
            });
            createdQuestionIds.push(createdQuestion.id);
            questionsCreated += 1;
          }

          await tx.mockExam.create({
            data: {
              disciplineId,
              blueprintId: bpEntry.blueprintId,
              title: exam.title,
              examYear: exam.examYear,
              isFreeEligible: exam.isFreeEligible,
              durationMinutes: exam.durationMinutes,
              questionCount: createdQuestionIds.length,
              reviewStatus: exam.reviewStatus,
              items: {
                create: createdQuestionIds.map((questionId, sortOrder) => ({
                  questionId,
                  sortOrder: sortOrder + 1,
                })),
              },
            },
          });
          mockExamsCreated += 1;
        }
      }

      return {
        disciplinesUpserted: bundle.disciplines.length,
        institutionsUpserted: bundle.institutions.length,
        examSittingsUpserted: bundle.examSittings.length,
        blueprintsUpserted: bundle.blueprints.length,
        blueprintModulesUpserted,
        productsUpserted: bundle.products.length,
        mockExamsCreated,
        questionsCreated,
      };
    },
    { maxWait: SEED_TRANSACTION_MAX_WAIT_MS, timeout: SEED_TRANSACTION_TIMEOUT_MS },
  );
}

function parseCliArgs(argv: readonly string[]): {
  readonly filePath: string;
  readonly dryRun: boolean;
} {
  const defaultFile = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  let filePath = defaultFile;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--file') {
      const next = argv[i + 1];
      if (next === undefined || next.trim().length === 0) {
        throw new Error('--file requires a file path');
      }
      filePath = resolve(process.cwd(), next);
      i += 1;
    }
  }

  return { filePath, dryRun };
}

async function runCli(): Promise<void> {
  const { filePath, dryRun } = parseCliArgs(process.argv.slice(2));
  const rawText = await readFile(filePath, 'utf8');
  const parsedJson: unknown = JSON.parse(rawText);

  if (dryRun) {
    const validated = validateSeedCatalogBundle(parsedJson);
    console.log(
      JSON.stringify({
        event: 'seed_catalog_dry_run_valid',
        filePath,
        disciplines: validated.disciplines.length,
        institutions: validated.institutions.length,
        examSittings: validated.examSittings.length,
        blueprints: validated.blueprints.length,
        mockExams: validated.mockExams.length,
      }),
    );
    return;
  }

  await import('dotenv/config');
  const databaseUrl = process.env['DATABASE_URL']?.trim();
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error('DATABASE_URL is required unless --dry-run is set');
  }

  const prisma: PrismaClient = createPrismaClient(databaseUrl);
  await prisma.$connect();
  try {
    const summary = await seedCatalogBundle(prisma, parsedJson);
    const rawAdminPhone = process.env['SEED_ADMIN_PHONE']?.trim();
    let adminPhoneLinked = false;
    if (rawAdminPhone !== undefined && rawAdminPhone.length > 0) {
      const e164Phone = normalizeEthiopianPhone(rawAdminPhone);
      if (e164Phone === null) {
        throw new Error('SEED_ADMIN_PHONE must be a valid Ethiopian mobile number');
      }
      const existingIdentity = await prisma.phoneIdentity.findUnique({
        where: { e164Phone },
        select: { userId: true },
      });
      if (existingIdentity !== null) {
        await prisma.user.update({
          where: { id: existingIdentity.userId },
          data: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
        });
      } else {
        const superAdmin = await prisma.user.findFirst({
          where: { role: 'SUPER_ADMIN', status: 'ACTIVE', phoneIdentity: null },
          select: { id: true },
        });
        const targetUserId =
          superAdmin?.id ??
          (
            await prisma.user.create({
              data: {
                role: 'SUPER_ADMIN',
                status: 'ACTIVE',
                displayName: 'Exit_Pass Operator',
              },
              select: { id: true },
            })
          ).id;
        await prisma.phoneIdentity.create({
          data: {
            userId: targetUserId,
            e164Phone,
            verifiedAt: new Date(),
          },
        });
      }
      adminPhoneLinked = true;
    }
    console.log(
      JSON.stringify({ event: 'seed_catalog_completed', filePath, ...summary, adminPhoneLinked }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

const isMainModule =
  process.argv[1] !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMainModule) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error(JSON.stringify({ event: 'seed_catalog_failed', message }));
    process.exit(1);
  });
}
