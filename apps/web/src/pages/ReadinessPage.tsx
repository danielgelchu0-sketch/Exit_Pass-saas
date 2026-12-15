import {
  AlertTriangle,
  ArrowLeft,
  BookCheck,
  CheckCircle2,
  Info,
  RefreshCw,
  Sparkles,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import {
  SeasonPassUpgradeCard,
  type UpgradePromptReason,
} from '../components/SeasonPassUpgradeCard.tsx';
import type { ReadinessMeResponse } from '../lib/api-client.ts';
import { buildReadinessViewModel, type ReadinessTone } from '../lib/readiness-helpers.ts';

export interface ReadinessPageProps {
  readonly readiness: ReadinessMeResponse | null;
  readonly disciplineName: string | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly isOnline: boolean;
  readonly isCachedFallback: boolean;
  readonly pendingOfflineSyncCount: number;
  readonly startingAttempt: boolean;
  readonly attemptError: string | null;
  readonly upgradePrompt: {
    readonly reason: UpgradePromptReason;
    readonly message?: string | undefined;
  } | null;
  readonly isCompanionMode?: boolean | undefined;
  readonly refreshingStatus?: boolean | undefined;
  readonly showUpgradeCta?: boolean | undefined;
  readonly onRefresh: () => void;
  readonly onPracticeTopic: (blueprintModuleId: string, topicTitle: string) => void;
  readonly onStartCheckout: () => void;
  readonly onOpenShowcase?: (() => void) | undefined;
  readonly onRefreshStatus?: (() => void) | undefined;
  readonly onDismissUpgrade: () => void;
  readonly onBackHome: () => void;
}

function bandBadgeClasses(tone: ReadinessTone): string {
  if (tone === 'success') {
    return 'border-success bg-[var(--ep-color-success-bg)] text-success';
  }
  if (tone === 'warning') {
    return 'border-warning bg-[var(--ep-color-warning-bg)] text-warning';
  }
  if (tone === 'danger') {
    return 'border-danger bg-[var(--ep-color-danger-bg)] text-danger';
  }
  return 'border-primary bg-[var(--ep-color-info-bg)] text-primary';
}

function BandIcon(props: { readonly tone: ReadinessTone }): React.JSX.Element {
  if (props.tone === 'success') {
    return <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  }
  if (props.tone === 'warning' || props.tone === 'danger') {
    return <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <TrendingUp className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
}

/**
 * Learner Pass Readiness Dashboard (`FR-017`, `BR-008`, `docs/02 §8.3`).
 * Renders plain-English readiness bands, per-topic horizontal progress bars,
 * top 3 weakest topics with "Practice This Topic", offline-data indicator,
 * and method/limits disclosure with zero numeric pass probability predictions.
 */
export function ReadinessPage(props: ReadinessPageProps): React.JSX.Element {
  const vm = props.readiness !== null ? buildReadinessViewModel(props.readiness) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={props.onBackHome} className="ep-btn-nav">
          <ArrowLeft
            className="h-5 w-5 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Back to Home</span>
        </button>

        {props.isOnline && (
          <button
            type="button"
            disabled={props.loading}
            onClick={props.onRefresh}
            className="ep-btn-secondary text-[0.875rem]"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${props.loading ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{props.loading ? 'Updating...' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {props.upgradePrompt !== null && (
        <SeasonPassUpgradeCard
          reason={props.upgradePrompt.reason}
          customMessage={props.upgradePrompt.message}
          isCompanionMode={props.isCompanionMode}
          refreshingStatus={props.refreshingStatus}
          onStartCheckout={props.onStartCheckout}
          onLearnMore={props.onOpenShowcase}
          onRefreshStatus={props.onRefreshStatus}
          onDismiss={props.onDismissUpgrade}
        />
      )}

      {props.upgradePrompt === null &&
        props.showUpgradeCta === true &&
        props.onOpenShowcase !== undefined && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-4">
            <div>
              <p className="text-[0.9375rem] font-semibold text-text">Practice your weak topics</p>
              <p className="text-[0.875rem] text-muted">
                Full Access opens Practice Mode, instant answers, and offline study.
              </p>
            </div>
            <button
              type="button"
              onClick={props.onOpenShowcase}
              className="ep-btn-primary shrink-0 px-4 text-[0.875rem]"
            >
              <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>See What You Get</span>
            </button>
          </section>
        )}

      {props.attemptError !== null && (
        <div
          role="alert"
          className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
        >
          {props.attemptError}
        </div>
      )}

      {props.loading && vm === null && (
        <div className="space-y-4" aria-label="Loading pass readiness">
          <div className="h-36 rounded-lg border border-border bg-surface-alt" />
          <div className="h-48 rounded-lg border border-border bg-surface-alt" />
          <div className="h-44 rounded-lg border border-border bg-surface-alt" />
        </div>
      )}

      {!props.loading && props.error !== null && vm === null && (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-5 text-[0.875rem] text-danger"
        >
          <p>{props.error}</p>
          {props.isOnline && (
            <button type="button" onClick={props.onRefresh} className="ep-btn-secondary">
              <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {vm !== null && (
        <>
          {props.isCachedFallback && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-md border border-border bg-[var(--ep-color-info-bg)] p-3.5 text-[0.875rem] text-text"
            >
              <WifiOff
                className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                You are offline. Showing your last saved readiness check — connect to the internet
                to refresh.
              </span>
            </div>
          )}

          {props.pendingOfflineSyncCount > 0 && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-md border border-warning bg-[var(--ep-color-warning-bg)] p-3.5 text-[0.875rem] text-text"
            >
              <Info
                className="mt-0.5 h-5 w-5 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                You have {props.pendingOfflineSyncCount} offline{' '}
                {props.pendingOfflineSyncCount === 1 ? 'exam' : 'exams'} waiting to upload. Your
                readiness score updates when you connect to the internet.
              </span>
            </div>
          )}

          {/* Top Plain-English Readiness Band Card */}
          <section
            aria-labelledby="readiness-band-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[0.875rem] font-medium text-muted">
                  {props.disciplineName !== null
                    ? `${props.disciplineName} · Pass Readiness`
                    : 'Pass Readiness'}
                </p>
                <h1
                  id="readiness-band-heading"
                  className="mt-1 text-[1.5rem] font-bold leading-[1.3] text-text"
                >
                  {vm.bandDisplay.label}
                </h1>
              </div>

              <span
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-3.5 text-[0.9375rem] font-bold ${bandBadgeClasses(
                  vm.bandDisplay.tone,
                )}`}
              >
                <BandIcon tone={vm.bandDisplay.tone} />
                <span>{vm.bandDisplay.label}</span>
              </span>
            </div>

            <p className="mt-3 text-[1rem] leading-[1.5] text-text">{vm.bandDisplay.summary}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-[0.875rem]">
              <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-1 font-medium text-text tabular-nums">
                {vm.sampleSummary}
              </span>
              <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-1 font-medium text-muted tabular-nums">
                {vm.passMarkLabel}
              </span>
              {vm.offlineNote !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2.5 py-1 font-semibold text-primary">
                  <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{vm.offlineNote}</span>
                </span>
              )}
            </div>
          </section>

          {/* Top 3 Weakest Topics with Practice Action */}
          <section
            aria-labelledby="weak-topics-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <h2 id="weak-topics-heading" className="text-[1.25rem] font-semibold text-text">
              Top Weakest Topics
            </h2>
            <p className="mt-1 text-[0.875rem] text-muted">
              Focus your next study session on the topics with the biggest gap below the pass mark.
            </p>

            {vm.weakTopics.length === 0 ? (
              <p className="mt-4 rounded-md border border-success bg-[var(--ep-color-success-bg)] p-4 text-[0.875rem] font-medium text-success">
                All practiced topics are currently at or above the pass mark. Keep practicing or
                take a full timed mock exam to stay sharp.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {vm.weakTopics.map((topic) => (
                  <li
                    key={topic.blueprintModuleId}
                    className="flex flex-col gap-3 rounded-md border border-border bg-surface-alt p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[1rem] font-semibold text-text">{topic.title}</h3>
                        {topic.includesOffline && (
                          <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-2 py-0.5 text-[0.75rem] font-medium text-muted">
                            <WifiOff
                              className="h-3 w-3 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Taken offline</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[0.875rem] text-muted tabular-nums">
                        {topic.summaryLabel}
                      </p>
                      <div className="h-2.5 w-full overflow-hidden rounded-sm bg-surface">
                        <div
                          role="progressbar"
                          aria-label={`${topic.title} progress`}
                          aria-valuenow={topic.accuracyPercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className={`h-full ${topic.hasPracticeData ? 'bg-warning' : 'bg-border'}`}
                          style={{ width: `${topic.accuracyPercent}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={props.startingAttempt}
                      onClick={() => props.onPracticeTopic(topic.blueprintModuleId, topic.title)}
                      className="ep-btn-primary shrink-0 px-4 text-[0.875rem]"
                    >
                      <BookCheck
                        className="h-5 w-5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Practice This Topic</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* All Topics Horizontal Progress Bars */}
          <section
            aria-labelledby="all-topics-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <h2 id="all-topics-heading" className="text-[1.25rem] font-semibold text-text">
              Progress by Topic
            </h2>
            <p className="mt-1 text-[0.875rem] text-muted">
              Official exam topic weights and your accuracy so far.
            </p>

            <ul className="mt-4 space-y-4">
              {vm.allTopics.map((topic) => (
                <li key={topic.blueprintModuleId} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-[0.875rem]">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-text">{topic.title}</span>
                      <span className="ml-2 text-muted tabular-nums">
                        ({topic.weightPercent}% of exam)
                      </span>
                      {topic.includesOffline && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[0.75rem] font-medium text-muted">
                          <WifiOff
                            className="h-3 w-3 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Taken offline</span>
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-semibold tabular-nums ${
                        !topic.hasPracticeData
                          ? 'text-muted'
                          : topic.meetsPassMark
                            ? 'text-success'
                            : 'text-danger'
                      }`}
                    >
                      {topic.statusLabel}
                    </span>
                  </div>

                  <div className="h-3 w-full overflow-hidden rounded-sm bg-surface-alt">
                    <div
                      role="progressbar"
                      aria-label={topic.progressAriaLabel}
                      aria-valuenow={topic.accuracyPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className={`h-full ${
                        !topic.hasPracticeData
                          ? 'bg-border'
                          : topic.meetsPassMark
                            ? 'bg-success'
                            : 'bg-danger'
                      }`}
                      style={{ width: `${topic.accuracyPercent}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* Method & Limits Disclosure */}
          <section
            aria-labelledby="readiness-method-heading"
            className="rounded-lg border border-border bg-surface-alt p-5 text-[0.875rem] leading-[1.5] text-muted"
          >
            <div className="flex items-start gap-2.5">
              <Info
                className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <h2 id="readiness-method-heading" className="text-[1rem] font-semibold text-text">
                  How Readiness Works &amp; Limits
                </h2>
                <p className="text-text">{vm.methodSummary}</p>
                {vm.offlineNote !== null && (
                  <p>
                    <strong className="font-semibold text-text">Offline data:</strong>{' '}
                    {vm.offlineNote} synced from your device.
                  </p>
                )}
                <p className="text-[0.8125rem] text-muted">Last updated: {vm.updatedAtLabel}</p>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
