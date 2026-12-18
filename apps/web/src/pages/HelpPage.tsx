import { ArrowLeft, CheckCircle2, MessageCircle } from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export interface HelpPageProps {
  readonly isAuthenticated: boolean;
  readonly onBack: () => void;
  readonly onOpenDeleteAccount?: (() => void) | undefined;
}

const FOUR_STEPS = [
  {
    title: '1. Create your account',
    detail:
      'Enter your Ethiopian phone number and email. We email you a code to verify your email, then text a code to verify your phone. After both codes are confirmed, make a password. We use your saved email if you need to reset your password.',
  },
  {
    title: '2. Pick your department',
    detail:
      'Choose your department and try one timed mock for free. Practice answering within the exam time limit, then try one full mock in Practice Mode.',
  },
  {
    title: '3. Get more exams and practice',
    detail:
      'Pay once with Telebirr, CBE Birr, or a bank card to unlock available past-year exit exam questions and model exams from different Ethiopian universities, more topic practice, and offline study. Exit_Pass supports students across 98 departments. Available exams differ by department, and more are added over time. There are no monthly fees.',
  },
  {
    title: '4. Save for offline study',
    detail:
      'With paid access, download your department exams on Wi-Fi to study without mobile data. Results upload when you reconnect.',
  },
] as const;

const FAQ_ITEMS = [
  {
    question: 'How do I sign in or get my code?',
    answer:
      'To sign in, use your phone number and password; you do not need a code. When you create an account, first use the code sent to your email, then the code texted to your phone. To reset your password, enter your registered phone number and use the code sent to your saved email. Check your email inbox and Spam folder.',
  },
  {
    question: 'What do I get with Full Access and Practice Mode?',
    answer:
      'Full Access opens available past-year exit exam questions and model exams from different Ethiopian universities, more topic practice, and offline study. Timed mock exams help you practice answering within the exam time limit, like exam day. In Practice Mode, see the correct answer and explanation after each question. Exam Mode is timed and shows answers after you finish. Try one timed mock and one full Practice mock for free. Exit_Pass supports students across 98 departments, but available exams differ by department and more are added over time.',
  },
  {
    question: 'How does the 50% pass mark work?',
    answer:
      'After an exam, scores of 50% or higher are marked Passed, and below 50% are marked Failed, with a full question review.',
  },
  {
    question: 'How does offline study work?',
    answer:
      'With paid access, save your department exams on Wi-Fi to study without internet. Your results save and upload when you connect again.',
  },
  {
    question: 'What if my payment takes longer than 1–2 minutes?',
    answer:
      'Stay on the payment page and tap Check Again. If your payment is not confirmed after 2 minutes, copy the payment reference number and send it to us on Telegram.',
  },
] as const;

/** Static, offline-ready "How to Use / FAQ" page (`/help`). */
export function HelpPage(props: HelpPageProps): React.JSX.Element {
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();
  const isDesktop = useIsDesktopLayout();

  return (
    <div
      className={`mx-auto w-full space-y-6 ${isDesktop ? 'max-w-3xl' : 'max-w-full sm:max-w-[480px]'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">How to Use &amp; FAQ</h1>
          <p className="mt-1 text-[1rem] text-muted">Quick answers for using Exit_Pass.</p>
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

      <section aria-labelledby="quick-guide-heading" className="ep-card">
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
          with your phone number or payment reference number.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ep-btn-primary w-full text-[1rem] sm:w-auto"
          >
            <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Message @{telegramHandle} on Telegram</span>
          </a>
          {props.onOpenDeleteAccount !== undefined && (
            <button
              type="button"
              onClick={props.onOpenDeleteAccount}
              className="ep-btn-secondary text-danger"
            >
              Delete Account &amp; My Data
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
