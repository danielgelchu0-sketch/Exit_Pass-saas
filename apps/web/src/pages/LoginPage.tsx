import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { normalizeEthiopianPhone } from '@exit-pass/shared';
import { AnimatedLogo, AnimatedWordmark } from '../components/AnimatedLogo.tsx';
import {
  ClientRequestError,
  getOrCreateDeviceFingerprint,
  getPlatformLabel,
  syncDeviceFingerprintBackup,
  type AuthSession,
  type ExitPassApiClient,
} from '../lib/api-client.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export interface LoginPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly initialMode?: 'signin' | 'signup' | undefined;
  readonly onSignedIn: (session: AuthSession) => void;
  readonly onOpenTerms: () => void;
  readonly onOpenHelp: () => void;
}

type AuthMode = 'signin' | 'signup' | 'recover';
type OtpStep = 'phone' | 'verify' | 'send-phone';
type RecoverIntent = 'password' | 'switch';

interface FieldErrors {
  readonly phone?: string | undefined;
  readonly email?: string | undefined;
  readonly password?: string | undefined;
  readonly confirmPassword?: string | undefined;
  readonly code?: string | undefined;
  readonly consent?: string | undefined;
}

const APP_FEATURES = [
  {
    title: 'Practice Under a Timer',
    detail: 'Timed mock exams help you practice pacing and answering within the exam time limit.',
  },
  {
    title: 'Past-Year Questions + Explanations',
    detail:
      'Practice real past-year exit exam questions and university model exams. See the correct answer and explanation in Practice Mode.',
  },
  {
    title: 'Study Without Internet',
    detail: 'Download exams on campus Wi-Fi and sync your results automatically later.',
  },
  {
    title: 'Track Your Study Progress',
    detail: 'See your scores by topic and choose what to practice next.',
  },
] as const;

function isValidClientEmail(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 254 || /[\r\n\s]/.test(trimmed)) {
    return false;
  }
  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const local = parts[0] ?? '';
  const domain = parts[1] ?? '';
  if (
    local.length === 0 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    domain.length === 0 ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return false;
  }
  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';
  return labels.length >= 2 && /^[a-z]{2,}$/.test(tld);
}

function validatePhoneValue(raw: string): string | undefined {
  if (raw.trim().length === 0) {
    return 'Enter your Ethiopian mobile number.';
  }
  if (normalizeEthiopianPhone(raw) === null) {
    return 'Enter a valid Ethiopian mobile number (09... or 07...).';
  }
  return undefined;
}

function validateEmailValue(raw: string): string | undefined {
  if (raw.trim().length === 0) {
    return 'Enter your email address.';
  }
  if (!isValidClientEmail(raw)) {
    return 'Enter a valid email address (for example, yourname@gmail.com).';
  }
  return undefined;
}

function validateSignInPasswordValue(raw: string): string | undefined {
  if (raw.length === 0) {
    return 'Enter your password.';
  }
  return undefined;
}

function validateNewPasswordValue(raw: string): string | undefined {
  if (raw.length === 0) {
    return 'Enter a password.';
  }
  if (raw.length < 8) {
    return 'Use at least 8 characters for your password.';
  }
  return undefined;
}

function validateConfirmPasswordValue(password: string, confirm: string): string | undefined {
  if (confirm.length === 0) {
    return 'Re-enter your password.';
  }
  if (confirm !== password) {
    return 'Both password fields must match.';
  }
  return undefined;
}

function validateCodeValue(raw: string): string | undefined {
  if (raw.trim().length === 0) {
    return 'Enter the 6-digit verification code.';
  }
  if (!/^\d{6}$/.test(raw.trim())) {
    return 'Verification code must be 6 digits.';
  }
  return undefined;
}

/**
 * Responsive authentication flow: Sign In, Create Account, Verification Code, Password Setup, and Switch Phone.
 */
