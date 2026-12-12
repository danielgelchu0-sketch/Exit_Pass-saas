import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OfflinePackService } from '@exit-pass/api/offline-packs';
import { startWorker, type WorkerBoss, type WorkerLogger } from '../index.ts';
import type { PaymentReconciliationService } from '../reconciliation/reconciliation-service.ts';
import {
  createOfflinePackBuildJobHandler,
  OFFLINE_PACK_BUILD_QUEUE,
  type OfflinePackBuildBossJob,
} from './build-job.ts';

test('createOfflinePackBuildJobHandler validates payloads and builds discipline packs', async () => {
  const calls: Array<{ disciplineId: string; actorUserId?: string | undefined }> = [];
  const logs: Record<string, unknown>[] = [];

  const offlinePackService: Pick<OfflinePackService, 'buildPackForDiscipline'> = {
    async buildPackForDiscipline(input) {
      calls.push(input);
      return {
        packId: 'pack-1',
        disciplineId: input.disciplineId,
        packVersion: 1,
        objectKey: 'offline-packs/d1/v1/pack-1.eppk',
        sha256Checksum: '0'.repeat(64),
        sizeBytes: 512,
        questionCount: 10,
        createdAt: '2026-12-12T10:00:00.000Z',
      };
    },
  };

  const handler = createOfflinePackBuildJobHandler({
    offlinePackService,
    logger: {
      info: (payload) => logs.push(payload),
      error: (payload) => logs.push(payload),
    },
  });

  const built = await handler([
    {
      id: 'job-1',
      data: {
        disciplineId: '33333333-3333-4333-8333-333333333333',
        actorUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    },
  ]);

  assert.equal(built.length, 1);
  assert.deepEqual(calls, [
    {
      disciplineId: '33333333-3333-4333-8333-333333333333',
      actorUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    },
  ]);
  assert.equal(logs[0]?.['event'], 'offline_pack_build_job_completed');

  await assert.rejects(() => handler([{ id: 'job-bad', data: {} }]), /requires disciplineId/);
});

test('startWorker registers offline-pack-build queue when offlinePackService is provided', async () => {
  const queues: string[] = [];
  const handlers = new Map<
    string,
    (jobs: readonly OfflinePackBuildBossJob[]) => Promise<unknown>
  >();
  const buildCalls: string[] = [];

  const stubBoss: WorkerBoss = {
    on() {
      return this;
    },
    async start() {},
    async stop() {},
    async createQueue(name) {
      queues.push(name);
    },
    async schedule() {},
    async work(name, handler) {
      handlers.set(name, handler as (jobs: readonly OfflinePackBuildBossJob[]) => Promise<unknown>);
      return `worker-${name}`;
    },
  };

  const stubReconciliation: PaymentReconciliationService = {
    async runOnce() {
      return {
        staleChecked: 0,
        expiredChecked: 0,
        activated: 0,
        failed: 0,
        disputed: 0,
        expired: 0,
        deferred: 0,
        errors: 0,
      };
    },
  };

  const stubOfflinePackService = {
    async buildPackForDiscipline(input: { disciplineId: string }) {
      buildCalls.push(input.disciplineId);
      return {
        packId: 'pack-9',
        disciplineId: input.disciplineId,
        packVersion: 1,
        objectKey: 'k',
        sha256Checksum: 'a'.repeat(64),
        sizeBytes: 100,
        questionCount: 1,
        createdAt: '2026-12-12T10:00:00.000Z',
      };
    },
  } as unknown as OfflinePackService;

  const logger: WorkerLogger = {
    info: () => {},
    error: () => {},
  };

  const handle = await startWorker({
    env: { DATABASE_URL: 'postgresql://user:pass@localhost:5432/exitpass' },
    createBoss: () => stubBoss,
    logger,
    reconciliationService: stubReconciliation,
    offlinePackService: stubOfflinePackService,
  });

  try {
    assert.ok(queues.includes(OFFLINE_PACK_BUILD_QUEUE));
    const buildHandler = handlers.get(OFFLINE_PACK_BUILD_QUEUE);
    assert.ok(buildHandler !== undefined);
    await buildHandler([{ id: 'job-2', data: { disciplineId: 'disc-42' } }]);
    assert.deepEqual(buildCalls, ['disc-42']);
  } finally {
    await handle.stop();
  }
});
