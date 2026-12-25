import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  renderQuestionContentHtml,
  validateDepartmentBundle,
  type RenderedQuestionContent,
  type ValidatedDepartmentBundle,
} from '@exit-pass/content-schema';
import { createPrismaClient } from '../db.ts';

export interface ImportDepartmentSummary {
  readonly disciplineCode: string;
  readonly blueprintUpserted: boolean;
  readonly blueprintModulesCount: number;
  readonly mockExamsTotalInBundle: number;
  readonly mockExamsCreated: number;
  readonly mockExamsSkippedExisting: number;
  readonly questionsCreated: number;
}

export type DepartmentImportTransactionClient = Pick<
  Prisma.TransactionClient,
  'discipline' | 'blueprint' | 'blueprintModule' | 'user' | 'question' | 'mockExam'
>;

export interface DepartmentImportPrismaClient {
  $transaction<T>(
    fn: (tx: DepartmentImportTransactionClient) => Promise<T>,
    options?: { readonly maxWait?: number; readonly timeout?: number },
  ): Promise<T>;
}

const TX_MAX_WAIT_MS = 10_000;
const TX_TIMEOUT_MS = 120_000;

/**
 * Validate, pre-render KaTeX, and idempotently import one department bundle into PostgreSQL.
 * Each MockExam is inserted in its own transaction to avoid long DB lock holds on large departments.
 */
