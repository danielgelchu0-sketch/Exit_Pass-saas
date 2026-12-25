import { ArrowLeft } from 'lucide-react';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export interface LegalPageProps {
  readonly kind: 'terms' | 'privacy';
  readonly isAuthenticated: boolean;
  readonly onBack: () => void;
}

/**
 * Offline-ready Terms of Use and Privacy Notice placeholder screens (`/terms`, `/privacy`).
 * Uses explicit TODO placeholders until legal counsel publishes final copy.
 */
export function LegalPage(props: LegalPageProps): React.JSX.Element {
  const isTerms = props.kind === 'terms';
  const isDesktop = useIsDesktopLayout();

  return (
    <div
      className={`mx-auto w-full space-y-6 ${isDesktop ? 'max-w-2xl' : 'max-w-full sm:max-w-[480px]'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
            {isTerms ? 'Terms of Use' : 'Privacy Notice'}
          </h1>
          <p className="mt-1 text-[0.9375rem] text-muted">
            {isTerms
              ? 'Rules for using your Exit_Pass student account.'
              : 'How Exit_Pass handles your email address, optional phone number, and study history.'}
          </p>
        </div>

        <button type="button" onClick={props.onBack} className="ep-btn-secondary">
          <ArrowLeft
            className="h-5 w-5 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{props.isAuthenticated ? 'Back to Home' : 'Back to Sign In'}</span>
        </button>
      </div>

      <section className="ep-card space-y-4">
        {isTerms ? (
          <>
            <h2 className="text-[1.125rem] font-semibold text-text">
              Account &amp; Single-Device Rule
            </h2>
            <p className="text-[1rem] leading-[1.6] text-muted">
              Each Exit_Pass student account stays signed in on one mobile device at a time. You may
              transfer your account to a new phone once every 30 days.
            </p>
            <div className="rounded-lg border border-border bg-surface-alt p-4 text-[0.9375rem] text-text">
              TODO: Add approved Terms of Use text covering licensing, payment terms, and acceptable
              use before public production launch.
            </div>
          </>
        ) : (
          <>
            <h2 className="text-[1.125rem] font-semibold text-text">Data &amp; Deletion Rights</h2>
            <p className="text-[1rem] leading-[1.6] text-muted">
              Exit_Pass uses your email address (and optional contact phone number if provided)
              strictly to authenticate your account, protect single-device access, deliver payment
              receipts, and support password recovery. You can export or delete your account anytime
              from Delete Account.
            </p>
            <div className="rounded-lg border border-border bg-surface-alt p-4 text-[0.9375rem] text-text">
              TODO: Add finalized Proclamation No. 1321/2024 Privacy Notice text and data retention
              details before public production launch.
            </div>
          </>
        )}
      </section>
    </div>
  );
}
