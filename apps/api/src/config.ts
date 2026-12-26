import { isPaymentsLaunchingSoon, isPaymentsLive } from './payments/payments-liveness.ts';

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export type EmailProvider = 'mock' | 'resend';
export type OfflinePackStorageMode = 'local' | 's3';

const DEV_ONLY_OTP_PEPPER = 'dev_only_otp_pepper_not_for_production';
const DEV_ONLY_JWT_SECRET = 'dev_only_jwt_secret_not_for_production';
export const DEV_ONLY_OFFLINE_PACK_MASTER_KEY =
  'dev_only_offline_pack_master_key_not_for_production';
export const DEFAULT_OFFLINE_PACK_STORAGE_DIR = '.data/offline-packs';
export const DEFAULT_ACCESS_TOKEN_TTL_SEC = 900;
export const DEFAULT_REFRESH_TOKEN_TTL_SEC = 2_592_000;
export const DEFAULT_CHAPA_BASE_URL = 'https://api.chapa.co/v1';
export const DEFAULT_CHAPA_TIMEOUT_MS = 8000;
export const DEFAULT_DB_CONNECTION_LIMIT = 5;
export const DEFAULT_DB_POOL_TIMEOUT_SEC = 30;
export const DEFAULT_DB_MAX_RETRIES = 5;
export const DEFAULT_DB_RETRY_BASE_DELAY_MS = 2000;

export interface ApiConfig {
  readonly databaseUrl: string;
  readonly dbConnectionLimit: number;
  readonly dbPoolTimeoutSec: number;
  readonly dbMaxRetries: number;
  readonly dbRetryBaseDelayMs: number;
  readonly port: number;
  readonly host: string;
  readonly nodeEnv: NodeEnv;
  readonly logLevel: LogLevel;
  readonly corsAllowedOrigins: readonly string[];
  readonly cspConnectSrc: readonly string[];
  readonly otpTtlSec: number;
  readonly otpCooldownSec: number;
  readonly otpHashPepper: string;
  readonly emailProvider: EmailProvider;
  readonly resendApiKey: string | undefined;
  readonly emailFrom: string | undefined;
  readonly jwtSecret: string;
  readonly accessTokenTtlSec: number;
  readonly refreshTokenTtlSec: number;
  readonly chapaBaseUrl: string;
  readonly chapaSecretKey: string | undefined;
  readonly chapaWebhookSecret: string | undefined;
  readonly chapaTimeoutMs: number;
  readonly paymentsLaunchingSoon: boolean;
  readonly paymentsLive: boolean;
  readonly manualTelebirrNumber: string | undefined;
  readonly manualTelebirrName: string | undefined;
  readonly manualCbeAccount: string | undefined;
  readonly manualCbeName: string | undefined;
  readonly manualSupportTelegram: string | undefined;
  readonly offlinePackMasterKey: string | undefined;
  readonly offlinePackStorageMode: OfflinePackStorageMode;
  readonly offlinePackStorageDir: string;
  readonly s3Endpoint: string | undefined;
  readonly s3Region: string | undefined;
  readonly s3Bucket: string | undefined;
  readonly s3AccessKeyId: string | undefined;
  readonly s3SecretAccessKey: string | undefined;
}

const VALID_NODE_ENVS: ReadonlySet<string> = new Set(['development', 'test', 'production']);
const VALID_LOG_LEVELS: ReadonlySet<string> = new Set([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);

function parseDatabaseUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    throw new Error('DATABASE_URL is required');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('DATABASE_URL must be a valid URL');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use postgres:// or postgresql://');
  }

  return value;
}

function parseDbConnectionLimit(raw: string | undefined): number {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return DEFAULT_DB_CONNECTION_LIMIT;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid DB_CONNECTION_LIMIT: "${raw}"`);
  }
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error(`DB_CONNECTION_LIMIT out of range (1-1000): "${raw}"`);
  }
  return limit;
}

function parseDbPoolTimeoutSec(raw: string | undefined): number {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return DEFAULT_DB_POOL_TIMEOUT_SEC;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid DB_POOL_TIMEOUT_SEC: "${raw}"`);
  }
  const timeout = Number(value);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300) {
    throw new Error(`DB_POOL_TIMEOUT_SEC out of range (1-300): "${raw}"`);
  }
  return timeout;
}

function parseDbMaxRetries(raw: string | undefined): number {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return DEFAULT_DB_MAX_RETRIES;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid DB_MAX_RETRIES: "${raw}"`);
  }
  const retries = Number(value);
  if (!Number.isInteger(retries) || retries < 0 || retries > 20) {
    throw new Error(`DB_MAX_RETRIES out of range (0-20): "${raw}"`);
  }
  return retries;
}

function parseDbRetryBaseDelayMs(raw: string | undefined): number {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return DEFAULT_DB_RETRY_BASE_DELAY_MS;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid DB_RETRY_BASE_DELAY_MS: "${raw}"`);
  }
  const delay = Number(value);
  if (!Number.isInteger(delay) || delay < 100 || delay > 60000) {
    throw new Error(`DB_RETRY_BASE_DELAY_MS out of range (100-60000): "${raw}"`);
  }
  return delay;
}

