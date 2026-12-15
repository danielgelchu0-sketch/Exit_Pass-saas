import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError, normalizeEthiopianPhone } from '@exit-pass/shared';
import type { OtpChallengeRepository } from './otp-repository.ts';
import type { SmsGateway } from './sms-gateway.ts';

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
}

export interface RequestOtpResult {
  readonly challengeId: string;
  readonly expiresAt: string;
  readonly resendAfterSec: number;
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

  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  return {
    async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
      if (input.consentAccepted !== true) {
        throw new AppError('VALIDATION_ERROR', 'Consent must be accepted to request an OTP');
      }

      const e164Phone = normalizeEthiopianPhone(input.phone);
      if (e164Phone === null) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Enter a valid Ethiopian mobile number (+2519... or +2517...)',
        );
      }

      const now = nowFn();
      const latestCreatedAt = await deps.repository.findLatestCreatedAtByPhone(e164Phone);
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
        codeHash,
        maxAttempts,
        requestIpHash,
        expiresAt,
      });

      try {
        await deps.smsGateway.sendOtp({
          toE164: e164Phone,
          code,
          expiresInMinutes: Math.max(1, Math.ceil(otpTtlSec / 60)),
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

      deps.logger?.info(
        {
          event: 'otp_challenge_created',
          challengeId,
          phone: e164Phone,
          expiresAt: expiresAt.toISOString(),
        },
        'otp_challenge_created',
      );

      return {
        challengeId,
        expiresAt: expiresAt.toISOString(),
        resendAfterSec: resendCooldownSec,
      };
    },
  };
}
