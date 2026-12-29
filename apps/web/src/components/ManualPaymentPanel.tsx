import { useEffect, useState } from 'react';
import {
  ClientRequestError,
  getPaymentConfig,
  redeemSeatCode,
  submitManualPayment,
} from '../lib/api-client.ts';
import {
  resolveDepartmentPassPricing,
  shouldShowGroupDiscountCallout,
} from '../lib/checkout-helpers.ts';
import { GroupDiscountCallout } from './GroupDiscountCallout.tsx';

export function ManualPaymentPanel(props: {
  withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  disciplineId?: string;
  examCount?: number;
  onUnlocked?: () => void;
  showGuideBanner?: boolean;
}) {
  const [config, setConfig] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<'ref' | 'code'>('ref');
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [ref, setRef] = useState('');
  const examCount = props.examCount ?? 0;
  const { priceEtb, regularEtb, tierLabel } = resolveDepartmentPassPricing(examCount);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [redeemFeedback, setRedeemFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const c = await getPaymentConfig();
        if (!cancelled) setConfig(c);
      } catch {
        if (!cancelled) setConfig({ manualPayment: {} });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRedeem() {
    setRedeemFeedback(null);
    try {
      await props.withTokenRefresh((token) => redeemSeatCode(token, code));
      setRedeemFeedback({ type: 'success', text: 'Unlocked successfully' });
      props.onUnlocked?.();
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setRedeemFeedback({ type: 'error', text: err.userMessage });
      } else {
        setRedeemFeedback({ type: 'error', text: 'Invalid or already used code' });
      }
    }
  }

  async function handleSubmit() {
    const trimmedRef = ref.trim();
    if (isSubmitting || isSubmitted || trimmedRef.length === 0) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      await props.withTokenRefresh((token) =>
        submitManualPayment(token, {
          disciplineId: props.disciplineId,
          method,
          transactionRef: trimmedRef,
          amountEtb: priceEtb,
        } as never),
      );
      setIsSubmitted(true);
      setSubmitSuccess(
        'Transaction ID Submitted! Manual verification takes 1–3 hours between classes (late-night transfers are approved first thing in the morning). Nothing is wrong while pending—your access unlocks automatically once verified.',
      );
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setSubmitError(err.userMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function copy(value: string, key: string) {
    void navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  const cfg = (config ?? {}) as { manualPayment?: Record<string, unknown> };
  const mp = cfg.manualPayment ?? {};

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-sm">
        Loading payment details...
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-sm space-y-4">
      <div className="text-lg font-semibold text-slate-900 dark:text-white">
        Pay via Telebirr / CBE or Redeem Access Code (Active Now)
      </div>
      {props.showGuideBanner && (
        <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm text-slate-900 dark:text-slate-100">
          Step 1: Transfer {priceEtb} ETB to the Telebirr or CBE account below. Step 2: Enter your
          Telebirr Transaction Number or CBE Transaction ID (or paste an Access Code) to unlock full
          access.
        </div>
      )}
      <div className="text-sm font-semibold text-slate-900 dark:text-white">
        {tierLabel}:{' '}
        <span className="line-through text-slate-500 dark:text-slate-400">{regularEtb} ETB</span>{' '}
        <span className="font-bold text-slate-900 dark:text-white">{priceEtb} ETB</span>
      </div>
      <GroupDiscountCallout priceEtb={priceEtb} />
      <div className="text-sm space-y-2 text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900 dark:text-white">Telebirr:</span>
          <span className="text-slate-900 dark:text-white">{String(mp.telebirrNumber ?? '')}</span>
          <span className="text-slate-600 dark:text-slate-300">
            ({String(mp.telebirrName ?? '')})
          </span>
          <button
            type="button"
            onClick={() => copy(String(mp.telebirrNumber ?? ''), 'telebirr')}
            className="ml-1 rounded px-2 py-0.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {copied === 'telebirr' ? 'Copied!' : 'Copy'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900 dark:text-white">CBE:</span>
          <span className="text-slate-900 dark:text-white">{String(mp.cbeAccount ?? '')}</span>
          <span className="text-slate-600 dark:text-slate-300">({String(mp.cbeName ?? '')})</span>
          <button
            type="button"
            onClick={() => copy(String(mp.cbeAccount ?? ''), 'cbe')}
            className="ml-1 rounded px-2 py-0.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {copied === 'cbe' ? 'Copied!' : 'Copy'}
          </button>
        </div>
        <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm text-slate-900 dark:text-slate-100">
          <div className="font-semibold text-slate-900 dark:text-white">
            Need Help or Faster Verification? Message us on Telegram
          </div>
          <a
            href="https://t.me"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-primary underline"
          >
            Telegram Support: @Exit_pass
          </a>
          <p className="mt-1 text-[0.8125rem] text-slate-600 dark:text-slate-300">
            If you encounter any problem—or want faster verification—message us on Telegram (@Exit_pass)
            with a clear screenshot of your Telebirr/CBE receipt.{' '}
            {shouldShowGroupDiscountCallout(priceEtb)
              ? 'You can also reach us there for 5+ classmate group codes (169 ETB/student) or question feedback.'
              : 'You can also reach us there for question feedback.'}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('ref')}
          className={`px-3 py-1.5 rounded text-sm transition-colors ${
            tab === 'ref'
              ? 'bg-emerald-600 text-white font-semibold shadow-sm'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Submit Transaction ID (Manual Payment)
        </button>
        <button
          type="button"
          onClick={() => setTab('code')}
          className={`px-3 py-1.5 rounded text-sm transition-colors ${
            tab === 'code'
              ? 'bg-emerald-600 text-white font-semibold shadow-sm'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Redeem Access Code
        </button>
      </div>
      {tab === 'code' ? (
        <div className="space-y-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="EP-XXXX-XXXX"
            className="rounded p-2 w-full bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 placeholder:text-slate-400 dark:placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={handleRedeem}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-4 py-2 rounded"
          >
            Unlock Immediately
          </button>
          {redeemFeedback !== null && (
            <div
              role={redeemFeedback.type === 'error' ? 'alert' : 'status'}
              className={
                redeemFeedback.type === 'success'
                  ? 'rounded-lg border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-sm font-medium text-emerald-900 dark:text-emerald-100'
                  : 'rounded-lg border border-rose-200 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 p-3 text-sm text-rose-800 dark:text-rose-100'
              }
            >
              {redeemFeedback.text}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Payment method">
            {(
              [
                { value: 'TELEBIRR', title: 'Telebirr', subtitle: 'Mobile Money' },
                { value: 'CBE', title: 'CBE', subtitle: 'Commercial Bank' },
              ] as const
            ).map((option) => {
              const selected = method === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isSubmitting || isSubmitted}
                  onClick={() => setMethod(option.value)}
                  className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                  }`}
                >
                  <span className="text-sm font-semibold">{option.title}</span>
                  <span className="text-xs opacity-80">{option.subtitle}</span>
                </button>
              );
            })}
          </div>
          <label className="block space-y-1 text-sm font-medium text-slate-900 dark:text-white">
            <span>
              {method === 'TELEBIRR'
                ? 'Telebirr Transaction Number / ID'
                : 'CBE Transaction ID / FT Reference'}
            </span>
            <input
              value={ref}
              disabled={isSubmitting || isSubmitted}
              onChange={(e) => setRef(e.target.value)}
              placeholder={
                method === 'TELEBIRR'
                  ? 'e.g., CE93ABC123 (from your Telebirr SMS/receipt)'
                  : 'e.g., FT26361XXXXX (from your CBE SMS/receipt)'
              }
              className="rounded p-2 w-full font-normal bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 placeholder:text-slate-400 dark:placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-500 dark:disabled:text-slate-400"
            />
          </label>
          <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm text-slate-900 dark:text-slate-100">
            Manual verification usually takes 1–3 hours between classes (late-night transfers are approved first
            thing in the morning). Nothing is wrong while your Transaction ID is pending—your payment is completely safe.
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || isSubmitted || ref.trim().length === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded font-medium disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Submitting...' : isSubmitted ? 'Submitted ✓' : 'Submit Transaction ID'}
          </button>
          {submitSuccess !== null && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-sm font-medium text-emerald-900 dark:text-emerald-100"
            >
              {submitSuccess}
            </div>
          )}
          {submitError !== null && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 p-3 text-sm text-rose-800 dark:text-rose-100"
            >
              {submitError}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
