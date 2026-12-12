import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSha256Hex,
  decryptOfflinePackBlob,
  unwrapPackCek,
  type OfflinePackPlaintext,
} from './offline-crypto.ts';
import {
  testDerivePackCek,
  testEncryptOfflinePackPayload,
  testSha256Hex,
  testWrapCekForDevice,
} from './test-pack-fixture.ts';

const MASTER_KEY = 'test-offline-pack-master-key-0123456789abcdef';
const PACK_ID = '11111111-1111-4111-8111-111111111111';
const DISCIPLINE_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_FP = 'web-device-fp-test-001';
const EXPIRES_AT = '2026-12-19T00:00:00.000Z';

function buildSamplePayload(): OfflinePackPlaintext {
  return {
    formatVersion: 1,
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    disciplineCode: 'CS',
    disciplineName: 'Computer Science',
    packVersion: 3,
    builtAt: '2026-12-12T00:00:00.000Z',
    blueprint: {
      id: 'bp-1',
      versionNumber: 1,
      modules: [
        {
          id: 'mod-1',
          code: 'OS',
          title: 'Operating Systems',
          amharicTitle: null,
          weightPercent: 100,
          sortOrder: 1,
        },
      ],
    },
    mockExams: [
      {
        id: 'mock-1',
        blueprintId: 'bp-1',
        title: 'Offline Mock 1',
        isFreeEligible: false,
        durationMinutes: 60,
        questionCount: 1,
        items: [{ questionId: 'q-1', sortOrder: 1 }],
      },
    ],
    questions: [
      {
        id: 'q-1',
        blueprintModuleId: 'mod-1',
        versionNumber: 1,
        stemMarkdown: 'Which scheduler prevents starvation with aging?',
        stemRenderedHtml: '<p>Which scheduler prevents starvation with aging?</p>',
        mediaObjectKey: null,
        mediaAltText: null,
        options: [
          {
            id: 'opt-a',
            optionIndex: 0,
            label: 'A',
            bodyMarkdown: 'Priority scheduling with aging',
            bodyRenderedHtml: null,
            isCorrect: true,
          },
          {
            id: 'opt-b',
            optionIndex: 1,
            label: 'B',
            bodyMarkdown: 'Strict LIFO',
            bodyRenderedHtml: null,
            isCorrect: false,
          },
        ],
        explanation: {
          rationaleMarkdown: 'Aging gradually increases waiting process priority.',
          rationaleHtml: null,
          amharicConceptNotes: null,
        },
      },
    ],
  };
}

test('WebCrypto unwrapPackCek and decryptOfflinePackBlob interoperate with server EPPK v1 encryption', async () => {
  const payload = buildSamplePayload();
  const serverCek = testDerivePackCek(MASTER_KEY, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 3,
  });
  const encryptedBlob = testEncryptOfflinePackPayload(payload, serverCek);
  const wrappedCek = testWrapCekForDevice({
    packCek: serverCek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt: EXPIRES_AT,
  });

  const clientHash = await computeSha256Hex(encryptedBlob);
  assert.equal(clientHash, testSha256Hex(encryptedBlob));

  const unwrappedCek = await unwrapPackCek({
    wrappedCek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt: EXPIRES_AT,
  });
  assert.deepEqual(unwrappedCek, serverCek);

  const decrypted = await decryptOfflinePackBlob(encryptedBlob, unwrappedCek, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 3,
  });
  assert.equal(decrypted.packId, PACK_ID);
  assert.equal(decrypted.questions.length, 1);
  assert.equal(decrypted.questions[0]?.options[0]?.isCorrect, true);
  assert.equal(
    decrypted.questions[0]?.explanation?.rationaleMarkdown,
    'Aging gradually increases waiting process priority.',
  );
});

test('unwrapPackCek and decryptOfflinePackBlob reject wrong device, tampered ciphertext, and bad identity', async () => {
  const payload = buildSamplePayload();
  const serverCek = testDerivePackCek(MASTER_KEY, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 3,
  });
  const encryptedBlob = testEncryptOfflinePackPayload(payload, serverCek);
  const wrappedCek = testWrapCekForDevice({
    packCek: serverCek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt: EXPIRES_AT,
  });

  await assert.rejects(() =>
    unwrapPackCek({
      wrappedCek,
      userId: USER_ID,
      deviceId: DEVICE_ID,
      deviceFingerprint: 'wrong-device-fingerprint',
      packId: PACK_ID,
      expiresAt: EXPIRES_AT,
    }),
  );

  await assert.rejects(() =>
    unwrapPackCek({
      wrappedCek,
      userId: USER_ID,
      deviceId: 'other-device-id',
      deviceFingerprint: DEVICE_FP,
      packId: PACK_ID,
      expiresAt: EXPIRES_AT,
    }),
  );

  const tampered = new Uint8Array(encryptedBlob);
  const lastIndex = tampered.length - 1;
  tampered[lastIndex] = (tampered[lastIndex] ?? 0) ^ 0xff;
  await assert.rejects(() =>
    decryptOfflinePackBlob(tampered, new Uint8Array(serverCek), {
      packId: PACK_ID,
      disciplineId: DISCIPLINE_ID,
      packVersion: 3,
    }),
  );

  await assert.rejects(() =>
    decryptOfflinePackBlob(encryptedBlob, new Uint8Array(serverCek), {
      packId: PACK_ID,
      disciplineId: DISCIPLINE_ID,
      packVersion: 99,
    }),
  );
});
