import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { UserRole } from '@prisma/client';
import { AppError } from '@exit-pass/shared';

export const DEFAULT_ACCESS_JWT_TTL_SEC = 900;
export const DEFAULT_REFRESH_TOKEN_TTL_SEC = 2_592_000;

export type AccessTokenScope = 'full' | 'checkout_only';

export interface AccessTokenClaims {
  readonly sub: string;
  readonly role: UserRole;
  readonly deviceId: string;
  readonly scope?: AccessTokenScope | undefined;
  readonly iat: number;
  readonly exp: number;
  readonly jti: string;
}

export interface SignAccessTokenInput {
  readonly userId: string;
  readonly role: UserRole;
  readonly deviceId: string;
  readonly scope?: AccessTokenScope | undefined;
  readonly now?: Date | undefined;
}

export interface TokenService {
  readonly accessTokenTtlSec: number;
  readonly refreshTokenTtlSec: number;
  signAccessToken(input: SignAccessTokenInput): string;
  verifyAccessToken(token: string, now?: Date): AccessTokenClaims;
  generateRefreshToken(): string;
  hashRefreshToken(refreshToken: string): string;
}

export interface TokenServiceDeps {
  readonly jwtSecret: string;
  readonly accessTokenTtlSec?: number | undefined;
  readonly refreshTokenTtlSec?: number | undefined;
}

const VALID_USER_ROLES: ReadonlySet<string> = new Set([
  'LEARNER',
  'GROUP_ADMIN',
  'CONTENT_AUTHOR',
  'CONTENT_REVIEWER',
  'OPS_ADMIN',
  'SUPER_ADMIN',
]);

function encodeBase64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function decodeBase64UrlJson(segment: string): unknown {
  const raw = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(raw) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Generate an opaque, URL-safe random refresh token (256 bits of entropy). */
export function generateOpaqueRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Compute the SHA-256 hex digest persisted in `sessions.refresh_token_hash`. */
export function hashRefreshToken(refreshToken: string): string {
  return createHash('sha256').update(refreshToken).digest('hex');
}

export function createTokenService(deps: TokenServiceDeps): TokenService {
  const jwtSecret = deps.jwtSecret.trim();
  if (jwtSecret.length === 0) {
    throw new Error('jwtSecret must not be empty');
  }

  const accessTokenTtlSec = deps.accessTokenTtlSec ?? DEFAULT_ACCESS_JWT_TTL_SEC;
  if (accessTokenTtlSec <= 0 || accessTokenTtlSec > 900) {
    throw new Error('accessTokenTtlSec must be between 1 and 900 seconds');
  }

  const refreshTokenTtlSec = deps.refreshTokenTtlSec ?? DEFAULT_REFRESH_TOKEN_TTL_SEC;
  if (refreshTokenTtlSec <= 0) {
    throw new Error('refreshTokenTtlSec must be positive');
  }

  const encodedHeader = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));

  return {
    accessTokenTtlSec,
    refreshTokenTtlSec,

    signAccessToken(input: SignAccessTokenInput): string {
      const issuedAt = Math.floor((input.now ?? new Date()).getTime() / 1000);
      const claims: AccessTokenClaims = {
        sub: input.userId,
        role: input.role,
        deviceId: input.deviceId,
        ...(input.scope === 'checkout_only' ? { scope: 'checkout_only' } : {}),
        iat: issuedAt,
        exp: issuedAt + accessTokenTtlSec,
        jti: randomUUID(),
      };
      const encodedPayload = encodeBase64Url(JSON.stringify(claims));
      const signingInput = `${encodedHeader}.${encodedPayload}`;
      const signature = createHmac('sha256', jwtSecret).update(signingInput).digest('base64url');
      return `${signingInput}.${signature}`;
    },

    verifyAccessToken(token: string, now: Date = new Date()): AccessTokenClaims {
      const parts = token.split('.');
      if (parts.length !== 3) {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      const [headerSeg, payloadSeg, sigSeg] = parts;
      if (
        headerSeg === undefined ||
        payloadSeg === undefined ||
        sigSeg === undefined ||
        headerSeg.length === 0 ||
        payloadSeg.length === 0 ||
        sigSeg.length === 0
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      let parsedHeader: unknown;
      try {
        parsedHeader = decodeBase64UrlJson(headerSeg);
      } catch {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }
      if (!isRecord(parsedHeader) || parsedHeader['alg'] !== 'HS256') {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      const signingInput = `${headerSeg}.${payloadSeg}`;
      const expectedSig = createHmac('sha256', jwtSecret).update(signingInput).digest();
      let actualSig: Buffer;
      try {
        actualSig = Buffer.from(sigSeg, 'base64url');
      } catch {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      let parsedPayload: unknown;
      try {
        parsedPayload = decodeBase64UrlJson(payloadSeg);
      } catch {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      if (!isRecord(parsedPayload)) {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      const sub = parsedPayload['sub'];
      const role = parsedPayload['role'];
      const deviceId = parsedPayload['deviceId'];
      const rawScope = parsedPayload['scope'];
      const iat = parsedPayload['iat'];
      const exp = parsedPayload['exp'];
      const jti = parsedPayload['jti'];

      if (rawScope !== undefined && rawScope !== 'full' && rawScope !== 'checkout_only') {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      if (
        typeof sub !== 'string' ||
        sub.length === 0 ||
        typeof role !== 'string' ||
        !VALID_USER_ROLES.has(role) ||
        typeof deviceId !== 'string' ||
        deviceId.length === 0 ||
        typeof iat !== 'number' ||
        typeof exp !== 'number' ||
        typeof jti !== 'string' ||
        jti.length === 0
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid access token');
      }

      const nowSec = Math.floor(now.getTime() / 1000);
      if (nowSec >= exp) {
        throw new AppError('UNAUTHORIZED', 'Access token expired');
      }

      return {
        sub,
        role: role as UserRole,
        deviceId,
        ...(rawScope !== undefined ? { scope: rawScope } : {}),
        iat,
        exp,
        jti,
      };
    },

    generateRefreshToken: generateOpaqueRefreshToken,
    hashRefreshToken,
  };
}
