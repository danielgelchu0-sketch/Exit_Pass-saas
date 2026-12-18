import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { OtpChannel } from '@prisma/client';
import type { Logger } from 'pino';
import { AppError, normalizeEthiopianPhone } from '@exit-pass/shared';
import type { RecoveryOtpChannel } from '../config.ts';
import { maskEmail, type EmailGateway } from './email-gateway.ts';
import type {
  OtpAccountLookupRepository,
  OtpAccountSummary,
  OtpChallengeRepository,
  OtpPurpose,
} from './otp-repository.ts';
import { SIGNUP_EMAIL_PROOF_TTL_MS } from './otp-repository.ts';
import type { SmsGateway } from './sms-gateway.ts';

const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const MAX_EMAIL_LENGTH = 254;

export const DEFAULT_OTP_TTL_SEC = 300;
export const DEFAULT_OTP_RESEND_COOLDOWN_SEC = 60;
export const DEFAULT_OTP_MAX_ATTEMPTS = 5;
export const DEFAULT_OTP_RATE_WINDOW_SEC = 900;
export const DEFAULT_OTP_MAX_PER_PHONE_WINDOW = 3;
export const DEFAULT_OTP_MAX_PER_IP_WINDOW = 10;

export interface RequestOtpInput {
  readonly phone: string;
  readonly consentAccepted: boolean;
  readonly clientIp: string;
  readonly email?: string | undefined;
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
  readonly e164Phone: string;
  readonly code: string;
  readonly pepper: string;
}

export interface OtpServiceDeps {
  readonly repository: OtpChallengeRepository;
  readonly smsGateway: SmsGateway;
  readonly emailGateway?: EmailGateway | undefined;
  readonly accountLookup?: OtpAccountLookupRepository | undefined;
  readonly authRecoveryOtpChannel?: RecoveryOtpChannel | undefined;
  readonly otpHashPepper: string;
  readonly otpTtlSec?: number | undefined;
  readonly resendCooldownSec?: number | undefined;
  readonly maxAttempts?: number | undefined;
  readonly rateWindowSec?: number | undefined;
  readonly maxPerPhoneWindow?: number | undefined;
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

/** Derive an HMAC-SHA256 hex digest binding challenge ID, canonical phone, and OTP code. */
export function hashOtpCode(input: HashOtpCodeInput): string {
  return createHmac('sha256', input.pepper)
    .update(`${input.challengeId}:${input.e164Phone}:${input.code}`)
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
  const maxPerPhoneWindow = deps.maxPerPhoneWindow ?? DEFAULT_OTP_MAX_PER_PHONE_WINDOW;
  const maxPerIpWindow = deps.maxPerIpWindow ?? DEFAULT_OTP_MAX_PER_IP_WINDOW;
  const nowFn = deps.now ?? ((): Date => new Date());
  const generateCode = deps.generateCode ?? generateOtpCode;
  const recoveryChannel: RecoveryOtpChannel =
    deps.authRecoveryOtpChannel ?? (deps.emailGateway !== undefined ? 'email' : 'sms');

  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  return {
    async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
      if (input.consentAccepted !== true) {
        throw new AppError('VALIDATION_ERROR', 'Consent must be accepted to request an OTP');
      }

      const purpose: OtpPurpose = input.purpose ?? 'signup';
      if (
        purpose !== 'signup' &&
        purpose !== 'signup_phone' &&
        purpose !== 'recover' &&
        purpose !== 'delete'
      ) {
        throw new AppError('VALIDATION_ERROR', 'Invalid verification purpose');
      }

      const e164Phone = normalizeEthiopianPhone(input.phone);
      if (e164Phone === null) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Enter a valid Ethiopian mobile number (+2519... or +2517...)',
        );
      }

      let normalizedInputEmail: string | undefined;
      if (input.email !== undefined && input.email.trim().length > 0) {
        const normalized = normalizeEmailAddress(input.email);
        if (normalized === null) {
          throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
        }
        normalizedInputEmail = normalized;
      }

      const existingAccount: OtpAccountSummary | null =
        deps.accountLookup !== undefined ? await deps.accountLookup.findByPhone(e164Phone) : null;

      if (existingAccount !== null && existingAccount.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }

      const now = nowFn();
      let selectedChannel: OtpChannel;
      let targetEmail: string | null = null;

