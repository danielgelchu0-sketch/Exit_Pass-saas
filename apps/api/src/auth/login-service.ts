import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import { isSingleOperatorAdminRole } from './auth-guard.ts';
import type { PasswordLoginRepository } from './auth-repository.ts';
import { maskEmail } from './email-gateway.ts';
import { hashRequestIp, normalizeEmailAddress } from './otp-service.ts';
import type { VerifyOtpResult } from './otp-verify-service.ts';
import { MAX_PASSWORD_LENGTH, verifyPassword } from './password-service.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from './rate-limiter.ts';
import type { TokenService } from './token-service.ts';

export const DEFAULT_LOGIN_RATE_WINDOW_SEC = 900;
export const DEFAULT_LOGIN_MAX_PER_IP_WINDOW = 20;
export const DEFAULT_LOGIN_MAX_PER_SUBJECT_WINDOW = 5;

// Static valid scrypt hash used when an account is unknown so response timing stays balanced.
const DUMMY_SCRYPT_HASH = 'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$' + '00'.repeat(64);

export interface PasswordLoginInput {
  readonly email?: string | undefined;
  readonly password: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly clientIp: string;
  readonly checkoutOnly?: boolean | undefined;
}

export interface PasswordLoginService {
  loginWithPassword(input: PasswordLoginInput): Promise<VerifyOtpResult>;
}