function appendConnectionPoolParams(
  databaseUrl: string,
  connectionLimit: number,
  poolTimeoutSec: number,
): string {
  const url = new URL(databaseUrl);
  url.searchParams.set('connection_limit', String(connectionLimit));
  url.searchParams.set('pool_timeout', String(poolTimeoutSec));
  return url.toString();
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim().length === 0) {
    return 3000;
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid API_PORT: "${raw}"`);
  }
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`API_PORT out of range (1-65535): "${raw}"`);
  }
  return port;
}

function parseOriginList(raw: string | undefined, varName: string): readonly string[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [];
  }

  const origins: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid origin URL in ${varName}: "${trimmed}"`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`${varName} origins must use http:// or https://: "${trimmed}"`);
    }
    origins.push(parsed.origin);
  }

  return origins;
}

function parsePositiveInt(
  raw: string | undefined,
  defaultValue: number,
  varName: string,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim().length === 0) {
    return defaultValue;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${varName}: "${raw}"`);
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${varName} out of range (${min}-${max}): "${raw}"`);
  }
  return value;
}

function parseOtpHashPepper(raw: string | undefined, nodeEnv: NodeEnv): string {
  const trimmed = raw?.trim();
  if (trimmed !== undefined && trimmed.length > 0) {
    return trimmed;
  }
  if (nodeEnv === 'production') {
    throw new Error('OTP_HASH_PEPPER is required in production');
  }
  return DEV_ONLY_OTP_PEPPER;
}

function parseJwtSecret(raw: string | undefined, nodeEnv: NodeEnv): string {
  const trimmed = raw?.trim();
  if (trimmed !== undefined && trimmed.length > 0) {
    return trimmed;
  }
  if (nodeEnv === 'production') {
    throw new Error('JWT_SECRET is required in production');
  }
  return DEV_ONLY_JWT_SECRET;
}

function parseEmailProvider(raw: string | undefined): EmailProvider {
  const value = raw?.trim().toLowerCase() || 'mock';
  if (value !== 'mock' && value !== 'resend') {
    throw new Error(
      `Unsupported EMAIL_PROVIDER "${raw}": supported providers are "mock" and "resend"`,
    );
  }
  return value;
}

function parseChapaBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return DEFAULT_CHAPA_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid CHAPA_BASE_URL: "${raw}"`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`CHAPA_BASE_URL must use http:// or https://: "${raw}"`);
  }

  return trimmed.replace(/\/+$/, '');
}

function parseOptionalSecret(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : undefined;
}

function parseOfflinePackStorageMode(raw: string | undefined): OfflinePackStorageMode {
  const value = raw?.trim().toLowerCase() || 'local';
  if (value !== 'local' && value !== 's3') {
    throw new Error(`Invalid OFFLINE_PACK_STORAGE_MODE: "${raw}"`);
  }
  return value;
}