export function LoginPage(props: LoginPageProps): React.JSX.Element {
  const [mode, setMode] = useState<AuthMode>(props.initialMode ?? 'signin');
  const [recoverIntent, setRecoverIntent] = useState<RecoverIntent>('password');
  const [otpStep, setOtpStep] = useState<OtpStep>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [otpChannel, setOtpChannel] = useState<'SMS' | 'EMAIL'>('EMAIL');
  const [signupEmailVerified, setSignupEmailVerified] = useState(false);
  const [destinationHint, setDestinationHint] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [transferDevice, setTransferDevice] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [canRetryRequest, setCanRetryRequest] = useState(false);
  const [lastRetryAction, setLastRetryAction] = useState<(() => Promise<void>) | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const isDesktop = useIsDesktopLayout();
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  useEffect(() => {
    void syncDeviceFingerprintBackup();
  }, []);

  useEffect(() => {
    if (props.initialMode === 'signup') {
      setMode('signup');
      setOtpStep('phone');
      setFieldErrors({});
      setErrorMessage(null);
      setCanRetryRequest(false);
    }
  }, [props.initialMode]);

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

  function switchMode(
    nextMode: AuthMode,
    options: { readonly keepPhone?: boolean; readonly intent?: RecoverIntent } = {},
  ): void {
    const keepPhone = options.keepPhone ?? true;
    const intent = options.intent ?? 'password';
    setMode(nextMode);
    setRecoverIntent(intent);
    setOtpStep('phone');
    if (!keepPhone) {
      setPhoneInput('');
      setEmailInput('');
    }
    setSignupEmailVerified(false);
    setDestinationHint('');
    setPasswordInput('');
    setConfirmPasswordInput('');
    setCodeInput('');
    setChallengeId('');
    setResendSeconds(0);
    setConsentAccepted(nextMode === 'recover');
    setTransferDevice(nextMode === 'recover' && intent === 'switch');
    setFieldErrors({});
    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setInfoMessage(null);
  }

  async function executeSignIn(): Promise<void> {
    if (submitting) return;
    const phoneErr = validatePhoneValue(phoneInput);
    const passwordErr = validateSignInPasswordValue(passwordInput);
    if (phoneErr !== undefined || passwordErr !== undefined) {
      setFieldErrors({ phone: phoneErr, password: passwordErr });
      return;
    }

    const canonicalPhone = normalizeEthiopianPhone(phoneInput);
    if (canonicalPhone === null) {
      setFieldErrors({ phone: 'Enter a valid Ethiopian mobile number (09... or 07...).' });
      return;
    }

    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setInfoMessage(null);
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
      if (err instanceof ClientRequestError && (err.status === 401 || err.status === 403)) {
        // Generic error prevents revealing whether an account or bound device exists.
        setErrorMessage('Phone number or password is incorrect.');
        setCanRetryRequest(false);
      } else if (err instanceof ClientRequestError && err.status === 429) {
        setErrorMessage(err.userMessage);
        setCanRetryRequest(false);
      } else {
        setErrorMessage('Connection is slow. Please check your internet and try again.');
        setCanRetryRequest(true);
        setLastRetryAction(() => executeSignIn);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasswordSignIn(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await executeSignIn();
  }

  async function submitOtpRequest(
    targetPhone: string,
    purposeOverride?: 'signup' | 'signup_phone' | 'recover',
  ): Promise<void> {
    if (submitting) return;
    const phoneErr = validatePhoneValue(targetPhone);
    const emailErr = mode === 'signup' ? validateEmailValue(emailInput) : undefined;
    const consentErr = !consentAccepted
      ? 'Tick Terms of use before requesting a verification code.'
      : undefined;

    if (phoneErr !== undefined || emailErr !== undefined || consentErr !== undefined) {
      setFieldErrors((prev) => ({
        ...prev,
        phone: phoneErr,
        email: emailErr,
        consent: consentErr,
      }));
      return;
    }

    const canonicalPhone = normalizeEthiopianPhone(targetPhone);
    if (canonicalPhone === null) return;

    const trimmedEmail = emailInput.trim().toLowerCase();
    const purpose =
      purposeOverride ??
      (mode === 'recover' ? 'recover' : signupEmailVerified ? 'signup_phone' : 'signup');

    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const response = await props.apiClient.requestOtp({
        phone: canonicalPhone,
        consentAccepted: true,
        purpose,
        ...(mode === 'signup' ? { email: trimmedEmail } : {}),
      });
      const channel =
        response.channel ?? (mode === 'signup' ? (signupEmailVerified ? 'SMS' : 'EMAIL') : 'EMAIL');
      const hint =
        response.destinationHint ??
        (channel === 'EMAIL' ? trimmedEmail || 'your saved email' : canonicalPhone);
      setNormalizedPhone(canonicalPhone);
      setOtpChannel(channel);
      setDestinationHint(hint);
      setChallengeId(response.challengeId);
      setResendSeconds(Math.max(0, Math.round(response.resendAfterSec)));
      setCodeInput('');
      setFieldErrors({});
      setOtpStep('verify');
      setInfoMessage(
        channel === 'EMAIL'
          ? `We sent a 6-digit code to ${hint}. Check your email inbox and Spam folder.`
          : `We sent a 6-digit SMS code to ${hint}.`,
      );
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        const retryable = err.status === undefined || err.status >= 500;
        setErrorMessage(err.userMessage);
        setCanRetryRequest(retryable);
        if (retryable) {
          setLastRetryAction(() => () => submitOtpRequest(targetPhone));
        }
      } else {
        setErrorMessage('Connection is slow. Please check your internet and try again.');
        setCanRetryRequest(true);
        setLastRetryAction(() => () => submitOtpRequest(targetPhone));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpPhoneSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await submitOtpRequest(phoneInput);
  }

  async function executeOtpVerify(): Promise<void> {
    if (submitting) return;
    const verifyingSignupEmail =
      mode === 'signup' && otpChannel === 'EMAIL' && !signupEmailVerified;
    const codeErr = validateCodeValue(codeInput);
    const passwordErr = verifyingSignupEmail ? undefined : validateNewPasswordValue(passwordInput);
    const confirmErr = verifyingSignupEmail
      ? undefined
      : validateConfirmPasswordValue(passwordInput, confirmPasswordInput);

    if (codeErr !== undefined || passwordErr !== undefined || confirmErr !== undefined) {
      setFieldErrors((prev) => ({
        ...prev,
        code: codeErr,
        password: passwordErr,
        confirmPassword: confirmErr,
      }));
      return;
    }

    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setSubmitting(true);
    try {
      if (verifyingSignupEmail) {
        await props.apiClient.verifySignupEmailOtp({
          challengeId,
          code: codeInput.trim(),
        });
        setSignupEmailVerified(true);
        setOtpStep('send-phone');
        setResendSeconds(0);
        setCodeInput('');
        setPasswordInput('');
        setConfirmPasswordInput('');
        setInfoMessage('Email verified. Next, we will verify your phone number.');
        return;
      }

      const fingerprint = await syncDeviceFingerprintBackup();
      const session = await props.apiClient.verifyOtp({
        challengeId,
        code: codeInput.trim(),
        deviceFingerprint: fingerprint || getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
        password: passwordInput,
        transferDevice: mode === 'recover' ? transferDevice : false,
      });
      props.onSignedIn(session);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        const retryable = err.status === undefined || err.status >= 500;
        setErrorMessage(err.userMessage);
        setCanRetryRequest(retryable);
        if (retryable) {
          setLastRetryAction(() => executeOtpVerify);
        }
      } else {
        setErrorMessage('Connection is slow. Please check your internet and try again.');
        setCanRetryRequest(true);
        setLastRetryAction(() => executeOtpVerify);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpVerifySubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await executeOtpVerify();
  }

  const signInReady =
    validatePhoneValue(phoneInput) === undefined &&
    validateSignInPasswordValue(passwordInput) === undefined;
  const signInDisabledReason = submitting
    ? 'Signing in, please wait...'
    : !signInReady
      ? 'Enter your mobile number and password to sign in.'
      : null;

  const step1Ready =
    validatePhoneValue(phoneInput) === undefined &&
    (mode !== 'signup' || validateEmailValue(emailInput) === undefined) &&
    consentAccepted;
  const step1DisabledReason = submitting
    ? 'Sending verification code, please wait...'
    : !step1Ready
      ? mode === 'signup'
        ? 'Enter a valid phone number, email address, and accept Terms of use to continue.'
        : 'Enter your registered phone number and accept the verification notice to continue.'
      : null;

  const signupEmailCodeStep =
    mode === 'signup' && otpStep === 'verify' && otpChannel === 'EMAIL' && !signupEmailVerified;
  const step2Ready =
    validateCodeValue(codeInput) === undefined &&
    (signupEmailCodeStep ||
      (validateNewPasswordValue(passwordInput) === undefined &&
        validateConfirmPasswordValue(passwordInput, confirmPasswordInput) === undefined));
  const step2DisabledReason = submitting
    ? signupEmailCodeStep
      ? 'Checking your email code, please wait...'
      : 'Saving account, please wait...'
    : !step2Ready
      ? signupEmailCodeStep
        ? 'Enter the 6-digit code sent to your email.'
        : 'Enter the 6-digit code and matching 8+ character passwords to continue.'
      : null;

  const signupProgressStep =
    otpStep === 'phone' ? 1 : otpStep === 'verify' && otpChannel === 'EMAIL' ? 2 : 3;
  const progressStep = mode === 'signup' ? signupProgressStep : otpStep === 'phone' ? 1 : 2;
  const progressTotal = mode === 'signup' ? 3 : 2;
  const progressPercent =
    mode === 'signup' && otpStep === 'send-phone'
      ? 67
      : Math.round((progressStep / progressTotal) * 100);

  const cardTitle =
    mode === 'signin'
      ? 'Sign in to Exit_Pass'
      : mode === 'signup'
        ? otpStep === 'phone'
          ? 'Create your Exit_Pass account'
          : otpStep === 'send-phone'
            ? 'Verify your phone number'
            : signupEmailCodeStep
              ? 'Verify your email'
              : 'Verify your phone & create a password'
        : recoverIntent === 'switch'
          ? otpStep === 'phone'
            ? 'Move account to this phone'
            : 'Verify code & switch phone'
          : otpStep === 'phone'
            ? 'Reset your password'
            : 'Verify code & set password';

  return (
    <div
      className={
        isDesktop
          ? 'mx-auto grid w-full max-w-5xl grid-cols-[1fr_420px] items-start gap-12'
          : 'mx-auto w-full max-w-[440px] space-y-4'
      }
    >
      {/* Desktop Left Showcase Column (> 900px and non-phone mobile UA) */}
      {isDesktop && (
        <aside className="flex flex-col gap-6 pt-4">
          <div className="flex items-center gap-4">
            <div className="shrink-0 rounded-2xl border border-border bg-surface p-2">
              <AnimatedLogo
                key={`desktop-${mode === 'signup' ? 'signup' : 'signin'}`}
                className="h-14 w-14"
              />
            </div>
            <div>
              <p className="leading-[1.2] text-text">
                <AnimatedWordmark
                  key={`desktop-wordmark-${mode === 'signup' ? 'signup' : 'signin'}`}
                  className="h-9 w-auto"
                />
              </p>
              <p className="text-[1rem] text-muted">National Exit Exam Preparation</p>
            </div>
          </div>

          <p className="max-w-lg text-[1.0625rem] leading-[1.6] text-text">
            Prepare with real past-year exit exam questions and model exams from different Ethiopian
            universities. Timed mocks help you practice answering within the exam time limit.
            Exit_Pass supports students across 98 departments, with availability varying by
            department.
          </p>

          <ul className="space-y-4">
            {APP_FEATURES.map((feature) => (
              <li key={feature.title} className="flex items-start gap-3">
                <CheckCircle2
                  className="mt-1 h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div>
                  <p className="text-[1rem] font-semibold text-text">{feature.title}</p>
                  <p className="text-[0.9375rem] leading-[1.5] text-muted">{feature.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {/* Auth Form Card Column (440px mobile/tablet framed card, 420px desktop) */}
      <div className={isDesktop ? 'w-full max-w-[420px] space-y-4' : 'w-full space-y-4'}>
        <section className="w-full overflow-hidden rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="space-y-2 pb-4">
            {!isDesktop && (
              <div className="flex items-center gap-2.5">
                <AnimatedLogo
                  key={`compact-${mode === 'signup' ? 'signup' : 'signin'}`}
                  className="h-9 w-9 shrink-0"
                />
                <AnimatedWordmark
                  key={`compact-wordmark-${mode === 'signup' ? 'signup' : 'signin'}`}
                  className="h-6 w-auto"
                />
              </div>
            )}
            <h1 className="text-[1.375rem] font-bold leading-[1.25] text-text">{cardTitle}</h1>
            <p className="text-[0.9375rem] leading-[1.5] text-muted">
              {mode === 'signin'
                ? 'Sign in to continue preparing. New accounts can try one timed mock and one full Practice mock for free.'
                : mode === 'signup'
                  ? otpStep === 'phone'
                    ? 'Have your Ethiopian phone and email ready. We will verify both so you can create your account.'
                    : otpChannel === 'EMAIL'
                      ? 'Enter the code sent to your email. You will verify your phone next.'
                      : 'Enter the SMS code and choose a password to finish creating your account.'
                  : 'Use the phone number on your account. We will send a verification code to your saved email.'}
            </p>
          </div>

          <div>
            <div
              className="grid grid-cols-2 border-b border-border"
              role="tablist"
              aria-label="Account access mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                disabled={submitting}
                onClick={() => switchMode('signin')}
                className={`ep-tab ${mode === 'signin' ? 'ep-tab-active' : ''}`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                disabled={submitting}
                onClick={() => switchMode('signup')}
                className={`ep-tab ${mode === 'signup' ? 'ep-tab-active' : ''}`}
              >
                Create Account
              </button>
            </div>

            <p className="mt-3 text-[0.875rem] text-muted">
              Fields marked <span className="font-semibold text-danger">*</span> are required.
            </p>

            {mode !== 'signin' && (
              <div className="mt-4 space-y-2" aria-label="Registration progress">
                <div className="flex items-center justify-between text-[0.875rem] font-semibold text-text">
                  <span>
                    {mode === 'signup'
                      ? otpStep === 'phone'
                        ? 'Step 1 of 3: Phone & Email'
                        : signupEmailCodeStep
                          ? 'Step 2 of 3: Verify Email'
                          : 'Step 3 of 3: Verify Phone'
                      : otpStep === 'phone'
                        ? 'Step 1 of 2: Registered Phone'
                        : 'Step 2 of 2: Code & Password'}
                  </span>
                  <span className="text-muted">{progressPercent}%</span>
                </div>
                <div
                  className={`grid ${progressTotal === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}
                >
                  {Array.from({ length: progressTotal }, (_, index) => (
                    <div
                      key={index}
                      className={`h-2 rounded-full ${
                        index < progressStep &&
                        !(mode === 'signup' && otpStep === 'send-phone' && index === 2)
                          ? 'bg-primary'
                          : 'bg-surface-alt border border-border'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            {errorMessage !== null && (
              <div
                role="alert"
                className="mt-4 space-y-3 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.9375rem] leading-[1.5] text-danger"
              >
                <p>{errorMessage}</p>
                {canRetryRequest && lastRetryAction !== null && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void lastRetryAction()}
                    className="ep-btn-secondary w-full"
                  >
                    <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            {infoMessage !== null && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-info bg-[var(--ep-color-info-bg)] p-4 text-[0.9375rem] leading-[1.5] text-info"
              >
                {infoMessage}
              </div>
            )}

            {mode === 'signin' ? (
              <form
                onSubmit={(e) => void handlePasswordSignIn(e)}
                className="mt-3.5 space-y-3.5"
                noValidate
              >
                <div>
                  <label
                    htmlFor="signin-phone-input"
                    className="block text-[0.9375rem] font-semibold text-text"
                  >
                    Ethiopian Mobile Number <span className="text-danger">*</span>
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
                      required
                      aria-invalid={fieldErrors.phone !== undefined}
                      aria-describedby={
                        fieldErrors.phone !== undefined ? 'signin-phone-error' : undefined
                      }
                      placeholder="0911234567 or 0711234567"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        if (fieldErrors.phone !== undefined) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            phone: validatePhoneValue(e.target.value),
                          }));
                        }
                      }}
                      onBlur={() =>
                        setFieldErrors((prev) => ({
                          ...prev,
                          phone: validatePhoneValue(phoneInput),
                        }))
                      }
                      disabled={submitting}
                      className={`ep-input pl-10 ${fieldErrors.phone !== undefined ? 'ep-input-error' : ''}`}
                    />
                  </div>
                  {fieldErrors.phone !== undefined ? (
                    <p
                      id="signin-phone-error"
                      className="mt-1 text-[0.8125rem] font-medium text-danger"
                    >
                      {fieldErrors.phone}
                    </p>
                  ) : (
                    <p className="mt-1 text-[0.875rem] text-muted">
                      Ethio Telecom (09...) or Safaricom (07...).
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="signin-password-input"
                    className="block text-[0.9375rem] font-semibold text-text"
                  >
                    Password <span className="text-danger">*</span>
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
                      required
                      aria-invalid={fieldErrors.password !== undefined}
                      aria-describedby={
                        fieldErrors.password !== undefined ? 'signin-password-error' : undefined
                      }
                      placeholder="Enter your password"
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        if (fieldErrors.password !== undefined) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            password: validateSignInPasswordValue(e.target.value),
                          }));
                        }
                      }}
                      onBlur={() =>
                        setFieldErrors((prev) => ({
                          ...prev,
                          password: validateSignInPasswordValue(passwordInput),
                        }))
                      }
                      disabled={submitting}
                      className={`ep-input pl-10 pr-12 ${fieldErrors.password !== undefined ? 'ep-input-error' : ''}`}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {showPassword ? (
                        <EyeOff className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-5 w-5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password !== undefined && (
                    <p
                      id="signin-password-error"
                      className="mt-1.5 text-[0.875rem] font-medium text-danger"
                    >
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={submitting || !signInReady}
                    aria-describedby={
                      signInDisabledReason !== null ? 'signin-disabled-reason' : undefined
                    }
                    className="ep-btn-primary w-full"
                  >
                    {submitting && (
                      <Loader2
                        className="h-5 w-5 animate-spin"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                    <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
                  </button>
                  {signInDisabledReason !== null && (
                    <p id="signin-disabled-reason" className="text-[0.875rem] text-muted">
                      {signInDisabledReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMode('recover', { intent: 'password' })}
                    className="ep-link"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMode('recover', { intent: 'switch' })}
                    className="ep-link"
                  >
                    Changed your phone number?
                  </button>
                </div>
              </form>
            ) : otpStep === 'phone' ? (
              <form
                onSubmit={(e) => void handleOtpPhoneSubmit(e)}
                className="mt-3.5 space-y-3.5"
                noValidate
              >
                {mode === 'recover' && (
                  <div className="rounded-lg border border-border bg-surface-alt p-3.5 text-[0.875rem] leading-[1.5] text-text">
                    {recoverIntent === 'switch'
                      ? 'Enter your registered phone number to send a 6-digit code to your saved email. Moving to a new phone signs out your old phone (allowed once every 30 days).'
                      : 'Enter your registered phone number. We will send a 6-digit verification code to your saved email to reset your password.'}
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="phone-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      Ethiopian Mobile Number <span className="text-danger">*</span>
                    </label>
                    <span className="text-[0.875rem] font-medium text-muted">
                      One phone per account
                    </span>
                  </div>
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
                      required
                      aria-invalid={fieldErrors.phone !== undefined}
                      aria-describedby={
                        fieldErrors.phone !== undefined ? 'otp-phone-error' : undefined
                      }
                      placeholder="0911234567 or 0711234567"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        if (fieldErrors.phone !== undefined) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            phone: validatePhoneValue(e.target.value),
                          }));
                        }
                      }}
                      onBlur={() =>
                        setFieldErrors((prev) => ({
                          ...prev,
                          phone: validatePhoneValue(phoneInput),
                        }))
                      }
                      disabled={submitting}
                      className={`ep-input pl-10 ${fieldErrors.phone !== undefined ? 'ep-input-error' : ''}`}
                    />
                  </div>
                  {fieldErrors.phone !== undefined ? (
                    <p
                      id="otp-phone-error"
                      className="mt-1 text-[0.8125rem] font-medium text-danger"
                    >
                      {fieldErrors.phone}
                    </p>
                  ) : (
                    <p className="mt-1 text-[0.875rem] text-muted">
                      Ethio Telecom (09...) or Safaricom (07...).
                    </p>
                  )}
                </div>

                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="signup-email-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      Email Address <span className="text-danger">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <Mail
                        className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <input
                        id="signup-email-input"
                        name="email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        aria-invalid={fieldErrors.email !== undefined}
                        aria-describedby={
                          fieldErrors.email !== undefined
                            ? 'signup-email-error'
                            : 'signup-email-help'
                        }
                        placeholder="yourname@gmail.com"
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (fieldErrors.email !== undefined) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              email: validateEmailValue(e.target.value),
                            }));
                          }
                        }}
                        onBlur={() =>
                          setFieldErrors((prev) => ({
                            ...prev,
                            email: validateEmailValue(emailInput),
                          }))
                        }
                        disabled={submitting}
                        className={`ep-input pl-10 ${fieldErrors.email !== undefined ? 'ep-input-error' : ''}`}
                      />
                    </div>
                    {fieldErrors.email !== undefined ? (
                      <p
                        id="signup-email-error"
                        className="mt-1 text-[0.8125rem] font-medium text-danger"
                      >
                        {fieldErrors.email}
                      </p>
                    ) : (
                      <p id="signup-email-help" className="mt-1 text-[0.875rem] text-muted">
                        We will verify this email and use it if you need to reset your password.
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex min-h-[48px] items-start gap-3 rounded-lg border border-border bg-surface-alt p-3 text-[0.9375rem] leading-[1.5] text-text">
                    <input
                      id="consent-checkbox"
                      type="checkbox"
                      required
                      checked={consentAccepted}
                      onChange={(e) => {
                        setConsentAccepted(e.target.checked);
                        if (e.target.checked && fieldErrors.consent !== undefined) {
                          setFieldErrors((prev) => ({ ...prev, consent: undefined }));
                        }
                      }}
                      disabled={submitting}
                      className="mt-1 h-5 w-5 shrink-0 accent-[var(--ep-color-brand)]"
                    />
                    <label htmlFor="consent-checkbox" className="cursor-pointer">
                      I agree to receive a verification code, keep one phone per account, and accept
                      the{' '}
                      <button
                        type="button"
                        onClick={props.onOpenTerms}
                        className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        Terms of use
                      </button>
                      . <span className="text-danger">*</span>
                    </label>
                  </div>
                  {fieldErrors.consent !== undefined && (
                    <p className="mt-1.5 text-[0.875rem] font-medium text-danger">
                      {fieldErrors.consent}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={submitting || !step1Ready}
                    aria-describedby={
                      step1DisabledReason !== null ? 'step1-disabled-reason' : undefined
                    }
                    className="ep-btn-primary w-full"
                  >
                    {submitting && (
                      <Loader2
                        className="h-5 w-5 animate-spin"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                    <span>{submitting ? 'Sending code...' : 'Send Verification Code'}</span>
                  </button>
                  {step1DisabledReason !== null && (
                    <p id="step1-disabled-reason" className="text-[0.875rem] text-muted">
                      {step1DisabledReason}
                    </p>
                  )}
                </div>

                {mode === 'recover' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => switchMode('signin')}
                      className="ep-link"
                    >
                      Back to Sign In
                    </button>
                  </div>
                )}
              </form>
            ) : mode === 'signup' && otpStep === 'send-phone' ? (
              <div className="mt-3.5 space-y-3.5">
                <p className="rounded-lg border border-border bg-surface-alt p-3.5 text-[0.9375rem] leading-[1.5] text-text">
                  Your email is verified. Next, we will text a code to {normalizedPhone} to verify
                  your phone number.
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitOtpRequest(normalizedPhone, 'signup_phone')}
                  className="ep-btn-primary w-full"
                >
                  {submitting && (
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{submitting ? 'Sending code...' : 'Send Code by SMS'}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setOtpStep('phone');
                    setSignupEmailVerified(false);
                    setChallengeId('');
                    setCodeInput('');
                    setFieldErrors({});
                    setErrorMessage(null);
                    setCanRetryRequest(false);
                    setInfoMessage(null);
                  }}
                  className="ep-link"
                >
                  Change phone or email
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleOtpVerifySubmit(e)}
                className="mt-3.5 space-y-3.5"
                noValidate
              >
                <div>
                  <label
                    htmlFor="otp-input"
                    className="block text-[0.9375rem] font-semibold text-text"
                  >
                    6-Digit Verification Code <span className="text-danger">*</span>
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
                      required
                      aria-invalid={fieldErrors.code !== undefined}
                      aria-describedby={
                        fieldErrors.code !== undefined ? 'otp-code-error' : undefined
                      }
                      placeholder="123456"
                      value={codeInput}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setCodeInput(clean);
                        if (fieldErrors.code !== undefined) {
                          setFieldErrors((prev) => ({ ...prev, code: validateCodeValue(clean) }));
                        }
                      }}
                      onBlur={() =>
                        setFieldErrors((prev) => ({ ...prev, code: validateCodeValue(codeInput) }))
                      }
                      disabled={submitting}
                      className={`ep-input pl-10 tracking-[0.2em] ${fieldErrors.code !== undefined ? 'ep-input-error' : ''}`}
                    />
                  </div>
                  {fieldErrors.code !== undefined ? (
                    <p
                      id="otp-code-error"
                      className="mt-1.5 text-[0.875rem] font-medium text-danger"
                    >
                      {fieldErrors.code}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[0.875rem] text-muted">
                      {otpChannel === 'EMAIL' ? 'Sent to email: ' : 'Sent to phone: '}
                      {destinationHint || normalizedPhone}
                    </p>
                  )}
                </div>

                {!signupEmailCodeStep && (
                  <div>
                    <label
                      htmlFor="new-password-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      {mode === 'recover' ? 'New Password' : 'Create Password'}{' '}
                      <span className="text-danger">*</span>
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
                        required
                        aria-invalid={fieldErrors.password !== undefined}
                        aria-describedby={
                          fieldErrors.password !== undefined ? 'new-password-error' : undefined
                        }
                        placeholder="At least 8 characters"
                        value={passwordInput}
                        onChange={(e) => {
                          setPasswordInput(e.target.value);
                          if (fieldErrors.password !== undefined) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              password: validateNewPasswordValue(e.target.value),
                            }));
                          }
                        }}
                        onBlur={() =>
                          setFieldErrors((prev) => ({
                            ...prev,
                            password: validateNewPasswordValue(passwordInput),
                          }))
                        }
                        disabled={submitting}
                        className={`ep-input pl-10 pr-12 ${fieldErrors.password !== undefined ? 'ep-input-error' : ''}`}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        {showPassword ? (
                          <EyeOff className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-5 w-5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password !== undefined && (
                      <p
                        id="new-password-error"
                        className="mt-1.5 text-[0.875rem] font-medium text-danger"
                      >
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>
                )}

                {!signupEmailCodeStep && (
                  <div>
                    <label
                      htmlFor="confirm-password-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      Confirm Password <span className="text-danger">*</span>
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
                        required
                        aria-invalid={fieldErrors.confirmPassword !== undefined}
                        aria-describedby={
                          fieldErrors.confirmPassword !== undefined
                            ? 'confirm-password-error'
                            : undefined
                        }
                        placeholder="Re-enter your password"
                        value={confirmPasswordInput}
                        onChange={(e) => {
                          setConfirmPasswordInput(e.target.value);
                          if (fieldErrors.confirmPassword !== undefined) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              confirmPassword: validateConfirmPasswordValue(
                                passwordInput,
                                e.target.value,
                              ),
                            }));
                          }
                        }}
                        onBlur={() =>
                          setFieldErrors((prev) => ({
                            ...prev,
                            confirmPassword: validateConfirmPasswordValue(
                              passwordInput,
                              confirmPasswordInput,
                            ),
                          }))
                        }
                        disabled={submitting}
                        className={`ep-input pl-10 ${fieldErrors.confirmPassword !== undefined ? 'ep-input-error' : ''}`}
                      />
                    </div>
                    {fieldErrors.confirmPassword !== undefined && (
                      <p
                        id="confirm-password-error"
                        className="mt-1.5 text-[0.875rem] font-medium text-danger"
                      >
                        {fieldErrors.confirmPassword}
                      </p>
                    )}
                  </div>
                )}

                {mode === 'recover' && (
                  <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-alt p-3 text-[0.9375rem] leading-[1.5] text-text">
                    <input
                      type="checkbox"
                      checked={transferDevice}
                      onChange={(e) => setTransferDevice(e.target.checked)}
                      disabled={submitting}
                      className="mt-1 h-5 w-5 shrink-0 accent-[var(--ep-color-brand)]"
                    />
                    <span>
                      Switch my account to this phone (signs out old device; allowed once every 30
                      days).
                    </span>
                  </label>
                )}

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={submitting || !step2Ready}
                    aria-describedby={
                      step2DisabledReason !== null ? 'step2-disabled-reason' : undefined
                    }
                    className="ep-btn-primary w-full"
                  >
                    {submitting && (
                      <Loader2
                        className="h-5 w-5 animate-spin"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {submitting
                        ? 'Saving...'
                        : mode === 'recover'
                          ? 'Save Password & Sign In'
                          : signupEmailCodeStep
                            ? 'Verify Email'
                            : 'Create Account & Sign In'}
                    </span>
                  </button>
                  {step2DisabledReason !== null && (
                    <p id="step2-disabled-reason" className="text-[0.875rem] text-muted">
                      {step2DisabledReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={submitting || resendSeconds > 0}
                    onClick={() => void submitOtpRequest(normalizedPhone)}
                    className="ep-btn-secondary text-[0.875rem]"
                  >
                    {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setOtpStep('phone');
                      setSignupEmailVerified(false);
                      setChallengeId('');
                      setCodeInput('');
                      setFieldErrors({});
                      setErrorMessage(null);
                      setCanRetryRequest(false);
                      setInfoMessage(null);
                    }}
                    className="ep-link"
                  >
                    {mode === 'signup' ? 'Change phone or email' : 'Change number'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        <section
          aria-label="Help and support"
          className="w-full space-y-2.5 rounded-xl border border-border bg-surface p-4"
        >
          <button
            type="button"
            onClick={props.onOpenHelp}
            className="ep-btn-secondary w-full bg-surface-alt"
          >
            <HelpCircle
              className="h-4 w-4 shrink-0 text-text"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>How to Use &amp; FAQ</span>
          </button>
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ep-btn-secondary w-full"
          >
            <MessageCircle
              className="h-4 w-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Help on Telegram (@{telegramHandle})</span>
          </a>
        </section>
      </div>
    </div>
  );
}