      if (purpose === 'signup' || purpose === 'signup_phone') {
        if (existingAccount !== null) {
          throw new AppError(
            'CONFLICT',
            'An account already exists for this phone number. Sign in with your password, or tap Forgot Password / Switch Phone.',
            { reason: 'ACCOUNT_ALREADY_EXISTS' },
          );
        }

        if (normalizedInputEmail === undefined) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Enter a valid email address to create your account.',
          );
        }

        targetEmail = normalizedInputEmail;

        if (purpose === 'signup_phone') {
          const proof = await deps.repository.findRecentVerifiedSignupEmail(
            e164Phone,
            targetEmail,
            new Date(now.getTime() - SIGNUP_EMAIL_PROOF_TTL_MS),
          );
          if (proof === null) {
            throw new AppError(
              'FORBIDDEN',
              'Verify your email address before requesting a phone verification code.',
              { reason: 'SIGNUP_EMAIL_NOT_VERIFIED' },
            );
          }
          selectedChannel = 'SMS';
        } else {
          selectedChannel = 'EMAIL';
        }

        if (targetEmail !== null && deps.accountLookup !== undefined) {
          const emailInUse = await deps.accountLookup.isEmailRegisteredToOtherPhone(
            targetEmail,
            e164Phone,
          );
          if (emailInUse) {
            throw new AppError(
              'CONFLICT',
              'This email address is already linked to another Exit_Pass account.',
              { reason: 'EMAIL_ALREADY_REGISTERED' },
            );
          }
        }
      } else {
        // Security invariant (Option C): recovery/deletion codes NEVER dispatch to user-supplied email.
        if (deps.accountLookup !== undefined) {
          if (existingAccount === null) {
            throw new AppError(
              'NOT_FOUND',
              'No account found for this phone number. Tap Create Account to sign up.',
              { reason: 'ACCOUNT_NOT_FOUND' },
            );
          }
          const savedEmail = existingAccount.email;

          if (recoveryChannel === 'sms') {
            selectedChannel = 'SMS';
          } else if (recoveryChannel === 'auto') {
            if (savedEmail !== null && deps.emailGateway !== undefined) {
              selectedChannel = 'EMAIL';
              targetEmail = savedEmail;
            } else {
              selectedChannel = 'SMS';
            }
          } else {
            if (savedEmail === null) {
              throw new AppError(
                'FORBIDDEN',
                'No recovery email is saved on this account yet. Sign in on your original phone to add an email in Profile, or contact support.',
                { reason: 'RECOVERY_EMAIL_MISSING' },
              );
            }
            selectedChannel = 'EMAIL';
            targetEmail = savedEmail;
          }
        } else {
          selectedChannel = 'SMS';
        }
      }

      if (selectedChannel === 'EMAIL' && deps.emailGateway === undefined) {
        throw new AppError('SERVICE_UNAVAILABLE', 'Email verification is not available right now.');
      }

      const latestCreatedAt = await deps.repository.findLatestCreatedAtByPhone(
        e164Phone,
        selectedChannel,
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
      const recentPhoneCount = await deps.repository.countRecentByPhone(e164Phone, windowStart);
      if (recentPhoneCount >= maxPerPhoneWindow) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many verification code requests for this phone number',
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
        e164Phone,
        code,
        pepper: deps.otpHashPepper,
      });
      const expiresAt = new Date(now.getTime() + otpTtlSec * 1000);

      await deps.repository.create({
        id: challengeId,
        e164Phone,
        channel: selectedChannel,
        targetEmail,
        purpose,
        codeHash,
        maxAttempts,
        requestIpHash,
        expiresAt,
      });

      const expiresInMinutes = Math.max(1, Math.ceil(otpTtlSec / 60));
      if (selectedChannel === 'EMAIL') {
        const gateway = deps.emailGateway;
        if (gateway === undefined || targetEmail === null) {
          throw new AppError('SERVICE_UNAVAILABLE', 'Unable to send verification email right now');
        }
        try {
          await gateway.sendOtp({
            toEmail: targetEmail,
            code,
            expiresInMinutes,
            purpose: purpose === 'signup_phone' ? 'signup' : purpose,
          });
        } catch (err: unknown) {
          deps.logger?.error(
            {
              event: 'email_otp_dispatch_failed',
              challengeId,
              phone: e164Phone,
              provider: gateway.providerName,
              errName: err instanceof Error ? err.name : 'UnknownError',
              errMessage: err instanceof Error ? err.message.slice(0, 200) : 'UnknownError',
            },
            'email_otp_dispatch_failed',
          );
          throw new AppError('SERVICE_UNAVAILABLE', 'Unable to send verification code right now');
        }
      } else {
        try {
          await deps.smsGateway.sendOtp({
            toE164: e164Phone,
            code,
            expiresInMinutes,
          });
        } catch (err: unknown) {
          deps.logger?.error(
            {
              event: 'sms_otp_dispatch_failed',
              challengeId,
              phone: e164Phone,
              provider: deps.smsGateway.providerName,
              errName: err instanceof Error ? err.name : 'UnknownError',
              errMessage: err instanceof Error ? err.message : 'UnknownError',
            },
            'sms_otp_dispatch_failed',
          );
          throw new AppError('SERVICE_UNAVAILABLE', 'Unable to send verification code right now');
        }
      }

      deps.logger?.info(
        {
          event: 'otp_challenge_created',
          challengeId,
          phone: e164Phone,
          channel: selectedChannel,
          purpose,
          expiresAt: expiresAt.toISOString(),
        },
        'otp_challenge_created',
      );

      return {
        challengeId,
        expiresAt: expiresAt.toISOString(),
        resendAfterSec: resendCooldownSec,
        channel: selectedChannel,
        destinationHint:
          selectedChannel === 'EMAIL' && targetEmail !== null ? maskEmail(targetEmail) : e164Phone,
      };
    },
  };
}