export async function importDepartmentBundle(
  prisma: DepartmentImportPrismaClient,
  rawBundle: unknown,
  now: Date = new Date(),
): Promise<ImportDepartmentSummary> {
  const bundle: ValidatedDepartmentBundle = validateDepartmentBundle(rawBundle);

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

  // Step 1: Resolve discipline, blueprint, module lookup, and operator user
  const setup = await prisma.$transaction(
    async (tx) => {
      const discipline = await tx.discipline.findUnique({
        where: { code: bundle.disciplineCode },
        select: { id: true, code: true },
      });
      if (discipline === null) {
        throw new Error(`Discipline "${bundle.disciplineCode}" does not exist in database`);
      }

      const blueprintIdByVersion = new Map<number, string>();
      const moduleIdByVersionAndCode = new Map<number, Map<string, string>>();
      let blueprintUpserted = false;

      if (bundle.blueprint !== null) {
        const bp = bundle.blueprint;
        const savedBp = await tx.blueprint.upsert({
          where: {
            disciplineId_versionNumber: {
              disciplineId: discipline.id,
              versionNumber: bp.versionNumber,
            },
          },
          update: {
            sourceRef: bp.sourceRef,
            reviewStatus: bp.reviewStatus,
            effectiveFrom: bp.effectiveFrom,
          },
          create: {
            disciplineId: discipline.id,
            versionNumber: bp.versionNumber,
            sourceRef: bp.sourceRef,
            reviewStatus: bp.reviewStatus,
            effectiveFrom: bp.effectiveFrom,
          },
          select: { id: true },
        });
        blueprintUpserted = true;

        const modMap = new Map<string, string>();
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
          modMap.set(savedMod.code, savedMod.id);
        }
        blueprintIdByVersion.set(bp.versionNumber, savedBp.id);
        moduleIdByVersionAndCode.set(bp.versionNumber, modMap);
      }

      const neededVersions = new Set(bundle.mockExams.map((e) => e.blueprintVersion));
      for (const versionNumber of neededVersions) {
        if (blueprintIdByVersion.has(versionNumber)) {
          continue;
        }
        const existingBp = await tx.blueprint.findUnique({
          where: {
            disciplineId_versionNumber: {
              disciplineId: discipline.id,
              versionNumber,
            },
          },
          select: {
            id: true,
            modules: { select: { id: true, code: true } },
          },
        });
        if (existingBp === null) {
          throw new Error(
            `Missing blueprint ${bundle.disciplineCode}@${versionNumber} in database`,
          );
        }
        const modMap = new Map<string, string>();
        for (const mod of existingBp.modules) {
          modMap.set(mod.code, mod.id);
        }
        blueprintIdByVersion.set(versionNumber, existingBp.id);
        moduleIdByVersionAndCode.set(versionNumber, modMap);
      }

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

      return {
        disciplineId: discipline.id,
        operatorUserId: operatorUser.id,
        blueprintUpserted,
        blueprintIdByVersion,
        moduleIdByVersionAndCode,
      };
    },
    { maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS },
  );

  // Validate all moduleCodes before writing any MockExam
  for (const exam of bundle.mockExams) {
    const modMap = setup.moduleIdByVersionAndCode.get(exam.blueprintVersion);
    if (modMap === undefined) {
      throw new Error(
        `Missing blueprint ${bundle.disciplineCode}@${exam.blueprintVersion} for "${exam.title}"`,
      );
    }
    for (let qIdx = 0; qIdx < exam.questions.length; qIdx += 1) {
      const q = exam.questions[qIdx];
      if (q !== undefined && !modMap.has(q.moduleCode)) {
        throw new Error(
          `Unknown moduleCode "${q.moduleCode}" in "${exam.title}" question[${qIdx}] for ${bundle.disciplineCode}@${exam.blueprintVersion}`,
        );
      }
    }
  }

  let mockExamsCreated = 0;
  let mockExamsSkippedExisting = 0;
  let questionsCreated = 0;

  const EXIT_EXAM_PATTERN = /\bexit\s+(?:[a-z]+\s+)?exam(?:ination)?s?\b/i;
  const freeExitExamIndexes = new Set<number>();
  {
    const exitExamIndexes = bundle.mockExams
      .map((exam, index) => ({ exam, index }))
      .filter((entry) => EXIT_EXAM_PATTERN.test(entry.exam.title));
    if (exitExamIndexes.length > 0) {
      const designated =
        exitExamIndexes.find((entry) => entry.exam.isFreeEligible) ?? exitExamIndexes[0];
      if (designated !== undefined) freeExitExamIndexes.add(designated.index);
    }
  }

  // Step 2: Insert each MockExam in its own idempotent transaction
  for (let examIdx = 0; examIdx < bundle.mockExams.length; examIdx += 1) {
    const exam = bundle.mockExams[examIdx];
    const renderedQuestions = preRenderedExams[examIdx];
    if (exam === undefined || renderedQuestions === undefined) {
      continue;
    }

    const blueprintId = setup.blueprintIdByVersion.get(exam.blueprintVersion);
    const modMap = setup.moduleIdByVersionAndCode.get(exam.blueprintVersion);
    if (blueprintId === undefined || modMap === undefined) {
      throw new Error(
        `Missing blueprint state for ${bundle.disciplineCode}@${exam.blueprintVersion}`,
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const existingExam = await tx.mockExam.findFirst({
          where: {
            disciplineId: setup.disciplineId,
            blueprintId,
            title: exam.title,
          },
          select: { id: true },
        });
        if (existingExam !== null) {
          return { created: false, questions: 0 };
        }

        const createdQuestionIds: string[] = [];
        for (let qIdx = 0; qIdx < exam.questions.length; qIdx += 1) {
          const q = exam.questions[qIdx];
          const rendered = renderedQuestions[qIdx];
          if (q === undefined || rendered === undefined) {
            continue;
          }
          const blueprintModuleId = modMap.get(q.moduleCode);
          if (blueprintModuleId === undefined) {
            throw new Error(`Missing module ${q.moduleCode}`);
          }

          const createdQuestion = await tx.question.create({
            data: {
              disciplineId: setup.disciplineId,
              blueprintModuleId,
              authorId: setup.operatorUserId,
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
        }

        await tx.mockExam.create({
          data: {
            disciplineId: setup.disciplineId,
            blueprintId,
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

        return { created: true, questions: createdQuestionIds.length };
      },
      { maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS },
    );

    if (result.created) {
      mockExamsCreated += 1;
      questionsCreated += result.questions;
    } else {
      mockExamsSkippedExisting += 1;
    }
  }

  const firstModMap = setup.moduleIdByVersionAndCode.values().next().value;
  return {
    disciplineCode: bundle.disciplineCode,
    blueprintUpserted: setup.blueprintUpserted,
    blueprintModulesCount: firstModMap?.size ?? 0,
    mockExamsTotalInBundle: bundle.mockExams.length,
    mockExamsCreated,
    mockExamsSkippedExisting,
    questionsCreated,
  };
}

function parseCliArgs(argv: readonly string[]): {
  readonly files: readonly string[];
  readonly dryRun: boolean;
} {
  const files: string[] = [];
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--file') {
      const next = argv[i + 1];
      if (next === undefined || next.trim().length === 0) {
        throw new Error('--file requires a file path');
      }
      files.push(resolve(process.cwd(), next));
      i += 1;
    } else if (!arg.startsWith('-')) {
      files.push(resolve(process.cwd(), arg));
    }
  }

  if (files.length === 0) {
    throw new Error('Provide at least one department bundle file via --file <path>');
  }

  return { files, dryRun };
}

async function runCli(): Promise<void> {
  const { files, dryRun } = parseCliArgs(process.argv.slice(2));

  if (dryRun) {
    for (const filePath of files) {
      const rawText = await readFile(filePath, 'utf8');
      const parsedJson: unknown = JSON.parse(rawText);
      const validated = validateDepartmentBundle(parsedJson);
      let totalQuestions = 0;
      for (const exam of validated.mockExams) {
        for (const q of exam.questions) {
          renderQuestionContentHtml({
            stemMarkdown: q.stemMarkdown,
            options: q.options,
            rationaleMarkdown: q.explanation.rationaleMarkdown,
          });
          totalQuestions += 1;
        }
      }
      console.log(
        JSON.stringify({
          event: 'import_department_dry_run_valid',
          filePath,
          disciplineCode: validated.disciplineCode,
          hasInlineBlueprint: validated.blueprint !== null,
          mockExams: validated.mockExams.length,
          totalQuestions,
        }),
      );
    }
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
    for (const filePath of files) {
      const rawText = await readFile(filePath, 'utf8');
      const parsedJson: unknown = JSON.parse(rawText);
      const summary = await importDepartmentBundle(prisma, parsedJson);
      console.log(JSON.stringify({ event: 'import_department_completed', filePath, ...summary }));
    }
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
    console.error(JSON.stringify({ event: 'import_department_failed', message }));
    process.exit(1);
  });
}