export interface PasswordLoginServiceDeps {
  readonly repository: PasswordLoginRepository;
  readonly tokenService: TokenService;
  readonly otpHashPepper: string;
  readonly ipRateLimiter?: VerifyRateLimiter | undefined;
  readonly subjectRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

/**
 * Creates the email-first password login service bound strictly to the user's single active device.
 */
export function createPasswordLoginService(deps: PasswordLoginServiceDeps): PasswordLoginService {
  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  const nowFn = deps.now ?? ((): Date => new Date());
  const ipRateLimiter =
    deps.ipRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_LOGIN_MAX_PER_IP_WINDOW,
      windowSec: DEFAULT_LOGIN_RATE_WINDOW_SEC,
    });
  const subjectRateLimiter =
    deps.subjectRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_LOGIN_MAX_PER_SUBJECT_WINDOW,
      windowSec: DEFAULT_LOGIN_RATE_WINDOW_SEC,
    });

  return {
    async loginWithPassword(input: PasswordLoginInput): Promise<VerifyOtpResult> {
      const hasEmail = input.email !== undefined && input.email.trim().length > 0;

      if (!hasEmail) {
        throw new AppError('VALIDATION_ERROR', 'Enter your email address.');
      }

      let normalizedEmail: string | undefined;
      let rateLimitKey: string;
      let invalidCredsMessage: string;

      {
        const parsedEmail = normalizeEmailAddress(input.email ?? '');
        if (parsedEmail === null) {
          throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
        }
        normalizedEmail = parsedEmail;
        rateLimitKey = `email:${parsedEmail}`;
        invalidCredsMessage = 'Invalid email or password.';
      }

      const deviceFingerprint = input.deviceFingerprint.trim();
      const platformLabel = input.platformLabel.trim();

      if (input.password.length === 0 || input.password.length > MAX_PASSWORD_LENGTH) {
        throw new AppError('VALIDATION_ERROR', 'Enter your password.');
      }
      if (deviceFingerprint.length === 0 || deviceFingerprint.length > 128) {
        throw new AppError('VALIDATION_ERROR', 'Invalid deviceFingerprint');
      }
      if (platformLabel.length === 0 || platformLabel.length > 80) {
        throw new AppError('VALIDATION_ERROR', 'Invalid platformLabel');
      }

      const now = nowFn();
      const ipHash = hashRequestIp(input.clientIp, deps.otpHashPepper);
      const ipLimit = ipRateLimiter.consume(ipHash, now);
      if (!ipLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'password_login_ip_throttled',
            retryAfterSec: ipLimit.retryAfterSec,
          },
          'password_login_ip_throttled',
        );
        throw new AppError('RATE_LIMITED', 'Too many sign-in attempts from this network.', {
          retryAfterSec: ipLimit.retryAfterSec,
        });
      }

      const subjectLimit = subjectRateLimiter.consume(rateLimitKey, now);
      if (!subjectLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'password_login_subject_throttled',
            retryAfterSec: subjectLimit.retryAfterSec,
          },
          'password_login_subject_throttled',
        );
        throw new AppError(
          'RATE_LIMITED',
          hasEmail
            ? 'Too many sign-in attempts for this email address.'
            : '',
          {
            retryAfterSec: subjectLimit.retryAfterSec,
          },
        );
      }

      const identity =
        normalizedEmail !== undefined && deps.repository.findPasswordLoginIdentityByEmail
          ? await deps.repository.findPasswordLoginIdentityByEmail(normalizedEmail)
          : null;

      if (identity === null) {
        await verifyPassword(input.password, DUMMY_SCRYPT_HASH);
        throw new AppError('UNAUTHORIZED', invalidCredsMessage);
      }

      if (identity.user.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
      }

      if (identity.passwordHash === null) {
        throw new AppError(
          'UNAUTHORIZED',
          'No password is set for this account yet. Tap Forgot Password / Switch Device to create one with an email code.',
          { reason: 'PASSWORD_NOT_SET' },
        );
      }

      const passwordValid = await verifyPassword(input.password, identity.passwordHash);
      if (!passwordValid) {
        deps.logger?.warn(
          {
            event: 'password_login_failed',
            userId: identity.user.id,
            ...(normalizedEmail !== undefined ? { emailMasked: maskEmail(normalizedEmail) } : {}),
          },
          'password_login_failed',
        );
        throw new AppError('UNAUTHORIZED', invalidCredsMessage);
      }

      if (input.checkoutOnly === true) {
        const accessToken = deps.tokenService.signAccessToken({
          userId: identity.user.id,
          role: identity.user.role,
          deviceId: 'checkout-only',
          scope: 'checkout_only',
          now,
        });

        deps.logger?.info(
          {
            event: 'password_checkout_login_succeeded',
            userId: identity.user.id,
            ...(identity.user.email ? { emailMasked: maskEmail(identity.user.email) } : {}),
          },
          'password_checkout_login_succeeded',
        );

        return {
          accessToken,
          refreshToken: '',
          user: identity.user,
        };
      }

      const isAdminOperator = isSingleOperatorAdminRole(identity.user.role);
      const isBoundToThisDevice = identity.activeDevices.some(
        (device) => device.deviceFingerprint === deviceFingerprint,
      );
      if (!isAdminOperator && !isBoundToThisDevice) {
        deps.logger?.warn(
          {
            event: 'password_login_unregistered_device',
            userId: identity.user.id,
          },
          'password_login_unregistered_device',
        );
        throw new AppError(
          'FORBIDDEN',
          'This account is registered to another device. Only 1 device is allowed per account. Use Forgot Password / Switch Device to move your account here.',
          { reason: 'DEVICE_NOT_BOUND' },
        );
      }

      const refreshToken = deps.tokenService.generateRefreshToken();
      const refreshTokenHash = deps.tokenService.hashRefreshToken(refreshToken);
      const tokenFamilyId = randomUUID();
      const refreshExpiresAt = new Date(
        now.getTime() + deps.tokenService.refreshTokenTtlSec * 1000,
      );

      const sessionResult = await deps.repository.createSessionForBoundDevice({
        userId: identity.user.id,
        deviceFingerprint,
        platformLabel,
        tokenFamilyId,
        refreshTokenHash,
        refreshExpiresAt,
        now,
      });

      const accessToken = deps.tokenService.signAccessToken({
        userId: sessionResult.user.id,
        role: sessionResult.user.role,
        deviceId: sessionResult.deviceId,
        now,
      });

      deps.logger?.info(
        {
          event: 'password_login_succeeded',
          userId: sessionResult.user.id,
          deviceId: sessionResult.deviceId,
          sessionId: sessionResult.sessionId,
        },
        'password_login_succeeded',
      );

      return {
        accessToken,
        refreshToken,
        user: sessionResult.user,
      };
    },
  };
}
