import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, posix, resolve } from 'node:path';

export const DEFAULT_SIGNED_URL_TTL_SEC = 900;

export interface GetDownloadUrlInput {
  readonly packId: string;
  readonly objectKey: string;
  readonly now: Date;
  readonly ttlSec?: number | undefined;
}

export interface OfflinePackObjectStore {
  readonly storageMode: 'local' | 's3';
  putObject(objectKey: string, data: Buffer): Promise<void>;
  getObject(objectKey: string): Promise<Buffer | null>;
  getDownloadUrl(input: GetDownloadUrlInput): Promise<string>;
}

function normalizeObjectKey(rawKey: string): string {
  const normalized = posix.normalize(rawKey.trim()).replace(/^\/+/, '');
  if (
    normalized.length === 0 ||
    normalized === '.' ||
    normalized.startsWith('../') ||
    normalized.includes('/../') ||
    normalized.includes('\\')
  ) {
    throw new Error(`Invalid offline pack objectKey: "${rawKey}"`);
  }
  return normalized;
}

/** Local filesystem-backed encrypted pack store for development/test and API-proxied delivery. */
export function createLocalFilesystemOfflinePackObjectStore(options: {
  readonly baseDir: string;
}): OfflinePackObjectStore {
  const rootDir = resolve(options.baseDir);

  return {
    storageMode: 'local',

    async putObject(objectKey: string, data: Buffer): Promise<void> {
      const safeKey = normalizeObjectKey(objectKey);
      const targetPath = resolve(rootDir, safeKey);
      if (targetPath !== rootDir && !targetPath.startsWith(`${rootDir}/`)) {
        throw new Error(`Refusing path outside object store root: "${objectKey}"`);
      }
      await mkdir(dirname(targetPath), { recursive: true });
      await writeFile(targetPath, data);
    },

    async getObject(objectKey: string): Promise<Buffer | null> {
      const safeKey = normalizeObjectKey(objectKey);
      const targetPath = resolve(rootDir, safeKey);
      if (targetPath !== rootDir && !targetPath.startsWith(`${rootDir}/`)) {
        throw new Error(`Refusing path outside object store root: "${objectKey}"`);
      }
      try {
        return await readFile(targetPath);
      } catch (err: unknown) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: unknown }).code === 'ENOENT'
        ) {
          return null;
        }
        throw err;
      }
    },

    async getDownloadUrl(input: GetDownloadUrlInput): Promise<string> {
      return `/v1/offline/packs/${encodeURIComponent(input.packId)}/download`;
    },
  };
}

/** In-memory encrypted pack object store for deterministic unit/route tests. */
export function createInMemoryOfflinePackObjectStore(): OfflinePackObjectStore & {
  readonly objects: Map<string, Buffer>;
} {
  const objects = new Map<string, Buffer>();

  return {
    storageMode: 'local',
    objects,

    async putObject(objectKey: string, data: Buffer): Promise<void> {
      const safeKey = normalizeObjectKey(objectKey);
      objects.set(safeKey, Buffer.from(data));
    },

    async getObject(objectKey: string): Promise<Buffer | null> {
      const safeKey = normalizeObjectKey(objectKey);
      const existing = objects.get(safeKey);
      return existing !== undefined ? Buffer.from(existing) : null;
    },

    async getDownloadUrl(input: GetDownloadUrlInput): Promise<string> {
      return `/v1/offline/packs/${encodeURIComponent(input.packId)}/download`;
    },
  };
}

export interface S3OfflinePackObjectStoreOptions {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly signedUrlTtlSec?: number | undefined;
}

