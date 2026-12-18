import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import type { AuthenticatedUserView, AuthSessionRepository } from './auth-repository.ts';
import type { OtpChallengeRecord, OtpChallengeRepository } from './otp-repository.ts';
import { hashOtpCode, hashRequestIp } from './otp-service.ts';
import { hashPassword, validatePasswordInput } from './password-service.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from './rate-limiter.ts';
import type { TokenService } from './token-service.ts';

export const DEFAULT_MAX_ACTIVE_DEVICES = 1;
export const DEFAULT_VERIFY_RATE_WINDOW_SEC = 900;
export const DEFAULT_VERIFY_MAX_PER_IP_WINDOW = 30;
export const DEFAULT_VERIFY_MAX_PER_PHONE_WINDOW = 15;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIX_DIGIT_CODE_PATTERN = /^\d{6}$/;

export interface VerifyOtpInput {
  readonly challengeId: string;
  readonly code: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly clientIp: string;
  readonly password?: string | undefined;
  readonly transferDevice?: boolean | undefined;
}

export interface VerifyOtpResult {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: AuthenticatedUserView;
}

export interface OtpVerifyService {
  verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult>;
  verifySignupEmailOtp(input: {
    readonly challengeId: string;
    readonly code: string;
    readonly clientIp: string;
  }): Promise<{ readonly verified: true }>;
}

