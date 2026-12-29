import { useEffect, useState } from 'react';
import {
  BookCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Sparkles,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import { formatEtb } from '@exit-pass/shared';
import type { ExitPassApiClient } from '../lib/api-client.ts';
import { resolveDepartmentPassPricing } from '../lib/checkout-helpers.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { GroupDiscountCallout } from './GroupDiscountCallout.tsx';

export interface SeasonPassShowcaseModalProps {
  readonly isOpen: boolean;
  readonly isAuthenticated?: boolean | undefined;
  readonly apiClient: ExitPassApiClient;
  readonly disciplineId: string | null;
  readonly publishedExamSetCount?: number | undefined;
  readonly onSubscribeNow: () => void;
  readonly onClose: () => void;
}

interface PassOfferSummary {
  readonly amountMinor: number;
}

const PAID_BENEFITS = [
  {
    icon: Clock,
    title: 'Exit Exam + University Model Exams',
    detail:
      'Practice real past-year exit exam questions and model exams from different Ethiopian universities. Timed mocks help you practice answering within the exam time limit.',
  },
  {
    icon: BookCheck,
    title: 'Answers That Explain',
    detail:
      'In Practice Mode, see the correct answer and a clear explanation after each question. One full mock is free to try.',
  },
  {
    icon: WifiOff,
    title: 'Study Without Internet',
    detail: 'Save your exams on campus Wi-Fi and study with zero mobile data.',
  },
  {
    icon: TrendingUp,
    title: 'Improve Weak Topics',
    detail: 'See your lowest topics and practice them before exam day.',
  },
] as const;

/**
 * High-clarity Season Pass value showcase modal shown ONLY on regular web/PWA (`!isPlayTwa`).
 * Contrasts Free vs Season Pass in concise micro-cards and removes payment friction with 3 steps.
 */
export function SeasonPassShowcaseModal(
  props: SeasonPassShowcaseModalProps,
): React.JSX.Element | null {
  const [offer, setOffer] = useState<PassOfferSummary | null>(null);
  const [loadingOffer, setLoadingOffer] = useState<boolean>(false);
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();
  const noAvailableExams = props.publishedExamSetCount === 0;
  const departmentPrice =
    props.publishedExamSetCount === undefined
      ? null
      : resolveDepartmentPassPricing(props.publishedExamSetCount);
  const resolvedPriceEtb =
    departmentPrice?.priceEtb ?? (offer !== null ? offer.amountMinor / 100 : null);
  const paymentSteps =
    props.isAuthenticated === false
      ? [
          { step: '1', label: 'Create your account and choose your department' },
          { step: '2', label: 'Pay with Telebirr, CBE Birr, or a bank card' },
          { step: '3', label: 'Your access starts right away' },
        ]
      : [
          { step: '1', label: 'Tap Pay to open the payment page' },
          { step: '2', label: 'Pay with Telebirr, CBE Birr, or a bank card' },
          { step: '3', label: 'Your access starts right away' },
        ];

  useEffect(() => {
    if (!props.isOpen) return undefined;

    let cancelled = false;
    setLoadingOffer(true);
    void props.apiClient
      .listProducts(props.disciplineId ?? undefined)
      .then((res) => {
        if (cancelled) return;
        const activePasses = res.products.filter((p) => p.type === 'SEASON_PASS' && p.isActive);
        const preferred =
          activePasses.find((p) => p.disciplineId === props.disciplineId) ?? activePasses[0];
        if (preferred === undefined) return;
        setOffer({
          amountMinor: preferred.price.amountMinor,
        });
      })
      .catch(() => {
        // Non-blocking enrichment; subscribe CTA still works cleanly.
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingOffer(false);
        }
      });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        props.onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelled = true;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [props]);

  if (!props.isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="showcase-modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          props.onClose();
        }
      }}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 shadow-xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-[var(--ep-color-info-bg)] px-3 py-1 text-[0.75rem] font-bold text-primary">
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>FULL ACCESS PLAN</span>
          </div>

          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close Full Access benefits"
            className="ep-btn-secondary min-w-[48px] px-3"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <h2
          id="showcase-modal-heading"
          className="mt-3 text-[1.375rem] font-bold leading-[1.3] text-text"
        >
          More Practice for Your Exit Exam
        </h2>
        <p className="mt-1.5 text-[0.9375rem] leading-[1.5] text-muted">
          Exit_Pass is made for students across 98 departments. Practice real past-year exit exam
          questions and model exams from different Ethiopian universities. Timed mocks help you
          practice answering within the exam time limit. Try one timed mock and one full mock in
          Practice Mode for free. Full Access opens other available exams, more topic practice, and
          offline study.
        </p>

        <p className="mt-3 rounded-lg border border-border bg-surface-alt px-3.5 py-3 text-[0.875rem] leading-[1.45] text-text">
          {noAvailableExams
            ? 'There are no practice exams available for your department yet. Full Access payments will open when exams are added.'
            : props.publishedExamSetCount !== undefined
              ? `Your department currently has ${props.publishedExamSetCount} practice ${props.publishedExamSetCount === 1 ? 'exam' : 'exams'} available.`
              : 'Available exams differ by department, and more are added over time. You can check the exam titles before you pay.'}
        </p>

        {!noAvailableExams && departmentPrice !== null ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] px-4 py-3">
            <p className="text-[0.875rem] font-semibold text-text">Pay once • No monthly fees</p>
            <span className="flex flex-wrap items-center gap-2 text-[1.25rem] font-bold text-primary">
              <span className="text-[0.9375rem] font-medium text-muted line-through">
                {departmentPrice.regularEtb}.00 ETB
              </span>
              <span>{departmentPrice.priceEtb}.00 ETB</span>
            </span>
          </div>
        ) : !noAvailableExams && offer !== null ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] px-4 py-3">
            <p className="text-[0.875rem] font-semibold text-text">Pay once • No monthly fees</p>
            <span className="text-[1.25rem] font-bold text-primary">
              {formatEtb(offer.amountMinor)}
            </span>
          </div>
        ) : !noAvailableExams && loadingOffer ? (
          <div
            role="status"
            className="mt-4 rounded-lg border border-border bg-surface-alt px-4 py-3 text-[0.875rem] text-muted"
          >
            Loading current plan price...
          </div>
        ) : null}

        {!noAvailableExams && <GroupDiscountCallout priceEtb={resolvedPriceEtb} className="mt-4" />}

        {!noAvailableExams && (
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {PAID_BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-alt p-3"
                >
                  <Icon
                    className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-[0.875rem] font-semibold leading-[1.35] text-text">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] leading-[1.4] text-muted">
                      {item.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {!noAvailableExams && (
          <div className="mt-4 rounded-lg border border-border bg-surface-alt p-3.5">
            <p className="text-[0.8125rem] font-bold uppercase tracking-wide text-text">
              How to Pay &amp; Unlock (3 Easy Steps)
            </p>
            <ol className="mt-2 grid gap-2 sm:grid-cols-3">
              {paymentSteps.map((s) => (
                <li key={s.step} className="flex items-center gap-2 text-[0.8125rem] text-text">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[0.75rem] font-bold text-on-primary">
                    {s.step}
                  </span>
                  <span className="leading-[1.35]">{s.label}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          {noAvailableExams ? (
            <p
              role="status"
              className="rounded-lg border border-warning bg-[var(--ep-color-warning-bg)] p-3.5 text-[0.875rem] text-text"
            >
              Please do not pay yet. We will open Full Access after practice exams are available for
              your department.
            </p>
          ) : (
            <button
              type="button"
              onClick={props.onSubscribeNow}
              className="ep-btn-primary w-full text-[1rem]"
            >
              <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {props.isAuthenticated === false
                  ? departmentPrice !== null
                    ? `Create Account, Then Pay — ${departmentPrice.priceEtb}.00 ETB`
                    : offer !== null
                      ? `Create Account, Then Pay — ${formatEtb(offer.amountMinor)}`
                      : 'Create Account, Then Pay'
                  : departmentPrice !== null
                    ? `Pay & Unlock — ${departmentPrice.priceEtb}.00 ETB`
                    : offer !== null
                      ? `Pay & Unlock — ${formatEtb(offer.amountMinor)}`
                      : 'Pay & Unlock'}
              </span>
            </button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-muted">
            {!noAvailableExams && (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2
                  className="h-4 w-4 text-success"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Telebirr, CBE Birr, and bank cards accepted</span>
              </span>
            )}
            <a
              href={telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ep-link text-[0.875rem]"
            >
              Ask @{telegramHandle}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
