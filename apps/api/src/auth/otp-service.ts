import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { OtpChannel } from '@prisma/client';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { maskEmail, type EmailGateway } from './email-gateway.ts';
import type {
  OtpAccountLookupRepository,
  OtpAccountSummary,
  OtpChallengeRepository,
  OtpPurpose,
} from './otp-repository.ts';

const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const MAX_EMAIL_LENGTH = 254;

export const DEFAULT_OTP_TTL_SEC = 300;
export const DEFAULT_OTP_RESEND_COOLDOWN_SEC = 60;
export const DEFAULT_OTP_MAX_ATTEMPTS = 5;
export const DEFAULT_OTP_RATE_WINDOW_SEC = 900;
export const DEFAULT_OTP_MAX_PER_EMAIL_WINDOW = 5;
export const DEFAULT_OTP_MAX_PER_IP_WINDOW = 10;

export interface RequestOtpInput {
  readonly email?: string | undefined;
  readonly consentAccepted: boolean;
  readonly clientIp: string;
  readonly purpose?: OtpPurpose | undefined;
}

export interface RequestOtpResult {
  readonly challengeId: string;
  readonly expiresAt: string;
  readonly resendAfterSec: number;
  readonly channel: OtpChannel;
  readonly destinationHint: string;
}

export interface OtpChallengeService {
  requestOtp(input: RequestOtpInput): Promise<RequestOtpResult>;
}

export interface HashOtpCodeInput {
  readonly challengeId: string;
  readonly subject: string;
  readonly code: string;
  readonly pepper: string;
}

export interface OtpServiceDeps {
  readonly repository: OtpChallengeRepository;
  readonly emailGateway?: EmailGateway | undefined;
  readonly accountLookup?: OtpAccountLookupRepository | undefined;
  readonly otpHashPepper: string;
  readonly otpTtlSec?: number | undefined;
  readonly resendCooldownSec?: number | undefined;
  readonly maxAttempts?: number | undefined;
  readonly rateWindowSec?: number | undefined;
  readonly maxPerEmailWindow?: number | undefined;
  readonly maxPerIpWindow?: number | undefined;
  readonly now?: (() => Date) | undefined;
  readonly generateCode?: (() => string) | undefined;
  readonly logger?: Logger | undefined;
}

/** Normalize and validate an email address, returning lowercase trimmed string or null. */
export function normalizeEmailAddress(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > MAX_EMAIL_LENGTH) {
    return null;
  }
  if (/[\r\n\s]/.test(trimmed) || !EMAIL_PATTERN.test(trimmed)) {
    return null;
  }
  const parts = trimmed.split('@');
  if (parts.length !== 2) {
    return null;
  }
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
    return null;
  }
  const domainLabels = domain.split('.');
  const tld = domainLabels[domainLabels.length - 1] ?? '';
  if (domainLabels.length < 2 || !/^[a-z]{2,}$/.test(tld)) {
    return null;
  }
  return trimmed;
}

/** Generate a cryptographically random 6-digit numeric OTP (`000000`–`999999`). */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** Derive an HMAC-SHA256 hex digest binding challenge ID, canonical subject (email), and OTP code. */
export function hashOtpCode(input: HashOtpCodeInput): string {
  return createHmac('sha256', input.pepper)
    .update(`${input.challengeId}:${input.subject}:${input.code}`)
    .digest('hex');
}

/** Derive a keyed HMAC-SHA256 hex digest for transient client IP rate-limit accounting. */
export function hashRequestIp(ip: string, pepper: string): string {
  const normalizedIp = ip.trim() || 'unknown';
  return createHmac('sha256', pepper).update(`ip:${normalizedIp}`).digest('hex');
}

