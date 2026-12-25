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
import { hashPassword } from '../auth/password-service.ts';
import { connectWithRetry, createPrismaClient } from '../db.ts';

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

export interface SeedCatalogOptions {
  readonly questionsPerMock?: number;
}

/**
 * Validate and idempotently seed/import a catalog & sample mock exam bundle into PostgreSQL.
 * Validates the entire bundle (including strict 100% blueprint module weights) before any DB write.
 */
export async function seedCatalogBundle(
  prisma: PrismaClient,
  rawBundle: unknown,
  now: Date = new Date(),
  options: SeedCatalogOptions = {},
): Promise<SeedCatalogSummary> {
  const bundle: ValidatedSeedCatalogBundle = validateSeedCatalogBundle(rawBundle);
  const questionsPerMock = options.questionsPerMock;

  console.log(
    JSON.stringify({
      event: 'seed_catalog_start',
      disciplines: bundle.disciplines.length,
      institutions: bundle.institutions.length,
      examSittings: bundle.examSittings.length,
      blueprints: bundle.blueprints.length,
      mockExams: bundle.mockExams.length,
      products: bundle.products.length,
      questionsPerMock: questionsPerMock ?? null,
    }),
  );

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

  const disciplineIdByCode = new Map<string, string>();
  for (const disc of bundle.disciplines) {
    const permittedAidsValue =
      disc.permittedAidsJson === null
        ? Prisma.DbNull
        : (disc.permittedAidsJson as Prisma.InputJsonObject);

    const saved = await prisma.discipline.upsert({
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
  console.log(
    JSON.stringify({
      event: 'seed_section',
      section: 'disciplines',
      upserted: bundle.disciplines.length,
    }),
  );

  for (const inst of bundle.institutions) {
    await prisma.institution.upsert({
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
  console.log(
    JSON.stringify({
      event: 'seed_section',
      section: 'institutions',
      upserted: bundle.institutions.length,
    }),
  );

  const sittingIdByCode = new Map<string, string>();
  for (const sitting of bundle.examSittings) {
    const savedSitting = await prisma.examSitting.upsert({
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
      prod.disciplineCode !== null ? (disciplineIdByCode.get(prod.disciplineCode) ?? null) : null;
    if (prod.disciplineCode !== null && disciplineId === null) {
      throw new Error(`Missing disciplineId for ${prod.disciplineCode}`);
    }

    const savedProduct = await prisma.product.upsert({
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

    const latestPrice = await prisma.priceVersion.findFirst({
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
      await prisma.priceVersion.create({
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
  console.log(
    JSON.stringify({
      event: 'seed_section',
      section: 'products',
      upserted: bundle.products.length,
    }),
  );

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

    const savedBp = await prisma.blueprint.upsert({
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
      const savedMod = await prisma.blueprintModule.upsert({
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
  console.log(
    JSON.stringify({
      event: 'seed_section',
      section: 'blueprints',
      upserted: bundle.blueprints.length,
      modules: blueprintModulesUpserted,
    }),
  );

  let mockExamsCreated = 0;
  let questionsCreated = 0;

  const EXIT_EXAM_PATTERN = /\bexit\s+(?:[a-z]+\s+)?exam(?:ination)?s?\b/i;
  const freeExitExamIndexes = new Set<number>();
  const examsByDepartment = new Map<
    string,
    Array<{ readonly index: number; readonly exam: (typeof bundle.mockExams)[number] }>
  >();
  for (const [index, exam] of bundle.mockExams.entries()) {
    const departmentExams = examsByDepartment.get(exam.disciplineCode) ?? [];
    departmentExams.push({ index, exam });
    examsByDepartment.set(exam.disciplineCode, departmentExams);
  }
  for (const departmentExams of examsByDepartment.values()) {
    const exitExams = departmentExams.filter((entry) => EXIT_EXAM_PATTERN.test(entry.exam.title));
    if (exitExams.length === 0) continue;
    const designated = exitExams.find((entry) => entry.exam.isFreeEligible) ?? exitExams[0];
    if (designated !== undefined) freeExitExamIndexes.add(designated.index);
  }

  if (bundle.mockExams.length > 0) {
    let operatorUser = await prisma.user.findFirst({
      where: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
      select: { id: true },
    });
    if (operatorUser === null) {
      operatorUser = await prisma.user.create({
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

      const existingExam = await prisma.mockExam.findFirst({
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

      const examQuestions =
        questionsPerMock !== undefined ? exam.questions.slice(0, questionsPerMock) : exam.questions;
      const createdQuestionIds: string[] = [];
      for (let qIdx = 0; qIdx < examQuestions.length; qIdx += 1) {
        const q = examQuestions[qIdx];
        const rendered = renderedQuestions[qIdx];
        if (q === undefined || rendered === undefined) {
          continue;
        }
        const blueprintModuleId = bpEntry.moduleIdByCode.get(q.moduleCode);
        if (blueprintModuleId === undefined) {
          throw new Error(`Missing module ${q.moduleCode} in blueprint`);
        }

        const createdQuestion = await prisma.question.create({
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
                bodyRenderedHtml: rendered.optionRenderedHtmlByIndex.get(opt.optionIndex) ?? null,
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

      await prisma.mockExam.create({
        data: {
          disciplineId,
          blueprintId: bpEntry.blueprintId,
          title: exam.title,
          examYear: exam.examYear,
          isFreeEligible: freeExitExamIndexes.has(examIdx),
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
      console.log(
        JSON.stringify({
          event: 'seed_section',
          section: 'mock',
          title: exam.title,
          questions: createdQuestionIds.length,
          mockExamsCreated,
          questionsCreated,
        }),
      );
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
}

function parseCliArgs(argv: readonly string[]): {
  readonly filePath: string;
  readonly dryRun: boolean;
  readonly questionsPerMock: number | undefined;
} {
  const defaultFile = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../infra/db/seeds/wave1-catalog.json',
  );
  let filePath = defaultFile;
  let dryRun = false;
  let questionsPerMock: number | undefined;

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
    } else if (arg === '--questions-per-mock') {
      const next = argv[i + 1];
      if (next === undefined || next.trim().length === 0) {
        throw new Error('--questions-per-mock requires a number');
      }
      const parsed = Number(next);
      if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
        throw new Error('--questions-per-mock must be a non-negative integer');
      }
      questionsPerMock = parsed;
      i += 1;
    }
  }

  return { filePath, dryRun, questionsPerMock };
}

function withPoolTimeouts(databaseUrl: string): string {
  const separator = databaseUrl.includes('?') ? '&' : '?';
  return `${databaseUrl}${separator}connect_timeout=30&pool_timeout=60`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function warmUpConnection(prisma: PrismaClient, attempts = 5): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      lastError = err;
      if (attempt === attempts - 1) break;
      await sleep(2000 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Connection warm-up failed');
}

async function runCli(): Promise<void> {
  const { filePath, dryRun, questionsPerMock } = parseCliArgs(process.argv.slice(2));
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

  const prisma: PrismaClient = createPrismaClient(withPoolTimeouts(databaseUrl));
  await connectWithRetry(prisma);
  await warmUpConnection(prisma);
  try {
    const summary = await seedCatalogBundle(prisma, parsedJson, new Date(), {
      ...(questionsPerMock !== undefined ? { questionsPerMock } : {}),
    });
    const rawAdminPhone = process.env['SEED_ADMIN_PHONE']?.trim();
    let adminPhoneLinked = false;
    if (rawAdminPhone !== undefined && rawAdminPhone.length > 0) {
      const e164Phone = normalizeEthiopianPhone(rawAdminPhone);
      if (e164Phone === null) {
        throw new Error('SEED_ADMIN_PHONE must be a valid Ethiopian mobile number');
      }
      const existingByPhone = await prisma.user.findFirst({
        where: { contactPhone: e164Phone, status: 'ACTIVE' },
        select: { id: true },
      });
      if (existingByPhone !== null) {
        await prisma.user.update({
          where: { id: existingByPhone.id },
          data: { role: 'SUPER_ADMIN', status: 'ACTIVE', contactPhone: e164Phone },
        });
      } else {
        const superAdmin = await prisma.user.findFirst({
          where: { role: 'SUPER_ADMIN', status: 'ACTIVE', contactPhone: null },
          select: { id: true },
        });
        if (superAdmin === null) {
          await prisma.user.create({
            data: {
              role: 'SUPER_ADMIN',
              status: 'ACTIVE',
              displayName: 'Exit_Pass Operator',
              contactPhone: e164Phone,
            },
          });
        } else {
          await prisma.user.update({
            where: { id: superAdmin.id },
            data: { role: 'SUPER_ADMIN', status: 'ACTIVE', contactPhone: e164Phone },
          });
        }
      }
      adminPhoneLinked = true;
    }
    const rawAdminEmail = process.env['SEED_ADMIN_EMAIL']?.trim().toLowerCase();
    let adminEmailLinked = false;
    if (rawAdminEmail !== undefined && rawAdminEmail.length > 0) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawAdminEmail)) {
        throw new Error('SEED_ADMIN_EMAIL must be a valid email address');
      }
      const rawAdminPassword = process.env['SEED_ADMIN_PASSWORD']?.trim();
      const adminPassword =
        rawAdminPassword !== undefined && rawAdminPassword.length > 0
          ? rawAdminPassword
          : 'ExitPassAdmin2026!';
      const adminPasswordHash = await hashPassword(adminPassword);
      const verifiedAt = new Date();
      const existingByEmail = await prisma.user.findUnique({
        where: { email: rawAdminEmail },
        select: { id: true },
      });
      if (existingByEmail !== null) {
        await prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
            emailVerifiedAt: verifiedAt,
            passwordHash: adminPasswordHash,
          },
        });
      } else {
        const superAdmin = await prisma.user.findFirst({
          where: { role: 'SUPER_ADMIN', status: 'ACTIVE', email: null },
          select: { id: true },
        });
        if (superAdmin !== null) {
          await prisma.user.update({
            where: { id: superAdmin.id },
            data: {
              email: rawAdminEmail,
              emailVerifiedAt: verifiedAt,
              passwordHash: adminPasswordHash,
            },
          });
        } else {
          await prisma.user.create({
            data: {
              role: 'SUPER_ADMIN',
              status: 'ACTIVE',
              displayName: 'Exit_Pass Operator',
              email: rawAdminEmail,
              emailVerifiedAt: verifiedAt,
              passwordHash: adminPasswordHash,
            },
          });
        }
      }
      adminEmailLinked = true;
    }
    console.log(
      JSON.stringify({
        event: 'seed_catalog_completed',
        filePath,
        ...summary,
        adminPhoneLinked,
        adminEmailLinked,
      }),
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
