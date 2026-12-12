import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import {
  AES_GCM_IV_BYTES,
  decryptOfflinePackPayload,
  derivePackCek,
  DEVICE_KEK_SALT,
  encryptOfflinePackPayload,
  EPPK_FORMAT_VERSION,
  EPPK_MAGIC,
  sha256Hex,
  unwrapCekForDevice,
  wrapCekForDevice,
  type OfflinePackPlaintextPayload,
} from './pack-crypto.ts';

const MASTER_KEY = 'test-master-key-32-bytes-minimum-ok';
const PACK_ID = '11111111-1111-4111-8111-111111111111';
const DISCIPLINE_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_FP = 'fp-android-tecno-spark-001';
const EXPIRES_AT = '2026-12-19T12:00:00.000Z';

function buildSamplePayload(): OfflinePackPlaintextPayload {
  return {
    formatVersion: 1,
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    disciplineCode: 'CS',
    disciplineName: 'Computer Science',
    packVersion: 1,
    builtAt: '2026-12-12T12:00:00.000Z',
    blueprint: {
      id: '55555555-5555-4555-8555-555555555551',
      versionNumber: 1,
      modules: [
        {
          id: '66666666-6666-4666-8666-666666666661',
          code: 'OS',
          title: 'Operating Systems',
          amharicTitle: 'ኦፕሬቲንግ ሲስተምስ',
          weightPercent: 100,
          sortOrder: 0,
        },
      ],
    },
    mockExams: [
      {
        id: '77777777-7777-4777-8777-777777777771',
        blueprintId: '55555555-5555-4555-8555-555555555551',
        title: 'Mock Exam 1',
        isFreeEligible: true,
        durationMinutes: 120,
        questionCount: 1,
        items: [{ questionId: '88888888-8888-4888-8888-888888888881', sortOrder: 0 }],
      },
    ],
    questions: [
      {
        id: '88888888-8888-4888-8888-888888888881',
        blueprintModuleId: '66666666-6666-4666-8666-666666666661',
        versionNumber: 1,
        stemMarkdown: 'Which scheduling algorithm avoids starvation using aging?',
        stemRenderedHtml: '<p>Which scheduling algorithm avoids starvation using aging?</p>',
        mediaObjectKey: null,
        mediaAltText: null,
        options: [
          {
            id: '99999999-9999-4999-8999-999999999991',
            optionIndex: 0,
            label: 'A',
            bodyMarkdown: 'Priority scheduling with aging',
            bodyRenderedHtml: '<p>Priority scheduling with aging</p>',
            isCorrect: true,
          },
          {
            id: '99999999-9999-4999-8999-999999999992',
            optionIndex: 1,
            label: 'B',
            bodyMarkdown: 'Strict static priority',
            bodyRenderedHtml: '<p>Strict static priority</p>',
            isCorrect: false,
          },
        ],
        explanation: {
          rationaleMarkdown: 'SECRET_RATIONALE_TOKEN_DO_NOT_LEAK_IN_CIPHERTEXT',
          rationaleHtml: '<p>SECRET_RATIONALE_TOKEN_DO_NOT_LEAK_IN_CIPHERTEXT</p>',
          amharicConceptNotes: 'Amharic concept note',
        },
      },
    ],
  };
}

test('encryptOfflinePackPayload produces EPPK ciphertext with zero plaintext answers and round-trips', () => {
  const payload = buildSamplePayload();
  const cek = derivePackCek(MASTER_KEY, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });

  const encrypted = encryptOfflinePackPayload(payload, cek);
  assert.equal(encrypted.subarray(0, 4).equals(EPPK_MAGIC), true);
  assert.equal(encrypted.readUInt8(4), EPPK_FORMAT_VERSION);

  const rawText = encrypted.toString('utf8');
  assert.equal(rawText.includes('isCorrect'), false);
  assert.equal(rawText.includes('SECRET_RATIONALE_TOKEN_DO_NOT_LEAK_IN_CIPHERTEXT'), false);
  assert.equal(rawText.includes('Which scheduling algorithm avoids starvation'), false);

  const decrypted = decryptOfflinePackPayload(encrypted, cek, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  assert.deepEqual(decrypted, payload);
  assert.equal(sha256Hex(encrypted).length, 64);

  // Tampering with ciphertext fails GCM authentication
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
  assert.throws(() =>
    decryptOfflinePackPayload(tampered, cek, {
      packId: PACK_ID,
      disciplineId: DISCIPLINE_ID,
      packVersion: 1,
    }),
  );
});

