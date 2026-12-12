import type {
  AttemptDeliveryItem,
  AttemptReviewItem,
  ExamAttemptMode,
  ExitPassApiClient,
  GetAttemptItemsResponse,
} from './api-client.ts';

export type NavigatorTileState = 'current' | 'flagged' | 'answered' | 'unvisited';
export type ReviewFilter = 'all' | 'wrong' | 'flagged';

export interface ActiveAttemptSession {
  readonly attemptId: string;
  readonly mode: ExamAttemptMode;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly title: string;
  readonly isOffline?: boolean | undefined;
  readonly packId?: string | undefined;
  readonly disciplineId?: string | undefined;
}

export const TIMER_DANGER_THRESHOLD_SECONDS = 300; // < 5 minutes remaining

/**
 * Compute remaining whole seconds until `expiresAtIso`. Returns `null` when untimed.
 */
export function computeRemainingSeconds(expiresAtIso: string | null, nowMs: number): number | null {
  if (expiresAtIso === null) {
    return null;
  }
  const expiresMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresMs)) {
    return null;
  }
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / 1000);
}

/**
 * Format remaining seconds into `MM:SS` or `H:MM:SS` using zero-padded digits.
 */
export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function isTimerInDanger(remainingSeconds: number | null): boolean {
  return remainingSeconds !== null && remainingSeconds < TIMER_DANGER_THRESHOLD_SECONDS;
}

export function getNavigatorTileState(input: {
  readonly isCurrent: boolean;
  readonly isFlagged: boolean;
  readonly isAnswered: boolean;
}): NavigatorTileState {
  if (input.isCurrent) return 'current';
  if (input.isFlagged) return 'flagged';
  if (input.isAnswered) return 'answered';
  return 'unvisited';
}

export function filterReviewItems(
  items: readonly AttemptReviewItem[],
  filter: ReviewFilter,
): readonly AttemptReviewItem[] {
  if (filter === 'wrong') {
    return items.filter((item) => !item.isCorrect);
  }
  if (filter === 'flagged') {
    return items.filter((item) => item.isFlagged);
  }
  return items;
}

export function countReviewTabs(items: readonly AttemptReviewItem[]): {
  readonly all: number;
  readonly wrong: number;
  readonly flagged: number;
} {
  let wrong = 0;
  let flagged = 0;
  for (const item of items) {
    if (!item.isCorrect) wrong += 1;
    if (item.isFlagged) flagged += 1;
  }
  return {
    all: items.length,
    wrong,
    flagged,
  };
}

/**
 * Fetch all paginated items for an attempt (API page limit is 100).
 */
export async function loadAllAttemptItems(
  apiClient: Pick<ExitPassApiClient, 'getAttemptItems'>,
  accessToken: string,
  attemptId: string,
): Promise<GetAttemptItemsResponse> {
  const pageLimit = 100;
  const firstPage = await apiClient.getAttemptItems(accessToken, attemptId, {
    offset: 0,
    limit: pageLimit,
  });

  if (firstPage.items.length >= firstPage.totalCount || firstPage.items.length === 0) {
    return firstPage;
  }

  const allItems: AttemptDeliveryItem[] = [...firstPage.items];
  while (allItems.length < firstPage.totalCount) {
    const nextPage = await apiClient.getAttemptItems(accessToken, attemptId, {
      offset: allItems.length,
      limit: pageLimit,
    });
    if (nextPage.items.length === 0) {
      break;
    }
    allItems.push(...nextPage.items);
  }

  return {
    ...firstPage,
    offset: 0,
    limit: allItems.length,
    items: allItems,
  };
}

const ACTIVE_ATTEMPT_KEY = 'exitpass.active_attempt.v1';

export function loadActiveAttemptSession(): ActiveAttemptSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_ATTEMPT_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveAttemptSession>;
    if (
      typeof parsed.attemptId !== 'string' ||
      (parsed.mode !== 'TIMED' && parsed.mode !== 'TUTOR') ||
      typeof parsed.startedAt !== 'string'
    ) {
      return null;
    }
    return {
      attemptId: parsed.attemptId,
      mode: parsed.mode,
      startedAt: parsed.startedAt,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : null,
      title: typeof parsed.title === 'string' && parsed.title.length > 0 ? parsed.title : 'Exam',
      ...(parsed.isOffline === true ? { isOffline: true } : {}),
      ...(typeof parsed.packId === 'string' ? { packId: parsed.packId } : {}),
      ...(typeof parsed.disciplineId === 'string' ? { disciplineId: parsed.disciplineId } : {}),
    };
  } catch {
    return null;
  }
}

export function saveActiveAttemptSession(attempt: ActiveAttemptSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (attempt === null) {
      window.sessionStorage.removeItem(ACTIVE_ATTEMPT_KEY);
      return;
    }
    window.sessionStorage.setItem(ACTIVE_ATTEMPT_KEY, JSON.stringify(attempt));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}
