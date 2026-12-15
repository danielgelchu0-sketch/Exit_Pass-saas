import { ArrowLeft, BookCheck, Clock, ShieldCheck, TrendingUp, WifiOff } from 'lucide-react';
import { AnimatedLogo } from '../components/AnimatedLogo.tsx';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { INDEPENDENT_EXAM_PREP_NOTICE } from '../lib/twa.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export interface AboutPageProps {
  readonly isAuthenticated: boolean;
  readonly onBack: () => void;
  readonly onOpenHelp: () => void;
}

const PROBLEMS_SOLVED = [
  {
    icon: Clock,
    title: 'Exam-Day Confidence',
    detail:
      'Practice under real timed exam rules with a clear 50% pass threshold and full post-exam review.',
  },
  {
    icon: BookCheck,
    title: 'Immediate Concept Mastery',
    detail:
      'Use Practice Mode to get instant Correct or Wrong feedback and step-by-step explanations.',
  },
  {
    icon: TrendingUp,
    title: 'Focused Revision on Weak Topics',
    detail:
      'See topic-level performance and readiness bands so you revise weak areas before exam day.',
  },
  {
    icon: WifiOff,
    title: 'Reliable Offline Campus Study',
    detail:
      'Download department exams on Wi-Fi and keep studying even without mobile data; attempts sync when you reconnect.',
  },
] as const;

/**
 * Professional product & developer overview page (`/about`).
 * Highlights Exit_Pass purpose, capabilities, Version 1.0, and Biruhdigital attribution.
 */
export function AboutPage(props: AboutPageProps): React.JSX.Element {
  const isDesktop = useIsDesktopLayout();
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  return (
    <div
      className={`mx-auto w-full space-y-6 ${isDesktop ? 'max-w-3xl' : 'max-w-full sm:max-w-[480px]'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">About Exit_Pass</h1>
          <p className="mt-1 text-[1rem] text-muted">
            National Exit Exam preparation platform for Ethiopian university students.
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

      <section aria-labelledby="about-hero-heading" className="ep-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="shrink-0 rounded-2xl border border-border bg-surface-alt p-1.5">
              <AnimatedLogo className="h-12 w-12" decorative />
            </div>
            <div>
              <h2 id="about-hero-heading" className="text-[1.25rem] font-bold text-text">
                Exit_Pass
              </h2>
              <p className="text-[0.9375rem] font-medium text-muted">Powered by Biruhdigital</p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-[var(--ep-color-info-bg)] px-3.5 py-1.5 text-[0.875rem] font-bold text-primary">
            <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Version 1.0</span>
          </span>
        </div>

        <p className="text-[1rem] leading-[1.6] text-text">
          Exit_Pass is built to give graduating Ethiopian university students structured, realistic,
          and low-data preparation for the National Exit Exam from any phone.
        </p>

        <dl className="grid gap-3 rounded-xl border border-border bg-surface-alt p-4 text-[0.9375rem] sm:grid-cols-3">
          <div>
            <dt className="text-[0.875rem] text-muted">Developed by</dt>
            <dd className="mt-0.5 font-semibold text-text">Biruhdigital</dd>
          </div>
          <div>
            <dt className="text-[0.875rem] text-muted">Release Version</dt>
            <dd className="mt-0.5 font-semibold text-text">1.0</dd>
          </div>
          <div>
            <dt className="text-[0.875rem] text-muted">Built For</dt>
            <dd className="mt-0.5 font-semibold text-text">Mobile Web &amp; Offline Study</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="about-solves-heading" className="ep-card space-y-4">
        <h2 id="about-solves-heading" className="text-[1.25rem] font-semibold text-text">
          What Exit_Pass Solves
        </h2>
        <ul className="space-y-4">
          {PROBLEMS_SOLVED.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-alt text-primary">
                  <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-[1rem] font-semibold text-text">{item.title}</h3>
                  <p className="mt-1 text-[0.9375rem] leading-[1.55] text-muted">{item.detail}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="ep-card space-y-4">
        <p className="text-[0.9375rem] leading-[1.55] text-muted">{INDEPENDENT_EXAM_PREP_NOTICE}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={props.onOpenHelp} className="ep-btn-secondary">
            How to Use &amp; FAQ
          </button>
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ep-btn-primary"
          >
            Support on Telegram (@{telegramHandle})
          </a>
        </div>
      </section>
    </div>
  );
}
