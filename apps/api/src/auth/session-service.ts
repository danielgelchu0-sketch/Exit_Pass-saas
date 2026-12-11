import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import type { RefreshSessionRepository } from './auth-repository.ts';
import { hashRequestIp } from './otp-service.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from './rate-limiter.ts';
import type { TokenService } from './token-service.ts';

export const DEFAULT_SESSION_RATE_WINDOW_SEC = 60;
export const DEFAULT_REFRESH_MAX_PER_IP_WINDOW = 20;
export const DEFAULT_LOGOUT_MAX_PER_USER_WINDOW = 20;

export interface RefreshSessionInput {
  readonly refreshToken: string;
  readonly deviceFingerprint: string;
  readonly clientIp: string;
}

export interface RefreshSessionOutput {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export interface LogoutSessionInput {
  readonly userId: string;
  readonly deviceId: string;
  readonly refreshToken: string;
}

export interface AuthSessionService {
  refreshSession(input: RefreshSessionInput): Promise<RefreshSessionOutput>;
  logoutSession(input: LogoutSessionInput): Promise<void>;
}

export interface AuthSessionServiceDeps {
  readonly repository: RefreshSessionRepository;
  readonly tokenService: TokenService;
  readonly otpHashPepper: string;
  readonly refreshIpRateLimiter?: VerifyRateLimiter | undefined;
  readonly logoutUserRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

/** Create the session lifecycle service for refresh token rotation with replay revocation and logout. */
export function createAuthSessionService(deps: AuthSessionServiceDeps): AuthSessionService {
  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  const nowFn = deps.now ?? ((): Date => new Date());
  const refreshIpRateLimiter =
    deps.refreshIpRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_REFRESH_MAX_PER_IP_WINDOW,
      windowSec: DEFAULT_SESSION_RATE_WINDOW_SEC,
    });
  const logoutUserRateLimiter =
    deps.logoutUserRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_LOGOUT_MAX_PER_USER_WINDOW,
      windowSec: DEFAULT_SESSION_RATE_WINDOW_SEC,
    });

  return {
    async refreshSession(input: RefreshSessionInput): Promise<RefreshSessionOutput> {
      const refreshToken = input.refreshToken.trim();
      const deviceFingerprint = input.deviceFingerprint.trim();

      if (refreshToken.length === 0 || refreshToken.length > 256) {
        throw new AppError('VALIDATION_ERROR', 'Invalid refreshToken');
      }
      if (deviceFingerprint.length === 0 || deviceFingerprint.length > 128) {
        throw new AppError('VALIDATION_ERROR', 'Invalid deviceFingerprint');
      }

      const now = nowFn();
      const ipHash = hashRequestIp(input.clientIp, deps.otpHashPepper);
      const rateLimit = refreshIpRateLimiter.consume(ipHash, now);
      if (!rateLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'auth_refresh_ip_throttled',
            retryAfterSec: rateLimit.retryAfterSec,
          },
          'auth_refresh_ip_throttled',
        );
        throw new AppError('RATE_LIMITED', 'Too many refresh requests; please wait and try again', {
          retryAfterSec: rateLimit.retryAfterSec,
        });
      }

      const refreshTokenHash = deps.tokenService.hashRefreshToken(refreshToken);
      const newRefreshToken = deps.tokenService.generateRefreshToken();
      const newRefreshTokenHash = deps.tokenService.hashRefreshToken(newRefreshToken);
      const newRefreshExpiresAt = new Date(
        now.getTime() + deps.tokenService.refreshTokenTtlSec * 1000,
      );

      const outcome = await deps.repository.rotateRefreshSession({
        refreshTokenHash,
        deviceFingerprint,
        newRefreshTokenHash,
        newRefreshExpiresAt,
        now,
      });

      switch (outcome.status) {
        case 'NOT_FOUND':
          throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token');
        case 'EXPIRED':
          deps.logger?.warn(
            {
              event: 'auth_refresh_expired',
              userId: outcome.userId,
              deviceId: outcome.deviceId,
              sessionId: outcome.sessionId,
              tokenFamilyId: outcome.tokenFamilyId,
            },
            'auth_refresh_expired',
          );
          throw new AppError('UNAUTHORIZED', 'Refresh token has expired');
        case 'REPLAY_REVOKED':
          deps.logger?.warn(
            {
              event: 'auth_refresh_replay_detected',
              userId: outcome.userId,
              deviceId: outcome.deviceId,
              sessionId: outcome.sessionId,
              tokenFamilyId: outcome.tokenFamilyId,
            },
            'auth_refresh_replay_detected',
          );
          throw new AppError('UNAUTHORIZED', 'Refresh token has been revoked');
        case 'USER_INACTIVE':
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        case 'DEVICE_REVOKED':
          throw new AppError('FORBIDDEN', 'Device access has been revoked');
        case 'DEVICE_MISMATCH':
          deps.logger?.warn(
            {
              event: 'auth_refresh_device_mismatch',
              userId: outcome.userId,
              deviceId: outcome.deviceId,
            },
            'auth_refresh_device_mismatch',
          );
          throw new AppError('FORBIDDEN', 'Device does not match active session');
        case 'ROTATED': {
          const accessToken = deps.tokenService.signAccessToken({
            userId: outcome.userId,
            role: outcome.role,
            deviceId: outcome.deviceId,
            now,
          });
          deps.logger?.info(
            {
              event: 'auth_refresh_succeeded',
              userId: outcome.userId,
              deviceId: outcome.deviceId,
              sessionId: outcome.sessionId,
              tokenFamilyId: outcome.tokenFamilyId,
            },
            'auth_refresh_succeeded',
          );
          return {
            accessToken,
            refreshToken: newRefreshToken,
          };
        }
      }
    },

    async logoutSession(input: LogoutSessionInput): Promise<void> {
      const refreshToken = input.refreshToken.trim();
      if (refreshToken.length === 0 || refreshToken.length > 256) {
        throw new AppError('VALIDATION_ERROR', 'Invalid refreshToken');
      }

      const now = nowFn();
      const rateLimit = logoutUserRateLimiter.consume(input.userId, now);
      if (!rateLimit.allowed) {
        deps.logger?.warn(
          {
            event: 'auth_logout_throttled',
            userId: input.userId,
            retryAfterSec: rateLimit.retryAfterSec,
          },
          'auth_logout_throttled',
        );
        throw new AppError('RATE_LIMITED', 'Too many logout requests; please wait and try again', {
          retryAfterSec: rateLimit.retryAfterSec,
        });
      }

      const refreshTokenHash = deps.tokenService.hashRefreshToken(refreshToken);
      const outcome = await deps.repository.revokeSessionFamily({
        refreshTokenHash,
        userId: input.userId,
        now,
      });

      if (outcome.status === 'OWNER_MISMATCH') {
        deps.logger?.warn(
          {
            event: 'auth_logout_owner_mismatch',
            userId: input.userId,
            deviceId: input.deviceId,
          },
          'auth_logout_owner_mismatch',
        );
        throw new AppError('UNAUTHORIZED', 'Invalid refresh token');
      }

      deps.logger?.info(
        {
          event: 'auth_logout_succeeded',
          userId: input.userId,
          deviceId: input.deviceId,
          sessionId: outcome.status === 'REVOKED' ? outcome.sessionId : undefined,
          tokenFamilyId: outcome.status === 'REVOKED' ? outcome.tokenFamilyId : undefined,
          alreadyRevoked: outcome.status === 'REVOKED' ? outcome.alreadyRevoked : true,
        },
        'auth_logout_succeeded',
      );
    },
  };
}
