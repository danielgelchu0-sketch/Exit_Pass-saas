import { ArrowLeft, CheckCircle2, MessageCircle } from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export interface HelpPageProps {
  readonly isAuthenticated: boolean;
  readonly onBack: () => void;
}

const FOUR_STEPS = [
  {
    title: '1. Sign in with your phone',
    detail: 'Enter your Ethiopian mobile number and confirm the 6-digit code sent by SMS.',
  },
  {
    title: '2. Pick your department and take 2 free exams',
    detail:
      'Choose your department and university, then try 2 full timed exams to see how the real exam feels.',
  },
  {
    title: '3. Unlock everything with a Season Pass',
    detail:
      'Pay once in ETB using Telebirr or CBE Birr to unlock all timed exams, Practice Mode, and offline study.',
  },
  {
    title: '4. Download on Wi-Fi to study offline',
    detail:
      'Save your study pack on Wi-Fi and keep practicing in your dorm without mobile data. Results sync when you reconnect.',
  },
] as const;

const FAQ_ITEMS = [
  {
    question: 'What is the difference between Exam Mode and Practice Mode?',
    answer:
      'Exam Mode is timed like the real national exit exam and hides answers until you submit. Practice Mode (included with a Season Pass) is untimed, lets you practice by topic, and shows Correct or Wrong with an explanation after every question.',
  },
  {
    question: 'How does the 50% pass mark work?',
    answer:
      'After every timed exam, you see your score out of the total questions. A score of 50% or higher is marked Passed, and below 50% is marked Failed, along with a question-by-question review.',
  },
  {
    question: 'How does offline study work?',
    answer:
      'With an active Season Pass, download your department pack while on Wi-Fi. You can take timed exams and practice offline. Your completed work is saved on your device and synced automatically once you are online again.',
  },
  {
    question: 'What if my payment takes longer than 1–2 minutes?',
    answer:
      'Stay on the payment check page and tap Refresh status. If your pass is still not active after a few minutes, copy your Payment Reference and send it to us on Telegram.',
  },
  {
    question: 'How do I save mobile data?',
    answer:
      'Turn on Data-Saver in your Profile. It avoids loading extra images until you tap Load image.',
  },
] as const;

/** Static, offline-ready "How to Use / FAQ" page (`/help`). */
export function HelpPage(props: HelpPageProps): React.JSX.Element {
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">How to Use &amp; FAQ</h1>
          <p className="mt-1 text-[1rem] text-muted">
            Everything you need to know to prepare for your national exit exam.
          </p>
        </div>

        <button
          type="button"
          onClick={props.onBack}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-medium text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{props.isAuthenticated ? 'Back to Home' : 'Back to Sign In'}</span>
        </button>
      </div>

      <section
        aria-labelledby="quick-guide-heading"
        className="rounded-lg border border-border bg-surface p-4 sm:p-6"
      >
        <h2 id="quick-guide-heading" className="text-[1.25rem] font-semibold leading-[1.35]">
          4 Steps to Get Started
        </h2>
        <ol className="mt-4 space-y-4">
          {FOUR_STEPS.map((step) => (
            <li key={step.title} className="flex items-start gap-3">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div>
                <h3 className="text-[1.125rem] font-semibold leading-[1.4] text-text">
                  {step.title}
                </h3>
                <p className="mt-1 text-[1rem] leading-[1.5] text-muted">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="faq-heading"
        className="rounded-lg border border-border bg-surface p-4 sm:p-6"
      >
        <h2 id="faq-heading" className="text-[1.25rem] font-semibold leading-[1.35]">
          Frequently Asked Questions
        </h2>
        <dl className="mt-4 divide-y divide-border">
          {FAQ_ITEMS.map((item) => (
            <div key={item.question} className="py-4 first:pt-0 last:pb-0">
              <dt className="text-[1.125rem] font-semibold leading-[1.4] text-text">
                {item.question}
              </dt>
              <dd className="mt-1.5 text-[1rem] leading-[1.5] text-muted">{item.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        aria-labelledby="support-heading"
        className="rounded-lg border border-border bg-surface-alt p-4 sm:p-6"
      >
        <h2 id="support-heading" className="text-[1.25rem] font-semibold leading-[1.35] text-text">
          Still need help?
        </h2>
        <p className="mt-1 text-[1rem] leading-[1.5] text-muted">
          If you have trouble signing in or checking a payment, send us a direct message on Telegram
          with your phone number or Payment Reference.
        </p>
        <div className="mt-4">
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:w-auto"
          >
            <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Message @{telegramHandle} on Telegram</span>
          </a>
        </div>
      </section>
    </div>
  );
}