export function createOtpChallengeService(deps: OtpServiceDeps): OtpChallengeService {
  const otpTtlSec = deps.otpTtlSec ?? DEFAULT_OTP_TTL_SEC;
  const resendCooldownSec = deps.resendCooldownSec ?? DEFAULT_OTP_RESEND_COOLDOWN_SEC;
  const maxAttempts = deps.maxAttempts ?? DEFAULT_OTP_MAX_ATTEMPTS;
  const rateWindowSec = deps.rateWindowSec ?? DEFAULT_OTP_RATE_WINDOW_SEC;
  const maxPerEmailWindow = deps.maxPerEmailWindow ?? DEFAULT_OTP_MAX_PER_EMAIL_WINDOW;
  const maxPerIpWindow = deps.maxPerIpWindow ?? DEFAULT_OTP_MAX_PER_IP_WINDOW;
  const nowFn = deps.now ?? ((): Date => new Date());
  const generateCode = deps.generateCode ?? generateOtpCode;

  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  return {
    async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
      if (input.consentAccepted !== true) {
        throw new AppError('VALIDATION_ERROR', 'Consent must be accepted to request an OTP');
      }

      const purpose: OtpPurpose = input.purpose ?? 'signup';
      if (purpose !== 'signup' && purpose !== 'recover' && purpose !== 'delete') {
        throw new AppError('VALIDATION_ERROR', 'This verification purpose is not supported');
      }

      if (input.email === undefined || input.email.trim().length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
      }
      const targetEmail = normalizeEmailAddress(input.email);
      if (targetEmail === null) {
        throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
      }

      const existingAccount: OtpAccountSummary | null =
        deps.accountLookup !== undefined ? await deps.accountLookup.findByEmail(targetEmail) : null;

      if (existingAccount !== null && existingAccount.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }

      if (purpose === 'signup') {
        if (existingAccount !== null) {
          throw new AppError(
            'CONFLICT',
            'An account already exists for this email address. Sign in with your password, or tap Forgot Password.',
            { reason: 'ACCOUNT_ALREADY_EXISTS' },
          );
        }
      } else {
        if (deps.accountLookup !== undefined) {
          if (existingAccount === null) {
            throw new AppError(
              'NOT_FOUND',
              'No account found for this email address. Tap Create Account to sign up.',
              { reason: 'ACCOUNT_NOT_FOUND' },
            );
          }
          // Security invariant: recovery and deletion codes only go to verified account emails.
          if (existingAccount.emailVerifiedAt === null) {
            throw new AppError(
              'FORBIDDEN',
              'This email address is not verified yet. Contact @Exit_pass on Telegram for help recovering your account.',
              { reason: 'RECOVERY_EMAIL_MISSING' },
            );
          }
        }
      }

      if (deps.emailGateway === undefined) {
        throw new AppError('SERVICE_UNAVAILABLE', 'Email verification is not available right now.');
      }

      const now = nowFn();
      const latestCreatedAt = await deps.repository.findLatestCreatedAtByEmail(
        targetEmail,
        'EMAIL',
      );
      if (latestCreatedAt !== null) {
        const elapsedMs = now.getTime() - latestCreatedAt.getTime();
        const cooldownMs = resendCooldownSec * 1000;
        if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
          const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
          throw new AppError('RATE_LIMITED', 'Please wait before requesting another code', {
            retryAfterSec,
          });
        }
      }

      const windowStart = new Date(now.getTime() - rateWindowSec * 1000);
      const recentEmailCount = await deps.repository.countRecentByEmail(targetEmail, windowStart);
      if (recentEmailCount >= maxPerEmailWindow) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many verification code requests for this email address',
          { retryAfterSec: rateWindowSec },
        );
      }

      const requestIpHash = hashRequestIp(input.clientIp, deps.otpHashPepper);
      const recentIpCount = await deps.repository.countRecentByIpHash(requestIpHash, windowStart);
      if (recentIpCount >= maxPerIpWindow) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many verification code requests from this network',
          { retryAfterSec: rateWindowSec },
        );
      }

      const challengeId = randomUUID();
      const code = generateCode();
      const codeHash = hashOtpCode({
        challengeId,
        subject: targetEmail,
        code,
        pepper: deps.otpHashPepper,
      });
      const expiresAt = new Date(now.getTime() + otpTtlSec * 1000);

      await deps.repository.create({
        id: challengeId,
        channel: 'EMAIL',
        targetEmail,
        purpose,
        codeHash,
        maxAttempts,
        requestIpHash,
        expiresAt,
      });

      const expiresInMinutes = Math.max(1, Math.ceil(otpTtlSec / 60));
      try {
        await deps.emailGateway.sendOtp({
          toEmail: targetEmail,
          code,
          expiresInMinutes,
          purpose,
        });
      } catch (err: unknown) {
        // Avoid locking the user into cooldown or burning quota when email delivery fails.
        await deps.repository.deleteById?.(challengeId).catch(() => {});
        deps.logger?.error(
          {
            event: 'email_otp_dispatch_failed',
            challengeId,
            emailMasked: maskEmail(targetEmail),
            provider: deps.emailGateway.providerName,
            errName: err instanceof Error ? err.name : 'UnknownError',
            errMessage: err instanceof Error ? err.message.slice(0, 200) : 'UnknownError',
          },
          'email_otp_dispatch_failed',
        );
        throw new AppError('SERVICE_UNAVAILABLE', 'Unable to send verification code right now');
      }

      deps.logger?.info(
        {
          event: 'otp_challenge_created',
          challengeId,
          emailMasked: maskEmail(targetEmail),
          channel: 'EMAIL',
          purpose,
          expiresAt: expiresAt.toISOString(),
        },
        'otp_challenge_created',
      );

      return {
        challengeId,
        expiresAt: expiresAt.toISOString(),
        resendAfterSec: resendCooldownSec,
        channel: 'EMAIL',
        destinationHint: maskEmail(targetEmail),
      };
    },
  };
}
