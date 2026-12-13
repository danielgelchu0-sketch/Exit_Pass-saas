import type { UserRole } from '@prisma/client';
import type { FastifyRequest } from 'fastify';
import { AppError } from '@exit-pass/shared';
import type { AccessTokenClaims, TokenService } from './token-service.ts';

/** Return true when the role belongs to the v1.0 single-operator admin console. */
export function isSingleOperatorAdminRole(role: UserRole): boolean {
  return role === 'SUPER_ADMIN' || role === 'OPS_ADMIN';
}

/** Enforce single-operator admin access (`SUPER_ADMIN` or `OPS_ADMIN`), or throw 403 FORBIDDEN. */
export function assertSingleOperatorAdmin(role: UserRole): void {
  if (!isSingleOperatorAdminRole(role)) {
    throw new AppError('FORBIDDEN', 'Single-operator admin access required');
  }
}

/** Extract the raw bearer JWT from an Authorization header, or throw 401 UNAUTHORIZED. */
export function extractBearerToken(authorizationHeader: string | undefined): string {
  if (typeof authorizationHeader !== 'string') {
    throw new AppError('UNAUTHORIZED', 'Missing authorization header');
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1];
  if (token === undefined || token.length === 0) {
    throw new AppError('UNAUTHORIZED', 'Invalid authorization header');
  }

  return token;
}

/** Authenticate a Fastify request using its Bearer access JWT. */
export function authenticateRequest(
  request: Pick<FastifyRequest, 'headers'>,
  tokenService: TokenService,
  now?: Date,
): AccessTokenClaims {
  const token = extractBearerToken(request.headers.authorization);
  return tokenService.verifyAccessToken(token, now);
}

/** Authenticate a Fastify request and enforce `SUPER_ADMIN` or `OPS_ADMIN` role (`403 FORBIDDEN`). */
export function authenticateAdminRequest(
  request: Pick<FastifyRequest, 'headers'>,
  tokenService: TokenService,
  now?: Date,
): AccessTokenClaims {
  const claims = authenticateRequest(request, tokenService, now);
  assertSingleOperatorAdmin(claims.role);
  return claims;
}