test('wrapCekForDevice binds CEK to user, device, pack, and expiry and unwraps via WebCrypto SubtleCrypto', async () => {
  const payload = buildSamplePayload();
  const packCek = derivePackCek(MASTER_KEY, {
    packId: PACK_ID,
    disciplineId: DISCIPLINE_ID,
    packVersion: 1,
  });
  const encrypted = encryptOfflinePackPayload(payload, packCek);

  const wrappedCek = wrapCekForDevice({
    packCek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt: EXPIRES_AT,
  });

  // Node unwrap succeeds for matching context
  const unwrapped = unwrapCekForDevice({
    wrappedCek,
    userId: USER_ID,
    deviceId: DEVICE_ID,
    deviceFingerprint: DEVICE_FP,
    packId: PACK_ID,
    expiresAt: EXPIRES_AT,
  });
  assert.deepEqual(unwrapped, packCek);

  // Wrong device fingerprint or tampered expiry fails auth tag check
  assert.throws(() =>
    unwrapCekForDevice({
      wrappedCek,
      userId: USER_ID,
      deviceId: DEVICE_ID,
      deviceFingerprint: 'fp-other-device',
      packId: PACK_ID,
      expiresAt: EXPIRES_AT,
    }),
  );
  assert.throws(() =>
    unwrapCekForDevice({
      wrappedCek,
      userId: USER_ID,
      deviceId: DEVICE_ID,
      deviceFingerprint: DEVICE_FP,
      packId: PACK_ID,
      expiresAt: '2026-12-31T12:00:00.000Z',
    }),
  );

  // Browser WebCrypto SubtleCrypto compatibility check (P5-03 contract)
  const subtle = globalThis.crypto.subtle;
  const encoder = new TextEncoder();
  const parts = wrappedCek.split('.');
  assert.equal(parts.length, 3);
  const wrapIv = Uint8Array.from(Buffer.from(parts[1] ?? '', 'base64url'));
  const wrapCiphertext = Uint8Array.from(Buffer.from(parts[2] ?? '', 'base64url'));
  const context = `${USER_ID}:${DEVICE_ID}:${PACK_ID}:${EXPIRES_AT}`;

  const baseKey = await subtle.importKey('raw', encoder.encode(DEVICE_FP), 'HKDF', false, [
    'deriveKey',
  ]);
  const deviceKek = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(DEVICE_KEK_SALT),
      info: encoder.encode(context),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const unwrappedBytes = new Uint8Array(
    await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: wrapIv,
        additionalData: encoder.encode(context),
      },
      deviceKek,
      wrapCiphertext,
    ),
  );
  const packCryptoKey = await subtle.importKey('raw', unwrappedBytes, 'AES-GCM', false, [
    'decrypt',
  ]);

  const ivStart = EPPK_MAGIC.length + 1;
  const packIv = Uint8Array.from(encrypted.subarray(ivStart, ivStart + AES_GCM_IV_BYTES));
  const packCiphertextAndTag = Uint8Array.from(encrypted.subarray(ivStart + AES_GCM_IV_BYTES));
  const compressedPlaintext = Buffer.from(
    await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: packIv,
        additionalData: encoder.encode(`${PACK_ID}:${DISCIPLINE_ID}:1`),
      },
      packCryptoKey,
      packCiphertextAndTag,
    ),
  );
  const decoded = JSON.parse(
    gunzipSync(compressedPlaintext).toString('utf8'),
  ) as OfflinePackPlaintextPayload;
  assert.deepEqual(decoded, payload);
});
