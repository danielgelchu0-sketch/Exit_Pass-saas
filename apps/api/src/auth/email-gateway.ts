import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

export type OtpEmailPurpose = 'signup' | 'recover' | 'delete';

export interface SendOtpEmailInput {
  readonly toEmail: string;
  readonly code: string;
  readonly expiresInMinutes: number;
  readonly purpose?: OtpEmailPurpose | undefined;
}

export interface EmailSendResult {
  readonly provider: string;
  readonly messageId: string;
  readonly acceptedAt: string;
}

export interface EmailGateway {
  readonly providerName: string;
  sendOtp(input: SendOtpEmailInput): Promise<EmailSendResult>;
}

export interface MockEmailGatewayOptions {
  readonly logger?: Logger | undefined;
  readonly onSend?: ((input: SendOtpEmailInput) => void) | undefined;
}

/** Mask an email address for safe logging (e.g. `ab***@gmail.com`). */
export function maskEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) {
    return '***';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visibleLocal = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visibleLocal}***@${domain}`;
}

function buildOtpEmailContent(input: SendOtpEmailInput): {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
} {
  const actionLabel =
    input.purpose === 'recover'
      ? 'reset your password'
      : input.purpose === 'delete'
        ? 'confirm deleting your account'
        : 'finish creating your Exit_Pass account';

  const subject = 'Exit_Pass Verification Code';
  const text = [
    `Your Exit_Pass 6-digit verification code is: ${input.code}`,
    '',
    `Use this code to ${actionLabel}.`,
    `This code expires in ${input.expiresInMinutes} minutes. Never share it with anyone.`,
  ].join('\n');

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">',
    '<h2 style="margin:0 0 12px;color:#0f172a;">Exit_Pass Verification Code</h2>',
    `<p style="margin:0 0 16px;color:#334155;">Use the 6-digit code below to ${actionLabel}:</p>`,
    `<div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 18px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;text-align:center;color:#0f172a;">${input.code}</div>`,
    `<p style="margin:16px 0 0;font-size:13px;color:#64748b;">Valid for ${input.expiresInMinutes} minutes. Never share this code with anyone.</p>`,
    '</div>',
  ].join('');

  return { subject, text, html };
}

export interface ResendEmailGatewayOptions {
  readonly apiKey: string;
  readonly from: string;
  readonly timeoutMs?: number | undefined;
  readonly retries?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly logger?: Logger | undefined;
}

const DEFAULT_RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_RESEND_RETRIES = 2;

function resendRetryDelay(attempt: number): number {
  return Math.min(1000, 250 * 2 ** attempt);
}

/**
 * Resend HTTP API adapter (HTTPS only; no SMTP). Retries transient 429/5xx responses.
 * Never logs raw OTP codes, full email addresses, or API keys.
 */
export function createResendEmailGateway(options: ResendEmailGatewayOptions): EmailGateway {
  const apiKey = options.apiKey.trim();
  const from = options.from.trim();
  if (apiKey.length === 0 || from.length === 0) {
    throw new Error('RESEND_API_KEY and EMAIL_FROM must not be empty');
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_RESEND_TIMEOUT_MS;
  const retries = options.retries ?? DEFAULT_RESEND_RETRIES;
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    providerName: 'resend',
    async sendOtp(input: SendOtpEmailInput): Promise<EmailSendResult> {
      const acceptedAt = new Date().toISOString();
      const content = buildOtpEmailContent(input);
      const emailMasked = maskEmail(input.toEmail);
      let lastError: unknown = undefined;

      for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
          const response = await fetchFn('https://api.resend.com/email', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from,
              to: [input.toEmail.trim().toLowerCase()],
              subject: content.subject,
              text: content.text,
              html: content.html,
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });

          if (response.ok) {
            const payload = (await response.json().catch(() => null)) as
              | { id?: unknown }
              | null;
            const messageId =
              typeof payload?.id === 'string' && payload.id.length > 0
                ? payload.id
                : randomUUID();

            options.logger?.info(
              {
                event: 'email_otp_dispatched',
                provider: 'resend',
                emailMasked,
                purpose: input.purpose ?? 'signup',
                expiresInMinutes: input.expiresInMinutes,
                messageId,
              },
              'email_otp_dispatched',
            );

            return { provider: 'resend', messageId, acceptedAt };
          }

          const body = (await response.text().catch(() => '')).slice(0, 200);
          lastError = new Error(`Resend request failed with HTTP ${response.status}: ${body}`);
          const retryable = response.status === 429 || response.status >= 500;
          if (!retryable || attempt === retries) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, resendRetryDelay(attempt)));
        } catch (err: unknown) {
          lastError = err;
          if (attempt === retries) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, resendRetryDelay(attempt)));
        }
      }

      options.logger?.error(
        {
          event: 'email_gateway_resend_error',
          provider: 'resend',
          emailMasked,
          errName: lastError instanceof Error ? lastError.name : 'UnknownError',
          errMessage:
            lastError instanceof Error ? lastError.message.slice(0, 200) : 'UnknownError',
        },
        'email_gateway_resend_error',
      );
      throw lastError instanceof Error
        ? lastError
        : new Error('Failed to deliver email verification code');
    },
  };
}

/**
 * Local/test Email gateway adapter used when `EMAIL_PROVIDER=mock`.
 * Never logs raw OTP codes or credentials.
 */
export function createMockEmailGateway(options: MockEmailGatewayOptions = {}): EmailGateway {
  return {
    providerName: 'mock',
    async sendOtp(input: SendOtpEmailInput): Promise<EmailSendResult> {
      const messageId = randomUUID();
      const acceptedAt = new Date().toISOString();

      options.onSend?.(input);

      options.logger?.info(
        {
          event: 'email_otp_dispatched',
          provider: 'mock',
          emailMasked: maskEmail(input.toEmail),
          purpose: input.purpose ?? 'signup',
          expiresInMinutes: input.expiresInMinutes,
          messageId,
        },
        'email_otp_dispatched',
      );

      return {
        provider: 'mock',
        messageId,
        acceptedAt,
      };
    },
  };
}
