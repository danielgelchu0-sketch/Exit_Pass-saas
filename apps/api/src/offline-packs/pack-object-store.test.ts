import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createInMemoryOfflinePackObjectStore,
  createLocalFilesystemOfflinePackObjectStore,
  createS3OfflinePackObjectStore,
} from './pack-object-store.ts';

test('LocalFilesystemOfflinePackObjectStore puts, reads, rejects traversal, and formats API downloadUrl', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ep-pack-store-'));
  try {
    const store = createLocalFilesystemOfflinePackObjectStore({ baseDir: dir });
    assert.equal(store.storageMode, 'local');

    const payload = Buffer.from('encrypted-bytes-v1', 'utf8');
    await store.putObject('offline-packs/disc-1/v1/pack-1.eppk', payload);

    const readBack = await store.getObject('offline-packs/disc-1/v1/pack-1.eppk');
    assert.deepEqual(readBack, payload);

    const missing = await store.getObject('offline-packs/disc-1/v1/missing.eppk');
    assert.equal(missing, null);

    const url = await store.getDownloadUrl({
      packId: '11111111-1111-4111-8111-111111111111',
      objectKey: 'offline-packs/disc-1/v1/pack-1.eppk',
      now: new Date('2026-12-12T10:00:00.000Z'),
    });
    assert.equal(url, '/v1/offline/packs/11111111-1111-4111-8111-111111111111/download');

    await assert.rejects(() => store.putObject('../escape.eppk', payload), /Invalid offline pack/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('InMemoryOfflinePackObjectStore stores isolated buffer copies', async () => {
  const store = createInMemoryOfflinePackObjectStore();
  const payload = Buffer.from('abc', 'utf8');
  await store.putObject('packs/p1.eppk', payload);
  payload[0] = 0x7a;
  const loaded = await store.getObject('packs/p1.eppk');
  assert.equal(loaded?.toString('utf8'), 'abc');
});

test('S3OfflinePackObjectStore signs SigV4 PUT requests and presigned GET URLs', async () => {
  const requests: { url: string; method: string; headers: Record<string, string> }[] = [];
  const fetchStub: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const headers: Record<string, string> = {};
    if (init?.headers !== undefined) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k] = v;
      }
    }
    requests.push({ url, method, headers });
    if (method === 'GET' && url.includes('missing')) {
      return new Response(null, { status: 404 });
    }
    if (method === 'GET') {
      return new Response(Buffer.from('s3-pack-bytes'), { status: 200 });
    }
    return new Response(null, { status: 200 });
  };

  const store = createS3OfflinePackObjectStore({
    endpoint: 'http://localhost:9000',
    region: 'us-east-1',
    bucket: 'exitpass-local',
    accessKeyId: 'minio_dev_only',
    secretAccessKey: 'minio_dev_only_secret',
    fetchImpl: fetchStub,
    signedUrlTtlSec: 600,
  });

  assert.equal(store.storageMode, 's3');
  await store.putObject('offline-packs/disc/v1/pack.eppk', Buffer.from('ciphertext'));
  assert.equal(requests[0]?.method, 'PUT');
  assert.equal(
    requests[0]?.url,
    'http://localhost:9000/exitpass-local/offline-packs/disc/v1/pack.eppk',
  );
  assert.ok(requests[0]?.headers['Authorization']?.startsWith('AWS4-HMAC-SHA256 '));

  const signedUrl = await store.getDownloadUrl({
    packId: 'pack-1',
    objectKey: 'offline-packs/disc/v1/pack.eppk',
    now: new Date('2026-12-12T10:00:00.000Z'),
  });
  const parsed = new URL(signedUrl);
  assert.equal(parsed.origin, 'http://localhost:9000');
  assert.equal(parsed.pathname, '/exitpass-local/offline-packs/disc/v1/pack.eppk');
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '600');
  assert.ok((parsed.searchParams.get('X-Amz-Signature') ?? '').length === 64);

  const got = await store.getObject('offline-packs/disc/v1/pack.eppk');
  assert.equal(got?.toString('utf8'), 's3-pack-bytes');
  const missing = await store.getObject('offline-packs/disc/v1/missing.eppk');
  assert.equal(missing, null);
});
