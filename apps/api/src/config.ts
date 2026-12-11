export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface ApiConfig {
  readonly databaseUrl: string;
  readonly port: number;
  readonly host: string;
  readonly nodeEnv: NodeEnv;
  readonly logLevel: LogLevel;
  readonly corsAllowedOrigins: readonly string[];
  readonly cspConnectSrc: readonly string[];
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

  return {
    databaseUrl: parseDatabaseUrl(env['DATABASE_URL']),
    port: parsePort(env['API_PORT']),
    host: env['API_HOST']?.trim() || '0.0.0.0',
    nodeEnv,
    logLevel,
    corsAllowedOrigins,
    cspConnectSrc: parseOriginList(env['CSP_CONNECT_SRC'], 'CSP_CONNECT_SRC'),
  };
}
