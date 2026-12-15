import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { normalizeEthiopianPhone } from '@exit-pass/shared';
import {
  ClientRequestError,
  getOrCreateDeviceFingerprint,
  getPlatformLabel,
  syncDeviceFingerprintBackup,
  type AuthSession,
  type ExitPassApiClient,
} from '../lib/api-client.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { INDEPENDENT_EXAM_PREP_NOTICE } from '../lib/twa.ts';

export interface LoginPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly onSignedIn: (session: AuthSession) => void;
  readonly onOpenHelp: () => void;
}

type AuthMode = 'signin' | 'signup' | 'recover';
type OtpStep = 'phone' | 'verify';

/** Mobile-first single-device password & 1-time SMS OTP authentication screen. */
export function LoginPage(props: LoginPageProps): React.JSX.Element {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [otpStep, setOtpStep] = useState<OtpStep>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [transferDevice, setTransferDevice] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  useEffect(() => {
    void syncDeviceFingerprintBackup();
  }, []);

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

  function switchMode(nextMode: AuthMode, keepPhone = true): void {
    setMode(nextMode);
    setOtpStep('phone');
    if (!keepPhone) {
      setPhoneInput('');
    }
    setPasswordInput('');
    setConfirmPasswordInput('');
    setCodeInput('');
    setChallengeId('');
    setResendSeconds(0);
    setConsentAccepted(false);
    setTransferDevice(nextMode === 'recover');
    setErrorMessage(null);
    setErrorReason(null);
    setInfoMessage(null);
  }

  async function handlePasswordSignIn(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setErrorReason(null);
    setInfoMessage(null);

    const canonicalPhone = normalizeEthiopianPhone(phoneInput);
    if (canonicalPhone === null) {
      setErrorMessage('Enter a valid Ethiopian mobile number (like 0911234567 or 0711234567).');
      return;
    }

    if (passwordInput.length === 0) {
      setErrorMessage('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const fingerprint = await syncDeviceFingerprintBackup();
      const session = await props.apiClient.loginWithPassword({
        phone: canonicalPhone,
        password: passwordInput,
        deviceFingerprint: fingerprint || getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
      });
      props.onSignedIn(session);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setErrorMessage(err.userMessage);
        setErrorReason(err.reason ?? null);
      } else {
        setErrorMessage('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function submitOtpRequest(targetPhone: string): Promise<void> {
    setErrorMessage(null);
    setErrorReason(null);
    setInfoMessage(null);

    const canonicalPhone = normalizeEthiopianPhone(targetPhone);
    if (canonicalPhone === null) {
      setErrorMessage('Enter a valid Ethiopian mobile number (like 0911234567 or 0711234567).');
      return;
    }

    if (!consentAccepted) {
      setErrorMessage('Please tick the box to receive an SMS code and accept the terms of use.');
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
      setOtpStep('verify');
      setInfoMessage(`We sent a 6-digit SMS code to ${canonicalPhone}.`);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setErrorMessage(err.userMessage);
        setErrorReason(err.reason ?? null);
      } else {
        setErrorMessage('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpPhoneSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await submitOtpRequest(phoneInput);
  }

  async function handleOtpVerifySubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setErrorReason(null);

    const trimmedCode = codeInput.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setErrorMessage('Enter the 6-digit code sent to your phone.');
      return;
    }

    if (passwordInput.length < 8) {
      setErrorMessage('Choose a password with at least 8 characters.');
      return;
    }

    if (passwordInput !== confirmPasswordInput) {
      setErrorMessage('Both password fields must match.');
      return;
    }

    setSubmitting(true);
    try {
      const fingerprint = await syncDeviceFingerprintBackup();
      const session = await props.apiClient.verifyOtp({
        challengeId,
        code: trimmedCode,
        deviceFingerprint: fingerprint || getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
        password: passwordInput,
        transferDevice: mode === 'recover' ? transferDevice : false,
      });
      props.onSignedIn(session);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setErrorMessage(err.userMessage);
        setErrorReason(err.reason ?? null);
      } else {
        setErrorMessage('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const headerSubtitle =
    mode === 'signin'
      ? 'Sign in with your phone number and password'
      : mode === 'signup'
        ? otpStep === 'phone'
          ? 'Create your account (1 phone per account)'
          : 'Enter your SMS code and create your password'
        : otpStep === 'phone'
          ? 'Reset your password or switch to this phone'
          : 'Enter your SMS code and new password';

  return (
    <div className="mx-auto max-w-md space-y-5">
      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="bg-primary px-5 py-5 text-on-primary sm:px-6">
          <h1 className="text-[1.375rem] font-bold leading-[1.3]">Exit_Pass</h1>
          <p className="mt-1 text-[0.9375rem] opacity-95">{headerSubtitle}</p>
        </div>

        <div className="p-5 sm:p-6">
          <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Account access mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              disabled={submitting}
              onClick={() => switchMode('signin')}
              className={
                mode === 'signin'
                  ? 'ep-btn-primary text-[0.9375rem]'
                  : 'ep-btn-secondary text-[0.9375rem]'
              }
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              disabled={submitting}
              onClick={() => switchMode('signup')}
              className={
                mode === 'signup'
                  ? 'ep-btn-primary text-[0.9375rem]'
                  : 'ep-btn-secondary text-[0.9375rem]'
              }
            >
              Create Account
            </button>
          </div>

          {errorMessage !== null && (
            <div
              role="alert"
              className="mt-4 space-y-2 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] leading-[1.5] text-danger"
            >
              <p>{errorMessage}</p>
              {(errorReason === 'DEVICE_NOT_BOUND' ||
                errorReason === 'PASSWORD_NOT_SET' ||
                errorReason === 'DEVICE_LIMIT_REACHED') && (
                <button
                  type="button"
                  onClick={() => switchMode('recover')}
                  className="ep-btn-secondary w-full text-[0.875rem]"
                >
                  Open Reset Password / Switch Phone
                </button>
              )}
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

          {mode === 'signin' ? (
            <form
              onSubmit={(e) => void handlePasswordSignIn(e)}
              className="mt-5 space-y-4"
              noValidate
            >
              <div>
                <label
                  htmlFor="signin-phone-input"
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
                    id="signin-phone-input"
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
              </div>

              <div>
                <label
                  htmlFor="signin-password-input"
                  className="block text-[0.875rem] font-semibold text-text"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    id="signin-password-input"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    disabled={submitting}
                    className="min-h-[48px] w-full rounded-md border border-border bg-surface pl-10 pr-12 text-[1rem] text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-text"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="ep-btn-primary w-full text-[1rem]"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="flex flex-col items-center gap-1 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => switchMode('recover')}
                  className="ep-btn-nav text-[0.875rem] text-primary"
                >
                  Forgot password or switched phone?
                </button>
              </div>
            </form>
          ) : otpStep === 'phone' ? (
            <form
              onSubmit={(e) => void handleOtpPhoneSubmit(e)}
              className="mt-5 space-y-4"
              noValidate
            >
              {mode === 'recover' && (
                <div className="flex items-start gap-2.5 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] leading-[1.5] text-text">
                  <Smartphone
                    className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>
                    For account safety, only 1 phone stays signed in. Moving to a new phone signs
                    out your old phone and can be done once every 30 days.
                  </span>
                </div>
              )}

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
                  I agree to receive an SMS code, accept single-device account terms, and accept the
                  Exit_Pass terms of use.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="ep-btn-primary w-full text-[1rem]"
              >
                {submitting ? 'Sending code...' : 'Send SMS Code'}
              </button>

              {mode === 'recover' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => switchMode('signin')}
                  className="ep-btn-nav w-full text-primary"
                >
                  Back to Sign In
                </button>
              )}
            </form>
          ) : (
            <form
              onSubmit={(e) => void handleOtpVerifySubmit(e)}
              className="mt-5 space-y-4"
              noValidate
            >
              <div>
                <label
                  htmlFor="otp-input"
                  className="block text-[0.875rem] font-semibold text-text"
                >
                  6-Digit SMS Code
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

              <div>
                <label
                  htmlFor="new-password-input"
                  className="block text-[0.875rem] font-semibold text-text"
                >
                  {mode === 'recover' ? 'New Password' : 'Create Password'}
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    id="new-password-input"
                    name="newPassword"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    disabled={submitting}
                    className="min-h-[48px] w-full rounded-md border border-border bg-surface pl-10 pr-12 text-[1rem] text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-text"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-password-input"
                  className="block text-[0.875rem] font-semibold text-text"
                >
                  Confirm Password
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    id="confirm-password-input"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    disabled={submitting}
                    className="min-h-[48px] w-full rounded-md border border-border bg-surface pl-10 pr-3 text-[1rem] text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              {mode === 'recover' && (
                <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] leading-[1.5] text-text">
                  <input
                    type="checkbox"
                    checked={transferDevice}
                    onChange={(e) => setTransferDevice(e.target.checked)}
                    disabled={submitting}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ep-color-primary)]"
                  />
                  <span>
                    Switch my account to this phone (signs out old device; allowed once every 30
                    days).
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="ep-btn-primary w-full text-[1rem]"
              >
                {submitting
                  ? 'Saving...'
                  : mode === 'recover'
                    ? 'Save Password & Sign In'
                    : 'Create Account & Sign In'}
              </button>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  disabled={submitting || resendSeconds > 0}
                  onClick={() => void submitOtpRequest(normalizedPhone)}
                  className="ep-btn-secondary text-[0.875rem]"
                >
                  {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Send a new code'}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setOtpStep('phone');
                    setErrorMessage(null);
                    setErrorReason(null);
                    setInfoMessage(null);
                  }}
                  className="ep-btn-nav text-primary"
                >
                  Change phone number
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={props.onOpenHelp} className="ep-btn-nav justify-center">
            <HelpCircle
              className="h-5 w-5 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>How to Use &amp; FAQ</span>
          </button>

          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ep-btn-secondary text-[0.875rem]"
          >
            <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Help on Telegram (@{telegramHandle})</span>
          </a>
        </div>
        <p className="mt-3 text-[0.75rem] leading-[1.45] text-muted">
          {INDEPENDENT_EXAM_PREP_NOTICE}
        </p>
      </section>
    </div>
  );
}
