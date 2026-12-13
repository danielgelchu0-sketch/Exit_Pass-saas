import type { ReadinessBand } from '@prisma/client';

export const MIN_COMPLETED_MOCKS_FOR_ON_TRACK = 1;
export const MIN_TAGGED_ANSWERS_FOR_ON_TRACK = 30;
export const MAX_WEAK_MODULES = 3;
export const ON_TRACK_MARGIN_ABOVE_PASS_MARK = 10;
export const BORDERLINE_MARGIN_BELOW_PASS_MARK = 5;

export interface BlueprintModuleMasteryInput {
  readonly blueprintModuleId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly includesOffline: boolean;
}

export interface ComputeReadinessInput {
  readonly modules: readonly BlueprintModuleMasteryInput[];
  readonly completedMocksCount: number;
  readonly passMarkPercent: number;
}

export interface ReadinessModuleSummary {
  readonly blueprintModuleId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
  readonly includesOffline: boolean;
}

export interface WeakModuleSummary extends ReadinessModuleSummary {
  readonly weightedGapPoints: number;
}

export interface ComputedReadinessResult {
  readonly band: ReadinessBand;
  readonly weightedScoreBand: number;
  readonly minimumSampleMet: boolean;
  readonly completedMocksCount: number;
  readonly totalAnsweredCount: number;
  readonly passMarkPercent: number;
  readonly modules: readonly ReadinessModuleSummary[];
  readonly topWeakModules: readonly WeakModuleSummary[];
  readonly includesOffline: boolean;
  readonly methodSummary: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function buildMethodSummary(input: {
  readonly passMarkPercent: number;
  readonly minimumSampleMet: boolean;
  readonly completedMocksCount: number;
  readonly totalAnsweredCount: number;
  readonly includesOffline: boolean;
}): string {
  const parts: string[] = [
    `Topics are weighted by official blueprint percentages against the ${input.passMarkPercent}% sitting pass mark.`,
  ];

  if (!input.minimumSampleMet) {
    parts.push(
      `Minimum sample not yet reached (${input.completedMocksCount} completed mock(s), ${input.totalAnsweredCount} answered items): complete at least ${MIN_COMPLETED_MOCKS_FOR_ON_TRACK} mock exam or ${MIN_TAGGED_ANSWERS_FOR_ON_TRACK} blueprint-tagged questions before Ready to Pass status can be issued.`,
    );
  } else {
    parts.push(
      `Sample threshold met (${input.completedMocksCount} completed mock(s), ${input.totalAnsweredCount} answered items).`,
    );
  }

  if (input.includesOffline) {
    parts.push('Includes offline practice synced from your device (marked as taken offline).');
  } else {
    parts.push('Based on online scored attempts.');
  }

  parts.push(
    'This qualitative band guides study focus only and is not a numeric pass probability or guarantee of exam outcome.',
  );

  return parts.join(' ');
}

/**
 * Compute qualitative blueprint-weighted Pass Readiness (`BR-008`, `FR-017`).
 * Strictly enforces minimum sample thresholds before issuing `ON_TRACK` and
 * never computes or exposes a numeric pass probability.
 */
export function computeBlueprintReadiness(input: ComputeReadinessInput): ComputedReadinessResult {
  const sortedInput = [...input.modules].sort((a, b) => a.sortOrder - b.sortOrder);
  const passMarkPercent = clampPercent(input.passMarkPercent);
  const completedMocksCount = Math.max(0, Math.trunc(input.completedMocksCount));

  let totalWeight = 0;
  let weightedNumerator = 0;
  let totalAnsweredCount = 0;
  let includesOffline = false;

  const modules: ReadinessModuleSummary[] = [];
  const weakCandidates: Array<{ readonly summary: WeakModuleSummary; readonly rawGap: number }> =
    [];

  for (const mod of sortedInput) {
    const answeredCount = Math.max(0, Math.trunc(mod.answeredCount));
    const correctCount = Math.min(answeredCount, Math.max(0, Math.trunc(mod.correctCount)));
    const accuracyPercent =
      answeredCount > 0 ? Math.round((correctCount * 100) / answeredCount) : 0;
    const modIncludesOffline = answeredCount > 0 && mod.includesOffline;

    totalAnsweredCount += answeredCount;
    if (modIncludesOffline) {
      includesOffline = true;
    }

    totalWeight += mod.weightPercent;
    weightedNumerator += mod.weightPercent * accuracyPercent;

    const summary: ReadinessModuleSummary = {
      blueprintModuleId: mod.blueprintModuleId,
      code: mod.code,
      title: mod.title,
      amharicTitle: mod.amharicTitle,
      weightPercent: mod.weightPercent,
      sortOrder: mod.sortOrder,
      answeredCount,
      correctCount,
      accuracyPercent,
      includesOffline: modIncludesOffline,
    };
    modules.push(summary);

    if (accuracyPercent < passMarkPercent) {
      const rawGap = (passMarkPercent - accuracyPercent) * mod.weightPercent;
      const weightedGapPoints = Math.round(rawGap / 10) / 10;
      weakCandidates.push({
        rawGap,
        summary: {
          ...summary,
          weightedGapPoints,
        },
      });
    }
  }

  const weightedScoreBand = totalWeight > 0 ? Math.round(weightedNumerator / totalWeight) : 0;
  const minimumSampleMet =
    completedMocksCount >= MIN_COMPLETED_MOCKS_FOR_ON_TRACK ||
    totalAnsweredCount >= MIN_TAGGED_ANSWERS_FOR_ON_TRACK;

  const onTrackFloor = Math.min(100, passMarkPercent + ON_TRACK_MARGIN_ABOVE_PASS_MARK);
  const borderlineFloor = Math.max(0, passMarkPercent - BORDERLINE_MARGIN_BELOW_PASS_MARK);

  let band: ReadinessBand;
  if (!minimumSampleMet || totalAnsweredCount === 0) {
    band = 'NOT_YET';
  } else if (weightedScoreBand >= onTrackFloor) {
    band = 'ON_TRACK';
  } else if (weightedScoreBand >= borderlineFloor) {
    band = 'BORDERLINE';
  } else {
    band = 'NOT_YET';
  }

  weakCandidates.sort((a, b) => {
    if (b.rawGap !== a.rawGap) return b.rawGap - a.rawGap;
    if (b.summary.weightPercent !== a.summary.weightPercent) {
      return b.summary.weightPercent - a.summary.weightPercent;
    }
    if (a.summary.accuracyPercent !== b.summary.accuracyPercent) {
      return a.summary.accuracyPercent - b.summary.accuracyPercent;
    }
    return a.summary.sortOrder - b.summary.sortOrder;
  });

  const topWeakModules = weakCandidates.slice(0, MAX_WEAK_MODULES).map((entry) => entry.summary);

  return {
    band,
    weightedScoreBand,
    minimumSampleMet,
    completedMocksCount,
    totalAnsweredCount,
    passMarkPercent,
    modules,
    topWeakModules,
    includesOffline,
    methodSummary: buildMethodSummary({
      passMarkPercent,
      minimumSampleMet,
      completedMocksCount,
      totalAnsweredCount,
      includesOffline,
    }),
  };
}
