import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Image as ImageIcon,
  LayoutGrid,
  RefreshCw,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { ExamNavigator, type NavigatorItemSummary } from '../components/ExamNavigator.tsx';
import { MathContent } from '../components/MathContent.tsx';
import {
  ClientRequestError,
  type AttemptDeliveryItem,
  type AttemptQuestionExplanation,
  type ExitPassApiClient,
  type SaveResponseInput,
  type TutorResponseFeedback,
} from '../lib/api-client.ts';
import {
  computeRemainingSeconds,
  formatCountdown,
  isTimerInDanger,
  loadAllAttemptItems,
  type ActiveAttemptSession,
} from '../lib/exam-session.ts';
import type { OfflineStudyManager } from '../lib/offline-study.ts';

export interface OfflineAccessContext {
  readonly offlineStudy: OfflineStudyManager;
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
}

export interface ExamPlayerPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly attempt: ActiveAttemptSession;
  readonly dataSaverPref: boolean;
  readonly offlineAccess?: OfflineAccessContext | undefined;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onAttemptCompleted: (attemptId: string) => void;
  readonly onExitToHome: () => void;
}

interface QuestionLocalState {
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly timeSpentSeconds: number;
}

function buildInitialFeedback(
  items: readonly AttemptDeliveryItem[],
): Record<string, TutorResponseFeedback> {
  const result: Record<string, TutorResponseFeedback> = {};
  for (const item of items) {
    if (item.selectedOptionId !== null) {
      const selectedOpt = item.options.find((opt) => opt.id === item.selectedOptionId);
      const correctOpt = item.options.find((opt) => opt.isCorrect === true);
      if (selectedOpt?.isCorrect !== undefined) {
        result[item.questionId] = {
          questionId: item.questionId,
          selectedOptionId: item.selectedOptionId,
          isCorrect: selectedOpt.isCorrect,
          correctOptionId: correctOpt?.id ?? null,
          explanation: item.explanation ?? null,
        };
      }
    }
  }
  return result;
}

function TutorFeedbackCard(props: {
  readonly item: AttemptDeliveryItem;
  readonly feedback: TutorResponseFeedback;
}): React.JSX.Element {
  const isCorrect = props.feedback.isCorrect === true;
  const yourOption = props.item.options.find((o) => o.id === props.feedback.selectedOptionId);
  const rightOption = props.item.options.find((o) => o.id === props.feedback.correctOptionId);
  const explanation: AttemptQuestionExplanation | null =
    props.feedback.explanation ?? props.item.explanation ?? null;

  return (
    <section
      aria-live="polite"
      className={`mt-5 rounded-lg border p-4 ${
        isCorrect
          ? 'border-success bg-[var(--ep-color-success-bg)]'
          : 'border-danger bg-[var(--ep-color-danger-bg)]'
      }`}
    >
      <div className="flex items-center gap-2">
        {isCorrect ? (
          <CheckCircle2
            className="h-5 w-5 shrink-0 text-success"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <XCircle className="h-5 w-5 shrink-0 text-danger" strokeWidth={1.75} aria-hidden="true" />
        )}
        <p className={`text-[1rem] font-bold ${isCorrect ? 'text-success' : 'text-danger'}`}>
          {isCorrect ? 'Correct' : 'Wrong'}
        </p>
      </div>

      {!isCorrect && (
        <div className="mt-2 space-y-1 text-[0.875rem] text-text">
          <p>
            <span className="font-semibold">Your answer: </span>
            <span>{yourOption !== undefined ? yourOption.label : 'Not answered'}</span>
          </p>
          {rightOption !== undefined && (
            <p>
              <span className="font-semibold">Right answer: </span>
              <span>{rightOption.label}</span>
            </p>
          )}
        </div>
      )}

      {explanation !== null && (
        <div className="mt-3 border-t border-border pt-3 text-[1rem] leading-[1.5] text-text">
          <h3 className="text-[0.875rem] font-semibold uppercase tracking-wide text-muted">
            Explanation
          </h3>
          <div className="mt-1.5">
            <MathContent
              renderedHtml={explanation.rationaleHtml}
              fallbackText={explanation.rationaleMarkdown}
            />
          </div>
          {explanation.amharicConceptNotes !== null &&
            explanation.amharicConceptNotes.trim().length > 0 && (
              <div
                lang="am"
                className="mt-3 rounded-md border border-border bg-surface p-3 text-[1rem] leading-[1.75] text-text"
              >
                {explanation.amharicConceptNotes}
              </div>
            )}
        </div>
      )}
    </section>
  );
}

