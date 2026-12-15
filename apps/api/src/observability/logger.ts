// P0-05 / NFR-008 / NFR-013: structured JSON logging with PII and secret redaction.
// Phone numbers are masked to +2519****1234; OTP, JWT, refresh tokens and API keys
// are replaced with a fixed marker and never reach log output (CLAUDE.md §5).
import pino, { type Logger, type LoggerOptions } from 'pino';

export const REDACTED = '[REDACTED]';

const SECRET_KEYS: ReadonlySet<string> = new Set([
  'otp',
  'otpCode',
  'code',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'secret',
  'apiKey',
  'api_key',
  'CHAPA_SECRET_KEY',
  'CHAPA_WEBHOOK_SECRET',
  'SMS_API_KEY',
  'smtpPass',
  'SMTP_PASS',
  'LLM_API_KEY',
  'JWT_SECRET',
  'packKek',
]);

const E164_PATTERN = /\+(\d{3})(\d{1,})(\d{4})(?!\d)/g;
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;

/** Mask an E.164 Ethiopian number to +2519****1234 (keeps country+prefix digit and last 4). */
export function maskPhone(input: string): string {
  return input.replace(E164_PATTERN, (_m, cc: string, mid: string, last: string) => {
    // Keep country code (251) + first subscriber digit (9), mask the rest, keep last 4.
    return `+${cc}${mid.slice(0, 1)}****${last}`;
  });
}

/** Scrub free text: masks phone numbers, JWTs, and bearer tokens. */
export function scrubString(input: string): string {
  return maskPhone(input)
    .replace(JWT_PATTERN, REDACTED)
    .replace(BEARER_PATTERN, `Bearer ${REDACTED}`);
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map((v: unknown) => scrubValue(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEYS.has(k) ? REDACTED : scrubValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function loggerOptions(level: string = 'info'): LoggerOptions {
  return {
    level,
    base: { service: 'exit-pass-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.otp',
        '*.token',
        '*.refreshToken',
        '*.accessToken',
      ],
      censor: REDACTED,
    },
    formatters: {
      log(obj: Record<string, unknown>): Record<string, unknown> {
        return scrubValue(obj) as Record<string, unknown>;
      },
    },
  };
}

export function createLogger(destination?: pino.DestinationStream, level?: string): Logger {
  return destination === undefined
    ? pino(loggerOptions(level))
    : pino(loggerOptions(level), destination);
}
