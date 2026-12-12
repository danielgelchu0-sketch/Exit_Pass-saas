import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { createTokenService } from '../auth/token-service.ts';
import { loadApiConfig } from '../config.ts';
import { sha256Hex } from './pack-crypto.ts';
import { createOfflinePackTestHarness } from './pack-service.test.ts';

const ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PAID_USER_ID = '11111111-1111-4111-8111-111111111111';
const FREE_USER_ID = '22222222-2222-4222-8222-222222222222';
const DISCIPLINE_ID = '33333333-3333-4333-8333-333333333333';
const PAID_DEVICE_ID = '77777777-7777-4777-8777-777777777771';
const OTHER_DEVICE_ID = '77777777-7777-4777-8777-777777777773';

test('offline pack HTTP routes enforce auth, paid-only 403, admin RBAC 202, and serve encrypted blobs', async () => {
  const harness = createOfflinePackTestHarness();
  const config = loadApiConfig({
    DATABASE_URL: 'postgresql://exitpass:dev@localhost:5432/exitpass',
    NODE_ENV: 'test',
  });
  const tokenService = createTokenService({ jwtSecret: config.jwtSecret });

  const app = await buildApp({
    config,
    checkDbHealth: async () => true,
    tokenService,
    offlinePackService: harness.service,
  });

  const adminToken = tokenService.signAccessToken({
    userId: ADMIN_USER_ID,
    role: 'OPS_ADMIN',
    deviceId: PAID_DEVICE_ID,
  });
  const paidToken = tokenService.signAccessToken({
    userId: PAID_USER_ID,
    role: 'LEARNER',
    deviceId: PAID_DEVICE_ID,
  });
  const freeToken = tokenService.signAccessToken({
    userId: FREE_USER_ID,
    role: 'LEARNER',
    deviceId: OTHER_DEVICE_ID,
  });

  try {
    // 1. Unauthenticated request -> 401
    const unauthRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs?disciplineId=${DISCIPLINE_ID}`,
    });
    assert.equal(unauthRes.statusCode, 401);

    // 2. Learner calling admin build -> 403 FORBIDDEN
    const learnerBuildRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/offline-packs/build',
      headers: { authorization: `Bearer ${paidToken}` },
      payload: { disciplineId: DISCIPLINE_ID },
    });
    assert.equal(learnerBuildRes.statusCode, 403);

    // 3. OPS_ADMIN calling build -> 202 { jobId, disciplineId }
    const adminBuildRes = await app.inject({
      method: 'POST',
      url: '/v1/admin/offline-packs/build',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { disciplineId: DISCIPLINE_ID },
    });
    assert.equal(adminBuildRes.statusCode, 202);
    const buildBody = adminBuildRes.json() as { jobId: string; disciplineId: string };
    assert.equal(buildBody.disciplineId, DISCIPLINE_ID);
    const packId = buildBody.jobId;

    // 4. Free-tier user gets 403 ENTITLEMENT_REQUIRED on manifest, lease, and download
    const freeManifestRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs?disciplineId=${DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${freeToken}` },
    });
    assert.equal(freeManifestRes.statusCode, 403);
    assert.equal(
      (freeManifestRes.json() as { error: { code: string } }).error.code,
      'ENTITLEMENT_REQUIRED',
    );

    const freeLeaseRes = await app.inject({
      method: 'POST',
      url: `/v1/offline/packs/${packId}/lease`,
      headers: { authorization: `Bearer ${freeToken}` },
      payload: { deviceId: OTHER_DEVICE_ID },
    });
    assert.equal(freeLeaseRes.statusCode, 403);
    assert.equal(
      (freeLeaseRes.json() as { error: { code: string } }).error.code,
      'ENTITLEMENT_REQUIRED',
    );

    const freeDownloadRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs/${packId}/download`,
      headers: { authorization: `Bearer ${freeToken}` },
    });
    assert.equal(freeDownloadRes.statusCode, 403);

    // 5. Paid user gets manifest -> 200
    const paidManifestRes = await app.inject({
      method: 'GET',
      url: `/v1/offline/packs?disciplineId=${DISCIPLINE_ID}`,
      headers: { authorization: `Bearer ${paidToken}` },
    });
    assert.equal(paidManifestRes.statusCode, 200);
    const manifestJson = paidManifestRes.json() as {
      packs: Array<{
        packId: string;
        packVersion: number;
        sizeBytes: number;
        sha256Checksum: string;
        downloadUrl: string;
      }>;
    };
    assert.equal(manifestJson.packs.length, 1);
    const listedPack = manifestJson.packs[0];
    assert.ok(listedPack !== undefined);
    assert.equal(listedPack.packId, packId);
    assert.equal(listedPack.downloadUrl, `/v1/offline/packs/${packId}/download`);

    // 6. Paid user downloads encrypted payload and checksum matches
    const downloadRes = await app.inject({
      method: 'GET',
      url: listedPack.downloadUrl,
      headers: { authorization: `Bearer ${paidToken}` },
    });
    assert.equal(downloadRes.statusCode, 200);
    assert.equal(downloadRes.headers['content-type'], 'application/octet-stream');
    assert.equal(sha256Hex(downloadRes.rawPayload), listedPack.sha256Checksum);

    // 7. Paid user requests bounded lease -> 200
    const leaseRes = await app.inject({
      method: 'POST',
      url: `/v1/offline/packs/${packId}/lease`,
      headers: { authorization: `Bearer ${paidToken}` },
      payload: { deviceId: PAID_DEVICE_ID },
    });
    assert.equal(leaseRes.statusCode, 200);
    const leaseJson = leaseRes.json() as {
      leaseId: string;
      wrappedCek: string;
      expiresAt: string;
      serverUtc: string;
      entitlementValidUntil: string;
    };
    assert.ok(leaseJson.leaseId.length > 0);
    assert.ok(leaseJson.wrappedCek.startsWith('v1.'));
    assert.equal(leaseJson.expiresAt, '2026-12-19T10:00:00.000Z');

    // 8. Missing pack -> 404
    const missingLeaseRes = await app.inject({
      method: 'POST',
      url: '/v1/offline/packs/99999999-9999-4999-8999-999999999999/lease',
      headers: { authorization: `Bearer ${paidToken}` },
      payload: { deviceId: PAID_DEVICE_ID },
    });
    assert.equal(missingLeaseRes.statusCode, 404);
  } finally {
    await app.close();
  }
});
