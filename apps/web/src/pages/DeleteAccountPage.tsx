import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Loader2, Trash2 } from 'lucide-react';
import {
  ClientRequestError,
  getOrCreateDeviceFingerprint,
  getPlatformLabel,
  type AuthSession,
  type ExitPassApiClient,
} from '../lib/api-client.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

function validateEmailField(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0) return 'Enter your email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return 'Enter a valid email address (for example, yourname@gmail.com).';
  }
  return null;
}

function validateOtpCodeField(raw: string): string | null {
  if (raw.trim().length === 0) return 'Enter the 6-digit verification code.';
  if (!/^\d{6}$/.test(raw.trim())) return 'Verification code must be 6 digits.';
  return null;
}

export interface DeleteAccountPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly session: AuthSession | null;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onAccountDeleted: () => void;
  readonly onBack: () => void;
}

/**
 * Standalone public `/delete-account` & in-app Data Rights page (`FR-028`).
 * Works both when signed in and for uninstalled-app users via email OTP verification.
 */
export function DeleteAccountPage(props: DeleteAccountPageProps): React.JSX.Element {
  const [emailInput, setEmailInput] = useState<string>(props.session?.user.email ?? '');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState<string>('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string>(props.session?.user.email ?? '');
  const [confirmEmailError, setConfirmEmailError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [deletedTicketId, setDeletedTicketId] = useState<string | null>(null);

  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();
  const isDesktop = useIsDesktopLayout();
  const hasAuthToken = props.session !== null || verifiedToken !== null;

  const runWithToken = async <T,>(fn: (token: string) => Promise<T>): Promise<T> => {
    if (props.session !== null) {
      return props.withTokenRefresh(fn);
    }
    if (verifiedToken === null) {
      throw new ClientRequestError('Verify your email address first.', {
        status: 401,
        code: 'UNAUTHORIZED',
      });
    }
    return fn(verifiedToken);
  };

  const handleRequestOtp = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const eErr = validateEmailField(emailInput);
    if (eErr !== null) {
      setEmailError(eErr);
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const challenge = await props.apiClient.requestOtp({
        email: emailInput.trim().toLowerCase(),
        consentAccepted: true,
        purpose: 'delete',
      });
      setChallengeId(challenge.challengeId);
      setInfoMessage(
        `We sent a 6-digit code to ${challenge.destinationHint ?? 'your email'}. Check your email inbox and Spam folder.`,
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Connection is slow. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || challengeId === null) return;
    const cErr = validateOtpCodeField(otpCode);
    if (cErr !== null) {
      setOtpError(cErr);
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const verified = await props.apiClient.verifyOtp({
        challengeId,
        code: otpCode.trim(),
        deviceFingerprint: getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
        transferDevice: true,
      });
      setVerifiedToken(verified.accessToken);
      setConfirmEmail(verified.user.email ?? emailInput.trim().toLowerCase());
      setInfoMessage('Email verified. You can download your data or delete your account below.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Connection is slow. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportData = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const payload = await runWithToken((token) => props.apiClient.exportMyData(token));
      if (typeof window !== 'undefined' && typeof Blob !== 'undefined') {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'exit-pass-my-data.json';
        anchor.click();
        URL.revokeObjectURL(url);
      }
      setInfoMessage('Your account data export was downloaded.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Could not download your data right now.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const cErr = validateEmailField(confirmEmail);
    if (cErr !== null) {
      setConfirmEmailError(cErr);
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const result = await runWithToken((token) =>
        props.apiClient.requestAccountErasure(token, {
          confirmationEmail: confirmEmail.trim().toLowerCase(),
        }),
      );
      setDeletedTicketId(result.ticketId);
      props.onAccountDeleted();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Could not complete deletion right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (deletedTicketId !== null) {
    return (
      <section className="space-y-4 rounded-lg border border-success bg-[var(--ep-color-success-bg)] p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2
            className="mt-0.5 h-6 w-6 shrink-0 text-success"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div>
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Account Deleted</h1>
            <p className="mt-2 text-[1rem] leading-[1.5] text-text">
              Your email, name, and active sessions are deleted from Exit_Pass. We
              keep only limited payment records without your personal details when Ethiopian tax
              rules require it.
            </p>
            <p className="mt-2 text-[0.875rem] text-muted">Request number: {deletedTicketId}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={props.onBack}
          className="ep-btn-primary px-4 text-[0.875rem]"
        >
          Back to Sign In
        </button>
      </section>
    );
  }

  return (
    <div
      className={`mx-auto w-full space-y-6 ${isDesktop ? 'max-w-2xl' : 'max-w-full sm:max-w-[480px]'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
            Delete Account &amp; My Data
          </h1>
          <p className="mt-1 text-[1rem] text-muted">
            Download your data or delete your Exit_Pass account forever.
          </p>
        </div>

        <button type="button" onClick={props.onBack} className="ep-btn-secondary">
          <ArrowLeft
            className="h-5 w-5 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Back</span>
        </button>
      </div>

      <section className="rounded-xl border border-warning bg-[var(--ep-color-warning-bg)] p-4 text-[0.875rem] text-text">
        <div className="flex items-start gap-2.5">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-warning"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="leading-[1.5]">
            Deleting your account removes your email, name, and active sessions. We keep
            only limited payment records without your personal details when Ethiopian tax rules
            require it.
          </p>
        </div>
      </section>

      {errorMessage !== null && (
        <div
          role="alert"
          className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
        >
          {errorMessage}
        </div>
      )}

      {infoMessage !== null && (
        <div
          role="status"
          className="rounded-md border border-primary bg-[var(--ep-color-info-bg)] p-4 text-[0.875rem] text-text"
        >
          {infoMessage}
        </div>
      )}

      {!hasAuthToken ? (
        <section className="ep-card space-y-4">
          <h2 className="text-[1.25rem] font-semibold text-text">
            Step 1: Verify Your Email Address
          </h2>
          <p className="text-[0.875rem] text-muted">
            Fields marked <span className="font-semibold text-danger">*</span> are required.
          </p>
          {challengeId === null ? (
            <form onSubmit={(e) => void handleRequestOtp(e)} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="delete-email"
                  className="block text-[0.9375rem] font-semibold text-text"
                >
                  Registered Email Address <span className="text-danger">*</span>
                </label>
                <input
                  id="delete-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  aria-invalid={emailError !== null}
                  aria-describedby={emailError !== null ? 'delete-email-error' : undefined}
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (emailError !== null) {
                      setEmailError(validateEmailField(e.target.value));
                    }
                  }}
                  onBlur={() => setEmailError(validateEmailField(emailInput))}
                  placeholder="yourname@gmail.com"
                  disabled={busy}
                  className={`ep-input mt-2 ${emailError !== null ? 'ep-input-error' : ''}`}
                />
                {emailError !== null && (
                  <p
                    id="delete-email-error"
                    className="mt-1.5 text-[0.875rem] font-medium text-danger"
                  >
                    {emailError}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={busy || validateEmailField(emailInput) !== null}
                  className="ep-btn-primary w-full"
                >
                  {busy && (
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{busy ? 'Sending code...' : 'Send Verification Code'}</span>
                </button>
                {!busy && validateEmailField(emailInput) !== null && (
                  <p className="text-[0.875rem] text-muted">
                    Enter your registered email address to continue.
                  </p>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="delete-otp"
                  className="block text-[0.9375rem] font-semibold text-text"
                >
                  6-Digit Verification Code <span className="text-danger">*</span>
                </label>
                <input
                  id="delete-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  aria-invalid={otpError !== null}
                  aria-describedby={otpError !== null ? 'delete-otp-error' : undefined}
                  value={otpCode}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setOtpCode(clean);
                    if (otpError !== null) setOtpError(validateOtpCodeField(clean));
                  }}
                  onBlur={() => setOtpError(validateOtpCodeField(otpCode))}
                  placeholder="123456"
                  disabled={busy}
                  className={`ep-input mt-2 ${otpError !== null ? 'ep-input-error' : ''}`}
                />
                {otpError !== null && (
                  <p
                    id="delete-otp-error"
                    className="mt-1.5 text-[0.875rem] font-medium text-danger"
                  >
                    {otpError}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={busy || validateOtpCodeField(otpCode) !== null}
                  className="ep-btn-primary w-full"
                >
                  {busy && (
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{busy ? 'Verifying...' : 'Verify Email'}</span>
                </button>
                {!busy && validateOtpCodeField(otpCode) !== null && (
                  <p className="text-[0.875rem] text-muted">
                    Enter your 6-digit verification code to continue.
                  </p>
                )}
              </div>
            </form>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          <section className="ep-card flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[1.125rem] font-semibold text-text">Download Your Data</h2>
              <p className="mt-1 text-[0.875rem] text-muted">
                Save a JSON copy of your profile, exam history, and orders before deleting.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportData()}
              className="ep-btn-secondary text-[0.875rem]"
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Download My Data</span>
            </button>
          </section>

          <section className="rounded-xl border border-danger bg-surface p-4 sm:p-6">
            <h2 className="text-[1.125rem] font-semibold text-danger">
              Permanently Delete Account
            </h2>
            <p className="mt-1 text-[0.875rem] text-muted">
              Fields marked <span className="font-semibold text-danger">*</span> are required.
            </p>
            <form
              onSubmit={(e) => void handleDeleteAccount(e)}
              className="mt-4 space-y-4"
              noValidate
            >
              <div>
                <label
                  htmlFor="confirm-delete-email"
                  className="block text-[0.9375rem] font-semibold text-text"
                >
                  Re-enter your email address to confirm deletion{' '}
                  <span className="text-danger">*</span>
                </label>
                <input
                  id="confirm-delete-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  aria-invalid={confirmEmailError !== null}
                  aria-describedby={confirmEmailError !== null ? 'confirm-delete-error' : undefined}
                  value={confirmEmail}
                  onChange={(e) => {
                    setConfirmEmail(e.target.value);
                    if (confirmEmailError !== null) {
                      setConfirmEmailError(validateEmailField(e.target.value));
                    }
                  }}
                  onBlur={() => setConfirmEmailError(validateEmailField(confirmEmail))}
                  placeholder="yourname@gmail.com"
                  disabled={busy}
                  className={`ep-input mt-2 ${confirmEmailError !== null ? 'ep-input-error' : ''}`}
                />
                {confirmEmailError !== null && (
                  <p
                    id="confirm-delete-error"
                    className="mt-1.5 text-[0.875rem] font-medium text-danger"
                  >
                    {confirmEmailError}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={busy || validateEmailField(confirmEmail) !== null}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-danger px-4 font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : (
                    <Trash2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{busy ? 'Deleting account...' : 'Delete My Account Forever'}</span>
                </button>
                {!busy && validateEmailField(confirmEmail) !== null && (
                  <p className="text-[0.875rem] text-muted">
                    Re-enter your email address to enable permanent deletion.
                  </p>
                )}
              </div>
            </form>
          </section>
        </div>
      )}

      <p className="text-[0.875rem] text-muted">
        Need help with your account?{' '}
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary underline"
        >
          Message @{telegramHandle} on Telegram
        </a>
        .
      </p>
    </div>
  );
}
