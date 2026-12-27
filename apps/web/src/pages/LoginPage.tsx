import { useEffect, useState } from 'react';
import {
  BookOpen,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  MessageCircleText,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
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
type OtpStep = 'email' | 'verify' | 'createPassword';
type RecoverIntent = 'password' | 'switch';

interface FieldErrors {
  readonly email?: string | undefined;
  readonly password?: string | undefined;
  readonly confirmPassword?: string | undefined;
  readonly code?: string | undefined;
  readonly consent?: string | undefined;
}

const HERO_HEADLINE =
  'Prepare Smarter for the Ethiopian Exit Exam — Built on Official MoE Blueprints';
const SUBHEADLINE =
  '17,730+ curated questions across 44 departments. Start with 1 full mock exam free.';
const FREE_TO_START_NOTE =
  'Create a free account to take 1 full Timed Mock Exam and 1 full Practice Mock Exam for your department at no cost.';

const FEATURE_PREVIEW = [
  {
    title: '1 Full Mock Exam Free (0 ETB)',
    detail: 'Try a complete department mock exam immediately before paying anything.',
    icon: GraduationCap,
  },
  {
    title: 'MoE Blueprint Topic Drills',
    detail: 'Practice by official Ministry of Education exam domains and percentage weights.',
    icon: BookOpen,
  },
  {
    title: 'Step-by-Step Explanations',
    detail: 'Learn why each answer is right or wrong with clear explanations in Practice Mode.',
    icon: MessageCircleText,
  },
  {
    title: 'Pass-Readiness Analytics',
    detail: 'Spot your weak blueprint domains early and track your readiness score.',
    icon: TrendingUp,
  },
] as const;

interface WhatsIncludedSectionProps {
  readonly isDesktop: boolean;
}

function WhatsIncludedSection(props: WhatsIncludedSectionProps): React.JSX.Element {
  return (
    <section
      aria-label="What's Included Inside Exit_Pass"
      className="w-full rounded-xl border border-border bg-surface p-5 sm:p-6"
    >
      <div className="flex items-center gap-3">
        <div className="shrink-0 rounded-lg border border-border bg-surface-alt p-1.5">
          <AnimatedLogo className="h-9 w-9" />
        </div>
        <div className="min-w-0">
          <AnimatedWordmark className="h-5 w-auto" />
          <p className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-primary">
            What&apos;s Included Inside Exit_Pass
          </p>
        </div>
      </div>

      <h1 className="mt-4 text-[1.375rem] font-bold leading-[1.25] text-text sm:text-[1.75rem]">
        {HERO_HEADLINE}
      </h1>
      <p className="mt-2 text-[0.9375rem] leading-[1.5] text-muted">{SUBHEADLINE}</p>

      <div className={`mt-4 grid gap-3 ${props.isDesktop ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {FEATURE_PREVIEW.map((feature) => {
          const Icon = feature.icon;
          return (
            <div
              key={feature.title}
              className="flex gap-2.5 rounded-lg border border-border bg-surface-alt p-3"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-on-primary">
                <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[0.875rem] font-semibold leading-[1.3] text-text">
                  {feature.title}
                </p>
                <p className="mt-0.5 text-[0.8125rem] leading-[1.45] text-muted">
                  {feature.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3.5">
        <p className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-primary">
          Free to start
        </p>
        <p className="mt-1 text-[0.8125rem] leading-[1.5] text-text">{FREE_TO_START_NOTE}</p>
      </div>
    </section>
  );
}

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
 * Responsive email-first authentication flow: Sign In, Create Account (2-step email OTP),
 * Password Reset, and Switch Device. Zero SMS OTP required.
 */
export function LoginPage(props: LoginPageProps): React.JSX.Element {
  const [mode, setMode] = useState<AuthMode>(props.initialMode ?? 'signin');
  const [recoverIntent, setRecoverIntent] = useState<RecoverIntent>('password');
  const [otpStep, setOtpStep] = useState<OtpStep>('email');
  const [emailInput, setEmailInput] = useState('');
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
      setOtpStep('email');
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
    options: { readonly keepEmail?: boolean; readonly intent?: RecoverIntent } = {},
  ): void {
    const keepEmail = options.keepEmail ?? true;
    const intent = options.intent ?? 'password';
    setMode(nextMode);
    setRecoverIntent(intent);
    setOtpStep('email');
    if (!keepEmail) {
      setEmailInput('');
    }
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
    const emailErr = validateEmailValue(emailInput);
    const passwordErr = validateSignInPasswordValue(passwordInput);
    if (emailErr !== undefined || passwordErr !== undefined) {
      setFieldErrors({ email: emailErr, password: passwordErr });
      return;
    }

    const canonicalEmail = emailInput.trim().toLowerCase();

    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const fingerprint = await syncDeviceFingerprintBackup();
      const session = await props.apiClient.loginWithPassword({
        email: canonicalEmail,
        password: passwordInput,
        deviceFingerprint: fingerprint || getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
      });
      props.onSignedIn(session);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError && (err.status === 401 || err.status === 403)) {
        // Generic error prevents revealing whether an account or bound device exists.
        setErrorMessage('Email or password is incorrect.');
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

  async function submitOtpRequest(targetEmail: string): Promise<void> {
    if (submitting) return;
    const emailErr = validateEmailValue(targetEmail);
    const consentErr = !consentAccepted
      ? 'Tick Terms of use before requesting a verification code.'
      : undefined;

    if (emailErr !== undefined || consentErr !== undefined) {
      setFieldErrors((prev) => ({
        ...prev,
        email: emailErr,
        consent: consentErr,
      }));
      return;
    }

    const canonicalEmail = targetEmail.trim().toLowerCase();
    const purpose = mode === 'recover' ? 'recover' : 'signup';

    setErrorMessage(null);
    setCanRetryRequest(false);
    setLastRetryAction(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const response = await props.apiClient.requestOtp({
        email: canonicalEmail,
        consentAccepted: true,
        purpose,
      });
      const hint = response.destinationHint ?? canonicalEmail;
      setDestinationHint(hint);
      setChallengeId(response.challengeId);
      setResendSeconds(Math.max(0, Math.round(response.resendAfterSec)));
      setCodeInput('');
      setFieldErrors({});
      setOtpStep('verify');
      setInfoMessage(`We sent a 6-digit code to ${hint}. Check your email inbox and Spam folder.`);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        const retryable = err.status === undefined || err.status >= 500;
        setErrorMessage(err.userMessage);
        setCanRetryRequest(retryable);
        if (retryable) {
          setLastRetryAction(() => () => submitOtpRequest(targetEmail));
        }
      } else {
        setErrorMessage('Connection is slow. Please check your internet and try again.');
        setCanRetryRequest(true);
        setLastRetryAction(() => () => submitOtpRequest(targetEmail));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpEmailSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await submitOtpRequest(emailInput);
  }

  function continueToPassword(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const codeErr = validateCodeValue(codeInput);
    if (codeErr !== undefined) {
      setFieldErrors((prev) => ({ ...prev, code: codeErr }));
      return;
    }
    setFieldErrors({});
    setErrorMessage(null);
    setOtpStep('createPassword');
  }

  async function executeOtpVerify(): Promise<void> {
    if (submitting) return;
    const codeErr = validateCodeValue(codeInput);
    const passwordErr = validateNewPasswordValue(passwordInput);
    const confirmErr =
      mode === 'recover'
        ? validateConfirmPasswordValue(passwordInput, confirmPasswordInput)
        : undefined;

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
        // An invalid or expired OTP during signup returns the user to the verification step.
        if (mode === 'signup' && otpStep === 'createPassword' && err.status === 401) {
          setOtpStep('verify');
          setPasswordInput('');
          setConfirmPasswordInput('');
          setFieldErrors({ code: err.userMessage });
          setCanRetryRequest(false);
          setLastRetryAction(null);
        } else {
          const retryable = err.status === undefined || err.status >= 500;
          setErrorMessage(err.userMessage);
          setCanRetryRequest(retryable);
          if (retryable) {
            setLastRetryAction(() => executeOtpVerify);
          }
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
    validateEmailValue(emailInput) === undefined &&
    validateSignInPasswordValue(passwordInput) === undefined;
  const signInDisabledReason = submitting
    ? 'Signing in, please wait...'
    : !signInReady
      ? 'Enter your email address and password to sign in.'
      : null;

  const step1Ready = validateEmailValue(emailInput) === undefined && consentAccepted;
  const step1DisabledReason = submitting
    ? 'Sending verification code, please wait...'
    : !step1Ready
      ? mode === 'signup'
        ? 'Enter a valid email address and accept Terms of use to continue.'
        : 'Enter your registered email address and accept the verification notice to continue.'
      : null;

  const step2Ready =
    mode === 'recover'
      ? validateCodeValue(codeInput) === undefined &&
        validateNewPasswordValue(passwordInput) === undefined &&
        validateConfirmPasswordValue(passwordInput, confirmPasswordInput) === undefined
      : validateCodeValue(codeInput) === undefined;
  const step2DisabledReason = submitting
    ? 'Verifying code, please wait...'
    : !step2Ready
      ? mode === 'signup'
        ? 'Enter the 6-digit verification code to continue.'
        : 'Enter the 6-digit code and matching 8+ character passwords to continue.'
      : null;

  const step3Ready = validateNewPasswordValue(passwordInput) === undefined;
  const step3DisabledReason = submitting
    ? 'Creating your account, please wait...'
    : !step3Ready
      ? 'Enter a password with at least 8 characters to continue.'
      : null;

  const isSignup = mode === 'signup';
  const progressTotal = isSignup ? 3 : 2;
  const progressStep = otpStep === 'email' ? 1 : otpStep === 'createPassword' ? 3 : 2;
  const progressPercent = Math.round((progressStep / progressTotal) * 100);

  const cardTitle =
    mode === 'signin'
      ? 'Sign in to Exit_Pass'
      : mode === 'signup'
        ? otpStep === 'email'
          ? 'Create your Exit_Pass account'
          : otpStep === 'createPassword'
            ? 'Create an Exit_Pass Password'
            : 'Verify Your Email'
        : recoverIntent === 'switch'
          ? otpStep === 'email'
            ? 'Move account to this device'
            : 'Verify code & switch device'
          : otpStep === 'email'
            ? 'Reset your password'
            : 'Verify code & set password';

  return (
    <div
      className={
        isDesktop
          ? 'mx-auto grid w-full max-w-5xl grid-cols-[1fr_420px] items-start gap-12'
          : 'mx-auto w-full max-w-[440px] space-y-5'
      }
    >
      <WhatsIncludedSection isDesktop={isDesktop} />

      {/* Auth Form Card Column (440px mobile/tablet framed card, 420px desktop) */}
      <div className={isDesktop ? 'w-full max-w-[420px] space-y-4' : 'w-full space-y-4'}>
        <section className="w-full overflow-hidden rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="space-y-2 pb-4">
            <h2 className="text-[1.375rem] font-bold leading-[1.25] text-text">{cardTitle}</h2>
            <p className="text-[0.9375rem] leading-[1.5] text-muted">
              {mode === 'signin'
                ? 'Sign in to continue preparing. New accounts can try one timed mock and one full Practice mock for free.'
                : mode === 'signup'
                  ? otpStep === 'email'
                    ? 'Enter your email address. We will send a 6-digit verification code to create your account.'
                    : 'Enter the code sent to your email and choose a password to finish creating your account.'
                  : 'Use your registered email address. We will send a 6-digit verification code to your inbox.'}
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
                      ? otpStep === 'email'
                        ? 'Step 1 of 3: Your Email'
                        : otpStep === 'createPassword'
                          ? 'Step 3 of 3: Create a Password'
                          : 'Step 2 of 3: Verify Your Email'
                      : otpStep === 'email'
                        ? 'Step 1 of 2: Registered Email'
                        : 'Step 2 of 2: Code & Password'}
                  </span>
                  <span className="text-muted">{progressPercent}%</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {Array.from({ length: progressTotal }, (_, index) => (
                    <div
                      key={index}
                      className={`h-2 rounded-full ${
                        index < progressStep ? 'bg-primary' : 'bg-surface-alt border border-border'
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
                    htmlFor="signin-email-input"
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
                      id="signin-email-input"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      aria-invalid={fieldErrors.email !== undefined}
                      aria-describedby={
                        fieldErrors.email !== undefined ? 'signin-email-error' : undefined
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
                  {fieldErrors.email !== undefined && (
                    <p
                      id="signin-email-error"
                      className="mt-1 text-[0.8125rem] font-medium text-danger"
                    >
                      {fieldErrors.email}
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
                  <p className="mt-1 text-[0.8125rem] text-muted">
                    Enter the Exit_Pass password you created during signup (not your Gmail
                    password).
                  </p>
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
                    Switched device?
                  </button>
                </div>
              </form>
            ) : otpStep === 'email' ? (
              <form
                onSubmit={(e) => void handleOtpEmailSubmit(e)}
                className="mt-3.5 space-y-3.5"
                noValidate
              >
                {mode === 'recover' && (
                  <div className="rounded-lg border border-border bg-surface-alt p-3.5 text-[0.875rem] leading-[1.5] text-text">
                    {recoverIntent === 'switch'
                      ? 'Enter your registered email address to send a 6-digit code. Moving to a new device signs out your old device (allowed once every 30 days).'
                      : 'Enter your registered email address. We will send a 6-digit verification code to reset your password.'}
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="signup-email-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      Email Address <span className="text-danger">*</span>
                    </label>
                    <span className="text-[0.875rem] font-medium text-muted">
                      One device per account · No SMS code is sent.
                    </span>
                  </div>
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
                        fieldErrors.email !== undefined ? 'signup-email-error' : 'signup-email-help'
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
                      We will verify this email and use it for password resets and Chapa receipts.
                    </p>
                  )}
                </div>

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
                      I agree to receive an email verification code and accept the{' '}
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
            ) : otpStep === 'createPassword' ? (
              <form
                onSubmit={(e) => void handleOtpVerifySubmit(e)}
                className="mt-3.5 space-y-3.5"
                noValidate
              >
                <div className="space-y-3">
                  <h2 className="text-[1.125rem] font-bold leading-[1.25] text-text">
                    Step 3 of 3: Create an Exit_Pass Password
                  </h2>
                  <div
                    className="mt-3 rounded-lg border border-info bg-[var(--ep-color-info-bg)] p-4 text-[0.9375rem] leading-[1.5] text-info"
                    role="status"
                  >
                    <p>
                      Create a brand-new password just for Exit_Pass. Do NOT enter your Gmail or
                      email account password.
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="create-password-input"
                      className="block text-[0.9375rem] font-semibold text-text"
                    >
                      Create Password <span className="text-danger">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <Lock
                        className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <input
                        id="create-password-input"
                        name="newPassword"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        aria-invalid={fieldErrors.password !== undefined}
                        aria-describedby={
                          fieldErrors.password !== undefined ? 'create-password-error' : undefined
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
                        id="create-password-error"
                        className="mt-1.5 text-[0.875rem] font-medium text-danger"
                      >
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <button
                      type="submit"
                      disabled={submitting || !step3Ready}
                      aria-describedby={
                        step3DisabledReason !== null ? 'step3-disabled-reason' : undefined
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
                      <span>{submitting ? 'Creating account...' : 'Create Account'}</span>
                    </button>
                    {step3DisabledReason !== null && (
                      <p id="step3-disabled-reason" className="text-[0.875rem] text-muted">
                        {step3DisabledReason}
                      </p>
                    )}
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setOtpStep('verify');
                        setPasswordInput('');
                        setConfirmPasswordInput('');
                        setFieldErrors({});
                        setErrorMessage(null);
                        setCanRetryRequest(false);
                        setInfoMessage(null);
                      }}
                      className="ep-link"
                    >
                      ← Back to verification code
                    </button>
                  </div>
                </div>
              </form>
            ) : mode === 'signup' ? (
              <form onSubmit={continueToPassword} className="mt-3.5 space-y-3.5" noValidate>
                <div className="space-y-3">
                  <h2 className="text-[1.125rem] font-bold leading-[1.25] text-text">
                    Step 2 of 3: Verify Your Email
                  </h2>
                  <p className="text-[0.9375rem] leading-[1.5] text-muted">
                    We sent a 6-digit verification code to {emailInput.trim().toLowerCase()}. Check
                    your Inbox or Spam folder.
                  </p>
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
                          setFieldErrors((prev) => ({
                            ...prev,
                            code: validateCodeValue(codeInput),
                          }))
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
                        Sent to email: {destinationHint || emailInput.trim().toLowerCase()}
                      </p>
                    )}
                  </div>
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
                      <span>{submitting ? 'Verifying...' : 'Continue'}</span>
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
                      onClick={() => void submitOtpRequest(emailInput)}
                      className="ep-btn-secondary text-[0.875rem]"
                    >
                      {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setOtpStep('email');
                        setChallengeId('');
                        setCodeInput('');
                        setFieldErrors({});
                        setErrorMessage(null);
                        setCanRetryRequest(false);
                        setInfoMessage(null);
                      }}
                      className="ep-link"
                    >
                      ← Change email / Resend code
                    </button>
                  </div>
                </div>
              </form>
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
                      Sent to email: {destinationHint || emailInput.trim().toLowerCase()}
                    </p>
                  )}
                </div>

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
                      Switch my account to this device (signs out old device; allowed once every 30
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
                    onClick={() => void submitOtpRequest(emailInput)}
                    className="ep-btn-secondary text-[0.875rem]"
                  >
                    {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setOtpStep('email');
                      setChallengeId('');
                      setCodeInput('');
                      setFieldErrors({});
                      setErrorMessage(null);
                      setCanRetryRequest(false);
                      setInfoMessage(null);
                    }}
                    className="ep-link"
                  >
                    Change email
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
