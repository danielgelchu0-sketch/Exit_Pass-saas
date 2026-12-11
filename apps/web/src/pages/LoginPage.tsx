import { useEffect, useState } from 'react';
import { HelpCircle, MessageCircle, Phone, ShieldCheck } from 'lucide-react';
import { normalizeEthiopianPhone } from '@exit-pass/shared';
import {
  ClientRequestError,
  getOrCreateDeviceFingerprint,
  getPlatformLabel,
  type AuthSession,
  type ExitPassApiClient,
} from '../lib/api-client.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export interface LoginPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly onSignedIn: (session: AuthSession) => void;
  readonly onOpenHelp: () => void;
}

/** Mobile-first Ethiopian phone OTP login screen. */
export function LoginPage(props: LoginPageProps): React.JSX.Element {
  const [step, setStep] = useState<'phone' | 'verify'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  useEffect(() => {
    if (resendSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [resendSeconds]);

  async function submitOtpRequest(targetPhone: string): Promise<void> {
    setErrorMessage(null);
    setInfoMessage(null);

    const canonicalPhone = normalizeEthiopianPhone(targetPhone);
    if (canonicalPhone === null) {
      setErrorMessage('Enter a valid Ethiopian mobile number (like 0911234567 or 0711234567).');
      return;
    }

    if (!consentAccepted) {
      setErrorMessage('Please tick the box to accept SMS login codes and terms before continuing.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await props.apiClient.requestOtp({
        phone: canonicalPhone,
        consentAccepted: true,
      });
      setNormalizedPhone(canonicalPhone);
      setChallengeId(response.challengeId);
      setResendSeconds(Math.max(0, Math.round(response.resendAfterSec)));
      setCodeInput('');
      setStep('verify');
      setInfoMessage(`We sent a 6-digit code to ${canonicalPhone}.`);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setErrorMessage(err.userMessage);
      } else {
        setErrorMessage('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePhoneSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await submitOtpRequest(phoneInput);
  }

  async function handleVerifySubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedCode = codeInput.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setErrorMessage('Enter the 6-digit code sent to your phone.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await props.apiClient.verifyOtp({
        challengeId,
        code: trimmedCode,
        deviceFingerprint: getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
      });
      props.onSignedIn(session);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setErrorMessage(err.userMessage);
      } else {
        setErrorMessage('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Sign in to Exit_Pass</h1>
        <p className="mt-1.5 text-[1rem] leading-[1.5] text-muted">
          Prepare for the Ethiopian National Exit Exam with timed mock tests, clear explanations,
          and offline study.
        </p>

        {errorMessage !== null && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] leading-[1.5] text-danger"
          >
            {errorMessage}
          </div>
        )}

        {infoMessage !== null && (
          <div
            role="status"
            className="mt-4 rounded-md border border-info bg-[var(--ep-color-info-bg)] p-3 text-[0.875rem] leading-[1.5] text-info"
          >
            {infoMessage}
          </div>
        )}

        {step === 'phone' ? (
          <form onSubmit={(e) => void handlePhoneSubmit(e)} className="mt-5 space-y-4" noValidate>
            <div>
              <label
                htmlFor="phone-input"
                className="block text-[0.875rem] font-semibold text-text"
              >
                Ethiopian Mobile Number
              </label>
              <div className="relative mt-1.5">
                <Phone
                  className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  id="phone-input"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0911234567"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  disabled={submitting}
                  className="min-h-[48px] w-full rounded-md border border-border bg-surface pl-10 pr-3 text-[1rem] text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <p className="mt-1 text-[0.875rem] text-muted">Starts with 09, 07, or +251.</p>
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] leading-[1.5] text-text">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                disabled={submitting}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ep-color-primary)]"
              />
              <span>
                I agree to receive a one-time login code by SMS and accept the Exit_Pass terms of
                use.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-md bg-primary px-4 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {submitting ? 'Sending code...' : 'Send Verification Code'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleVerifySubmit(e)} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor="otp-input" className="block text-[0.875rem] font-semibold text-text">
                6-Digit Verification Code
              </label>
              <div className="relative mt-1.5">
                <ShieldCheck
                  className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  id="otp-input"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={submitting}
                  className="min-h-[48px] w-full rounded-md border border-border bg-surface pl-10 pr-3 font-mono text-[1.125rem] tracking-[0.2em] text-text placeholder:tracking-normal placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <p className="mt-1 text-[0.875rem] text-muted">Sent to {normalizedPhone}</p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-md bg-primary px-4 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {submitting ? 'Checking code...' : 'Verify & Sign In'}
            </button>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={submitting || resendSeconds > 0}
                onClick={() => void submitOtpRequest(normalizedPhone)}
                className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-medium text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Send a new code'}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setStep('phone');
                  setErrorMessage(null);
                  setInfoMessage(null);
                }}
                className="inline-flex min-h-[48px] items-center justify-center rounded-md px-3 text-[0.875rem] font-medium text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Change phone number
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={props.onOpenHelp}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-medium text-text hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <HelpCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>How to Use &amp; FAQ</span>
          </button>

          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-medium text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Help on Telegram (@{telegramHandle})</span>
          </a>
        </div>
      </section>
    </div>
  );
}
