import { useEffect, useState } from 'react';
import { Check, Copy, Users } from 'lucide-react';
import {
  copyTextToClipboard,
  GROUP_OFFER_SHARE_MESSAGE,
  shouldShowGroupDiscountCallout,
} from '../lib/checkout-helpers.ts';
import { getTelegramSupportUrl } from '../lib/support.ts';

export interface GroupDiscountCalloutProps {
  readonly priceEtb: number | null | undefined;
  readonly className?: string | undefined;
}

/**
 * Compact, theme-aware callout card promoting the 5+ classmate group bundle (169 ETB/student).
 * Hidden automatically when `priceEtb <= 169` so Compact departments never see a higher price.
 */
export function GroupDiscountCallout(
  props: GroupDiscountCalloutProps,
): React.JSX.Element | null {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!shouldShowGroupDiscountCallout(props.priceEtb)) {
    return null;
  }

  const telegramUrl = getTelegramSupportUrl();

  async function handleCopyOffer(): Promise<void> {
    const ok = await copyTextToClipboard(GROUP_OFFER_SHARE_MESSAGE);
    if (ok) {
      setCopied(true);
    }
  }

  return (
    <div
      className={`rounded-lg border border-emerald-300 dark:border-emerald-700 bg-[var(--ep-color-success-bg)] p-3.5 text-text ${props.className ?? ''}`.trim()}
    >
      <div className="flex items-start gap-2">
        <Users
          className="mt-0.5 h-4 w-4 shrink-0 text-success"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-[0.875rem] font-semibold leading-[1.35] text-text">
          Team Up With 5+ Classmates &amp; Pay Only 169 ETB/Student
        </p>
      </div>
      <p className="mt-1.5 text-[0.8125rem] leading-[1.45] text-muted">
        Studying with roommates or section friends? Buy 5 or more access codes together for 169 ETB
        per student (save up to 80 ETB each). Message{' '}
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary underline underline-offset-2 hover:text-primary-hover"
        >
          @Exit_pass
        </a>{' '}
        on Telegram with your group count to get instant EP-XXXX-XXXX voucher codes.
      </p>
      <button
        type="button"
        onClick={() => void handleCopyOffer()}
        className="mt-2.5 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[0.8125rem] font-semibold text-text transition-colors hover:border-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {copied ? (
          <Check className="h-4 w-4 shrink-0 text-success" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{copied ? 'Copied! Paste in your class group' : 'Copy Group Offer to Share'}</span>
      </button>
    </div>
  );
}
