import { createCipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { OfflinePackPlaintext } from './offline-crypto.ts';

const EPPK_MAGIC = Buffer.from('EPPK', 'ascii');
const EPPK_FORMAT_VERSION = 1;
const AES_GCM_IV_BYTES = 12;
const PACK_CEK_BYTES = 32;
const DEVICE_KEK_SALT = 'exit-pass-device-kek-v1';

export function testSha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function testDerivePackCek(
  masterKey: string,
  identity: {
    readonly packId: string;
    readonly disciplineId: string;
    readonly packVersion: number;
  },
): Uint8Array {
  const info = `exit-pass-offline-pack-v1:${identity.disciplineId}:${identity.packVersion}`;
  return new Uint8Array(
    hkdfSync(
      'sha256',
      Buffer.from(masterKey, 'utf8'),
      Buffer.from(identity.packId, 'utf8'),
      Buffer.from(info, 'utf8'),
      PACK_CEK_BYTES,
    ),
  );
}

export function testEncryptOfflinePackPayload(
  payload: OfflinePackPlaintext,
  packCek: Uint8Array,
): Uint8Array {
  const jsonBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const compressed = gzipSync(jsonBytes, { level: 9 });
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const aad = Buffer.from(
    `${payload.packId}:${payload.disciplineId}:${payload.packVersion}`,
    'utf8',
  );

  const cipher = createCipheriv('aes-256-gcm', packCek, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.allocUnsafe(EPPK_MAGIC.length + 1);
  EPPK_MAGIC.copy(header, 0);
  header.writeUInt8(EPPK_FORMAT_VERSION, EPPK_MAGIC.length);

  return new Uint8Array(Buffer.concat([header, iv, ciphertext, authTag]));
}

export function testWrapCekForDevice(input: {
  readonly packCek: Uint8Array;
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}): string {
  const context = `${input.userId}:${input.deviceId}:${input.packId}:${input.expiresAt}`;
  const deviceKek = Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(input.deviceFingerprint, 'utf8'),
      Buffer.from(DEVICE_KEK_SALT, 'utf8'),
      Buffer.from(context, 'utf8'),
      PACK_CEK_BYTES,
    ),
  );
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deviceKek, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(input.packCek), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${Buffer.concat([ciphertext, authTag]).toString('base64url')}`;
}
