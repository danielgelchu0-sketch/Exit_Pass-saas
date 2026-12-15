import type {
  ReadinessBand,
  ReadinessMeResponse,
  ReadinessModuleSummary,
  WeakModuleSummary,
} from './api-client.ts';
import { formatSittingValidityLabel } from './checkout-helpers.ts';

export type ReadinessTone = 'danger' | 'warning' | 'success' | 'info';

export interface ReadinessBandDisplay {
  readonly label: 'Needs More Practice' | 'Almost Ready' | 'Ready to Pass';
  readonly tone: ReadinessTone;
  readonly summary: string;
}

export interface TopicProgressViewItem {
  readonly blueprintModuleId: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
  readonly hasPracticeData: boolean;
  readonly meetsPassMark: boolean;
  readonly includesOffline: boolean;
  readonly statusLabel: string;
  readonly progressAriaLabel: string;
}

export interface WeakTopicActionItem {
  readonly blueprintModuleId: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
  readonly hasPracticeData: boolean;
  readonly includesOffline: boolean;
  readonly summaryLabel: string;
}

export interface ReadinessViewModel {
  readonly bandDisplay: ReadinessBandDisplay;
  readonly sampleSummary: string;
  readonly passMarkLabel: string;
  readonly offlineNote: string | null;
  readonly weakTopics: readonly WeakTopicActionItem[];
  readonly allTopics: readonly TopicProgressViewItem[];
  readonly methodSummary: string;
  readonly updatedAtLabel: string;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const READINESS_CACHE_KEY_PREFIX = 'exitpass.readiness.v1';

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function getDefaultStorage(): KeyValueStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cacheKey(userId: string, disciplineId: string): string {
  return `${READINESS_CACHE_KEY_PREFIX}:${userId}:${disciplineId}`;
}

/**
 * Translate server readiness band into plain everyday English per `docs/02_DESIGN_SYSTEM.md §8`.
 * Never exposes internal enum names (`NOT_YET`, `BORDERLINE`, `ON_TRACK`) or probability numbers.
 */
export function formatReadinessBand(
  band: ReadinessBand,
  minimumSampleMet: boolean,
  totalAnsweredCount: number,
): ReadinessBandDisplay {
  if (band === 'ON_TRACK') {
    return {
      label: 'Ready to Pass',
      tone: 'success',
      summary:
        'Your topic scores are well above the pass mark. Keep taking timed mocks and reviewing weak spots.',
    };
  }

  if (band === 'BORDERLINE') {
    return {
      label: 'Almost Ready',
      tone: 'warning',
      summary:
        'You are close to the pass mark. Practice your weakest topics below to feel confident before exam day.',
    };
  }

  if (!minimumSampleMet || totalAnsweredCount === 0) {
    return {
      label: 'Needs More Practice',
      tone: 'info',
      summary:
        'Complete at least 1 timed mock exam or 30 topic questions to unlock a full readiness check.',
    };
  }

  return {
    label: 'Needs More Practice',
    tone: 'danger',
    summary:
      'Your current topic scores are below the pass mark. Practice your weakest topics below and try another mock exam.',
  };
}

function buildTopicProgressItem(
  mod: ReadinessModuleSummary,
  passMarkPercent: number,
): TopicProgressViewItem {
  const answeredCount = Math.max(0, Math.trunc(mod.answeredCount));
  const correctCount = Math.min(answeredCount, Math.max(0, Math.trunc(mod.correctCount)));
  const accuracyPercent = answeredCount > 0 ? clampPercent(mod.accuracyPercent) : 0;
  const hasPracticeData = answeredCount > 0;
  const meetsPassMark = hasPracticeData && accuracyPercent >= passMarkPercent;

  const statusLabel = hasPracticeData
    ? `${correctCount} / ${answeredCount} correct (${accuracyPercent}%)`
    : 'Not practiced yet';

  const progressAriaLabel = hasPracticeData
    ? `${mod.title}: ${accuracyPercent} percent correct (${correctCount} of ${answeredCount} questions)`
    : `${mod.title}: Not practiced yet`;

  return {
    blueprintModuleId: mod.blueprintModuleId,
    title: mod.title,
    amharicTitle: mod.amharicTitle,
    weightPercent: clampPercent(mod.weightPercent),
    answeredCount,
    correctCount,
    accuracyPercent,
    hasPracticeData,
    meetsPassMark,
    includesOffline: hasPracticeData && mod.includesOffline,
    statusLabel,
    progressAriaLabel,
  };
}

function buildWeakTopicItem(mod: WeakModuleSummary): WeakTopicActionItem {
  const answeredCount = Math.max(0, Math.trunc(mod.answeredCount));
  const correctCount = Math.min(answeredCount, Math.max(0, Math.trunc(mod.correctCount)));
  const accuracyPercent = answeredCount > 0 ? clampPercent(mod.accuracyPercent) : 0;
  const hasPracticeData = answeredCount > 0;
  const weightPercent = clampPercent(mod.weightPercent);

  const summaryLabel = hasPracticeData
    ? `${correctCount} / ${answeredCount} correct (${accuracyPercent}%) · ${weightPercent}% of exam`
    : `Not practiced yet · ${weightPercent}% of exam`;

  return {
    blueprintModuleId: mod.blueprintModuleId,
    title: mod.title,
    amharicTitle: mod.amharicTitle,
    weightPercent,
    answeredCount,
    correctCount,
    accuracyPercent,
    hasPracticeData,
    includesOffline: hasPracticeData && mod.includesOffline,
    summaryLabel,
  };
}

/**
 * Build a plain-English learner Readiness view model from `GET /v1/readiness/me`.
 * Contains zero numeric pass probability predictions (`BR-008`).
 */
export function buildReadinessViewModel(data: ReadinessMeResponse): ReadinessViewModel {
  const passMarkPercent = clampPercent(data.passMarkPercent);
  const completedMocksCount = Math.max(0, Math.trunc(data.completedMocksCount));
  const totalAnsweredCount = Math.max(0, Math.trunc(data.totalAnsweredCount));

  const sortedModules = [...data.modules].sort((a, b) => a.sortOrder - b.sortOrder);
  const allTopics = sortedModules.map((mod) => buildTopicProgressItem(mod, passMarkPercent));
  const weakTopics = data.topWeakModules.slice(0, 3).map(buildWeakTopicItem);

  const mockWord = completedMocksCount === 1 ? 'mock exam' : 'mock exams';
  const questionWord = totalAnsweredCount === 1 ? 'question' : 'questions';
  const sampleSummary =
    totalAnsweredCount === 0
      ? 'No scored exams or practice questions recorded yet.'
      : `Based on ${completedMocksCount} completed ${mockWord} and ${totalAnsweredCount} answered ${questionWord}.`;

  return {
    bandDisplay: formatReadinessBand(data.band, data.minimumSampleMet, totalAnsweredCount),
    sampleSummary,
    passMarkLabel: `Target pass mark: ${passMarkPercent}%`,
    offlineNote: data.includesOffline ? 'Includes offline practice' : null,
    weakTopics,
    allTopics,
    methodSummary: data.methodSummary,
    updatedAtLabel: formatSittingValidityLabel(data.computedAt),
  };
}

/** Save the last fetched non-sensitive readiness summary for offline viewing. */
export function saveStoredReadinessSnapshot(
  userId: string,
  data: ReadinessMeResponse,
  storage: KeyValueStorageLike | null = getDefaultStorage(),
): void {
  if (storage === null) return;
  try {
    storage.setItem(cacheKey(userId, data.disciplineId), JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

/** Load the last saved readiness summary for the active user and department. */
export function loadStoredReadinessSnapshot(
  userId: string,
  disciplineId: string,
  storage: KeyValueStorageLike | null = getDefaultStorage(),
): ReadinessMeResponse | null {
  if (storage === null) return null;
  try {
    const raw = storage.getItem(cacheKey(userId, disciplineId));
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<ReadinessMeResponse>;
    if (
      parsed.disciplineId !== disciplineId ||
      (parsed.band !== 'NOT_YET' && parsed.band !== 'BORDERLINE' && parsed.band !== 'ON_TRACK') ||
      !Array.isArray(parsed.modules) ||
      !Array.isArray(parsed.topWeakModules) ||
      typeof parsed.methodSummary !== 'string'
    ) {
      return null;
    }
    return parsed as ReadinessMeResponse;
  } catch {
    return null;
  }
}
