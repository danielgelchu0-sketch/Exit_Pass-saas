import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Flag, RefreshCw, Sparkles, WifiOff, XCircle } from 'lucide-react';
import { MathContent } from '../components/MathContent.tsx';
import { QuestionMediaFrame } from '../components/QuestionMediaFrame.tsx';
import {
  ClientRequestError,
  type AttemptReviewItem,
  type ExitPassApiClient,
  type GetAttemptResultResponse,
} from '../lib/api-client.ts';
import { countReviewTabs, filterReviewItems, type ReviewFilter } from '../lib/exam-session.ts';
import type { OfflineAccessContext } from './ExamPlayerPage.tsx';

export interface ExamReviewPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly attemptId: string;
  readonly dataSaverPref: boolean;
  readonly offlineAccess?: OfflineAccessContext | undefined;
  readonly showUpgradeCta?: boolean | undefined;
  readonly onOpenShowcase?: (() => void) | undefined;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onBackHome: () => void;
}

function ReviewQuestionCard(props: {
  readonly item: AttemptReviewItem;
  readonly displayNumber: number;
  readonly dataSaverPref: boolean;
  readonly isMediaLoaded: boolean;
  readonly onLoadImage: (mediaObjectKey: string) => void;
}): React.JSX.Element {
  const { item } = props;
  const yourOption = item.options.find((opt) => opt.id === item.selectedOptionId);
  const rightOption = item.options.find((opt) => opt.id === item.correctOptionId);

  return (
    <article className="rounded-lg border border-border bg-surface p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[0.875rem]">
        <span className="font-semibold text-text">Question {props.displayNumber}</span>
        {item.isFlagged && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-accent bg-[var(--ep-color-warning-bg)] px-2 py-0.5 font-medium text-accent">
            <Flag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Marked for review</span>
          </span>
        )}
      </div>

      <div className="text-[1rem] leading-[1.5] text-text">
        <MathContent renderedHtml={item.stemRenderedHtml} fallbackText={item.stemMarkdown} />
      </div>

      {item.mediaObjectKey !== null && (
        <QuestionMediaFrame
          mediaObjectKey={item.mediaObjectKey}
          mediaAltText={item.mediaAltText}
          dataSaverPref={props.dataSaverPref}
          isLoaded={props.isMediaLoaded}
          onLoadImage={props.onLoadImage}
        />
      )}

      <ul className="mt-4 space-y-2">
        {item.options.map((opt) => {
          const isSelected = opt.id === item.selectedOptionId;
          const isRight = opt.id === item.correctOptionId;
          let rowClass = 'border-border bg-surface-alt';
          if (isRight) {
            rowClass = 'border-2 border-success bg-[var(--ep-color-success-bg)]';
          } else if (isSelected && !item.isCorrect) {
            rowClass = 'border-2 border-danger bg-[var(--ep-color-danger-bg)]';
          }

          return (
            <li
              key={opt.id}
              className={`flex min-h-[48px] items-start gap-3 rounded-md border p-3 text-[1rem] leading-[1.5] text-text ${rowClass}`}
            >
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-[0.875rem] font-bold">
                {opt.label}
              </span>
              <span className="min-w-0 flex-1">
                <MathContent
                  renderedHtml={opt.bodyRenderedHtml}
                  fallbackText={opt.bodyMarkdown}
                  inline
                />
              </span>
            </li>
          );
        })}
      </ul>

      {/* Result + Explanation directly below question (docs/02 §8.2) */}
      <div
        className={`mt-4 rounded-md border p-4 ${
          item.isCorrect
            ? 'border-success bg-[var(--ep-color-success-bg)]'
            : 'border-danger bg-[var(--ep-color-danger-bg)]'
        }`}
      >
        <div className="flex items-center gap-2">
          {item.isCorrect ? (
            <CheckCircle2
              className="h-5 w-5 shrink-0 text-success"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <XCircle
              className="h-5 w-5 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          <span
            className={`text-[1rem] font-bold ${item.isCorrect ? 'text-success' : 'text-danger'}`}
          >
            {item.isCorrect ? 'Correct' : 'Wrong'}
          </span>
        </div>

        {!item.isCorrect && (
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

        {item.explanation !== null && (
          <div className="mt-3 border-t border-border pt-3 text-[1rem] leading-[1.5] text-text">
            <h3 className="text-[0.875rem] font-semibold uppercase tracking-wide text-muted">
              Explanation
            </h3>
            <div className="mt-1.5">
              <MathContent
                renderedHtml={item.explanation.rationaleHtml}
                fallbackText={item.explanation.rationaleMarkdown}
              />
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * Post-Exam & Practice Result screen implementing `docs/02_DESIGN_SYSTEM.md §8.2`.
 */
export function ExamReviewPage(props: ExamReviewPageProps): React.JSX.Element {
  const [result, setResult] = useState<GetAttemptResultResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<ReviewFilter>('all');
  const [loadedMediaKeys, setLoadedMediaKeys] = useState<Record<string, boolean>>({});

  const loadResult = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const isOffline =
        props.offlineAccess !== undefined &&
        (await props.offlineAccess.offlineStudy.hasOfflineAttempt(props.attemptId));
      const data =
        isOffline && props.offlineAccess !== undefined
          ? await props.offlineAccess.offlineStudy.getOfflineAttemptResult({
              attemptId: props.attemptId,
              userId: props.offlineAccess.userId,
              deviceId: props.offlineAccess.deviceId,
              deviceFingerprint: props.offlineAccess.deviceFingerprint,
            })
          : await props.withTokenRefresh((token) =>
              props.apiClient.getAttemptResult(token, props.attemptId),
            );
      setResult(data);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setError(err.userMessage);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Connection is slow. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [props]);

  useEffect(() => {
    void loadResult();
  }, [loadResult]);

  const tabCounts = useMemo(
    () =>
      result !== null
        ? countReviewTabs(result.itemsWithRationales)
        : { all: 0, wrong: 0, flagged: 0 },
    [result],
  );

  const filteredItems = useMemo(
    () => (result !== null ? filterReviewItems(result.itemsWithRationales, activeFilter) : []),
    [activeFilter, result],
  );

  const originalNumberById = useMemo(() => {
    const map = new Map<string, number>();
    if (result !== null) {
      result.itemsWithRationales.forEach((item, idx) => {
        map.set(item.questionId, idx + 1);
      });
    }
    return map;
  }, [result]);

  return (
    <div className="space-y-6">
      <div>
        <button
          type="button"
          onClick={props.onBackHome}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>

      {loading && (
        <div className="space-y-4" aria-label="Loading exam results">
          <div className="h-36 rounded-lg border border-border bg-surface-alt" />
          <div className="h-44 rounded-lg border border-border bg-surface-alt" />
        </div>
      )}

      {!loading && error !== null && (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-5 text-[0.875rem] text-danger"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void loadResult()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-danger bg-surface px-4 font-semibold text-danger hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!loading && error === null && result !== null && (
        <>
          {/* Top Summary Card */}
          <section
            aria-labelledby="exam-result-heading"
            className="rounded-xl border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[0.875rem] font-medium text-muted">
                    {result.attempt.mode === 'TIMED' ? 'Exam Result' : 'Practice Summary'}
                  </p>
                  {result.attempt.verificationStatus === 'UNVERIFIED_OFFLINE' && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface-alt px-2 py-0.5 text-[0.75rem] font-semibold text-muted">
                      <WifiOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Taken offline</span>
                    </span>
                  )}
                </div>
                <h1
                  id="exam-result-heading"
                  className="mt-1 text-[1.5rem] font-bold leading-[1.3] text-text tabular-nums"
                >
                  {result.attempt.scoreCorrect} / {result.attempt.scoreTotal} (
                  {result.attempt.scorePercent}%)
                </h1>
                <p className="mt-1 text-[0.875rem] text-muted">
                  Pass mark: {result.passMarkPercent}%
                </p>
              </div>

              <span
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-3.5 text-[1rem] font-bold ${
                  result.passed
                    ? 'border-success bg-[var(--ep-color-success-bg)] text-success'
                    : 'border-danger bg-[var(--ep-color-danger-bg)] text-danger'
                }`}
              >
                {result.passed ? (
                  <CheckCircle2
                    className="h-5 w-5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{result.passed ? 'Passed' : 'Failed'}</span>
              </span>
            </div>

            {props.showUpgradeCta === true && props.onOpenShowcase !== undefined && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary bg-[var(--ep-color-info-bg)] p-3.5">
                <p className="text-[0.875rem] font-medium text-text">
                  {result.passed
                    ? 'Great work! Unlock all timed exams, Practice Mode, and offline study.'
                    : 'Want to pass next time? Practice your weak topics with instant answers.'}
                </p>
                <button
                  type="button"
                  onClick={props.onOpenShowcase}
                  className="ep-btn-primary shrink-0 px-4 text-[0.875rem]"
                >
                  <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{result.passed ? 'See Full Access' : 'Unlock Practice Mode'}</span>
                </button>
              </div>
            )}

            {result.attempt.status === 'EXPIRED_SUBMITTED' && (
              <p className="mt-4 rounded-md border border-warning bg-[var(--ep-color-warning-bg)] p-3 text-[0.875rem] text-warning">
                Time ran out, so your saved answers were submitted automatically.
              </p>
            )}

            {result.moduleBreakdown.length > 0 && (
              <div className="mt-5 border-t border-border pt-4">
                <h2 className="text-[1rem] font-semibold text-text">Score by Topic</h2>
                <ul className="mt-3 space-y-2.5">
                  {result.moduleBreakdown.map((topic) => (
                    <li key={topic.blueprintModuleId} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.875rem]">
                        <span className="font-medium text-text">{topic.title}</span>
                        <span className="font-semibold text-text tabular-nums">
                          {topic.correctCount} / {topic.totalCount} ({topic.accuracyPercent}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-sm bg-surface-alt">
                        <div
                          className={`h-full ${
                            topic.accuracyPercent >= result.passMarkPercent
                              ? 'bg-success'
                              : 'bg-danger'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, topic.accuracyPercent))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Filter Tabs: All | Wrong Only | Marked for review */}
          <section aria-label="Question review">
            <div
              role="tablist"
              aria-label="Filter reviewed questions"
              className="flex flex-wrap border-b border-border"
            >
              {(
                [
                  { id: 'all', label: `All (${tabCounts.all})` },
                  { id: 'wrong', label: `Wrong Only (${tabCounts.wrong})` },
                  { id: 'flagged', label: `For review (${tabCounts.flagged})` },
                ] as const
              ).map((tab) => {
                const selected = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`ep-tab ${selected ? 'ep-tab-active' : ''}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {filteredItems.length === 0 ? (
              <div className="mt-4 rounded-lg border border-border bg-surface p-6 text-center text-[1rem] text-muted">
                {activeFilter === 'wrong'
                  ? 'You got every question right.'
                  : activeFilter === 'flagged'
                    ? 'You did not flag any questions during this session.'
                    : 'No questions to review yet.'}
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {filteredItems.map((item) => (
                  <ReviewQuestionCard
                    key={item.questionId}
                    item={item}
                    displayNumber={originalNumberById.get(item.questionId) ?? item.sortOrder}
                    dataSaverPref={props.dataSaverPref}
                    isMediaLoaded={
                      item.mediaObjectKey !== null && loadedMediaKeys[item.mediaObjectKey] === true
                    }
                    onLoadImage={(key) =>
                      setLoadedMediaKeys((prev) => ({
                        ...prev,
                        [key]: true,
                      }))
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