function sha256HexString(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function formatAmzDate(date: Date): { readonly amzDate: string; readonly dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeS3PathSegments(rawPath: string): string {
  return rawPath
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function deriveSigV4SigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string,
): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

/**
 * Lightweight S3-compatible object store adapter using AWS Signature Version 4 (`fetch` +
 * `node:crypto`), supporting MinIO and S3 presigned downloads without extra SDK dependencies.
 */
export function createS3OfflinePackObjectStore(
  options: S3OfflinePackObjectStoreOptions,
): OfflinePackObjectStore {
  const endpointUrl = new URL(options.endpoint.trim().replace(/\/+$/, ''));
  const basePath = endpointUrl.pathname.replace(/\/+$/, '');
  const region = options.region.trim();
  const bucket = options.bucket.trim();
  const accessKeyId = options.accessKeyId.trim();
  const secretAccessKey = options.secretAccessKey.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const defaultTtlSec = options.signedUrlTtlSec ?? DEFAULT_SIGNED_URL_TTL_SEC;

  if (
    region.length === 0 ||
    bucket.length === 0 ||
    accessKeyId.length === 0 ||
    secretAccessKey.length === 0
  ) {
    throw new Error(
      'S3OfflinePackObjectStore requires region, bucket, accessKeyId, and secretAccessKey',
    );
  }

  function buildObjectPath(objectKey: string): string {
    const safeKey = normalizeObjectKey(objectKey);
    const encodedPrefix = basePath.length > 0 ? `/${encodeS3PathSegments(basePath)}` : '';
    return `${encodedPrefix}/${encodeRfc3986(bucket)}/${encodeS3PathSegments(safeKey)}`;
  }

  function buildSignedHeadersRequest(
    method: 'PUT' | 'GET',
    objectKey: string,
    payload: Buffer,
    now: Date,
  ): { readonly url: string; readonly headers: Record<string, string> } {
    const canonicalUri = buildObjectPath(objectKey);
    const { amzDate, dateStamp } = formatAmzDate(now);
    const payloadHash = sha256HexString(payload);
    const hostHeader = endpointUrl.host;

    const canonicalHeaders =
      `host:${hostHeader}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256HexString(canonicalRequest),
    ].join('\n');

    const signingKey = deriveSigV4SigningKey(secretAccessKey, dateStamp, region, 's3');
    const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

    return {
      url: `${endpointUrl.origin}${canonicalUri}`,
      headers: {
        Host: hostHeader,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization:
          `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
          `SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
    };
  }

  return {
    storageMode: 's3',

    async putObject(objectKey: string, data: Buffer): Promise<void> {
      const signed = buildSignedHeadersRequest('PUT', objectKey, data, new Date());
      const response = await fetchImpl(signed.url, {
        method: 'PUT',
        headers: {
          ...signed.headers,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(data.byteLength),
        },
        body: new Uint8Array(data),
      });
      if (!response.ok) {
        throw new Error(`S3 putObject failed with HTTP ${response.status}`);
      }
    },

    async getObject(objectKey: string): Promise<Buffer | null> {
      const signed = buildSignedHeadersRequest('GET', objectKey, Buffer.alloc(0), new Date());
      const response = await fetchImpl(signed.url, {
        method: 'GET',
        headers: signed.headers,
      });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`S3 getObject failed with HTTP ${response.status}`);
      }
      const arrayBuf = await response.arrayBuffer();
      return Buffer.from(arrayBuf);
    },

    async getDownloadUrl(input: GetDownloadUrlInput): Promise<string> {
      const canonicalUri = buildObjectPath(input.objectKey);
      const { amzDate, dateStamp } = formatAmzDate(input.now);
      const expiresSec = Math.max(60, Math.min(604_800, Math.floor(input.ttlSec ?? defaultTtlSec)));
      const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

      const queryParams: readonly [string, string][] = [
        ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
        ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
        ['X-Amz-Date', amzDate],
        ['X-Amz-Expires', String(expiresSec)],
        ['X-Amz-SignedHeaders', 'host'],
      ];
      const canonicalQuery = [...queryParams]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
        .join('&');

      const canonicalHeaders = `host:${endpointUrl.host}\n`;
      const canonicalRequest = [
        'GET',
        canonicalUri,
        canonicalQuery,
        canonicalHeaders,
        'host',
        'UNSIGNED-PAYLOAD',
      ].join('\n');

      const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256HexString(canonicalRequest),
      ].join('\n');

      const signingKey = deriveSigV4SigningKey(secretAccessKey, dateStamp, region, 's3');
      const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

      return `${endpointUrl.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
    },
  };
}