/**
 * Exam Mode (`TIMED`) and Practice Mode (`TUTOR`) player implementing `docs/02_DESIGN_SYSTEM.md §5 & §8`.
 */
export function ExamPlayerPage(props: ExamPlayerPageProps): React.JSX.Element {
  const isTimedMode = props.attempt.mode === 'TIMED';

  const [items, setItems] = useState<readonly AttemptDeliveryItem[]>([]);
  const [localState, setLocalState] = useState<Record<string, QuestionLocalState>>({});
  const [tutorFeedback, setTutorFeedback] = useState<Record<string, TutorResponseFeedback>>({});
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState<boolean>(false);
  const [navigatorOpenMobile, setNavigatorOpenMobile] = useState<boolean>(false);
  const [loadedMediaKeys, setLoadedMediaKeys] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const dirtyQueueRef = useRef<Map<string, SaveResponseInput>>(new Map());
  const localStateRef = useRef<Record<string, QuestionLocalState>>({});
  const questionStartMsRef = useRef<number>(Date.now());
  const autoSubmittedRef = useRef<boolean>(false);

  useEffect(() => {
    localStateRef.current = localState;
  }, [localState]);

  const fetchItems = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const data =
        props.attempt.isOffline === true && props.offlineAccess !== undefined
          ? await props.offlineAccess.offlineStudy.getOfflineAttemptItems({
              attemptId: props.attempt.attemptId,
              userId: props.offlineAccess.userId,
              deviceId: props.offlineAccess.deviceId,
              deviceFingerprint: props.offlineAccess.deviceFingerprint,
            })
          : await props.withTokenRefresh((token) =>
              loadAllAttemptItems(props.apiClient, token, props.attempt.attemptId),
            );
      if (data.status !== 'IN_PROGRESS') {
        props.onAttemptCompleted(props.attempt.attemptId);
        return;
      }
      const initialLocal: Record<string, QuestionLocalState> = {};
      for (const item of data.items) {
        initialLocal[item.questionId] = {
          selectedOptionId: item.selectedOptionId,
          isFlagged: item.isFlagged,
          timeSpentSeconds: 0,
        };
      }
      setItems(data.items);
      setLocalState(initialLocal);
      localStateRef.current = initialLocal;
      setTutorFeedback(data.mode === 'TUTOR' ? buildInitialFeedback(data.items) : {});
      setCurrentIndex(0);
      questionStartMsRef.current = Date.now();
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setLoadError(err.userMessage);
      } else if (err instanceof Error && props.attempt.isOffline === true) {
        setLoadError(err.message);
      } else {
        setLoadError('Connection is slow. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [props]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const flushDirtyResponses = useCallback(
    async (explicitBatch?: readonly SaveResponseInput[]): Promise<boolean> => {
      const batch = explicitBatch ?? Array.from(dirtyQueueRef.current.values());
      if (batch.length === 0) return true;

      if (explicitBatch === undefined) {
        dirtyQueueRef.current.clear();
      }

      setSaving(true);
      setActionError(null);
      try {
        const res =
          props.attempt.isOffline === true && props.offlineAccess !== undefined
            ? await props.offlineAccess.offlineStudy.saveOfflineAttemptResponses({
                attemptId: props.attempt.attemptId,
                userId: props.offlineAccess.userId,
                deviceId: props.offlineAccess.deviceId,
                deviceFingerprint: props.offlineAccess.deviceFingerprint,
                responses: batch,
              })
            : await props.withTokenRefresh((token) =>
                props.apiClient.saveAttemptResponses(token, props.attempt.attemptId, batch),
              );
        if (res.feedback !== undefined && res.feedback.length > 0) {
          setTutorFeedback((prev) => {
            const next = { ...prev };
            for (const fb of res.feedback ?? []) {
              next[fb.questionId] = fb;
            }
            return next;
          });
        }
        return true;
      } catch (err: unknown) {
        if (err instanceof ClientRequestError && err.code === 'ATTEMPT_LOCKED') {
          if (!autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            setSubmitting(true);
            try {
              await props.withTokenRefresh((token) =>
                props.apiClient.submitAttempt(token, props.attempt.attemptId),
              );
            } catch {
              // Proceed to result view even if submit already auto-finalized.
            }
            props.onAttemptCompleted(props.attempt.attemptId);
          }
          return false;
        }
        for (const item of batch) {
          dirtyQueueRef.current.set(item.questionId, item);
        }
        setActionError(
          err instanceof ClientRequestError
            ? err.userMessage
            : 'Could not save your answer yet. Please check your connection.',
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [props],
  );

  const handleSubmitAttempt = useCallback(
    async (expired = false): Promise<void> => {
      if (submitting) return;
      setSubmitting(true);
      setConfirmSubmitOpen(false);
      setActionError(null);

      try {
        await flushDirtyResponses();
        if (props.attempt.isOffline === true && props.offlineAccess !== undefined) {
          await props.offlineAccess.offlineStudy.submitOfflineAttempt({
            attemptId: props.attempt.attemptId,
            userId: props.offlineAccess.userId,
            deviceId: props.offlineAccess.deviceId,
            deviceFingerprint: props.offlineAccess.deviceFingerprint,
            expired,
          });
        } else {
          await props.withTokenRefresh((token) =>
            props.apiClient.submitAttempt(token, props.attempt.attemptId),
          );
        }
        props.onAttemptCompleted(props.attempt.attemptId);
      } catch (err: unknown) {
        if (err instanceof ClientRequestError && err.code === 'ATTEMPT_LOCKED') {
          props.onAttemptCompleted(props.attempt.attemptId);
          return;
        }
        setActionError(
          err instanceof ClientRequestError
            ? err.userMessage
            : 'Connection is slow. Please try again.',
        );
        setSubmitting(false);
      }
    },
    [flushDirtyResponses, props, submitting],
  );

  // Countdown tick in TIMED mode + automatic submit at 00:00.
  useEffect(() => {
    if (!isTimedMode || props.attempt.expiresAt === null || loading) {
      return undefined;
    }

    const interval = window.setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      const rem = computeRemainingSeconds(props.attempt.expiresAt, currentNow);
      if (rem !== null && rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmitAttempt(true);
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [handleSubmitAttempt, isTimedMode, loading, props.attempt.expiresAt]);

  const currentItem = items[currentIndex];
  const currentLocal =
    currentItem !== undefined
      ? (localState[currentItem.questionId] ?? {
          selectedOptionId: currentItem.selectedOptionId,
          isFlagged: currentItem.isFlagged,
          timeSpentSeconds: 0,
        })
      : undefined;

  const commitQuestionTime = useCallback((questionId: string): number => {
    const elapsedSec = Math.max(0, Math.round((Date.now() - questionStartMsRef.current) / 1000));
    questionStartMsRef.current = Date.now();
    const prev = localStateRef.current[questionId];
    const nextTotal = (prev?.timeSpentSeconds ?? 0) + elapsedSec;
    return nextTotal;
  }, []);

  const navigateToQuestion = useCallback(
    (nextIdx: number): void => {
      if (nextIdx < 0 || nextIdx >= items.length || nextIdx === currentIndex) {
        return;
      }
      if (currentItem !== undefined) {
        const prev = localStateRef.current[currentItem.questionId];
        const totalTime = commitQuestionTime(currentItem.questionId);
        if (prev !== undefined) {
          setLocalState((s) => ({
            ...s,
            [currentItem.questionId]: { ...prev, timeSpentSeconds: totalTime },
          }));
          if (dirtyQueueRef.current.has(currentItem.questionId)) {
            dirtyQueueRef.current.set(currentItem.questionId, {
              questionId: currentItem.questionId,
              selectedOptionId: prev.selectedOptionId,
              isFlagged: prev.isFlagged,
              timeSpentSeconds: totalTime,
            });
          }
        }
      }
      setCurrentIndex(nextIdx);
      questionStartMsRef.current = Date.now();
      void flushDirtyResponses();
    },
    [commitQuestionTime, currentIndex, currentItem, flushDirtyResponses, items.length],
  );

  const handleSelectOption = useCallback(
    (questionId: string, optionId: string): void => {
      const prev = localStateRef.current[questionId] ?? {
        selectedOptionId: null,
        isFlagged: false,
        timeSpentSeconds: 0,
      };
      const totalTime = commitQuestionTime(questionId);
      const updated: QuestionLocalState = {
        selectedOptionId: optionId,
        isFlagged: prev.isFlagged,
        timeSpentSeconds: totalTime,
      };
      setLocalState((s) => ({ ...s, [questionId]: updated }));

      const payload: SaveResponseInput = {
        questionId,
        selectedOptionId: optionId,
        isFlagged: updated.isFlagged,
        timeSpentSeconds: totalTime,
      };
      dirtyQueueRef.current.set(questionId, payload);
      void flushDirtyResponses();
    },
    [commitQuestionTime, flushDirtyResponses],
  );

  const handleToggleFlag = useCallback(
    (questionId: string): void => {
      const prev = localStateRef.current[questionId] ?? {
        selectedOptionId: null,
        isFlagged: false,
        timeSpentSeconds: 0,
      };
      const totalTime = commitQuestionTime(questionId);
      const updated: QuestionLocalState = {
        selectedOptionId: prev.selectedOptionId,
        isFlagged: !prev.isFlagged,
        timeSpentSeconds: totalTime,
      };
      setLocalState((s) => ({ ...s, [questionId]: updated }));

      const payload: SaveResponseInput = {
        questionId,
        selectedOptionId: updated.selectedOptionId,
        isFlagged: updated.isFlagged,
        timeSpentSeconds: totalTime,
      };
      dirtyQueueRef.current.set(questionId, payload);
      void flushDirtyResponses();
    },
    [commitQuestionTime, flushDirtyResponses],
  );

  const remainingSeconds = useMemo(
    () => (isTimedMode ? computeRemainingSeconds(props.attempt.expiresAt, nowMs) : null),
    [isTimedMode, nowMs, props.attempt.expiresAt],
  );
  const timerDanger = isTimerInDanger(remainingSeconds);

  const navigatorSummaries: readonly NavigatorItemSummary[] = useMemo(
    () =>
      items.map((item) => {
        const state = localState[item.questionId];
        return {
          questionId: item.questionId,
          sortOrder: item.sortOrder,
          isAnswered: (state?.selectedOptionId ?? item.selectedOptionId) !== null,
          isFlagged: state?.isFlagged ?? item.isFlagged,
        };
      }),
    [items, localState],
  );

  const unansweredCount = navigatorSummaries.filter((s) => !s.isAnswered).length;
  const currentFeedback =
    !isTimedMode && currentItem !== undefined ? tutorFeedback[currentItem.questionId] : undefined;

  return (
    <div className="min-h-screen bg-bg text-text">
      {/* Fixed 56px Top Bar (docs/02 §5.1) */}
      <header className="fixed inset-x-0 top-0 z-30 h-[3.5rem] border-b border-border bg-surface">
        <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-1.5">
            {!isTimedMode && (
              <button
                type="button"
                onClick={props.onExitToHome}
                aria-label="Back to home"
                className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <ArrowLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setNavigatorOpenMobile(true)}
              aria-label="Open question list"
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-md border border-border bg-surface-alt px-2.5 text-[0.875rem] font-semibold text-text hover:bg-surface lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <LayoutGrid className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="tabular-nums">
                {items.length > 0 ? `Q ${currentIndex + 1} / ${items.length}` : 'Q --'}
              </span>
            </button>

            <span className="hidden text-[0.875rem] font-semibold text-text tabular-nums lg:inline">
              {items.length > 0 ? `Question ${currentIndex + 1} of ${items.length}` : 'Loading...'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {props.attempt.isOffline === true && (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2 py-1 text-[0.75rem] font-semibold text-text"
              >
                <WifiOff
                  className="h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Studying Offline</span>
                <span className="sm:hidden">Offline</span>
              </span>
            )}
            {isTimedMode && remainingSeconds !== null ? (
              <div
                aria-live="off"
                aria-label={`Time remaining ${formatCountdown(remainingSeconds)}`}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md border px-2.5 text-[0.875rem] font-bold tabular-nums ${
                  timerDanger
                    ? 'border-danger bg-[var(--ep-color-danger-bg)] text-danger'
                    : 'border-border bg-surface-alt text-text'
                }`}
              >
                <Clock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{formatCountdown(remainingSeconds)}</span>
              </div>
            ) : (
              <span className="rounded-md border border-border bg-surface-alt px-2.5 py-1.5 text-[0.875rem] font-medium text-muted">
                Practice Mode
              </span>
            )}

            {currentItem !== undefined && (
              <button
                type="button"
                onClick={() => handleToggleFlag(currentItem.questionId)}
                aria-pressed={currentLocal?.isFlagged === true}
                aria-label={
                  currentLocal?.isFlagged === true ? 'Remove flag' : 'Flag question for review'
                }
                className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-md border px-2.5 text-[0.875rem] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                  currentLocal?.isFlagged === true
                    ? 'border-accent bg-[var(--ep-color-warning-bg)] text-accent'
                    : 'border-border bg-surface text-text hover:bg-surface-alt'
                }`}
              >
                <Flag className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">
                  {currentLocal?.isFlagged === true ? 'Flagged' : 'Flag'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Scrollable Main Content Pane */}
      <main className="mx-auto w-full max-w-6xl px-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] pt-[4.5rem] sm:px-4">
        {loading && (
          <div className="mx-auto max-w-[68ch] space-y-4 py-4" aria-label="Loading questions">
            <div className="h-28 rounded-lg border border-border bg-surface-alt" />
            <div className="h-12 rounded-md border border-border bg-surface-alt" />
            <div className="h-12 rounded-md border border-border bg-surface-alt" />
            <div className="h-12 rounded-md border border-border bg-surface-alt" />
            <div className="h-12 rounded-md border border-border bg-surface-alt" />
          </div>
        )}

        {!loading && loadError !== null && (
          <div
            role="alert"
            className="mx-auto max-w-[68ch] space-y-3 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-5 text-[0.875rem] text-danger"
          >
            <p>{loadError}</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void fetchItems()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-danger bg-surface px-4 font-semibold text-danger hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={props.onExitToHome}
                className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Back to Home
              </button>
            </div>
          </div>
        )}

        {!loading && loadError === null && items.length === 0 && (
          <div className="mx-auto max-w-[68ch] space-y-3 rounded-lg border border-border bg-surface p-6 text-center">
            <p className="text-[1rem] text-text">No questions are available in this session yet.</p>
            <button
              type="button"
              onClick={props.onExitToHome}
              className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Back to Home
            </button>
          </div>
        )}

        {!loading && loadError === null && currentItem !== undefined && (
          <div className="lg:grid lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-6">
            <ExamNavigator
              items={navigatorSummaries}
              currentIndex={currentIndex}
              isOpenMobile={navigatorOpenMobile}
              isTimedMode={isTimedMode}
              isSubmitting={submitting}
              onSelectIndex={navigateToQuestion}
              onCloseMobile={() => setNavigatorOpenMobile(false)}
              onRequestSubmit={() => setConfirmSubmitOpen(true)}
            />

            <article className="mx-auto w-full min-w-0 max-w-[68ch] rounded-lg border border-border bg-surface p-4 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[0.875rem] text-muted">
                <span className="font-semibold text-text">
                  Question {currentIndex + 1} of {items.length}
                </span>
                {saving && <span>Saving...</span>}
              </div>

              {actionError !== null && (
                <div
                  role="alert"
                  className="mb-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
                >
                  {actionError}
                </div>
              )}

              {/* Question Stem */}
              <div className="text-[1rem] leading-[1.5] text-text">
                <MathContent
                  renderedHtml={currentItem.stemRenderedHtml}
                  fallbackText={currentItem.stemMarkdown}
                />
              </div>

              {/* Data-Saver-safe Media Frame (explicit aspect-ratio for CLS = 0) */}
              {currentItem.mediaObjectKey !== null && (
                <div className="mt-4 aspect-video w-full overflow-hidden rounded-md border border-border bg-surface-alt p-4 flex flex-col items-center justify-center text-center">
                  <ImageIcon className="h-6 w-6 text-muted" strokeWidth={1.75} aria-hidden="true" />
                  <p className="mt-2 text-[0.875rem] text-text">
                    {currentItem.mediaAltText ?? 'Reference diagram for this question'}
                  </p>
                  {props.dataSaverPref && loadedMediaKeys[currentItem.mediaObjectKey] !== true && (
                    <button
                      type="button"
                      onClick={() =>
                        setLoadedMediaKeys((prev) => ({
                          ...prev,
                          [currentItem.mediaObjectKey as string]: true,
                        }))
                      }
                      className="mt-2 inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      Load image
                    </button>
                  )}
                </div>
              )}

              {/* Answer Options Stack (>= 48px rows) */}
              <fieldset className="mt-5">
                <legend className="sr-only">Answer choices</legend>
                <div className="space-y-3">
                  {currentItem.options.map((option) => {
                    const isSelected = currentLocal?.selectedOptionId === option.id;
                    const inputId = `q-${currentItem.questionId}-opt-${option.id}`;
                    const showTutorCorrect =
                      currentFeedback !== undefined &&
                      currentFeedback.correctOptionId === option.id;
                    const showTutorWrongSelected =
                      currentFeedback !== undefined &&
                      isSelected &&
                      currentFeedback.isCorrect === false;

                    let borderClass = 'border-border bg-surface hover:bg-surface-alt';
                    if (showTutorCorrect) {
                      borderClass = 'border-2 border-success bg-[var(--ep-color-success-bg)]';
                    } else if (showTutorWrongSelected) {
                      borderClass = 'border-2 border-danger bg-[var(--ep-color-danger-bg)]';
                    } else if (isSelected) {
                      borderClass = 'border-2 border-primary bg-surface-alt';
                    }

                    return (
                      <label
                        key={option.id}
                        htmlFor={inputId}
                        className={`flex min-h-[48px] w-full cursor-pointer items-start gap-3 rounded-md border p-3 focus-within:outline focus-within:outline-2 focus-within:outline-primary ${borderClass}`}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name={`question-${currentItem.questionId}`}
                          value={option.id}
                          checked={isSelected}
                          onChange={() => handleSelectOption(currentItem.questionId, option.id)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border text-[0.875rem] font-bold ${
                            isSelected
                              ? 'border-primary bg-primary text-on-primary'
                              : 'border-border bg-surface-alt text-text'
                          }`}
                        >
                          {option.label}
                        </span>
                        <span className="min-w-0 flex-1 text-[1rem] leading-[1.5] text-text">
                          <MathContent
                            renderedHtml={option.bodyRenderedHtml}
                            fallbackText={option.bodyMarkdown}
                            inline
                          />
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {currentFeedback !== undefined && (
                <TutorFeedbackCard item={currentItem} feedback={currentFeedback} />
              )}
            </article>
          </div>
        )}
      </main>

      {/* Fixed Bottom Action Bar (4rem + safe-area) */}
      {!loading && loadError === null && items.length > 0 && (
        <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom,0px)]">
          <div className="mx-auto flex h-[4rem] w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-4">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => navigateToQuestion(currentIndex - 1)}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Previous</span>
            </button>

            <div className="flex items-center gap-2">
              {currentIndex < items.length - 1 ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmSubmitOpen(true)}
                    className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-3 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {isTimedMode ? 'Submit' : 'Finish'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToQuestion(currentIndex + 1)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <span>Next</span>
                    <ArrowRight
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {submitting ? 'Submitting...' : isTimedMode ? 'Submit Exam' : 'Finish Practice'}
                </button>
              )}
            </div>
          </div>
        </footer>
      )}

      {/* Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-submit-heading"
        >
          <div className="w-full max-w-md rounded-lg border border-border bg-surface p-5 shadow-[var(--ep-shadow-sheet)]">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="mt-0.5 h-6 w-6 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div>
                <h2 id="confirm-submit-heading" className="text-[1.125rem] font-semibold text-text">
                  {isTimedMode ? 'Submit your exam?' : 'Finish this practice session?'}
                </h2>
                <p className="mt-1.5 text-[0.875rem] leading-[1.5] text-muted">
                  {unansweredCount > 0
                    ? `You still have ${unansweredCount} unanswered ${
                        unansweredCount === 1 ? 'question' : 'questions'
                      }. You can review every answer and explanation after submitting.`
                    : 'All questions are answered. Submit now to see your score and review explanations.'}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
                className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Keep Working
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitAttempt()}
                className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                {submitting ? 'Submitting...' : isTimedMode ? 'Yes, Submit Exam' : 'Yes, Finish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
