import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const SENSITIVE_HEADER_NAMES: ReadonlySet<string> = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
]);

export interface VerifyWebhookSignatureInput {
  readonly secret: string;
  readonly rawBody: Buffer;
  readonly parsedBody?: unknown;
  readonly headers: IncomingHttpHeaders;
}

export type WebhookSignatureCheckResult =
  | {
      readonly valid: true;
      readonly usedFallbackSerialization: boolean;
      readonly headerName: 'x-chapa-signature' | 'chapa-signature';
    }
  | {
      readonly valid: false;
      readonly reason: 'missing_signature' | 'invalid_signature';
    };

function extractSingleHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') {
    const trimmed = value[0].trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function timingSafeEqualHexDigest(providedHex: string, expectedDigest: Buffer): boolean {
  const normalized = providedHex.trim().toLowerCase();
  if (!SHA256_HEX_PATTERN.test(normalized)) {
    return false;
  }
  const providedBuffer = Buffer.from(normalized, 'hex');
  return (
    providedBuffer.length === expectedDigest.length &&
    timingSafeEqual(providedBuffer, expectedDigest)
  );
}

/**
 * Verify Chapa webhook HMAC-SHA256 signature (`x-chapa-signature` or `Chapa-Signature`)
 * against the exact raw request bytes using `crypto.timingSafeEqual` (`docs/05` §3.2).
 */
export function verifyChapaWebhookSignature(
  input: VerifyWebhookSignatureInput,
): WebhookSignatureCheckResult {
  const xChapaSig = extractSingleHeader(input.headers['x-chapa-signature']);
  const chapaSig = extractSingleHeader(input.headers['chapa-signature']);

  const candidate =
    xChapaSig !== undefined
      ? { value: xChapaSig, headerName: 'x-chapa-signature' as const }
      : chapaSig !== undefined
        ? { value: chapaSig, headerName: 'chapa-signature' as const }
        : undefined;

  if (candidate === undefined) {
    return { valid: false, reason: 'missing_signature' };
  }

  const expectedRawDigest = createHmac('sha256', input.secret).update(input.rawBody).digest();
  if (timingSafeEqualHexDigest(candidate.value, expectedRawDigest)) {
    return {
      valid: true,
      usedFallbackSerialization: false,
      headerName: candidate.headerName,
    };
  }

  if (input.parsedBody !== undefined) {
    const serialized = JSON.stringify(input.parsedBody);
    const expectedSerializedDigest = createHmac('sha256', input.secret)
      .update(serialized, 'utf8')
      .digest();
    if (timingSafeEqualHexDigest(candidate.value, expectedSerializedDigest)) {
      return {
        valid: true,
        usedFallbackSerialization: true,
        headerName: candidate.headerName,
      };
    }
  }

  return { valid: false, reason: 'invalid_signature' };
}

/** Return true if a signature header (`x-chapa-signature` or `Chapa-Signature`) is present. */
export function hasChapaSignatureHeader(headers: IncomingHttpHeaders): boolean {
  return (
    extractSingleHeader(headers['x-chapa-signature']) !== undefined ||
    extractSingleHeader(headers['chapa-signature']) !== undefined
  );
}

/** Sanitize incoming HTTP headers before persisting into `payment_events.raw_headers_json`. */
export function sanitizeWebhookHeaders(
  headers: IncomingHttpHeaders,
): Record<string, string | string[]> {
  const sanitized: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lowerKey = key.toLowerCase();
    sanitized[lowerKey] = SENSITIVE_HEADER_NAMES.has(lowerKey) ? '[REDACTED]' : value;
  }
  return sanitized;
}
