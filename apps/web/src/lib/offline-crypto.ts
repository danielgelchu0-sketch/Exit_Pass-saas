export const EPPK_MAGIC_BYTES = [0x45, 0x50, 0x50, 0x4b] as const; // 'EPPK'
export const EPPK_FORMAT_VERSION = 1;
export const AES_GCM_IV_BYTES = 12;
export const AES_GCM_TAG_BYTES = 16;
export const PACK_CEK_BYTES = 32;
export const DEVICE_KEK_SALT = 'exit-pass-device-kek-v1';

export interface OfflinePackBlueprintModule {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface OfflinePackBlueprint {
  readonly id: string;
  readonly versionNumber: number;
  readonly modules: readonly OfflinePackBlueprintModule[];
}

export interface OfflinePackMockExam {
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

export interface OfflinePackQuestionOption {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect: boolean;
}

export interface OfflinePackQuestionExplanation {
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
}

export interface OfflinePackQuestion {
  readonly id: string;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly options: readonly OfflinePackQuestionOption[];
  readonly explanation: OfflinePackQuestionExplanation | null;
}

export interface OfflinePackPlaintext {
  readonly formatVersion: 1;
  readonly packId: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly packVersion: number;
  readonly builtAt: string;
  readonly blueprint: OfflinePackBlueprint | null;
  readonly mockExams: readonly OfflinePackMockExam[];
  readonly questions: readonly OfflinePackQuestion[];
}

export interface UnwrapPackCekInput {
  readonly wrappedCek: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}

export interface DecryptPackIdentity {
  readonly packId: string;
  readonly disciplineId: string;
  readonly packVersion: number;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function decodeBase64Url(segment: string): Uint8Array {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    throw new Error('WebCrypto API is unavailable in this environment');
  }
  return globalThis.crypto.subtle;
}

function buildDeviceWrapContext(input: {
  readonly userId: string;
  readonly deviceId: string;
  readonly packId: string;
  readonly expiresAt: string;
}): string {
  return `${input.userId}:${input.deviceId}:${input.packId}:${input.expiresAt}`;
}

/** Compute lowercase SHA-256 hex digest of a binary blob using WebCrypto. */
export async function computeSha256Hex(data: Uint8Array): Promise<string> {
  const subtle = getSubtleCrypto();
  const digest = await subtle.digest('SHA-256', toArrayBuffer(data));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function deriveDeviceKek(input: {
  readonly userId: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly packId: string;
  readonly expiresAt: string;
}): Promise<CryptoKey> {
  const fingerprint = input.deviceFingerprint.trim();
  if (fingerprint.length === 0) {
    throw new Error('deviceFingerprint must not be empty');
  }

  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(fingerprint)),
    'HKDF',
    false,
    ['deriveKey'],
  );

  const context = buildDeviceWrapContext(input);
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(encoder.encode(DEVICE_KEK_SALT)),
      info: toArrayBuffer(encoder.encode(context)),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
}

/**
 * Unwrap a server-issued `wrappedCek` (`v1.<iv>.<ciphertext+tag>`) into the raw 256-bit pack CEK
 * in volatile JS memory using HKDF-SHA256 + AES-256-GCM.
 */
export async function unwrapPackCek(input: UnwrapPackCekInput): Promise<Uint8Array> {
  const parts = input.wrappedCek.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Invalid wrappedCek format');
  }

  const ivSegment = parts[1] ?? '';
  const payloadSegment = parts[2] ?? '';
  const iv = decodeBase64Url(ivSegment);
  const ciphertextPlusTag = decodeBase64Url(payloadSegment);

  if (iv.byteLength !== AES_GCM_IV_BYTES || ciphertextPlusTag.byteLength < AES_GCM_TAG_BYTES) {
    throw new Error('Invalid wrappedCek payload length');
  }

  const deviceKek = await deriveDeviceKek(input);
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const aad = encoder.encode(buildDeviceWrapContext(input));

  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: AES_GCM_TAG_BYTES * 8,
    },
    deviceKek,
    toArrayBuffer(ciphertextPlusTag),
  );

  const cek = new Uint8Array(plainBuffer);
  if (cek.byteLength !== PACK_CEK_BYTES) {
    throw new Error('Unwrapped pack CEK has invalid length');
  }
  return cek;
}

async function gunzipToUtf8(compressed: Uint8Array): Promise<string> {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([toArrayBuffer(compressed)])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  throw new Error('Gzip decompression is unavailable in this environment');
}

/**
 * Decrypt and decompress an `EPPK` v1 encrypted offline pack blob in volatile JS memory.
 * Never persists plaintext answers or explanations to disk/IndexedDB.
 */
export async function decryptOfflinePackBlob(
  encryptedBlob: Uint8Array,
  packCek: Uint8Array,
  identity: DecryptPackIdentity,
): Promise<OfflinePackPlaintext> {
  if (packCek.byteLength !== PACK_CEK_BYTES) {
    throw new Error(`packCek must be ${PACK_CEK_BYTES} bytes`);
  }

  const headerBytes = EPPK_MAGIC_BYTES.length + 1;
  const minLength = headerBytes + AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES;
  if (encryptedBlob.byteLength < minLength) {
    throw new Error('Invalid encrypted offline pack: truncated envelope');
  }

  for (let i = 0; i < EPPK_MAGIC_BYTES.length; i += 1) {
    if (encryptedBlob[i] !== EPPK_MAGIC_BYTES[i]) {
      throw new Error('Invalid encrypted offline pack: bad magic header');
    }
  }

  const formatVersion = encryptedBlob[EPPK_MAGIC_BYTES.length];
  if (formatVersion !== EPPK_FORMAT_VERSION) {
    throw new Error(`Unsupported encrypted offline pack format version: ${String(formatVersion)}`);
  }

  const ivStart = headerBytes;
  const ivEnd = ivStart + AES_GCM_IV_BYTES;
  const iv = encryptedBlob.subarray(ivStart, ivEnd);
  const ciphertextPlusTag = encryptedBlob.subarray(ivEnd);

  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const aad = encoder.encode(`${identity.packId}:${identity.disciplineId}:${identity.packVersion}`);

  const aesKey = await subtle.importKey('raw', toArrayBuffer(packCek), 'AES-GCM', false, [
    'decrypt',
  ]);
  const compressedBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: AES_GCM_TAG_BYTES * 8,
    },
    aesKey,
    toArrayBuffer(ciphertextPlusTag),
  );

  const jsonText = await gunzipToUtf8(new Uint8Array(compressedBuffer));
  const parsed = JSON.parse(jsonText) as OfflinePackPlaintext;
  if (
    parsed.formatVersion !== 1 ||
    parsed.packId !== identity.packId ||
    parsed.disciplineId !== identity.disciplineId ||
    parsed.packVersion !== identity.packVersion
  ) {
    throw new Error('Decrypted offline pack identity mismatch');
  }
  return parsed;
}
