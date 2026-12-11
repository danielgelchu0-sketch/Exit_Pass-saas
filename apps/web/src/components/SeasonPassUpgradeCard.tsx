import { useState } from 'react';
import { CheckCircle2, Lock, MessageCircle } from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export type UpgradePromptReason = 'free_limit' | 'practice_mode';

export interface SeasonPassUpgradeCardProps {
  readonly reason: UpgradePromptReason;
  readonly customMessage?: string | undefined;
  readonly onDismiss?: (() => void) | undefined;
}

/**
 * Plain-English Season Pass upgrade card shown when free-tier limits are reached or
 * Practice Mode is selected without an active pass. Never renders raw API/HTTP error codes.
 */
export function SeasonPassUpgradeCard(props: SeasonPassUpgradeCardProps): React.JSX.Element {
  const [checkoutNoticeVisible, setCheckoutNoticeVisible] = useState(false);
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  const description =
    props.customMessage ??
    (props.reason === 'practice_mode'
      ? 'Practice Mode is included with a Season Pass. Unlock untimed topic practice, instant explanations, and offline study.'
      : 'Your 2 free exams are finished. Get a Season Pass to unlock all exams, practice mode, and offline study.');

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
            Unlock All Exams &amp; Practice Mode
          </h2>
          <p className="mt-1.5 text-[1rem] leading-[1.5] text-text">{description}</p>
        </div>
      </div>

      <ul className="mt-4 space-y-2 text-[0.875rem] leading-[1.5] text-text">
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Full timed mock exams for your department (50% pass mark review)</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Untimed Practice Mode with instant Correct / Wrong explanations</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Download study packs on Wi-Fi to study offline anywhere</span>
        </li>
      </ul>

      {checkoutNoticeVisible && (
        <div
          role="status"
          className="mt-4 rounded-md border border-border bg-surface p-3 text-[0.875rem] leading-[1.5] text-text"
        >
          Pay easily with Telebirr or CBE Birr once checkout is enabled. Need help getting started?
          Message @{telegramHandle} on Telegram.
        </div>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={() => setCheckoutNoticeVisible(true)}
          className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          Get Season Pass
        </button>

        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Ask on Telegram (@{telegramHandle})</span>
        </a>

        {props.onDismiss !== undefined && (
          <button
            type="button"
            onClick={props.onDismiss}
            className="inline-flex min-h-[48px] items-center justify-center rounded-md px-4 text-[0.875rem] font-medium text-muted hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            Close
          </button>
        )}
      </div>
    </section>
  );
}