function parseOptionalHttpUrl(raw: string | undefined, varName: string): string | undefined {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${varName}: "${raw}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${varName} must use http:// or https://: "${raw}"`);
  }
  return trimmed.replace(/\/+$/, '');
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const rawEnv = env['NODE_ENV']?.trim() || 'development';
  if (!VALID_NODE_ENVS.has(rawEnv)) {
    throw new Error(`Invalid NODE_ENV: "${rawEnv}"`);
  }
  const nodeEnv = rawEnv as NodeEnv;

  const rawLogLevel = env['LOG_LEVEL']?.trim() || (nodeEnv === 'test' ? 'silent' : 'info');
  if (!VALID_LOG_LEVELS.has(rawLogLevel)) {
    throw new Error(`Invalid LOG_LEVEL: "${rawLogLevel}"`);
  }
  const logLevel = rawLogLevel as LogLevel;

  const parsedCors = parseOriginList(env['CORS_ALLOWED_ORIGINS'], 'CORS_ALLOWED_ORIGINS');
  const corsAllowedOrigins =
    parsedCors.length > 0
      ? parsedCors
      : nodeEnv === 'production'
        ? (() => {
            throw new Error('CORS_ALLOWED_ORIGINS is required in production');
          })()
        : ['http://localhost:5173'];

  const emailProvider = parseEmailProvider(env['EMAIL_PROVIDER']);
  const resendApiKey = parseOptionalSecret(env['RESEND_API_KEY']);
  const emailFrom = parseOptionalSecret(env['EMAIL_FROM']);

  if (emailProvider === 'resend') {
    if (resendApiKey === undefined) {
      throw new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
    }
    if (emailFrom === undefined) {
      throw new Error('EMAIL_FROM is required when EMAIL_PROVIDER=resend');
    }
  }
  if (nodeEnv === 'production' && emailProvider !== 'resend') {
    throw new Error('EMAIL_PROVIDER=resend is required in production');
  }

  const dbConnectionLimit = parseDbConnectionLimit(env['DB_CONNECTION_LIMIT']);
  const dbPoolTimeoutSec = parseDbPoolTimeoutSec(env['DB_POOL_TIMEOUT_SEC']);
  const dbMaxRetries = parseDbMaxRetries(env['DB_MAX_RETRIES']);
  const dbRetryBaseDelayMs = parseDbRetryBaseDelayMs(env['DB_RETRY_BASE_DELAY_MS']);

  const databaseUrl = appendConnectionPoolParams(
    parseDatabaseUrl(env['DATABASE_URL']),
    dbConnectionLimit,
    dbPoolTimeoutSec,
  );

  const chapaBaseUrl = parseChapaBaseUrl(env['CHAPA_BASE_URL']);
  const chapaSecretKey = parseOptionalSecret(env['CHAPA_SECRET_KEY']);
  const paymentsLaunchingSoon = isPaymentsLaunchingSoon(env['PAYMENTS_LAUNCHING_SOON']);

  return {
    databaseUrl,
    dbConnectionLimit,
    dbPoolTimeoutSec,
    dbMaxRetries,
    dbRetryBaseDelayMs,
    port: parsePort(env['API_PORT']),
    host: env['API_HOST']?.trim() || '0.0.0.0',
    nodeEnv,
    logLevel,
    corsAllowedOrigins,
    cspConnectSrc: parseOriginList(env['CSP_CONNECT_SRC'], 'CSP_CONNECT_SRC'),
    otpTtlSec: parsePositiveInt(env['OTP_TTL_SEC'], 300, 'OTP_TTL_SEC', 60, 1800),
    otpCooldownSec: parsePositiveInt(env['OTP_COOLDOWN_SEC'], 60, 'OTP_COOLDOWN_SEC', 10, 600),
    otpHashPepper: parseOtpHashPepper(env['OTP_HASH_PEPPER'], nodeEnv),
    emailProvider,
    resendApiKey,
    emailFrom,
    jwtSecret: parseJwtSecret(env['JWT_SECRET'], nodeEnv),
    accessTokenTtlSec: parsePositiveInt(
      env['ACCESS_TOKEN_TTL_SEC'],
      DEFAULT_ACCESS_TOKEN_TTL_SEC,
      'ACCESS_TOKEN_TTL_SEC',
      60,
      900,
    ),
    refreshTokenTtlSec: parsePositiveInt(
      env['REFRESH_TOKEN_TTL_SEC'],
      DEFAULT_REFRESH_TOKEN_TTL_SEC,
      'REFRESH_TOKEN_TTL_SEC',
      300,
      7_776_000,
    ),
    chapaBaseUrl,
    chapaSecretKey,
    chapaWebhookSecret: parseOptionalSecret(env['CHAPA_WEBHOOK_SECRET']),
    chapaTimeoutMs: parsePositiveInt(
      env['CHAPA_TIMEOUT_MS'],
      DEFAULT_CHAPA_TIMEOUT_MS,
      'CHAPA_TIMEOUT_MS',
      1000,
      30_000,
    ),
    paymentsLaunchingSoon,
    paymentsLive: isPaymentsLive({ chapaSecretKey, paymentsLaunchingSoon }),
    manualTelebirrNumber: parseOptionalSecret(env['MANUAL_TELEBIRR_NUMBER']),
    manualTelebirrName: parseOptionalSecret(env['MANUAL_TELEBIRR_NAME']),
    manualCbeAccount: parseOptionalSecret(env['MANUAL_CBE_ACCOUNT']),
    manualCbeName: parseOptionalSecret(env['MANUAL_CBE_NAME']),
    manualSupportTelegram: parseOptionalSecret(env['MANUAL_SUPPORT_TELEGRAM']),
    offlinePackMasterKey: parseOptionalSecret(env['OFFLINE_PACK_MASTER_KEY']),
    offlinePackStorageMode: parseOfflinePackStorageMode(env['OFFLINE_PACK_STORAGE_MODE']),
    offlinePackStorageDir:
      env['OFFLINE_PACK_STORAGE_DIR']?.trim() || DEFAULT_OFFLINE_PACK_STORAGE_DIR,
    s3Endpoint: parseOptionalHttpUrl(env['S3_ENDPOINT'], 'S3_ENDPOINT'),
    s3Region: parseOptionalSecret(env['S3_REGION']),
    s3Bucket: parseOptionalSecret(env['S3_BUCKET']),
    s3AccessKeyId: parseOptionalSecret(env['S3_ACCESS_KEY_ID']),
    s3SecretAccessKey: parseOptionalSecret(env['S3_SECRET_ACCESS_KEY']),
  };
}
