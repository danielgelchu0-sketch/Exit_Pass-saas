import type { FastifyRequest } from 'fastify';
import { AppError } from '@exit-pass/shared';
import type { AccessTokenClaims, TokenService } from './token-service.ts';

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
