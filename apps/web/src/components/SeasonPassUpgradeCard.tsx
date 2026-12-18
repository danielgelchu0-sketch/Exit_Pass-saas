import { CheckCircle2, Lock, MessageCircle, RefreshCw } from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export type UpgradePromptReason = 'free_limit' | 'practice_mode' | 'pass_ended';

export interface SeasonPassUpgradeCardProps {
  readonly reason: UpgradePromptReason;
  readonly customMessage?: string | undefined;
  readonly publishedExamSetCount?: number | undefined;
  readonly isCompanionMode?: boolean | undefined;
  readonly refreshingStatus?: boolean | undefined;
  readonly onStartCheckout: () => void;
  readonly onLearnMore?: (() => void) | undefined;
  readonly onRefreshStatus?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
}

/**
 * Plain-English Season Pass upgrade card shown when free-tier limits are reached,
 * a pass has ended, or Practice Mode is selected without an active pass.
 * Never renders raw API/HTTP error codes.
 */
export function SeasonPassUpgradeCard(props: SeasonPassUpgradeCardProps): React.JSX.Element {
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  const companionMode = props.isCompanionMode === true;
  const noAvailableExams = props.publishedExamSetCount === 0;

  const description = noAvailableExams
    ? 'There are no practice exams available for your department yet. Full Access checkout will open when exams are added.'
    : (props.customMessage ??
      (companionMode
        ? props.reason === 'practice_mode'
          ? 'This account does not have Full Access yet. If you already paid on your Exit_Pass account, tap Check Account Status.'
          : props.reason === 'pass_ended'
            ? 'Your Full Access has ended. If you paid again on your Exit_Pass account, tap Check Account Status.'
            : 'Your free timed mock and full-practice trial are used. If you already have Full Access on your account, tap Check Account Status.'
        : props.reason === 'practice_mode'
          ? 'Unlock Practice Mode with instant answers and offline study.'
          : props.reason === 'pass_ended'
            ? 'Your Full Access has ended. Pay again to unlock all available practice exams, Practice Mode, and offline study.'
            : 'Your free timed mock and full-practice trial are used. Pay once to unlock the other available practice exams for your department, more topic practice, and offline study.'));

  return (
    <section
      aria-labelledby="season-pass-upgrade-heading"
      className="rounded-lg border border-warning bg-[var(--ep-color-warning-bg)] p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <Lock
          className="mt-0.5 h-6 w-6 shrink-0 text-warning"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <h2
            id="season-pass-upgrade-heading"
            className="text-[1.25rem] font-semibold leading-[1.35] text-text"
          >
            {noAvailableExams
              ? 'No Practice Exams Yet'
              : companionMode
                ? 'Full Access Required'
                : 'Unlock All Exams & Practice'}
          </h2>
          <p className="mt-1.5 text-[1rem] leading-[1.5] text-text">{description}</p>
          {props.publishedExamSetCount !== undefined && props.publishedExamSetCount > 0 && (
            <p className="mt-2 text-[0.875rem] font-semibold text-text">
              {props.publishedExamSetCount} practice{' '}
              {props.publishedExamSetCount === 1 ? 'exam is' : 'exams are'} available for your
              department.
            </p>
          )}
        </div>
      </div>

      {!noAvailableExams && (
        <ul className="mt-4 space-y-2 text-[0.875rem] leading-[1.5] text-text">
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Timed mocks to practice answering within the exam time limit</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Past-year exit exam questions and university model exams</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Practice Mode with correct answers and explanations</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Study offline without mobile data</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Practice more questions by topic</span>
          </li>
        </ul>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {!companionMode && !noAvailableExams ? (
          <>
            <button
              type="button"
              onClick={props.onStartCheckout}
              className="ep-btn-primary text-[1rem]"
            >
              Unlock Full Access
            </button>
            {props.onLearnMore !== undefined && (
              <button
                type="button"
                onClick={props.onLearnMore}
                className="ep-btn-secondary text-[0.875rem]"
              >
                See What You Get
              </button>
            )}
          </>
        ) : !companionMode && props.onLearnMore !== undefined ? (
          <button
            type="button"
            onClick={props.onLearnMore}
            className="ep-btn-secondary text-[0.875rem]"
          >
            See What You Get
          </button>
        ) : (
          props.onRefreshStatus !== undefined && (
            <button
              type="button"
              disabled={props.refreshingStatus === true}
              onClick={props.onRefreshStatus}
              className="ep-btn-primary text-[1rem]"
            >
              <RefreshCw
                className={`h-5 w-5 shrink-0 ${props.refreshingStatus === true ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {props.refreshingStatus === true ? 'Checking...' : 'Check Account Status'}
              </span>
            </button>
          )
        )}

        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="ep-btn-secondary text-[0.875rem]"
        >
          <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Ask on Telegram (@{telegramHandle})</span>
        </a>

        {props.onDismiss !== undefined && (
          <button type="button" onClick={props.onDismiss} className="ep-btn-nav">
            Close
          </button>
        )}
      </div>
    </section>
  );
}
