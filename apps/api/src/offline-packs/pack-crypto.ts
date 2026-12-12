import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

export const EPPK_MAGIC = Buffer.from('EPPK', 'ascii');
export const EPPK_FORMAT_VERSION = 1;
export const AES_GCM_IV_BYTES = 12;
export const AES_GCM_TAG_BYTES = 16;
export const PACK_CEK_BYTES = 32;
export const DEVICE_KEK_SALT = 'exit-pass-device-kek-v1';
export const MAX_OFFLINE_PACK_BYTES = 15 * 1024 * 1024;

export interface PackCekIdentity {
  readonly packId: string;
  readonly disciplineId: string;
  readonly packVersion: number;
}

export interface OfflinePackBlueprintModulePayload {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface OfflinePackBlueprintPayload {
  readonly id: string;
  readonly versionNumber: number;
  readonly modules: readonly OfflinePackBlueprintModulePayload[];
}

export interface OfflinePackMockExamPayload {
  readonly id: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionCount: number;
  readonly items: readonly {
    readonly questionId: string;
    readonly sortOrder: number;
  }[];
}

export interface OfflinePackQuestionOptionPayload {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect: boolean;
}

export interface OfflinePackQuestionExplanationPayload {
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
}

export interface OfflinePackQuestionPayload {
  readonly id: string;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly options: readonly OfflinePackQuestionOptionPayload[];
  readonly explanation: OfflinePackQuestionExplanationPayload | null;
}

export interface OfflinePackPlaintextPayload {
  readonly formatVersion: 1;
  readonly packId: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly packVersion: number;
  readonly builtAt: string;
  readonly blueprint: OfflinePackBlueprintPayload | null;
  readonly mockExams: readonly OfflinePackMockExamPayload[];
  readonly questions: readonly OfflinePackQuestionPayload[];
}

export interface DeviceKeyWrapInput {
  readonly packCek: Buffer;
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}

export interface DeviceKeyUnwrapInput {
  readonly wrappedCek: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}

/** Compute lowercase SHA-256 hex digest of a binary buffer. */
export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function buildPackAad(identity: PackCekIdentity): Buffer {
  return Buffer.from(`${identity.packId}:${identity.disciplineId}:${identity.packVersion}`, 'utf8');
}

function buildDeviceWrapContext(input: {
  readonly userId: string;
  readonly deviceId: string;
  readonly packId: string;
  readonly expiresAt: string;
}): string {
  return `${input.userId}:${input.deviceId}:${input.packId}:${input.expiresAt}`;
}

/**
 * Derive a deterministic 256-bit Content Encryption Key (CEK) for an immutable pack version
 * from the server's master key without storing raw CEKs in PostgreSQL.
 */
export function derivePackCek(masterKey: string, identity: PackCekIdentity): Buffer {
  const trimmedKey = masterKey.trim();
  if (trimmedKey.length === 0) {
    throw new Error('offlinePackMasterKey must not be empty');
  }
  const info = `exit-pass-offline-pack-v1:${identity.disciplineId}:${identity.packVersion}`;
  const derived = hkdfSync(
    'sha256',
    Buffer.from(trimmedKey, 'utf8'),
    Buffer.from(identity.packId, 'utf8'),
    Buffer.from(info, 'utf8'),
    PACK_CEK_BYTES,
  );
  return Buffer.from(derived);
}

/**
 * Serialize, gzip-compress, and encrypt an offline study pack using AES-256-GCM into the
 * `EPPK` v1 binary envelope (`[magic:4][version:1][iv:12][ciphertext][tag:16]`).
 */
export function encryptOfflinePackPayload(
  payload: OfflinePackPlaintextPayload,
  packCek: Buffer,
): Buffer {
  if (packCek.length !== PACK_CEK_BYTES) {
    throw new Error(`packCek must be ${PACK_CEK_BYTES} bytes`);
  }

  const jsonBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const compressed = gzipSync(jsonBytes, { level: 9 });
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const aad = buildPackAad({
    packId: payload.packId,
    disciplineId: payload.disciplineId,
    packVersion: payload.packVersion,
  });

  const cipher = createCipheriv('aes-256-gcm', packCek, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.allocUnsafe(EPPK_MAGIC.length + 1);
  EPPK_MAGIC.copy(header, 0);
  header.writeUInt8(EPPK_FORMAT_VERSION, EPPK_MAGIC.length);

  return Buffer.concat([header, iv, ciphertext, authTag]);
}

/** Decrypt and decompress an `EPPK` v1 binary offline pack envelope using its 256-bit CEK. */
export function decryptOfflinePackPayload(
  encryptedBlob: Buffer,
  packCek: Buffer,
  identity: PackCekIdentity,
): OfflinePackPlaintextPayload {
  if (packCek.length !== PACK_CEK_BYTES) {
    throw new Error(`packCek must be ${PACK_CEK_BYTES} bytes`);
  }
  const minLength = EPPK_MAGIC.length + 1 + AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES;
  if (encryptedBlob.length < minLength) {
    throw new Error('Invalid encrypted offline pack: truncated envelope');
  }
  if (!encryptedBlob.subarray(0, EPPK_MAGIC.length).equals(EPPK_MAGIC)) {
    throw new Error('Invalid encrypted offline pack: bad magic header');
  }
  const formatVersion = encryptedBlob.readUInt8(EPPK_MAGIC.length);
  if (formatVersion !== EPPK_FORMAT_VERSION) {
    throw new Error(`Unsupported encrypted offline pack format version: ${formatVersion}`);
  }

  const ivStart = EPPK_MAGIC.length + 1;
  const ivEnd = ivStart + AES_GCM_IV_BYTES;
  const tagStart = encryptedBlob.length - AES_GCM_TAG_BYTES;

  const iv = encryptedBlob.subarray(ivStart, ivEnd);
  const ciphertext = encryptedBlob.subarray(ivEnd, tagStart);
  const authTag = encryptedBlob.subarray(tagStart);

  const decipher = createDecipheriv('aes-256-gcm', packCek, iv);
  decipher.setAAD(buildPackAad(identity));
  decipher.setAuthTag(authTag);

  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const jsonBytes = gunzipSync(compressed);
  return JSON.parse(jsonBytes.toString('utf8')) as OfflinePackPlaintextPayload;
}

function deriveDeviceKek(input: {
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}): Buffer {
  const fingerprint = input.deviceFingerprint.trim();
  if (fingerprint.length === 0) {
    throw new Error('deviceFingerprint must not be empty');
  }
  const context = buildDeviceWrapContext(input);
  const derived = hkdfSync(
    'sha256',
    Buffer.from(fingerprint, 'utf8'),
    Buffer.from(DEVICE_KEK_SALT, 'utf8'),
    Buffer.from(context, 'utf8'),
    PACK_CEK_BYTES,
  );
  return Buffer.from(derived);
}

/**
 * Wrap a 256-bit pack CEK for a specific `(userId, deviceId, packId, expiresAt)` lease using
 * AES-256-GCM with an HKDF key derived from the registered device fingerprint (WebCrypto-compatible).
 */
export function wrapCekForDevice(input: DeviceKeyWrapInput): string {
  if (input.packCek.length !== PACK_CEK_BYTES) {
    throw new Error(`packCek must be ${PACK_CEK_BYTES} bytes`);
  }
  const deviceKek = deriveDeviceKek(input);
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const aad = Buffer.from(buildDeviceWrapContext(input), 'utf8');

  const cipher = createCipheriv('aes-256-gcm', deviceKek, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(input.packCek), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const ciphertextPlusTag = Buffer.concat([ciphertext, authTag]);

  return `v1.${iv.toString('base64url')}.${ciphertextPlusTag.toString('base64url')}`;
}

/** Unwrap a device-bound `wrappedCek` string back into the 256-bit pack CEK. */
export function unwrapCekForDevice(input: DeviceKeyUnwrapInput): Buffer {
  const parts = input.wrappedCek.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Invalid wrappedCek format');
  }
  const iv = Buffer.from(parts[1] ?? '', 'base64url');
  const ciphertextPlusTag = Buffer.from(parts[2] ?? '', 'base64url');
  if (iv.length !== AES_GCM_IV_BYTES || ciphertextPlusTag.length < AES_GCM_TAG_BYTES) {
    throw new Error('Invalid wrappedCek payload length');
  }

  const ciphertext = ciphertextPlusTag.subarray(0, ciphertextPlusTag.length - AES_GCM_TAG_BYTES);
  const authTag = ciphertextPlusTag.subarray(ciphertextPlusTag.length - AES_GCM_TAG_BYTES);

  const deviceKek = deriveDeviceKek(input);
  const decipher = createDecipheriv('aes-256-gcm', deviceKek, iv);
  decipher.setAAD(Buffer.from(buildDeviceWrapContext(input), 'utf8'));
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