export interface OtpVerifyServiceDeps {
  readonly otpRepository: OtpChallengeRepository;
  readonly authSessionRepository: AuthSessionRepository;
  readonly tokenService: TokenService;
  readonly otpHashPepper: string;
  readonly maxActiveDevices?: number | undefined;
  readonly deviceSwitchCooldownMs?: number | undefined;
  readonly ipRateLimiter?: VerifyRateLimiter | undefined;
  readonly phoneRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

function constantTimeHexEquals(expectedHex: string, actualHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(actualHex, 'hex');
  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function createOtpVerifyService(deps: OtpVerifyServiceDeps): OtpVerifyService {
  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  const maxActiveDevices = deps.maxActiveDevices ?? DEFAULT_MAX_ACTIVE_DEVICES;
  const nowFn = deps.now ?? ((): Date => new Date());
  const ipRateLimiter =
    deps.ipRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_VERIFY_MAX_PER_IP_WINDOW,
      windowSec: DEFAULT_VERIFY_RATE_WINDOW_SEC,
    });
  const phoneRateLimiter =
    deps.phoneRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_VERIFY_MAX_PER_PHONE_WINDOW,
      windowSec: DEFAULT_VERIFY_RATE_WINDOW_SEC,
    });

  async function checkChallengeCode(input: {
    readonly challengeId: string;
    readonly code: string;
    readonly clientIp: string;
  }): Promise<{ readonly challenge: OtpChallengeRecord; readonly now: Date }> {
    const challengeId = input.challengeId.trim();
    const code = input.code.trim();
    if (!UUID_PATTERN.test(challengeId)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid challengeId format');
    }
    if (!SIX_DIGIT_CODE_PATTERN.test(code)) {
      throw new AppError('VALIDATION_ERROR', 'Verification code must be 6 digits');
    }

    const now = nowFn();
    const ipHash = hashRequestIp(input.clientIp, deps.otpHashPepper);
    const ipLimit = ipRateLimiter.consume(ipHash, now);
    if (!ipLimit.allowed) {
      deps.logger?.warn(
        {
          event: 'otp_verify_ip_throttled',
          challengeId,
          retryAfterSec: ipLimit.retryAfterSec,
        },
        'otp_verify_ip_throttled',
      );
      throw new AppError('RATE_LIMITED', 'Too many verification attempts from this network', {
        retryAfterSec: ipLimit.retryAfterSec,
      });
    }

    const challenge = await deps.otpRepository.findById(challengeId);
    if (challenge === null) {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
    }

    const phoneLimit = phoneRateLimiter.consume(challenge.e164Phone, now);
    if (!phoneLimit.allowed) {
      deps.logger?.warn(
        {
          event: 'otp_verify_phone_throttled',
          challengeId,
          phone: challenge.e164Phone,
          retryAfterSec: phoneLimit.retryAfterSec,
        },
        'otp_verify_phone_throttled',
      );
      throw new AppError('RATE_LIMITED', 'Too many verification attempts for this phone number', {
        retryAfterSec: phoneLimit.retryAfterSec,
      });
    }

    if (challenge.consumedAt !== null) {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
    }
    if (now.getTime() >= challenge.expiresAt.getTime()) {
      throw new AppError('UNAUTHORIZED', 'Verification code has expired');
    }
    if (challenge.attemptCount >= challenge.maxAttempts) {
      await deps.otpRepository.lockChallenge(challenge.id, now);
      deps.logger?.warn(
        {
          event: 'otp_challenge_locked',
          challengeId,
          phone: challenge.e164Phone,
          attemptCount: challenge.attemptCount,
        },
        'otp_challenge_locked',
      );
      throw new AppError('LOCKED', 'Too many failed verification attempts; request a new code');
    }

    const expectedHash = hashOtpCode({
      challengeId: challenge.id,
      e164Phone: challenge.e164Phone,
      code,
      pepper: deps.otpHashPepper,
    });
    if (!constantTimeHexEquals(challenge.codeHash, expectedHash)) {
      const updated = await deps.otpRepository.incrementAttemptCount(challenge.id);
      deps.logger?.warn(
        {
          event: 'otp_verify_failed',
          challengeId,
          phone: challenge.e164Phone,
          attemptCount: updated.attemptCount,
        },
        'otp_verify_failed',
      );
      throw new AppError('UNAUTHORIZED', 'Invalid verification code');
    }

    return { challenge, now };
  }

  return {
    async verifySignupEmailOtp(input): Promise<{ readonly verified: true }> {
      const { challenge, now } = await checkChallengeCode(input);
      if (
        challenge.purpose !== 'signup' ||
        challenge.channel !== 'EMAIL' ||
        challenge.targetEmail === null ||
        challenge.targetEmail === undefined
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired email verification code');
      }

      const consumed = await deps.otpRepository.consumeChallenge(
        challenge.id,
        now,
        challenge.maxAttempts,
      );
      if (!consumed) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired email verification code');
      }
      deps.logger?.info(
        {
          event: 'signup_email_verified',
          challengeId: challenge.id,
          phone: challenge.e164Phone,
        },
        'signup_email_verified',
      );
      return { verified: true };
    },

    async verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult> {
      const challengeId = input.challengeId.trim();
      const code = input.code.trim();
      const deviceFingerprint = input.deviceFingerprint.trim();
      const platformLabel = input.platformLabel.trim();

      if (!UUID_PATTERN.test(challengeId)) {
        throw new AppError('VALIDATION_ERROR', 'Invalid challengeId format');
      }
      if (!SIX_DIGIT_CODE_PATTERN.test(code)) {
        throw new AppError('VALIDATION_ERROR', 'Verification code must be 6 digits');
      }
      if (deviceFingerprint.length === 0 || deviceFingerprint.length > 128) {
        throw new AppError('VALIDATION_ERROR', 'Invalid deviceFingerprint');
      }
      if (platformLabel.length === 0 || platformLabel.length > 80) {
        throw new AppError('VALIDATION_ERROR', 'Invalid platformLabel');
      }
      if (input.password !== undefined) {
        validatePasswordInput(input.password);
      }

      const now = nowFn();
      const ipHash = hashRequestIp(input.clientIp, deps.otpHashPepper);
      const ipLimit = ipRateLimiter.consume(ipHash, now);
      if (!ipLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'otp_verify_ip_throttled',
            challengeId,
            retryAfterSec: ipLimit.retryAfterSec,
          },
          'otp_verify_ip_throttled',
        );
        throw new AppError('RATE_LIMITED', 'Too many verification attempts from this network', {
          retryAfterSec: ipLimit.retryAfterSec,
        });
      }

      const challenge = await deps.otpRepository.findById(challengeId);
      if (challenge === null) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
      }

      const phoneLimit = phoneRateLimiter.consume(challenge.e164Phone, now);
      if (!phoneLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'otp_verify_phone_throttled',
            challengeId,
            phone: challenge.e164Phone,
            retryAfterSec: phoneLimit.retryAfterSec,
          },
          'otp_verify_phone_throttled',
        );
        throw new AppError('RATE_LIMITED', 'Too many verification attempts for this phone number', {
          retryAfterSec: phoneLimit.retryAfterSec,
        });
      }

      if (challenge.consumedAt !== null) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired verification code');
      }

      if (now.getTime() >= challenge.expiresAt.getTime()) {
        throw new AppError('UNAUTHORIZED', 'Verification code has expired');
      }

      if (challenge.attemptCount >= challenge.maxAttempts) {
        await deps.otpRepository.lockChallenge(challenge.id, now);
        deps.logger?.warn(
          {
            event: 'otp_challenge_locked',
            challengeId: challenge.id,
            phone: challenge.e164Phone,
            attemptCount: challenge.attemptCount,
          },
          'otp_challenge_locked',
        );
        throw new AppError('LOCKED', 'Too many failed verification attempts; request a new code');
      }

      const expectedHash = hashOtpCode({
        challengeId: challenge.id,
        e164Phone: challenge.e164Phone,
        code,
        pepper: deps.otpHashPepper,
      });

      if (!constantTimeHexEquals(challenge.codeHash, expectedHash)) {
        const updated = await deps.otpRepository.incrementAttemptCount(challenge.id);
        deps.logger?.warn(
          {
            event: 'otp_verify_failed',
            challengeId: challenge.id,
            phone: challenge.e164Phone,
            attemptCount: updated.attemptCount,
          },
          'otp_verify_failed',
        );
        throw new AppError('UNAUTHORIZED', 'Invalid verification code');
      }

      if (challenge.purpose === 'signup') {
        throw new AppError(
          'VALIDATION_ERROR',
          'Verify the email code before requesting a phone verification code.',
        );
      }
      if (
        challenge.purpose === 'signup_phone' &&
        (challenge.channel !== 'SMS' || challenge.targetEmail === null)
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired phone verification code');
      }

      const passwordHash =
        input.password !== undefined ? await hashPassword(input.password) : undefined;

      const refreshToken = deps.tokenService.generateRefreshToken();
      const refreshTokenHash = deps.tokenService.hashRefreshToken(refreshToken);
      const tokenFamilyId = randomUUID();
      const refreshExpiresAt = new Date(
        now.getTime() + deps.tokenService.refreshTokenTtlSec * 1000,
      );

      const signupEmail =
        challenge.targetEmail !== undefined &&
        challenge.targetEmail !== null &&
        (challenge.purpose === undefined ||
          challenge.purpose === 'signup_phone' ||
          challenge.channel === 'EMAIL')
          ? challenge.targetEmail
          : undefined;
      const emailVerifiedAt =
        challenge.channel === 'EMAIL' || challenge.purpose === 'signup_phone' ? now : undefined;

      const sessionResult = await deps.authSessionRepository.completeOtpVerification({
        challengeId: challenge.id,
        e164Phone: challenge.e164Phone,
        maxAttempts: challenge.maxAttempts,
        deviceFingerprint,
        platformLabel,
        tokenFamilyId,
        refreshTokenHash,
        refreshExpiresAt,
        now,
        maxActiveDevices,
        ...(signupEmail !== undefined ? { signupEmail } : {}),
        ...(emailVerifiedAt !== undefined ? { emailVerifiedAt } : {}),
        ...(challenge.purpose === 'signup_phone' ? { requireVerifiedSignupEmail: true } : {}),
        ...(passwordHash !== undefined ? { passwordHash } : {}),
        ...(input.transferDevice !== undefined ? { transferDevice: input.transferDevice } : {}),
        ...(deps.deviceSwitchCooldownMs !== undefined
          ? { deviceSwitchCooldownMs: deps.deviceSwitchCooldownMs }
          : {}),
      });

      const accessToken = deps.tokenService.signAccessToken({
        userId: sessionResult.user.id,
        role: sessionResult.user.role,
        deviceId: sessionResult.deviceId,
        now,
      });

      deps.logger?.info(
        {
          event: 'otp_verify_succeeded',
          userId: sessionResult.user.id,
          deviceId: sessionResult.deviceId,
          sessionId: sessionResult.sessionId,
          phone: sessionResult.user.phone,
        },
        'otp_verify_succeeded',
      );

      return {
        accessToken,
        refreshToken,
        user: sessionResult.user,
      };
    },
  };
}
