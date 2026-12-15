import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { AppError } from '@exit-pass/shared';

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const SCRYPT_KEY_LEN = 64;
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const HASH_PREFIX = 'scrypt';

async function deriveScryptKey(
  password: string,
  saltHex: string,
  costN: number,
  blockSizeR: number,
  parallelizationP: number,
  keyLen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      Buffer.from(saltHex, 'hex'),
      keyLen,
      { N: costN, r: blockSizeR, p: parallelizationP },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

/**
 * Validates that a user-supplied password meets length and non-blank requirements.
 */
export function validatePasswordInput(rawPassword: string): string {
  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      { minLength: MIN_PASSWORD_LENGTH },
    );
  }
  if (rawPassword.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`,
      { maxLength: MAX_PASSWORD_LENGTH },
    );
  }
  if (rawPassword.trim().length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Password cannot be only spaces.');
  }
  return rawPassword;
}

/**
 * Hashes a plaintext password using scrypt with a random 16-byte salt.
 */
export async function hashPassword(rawPassword: string): Promise<string> {
  const validated = validatePasswordInput(rawPassword);
  const saltHex = randomBytes(16).toString('hex');
  const derivedKey = await deriveScryptKey(
    validated,
    saltHex,
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    SCRYPT_KEY_LEN,
  );
  return `${HASH_PREFIX}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${derivedKey.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 */
export async function verifyPassword(rawPassword: string, storedHash: string): Promise<boolean> {
  if (rawPassword.length === 0 || rawPassword.length > MAX_PASSWORD_LENGTH) {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 6) {
    return false;
  }

  const [prefix, nRaw, rRaw, pRaw, saltHex, hashHex] = parts;
  if (
    prefix !== HASH_PREFIX ||
    nRaw === undefined ||
    rRaw === undefined ||
    pRaw === undefined ||
    saltHex === undefined ||
    hashHex === undefined
  ) {
    return false;
  }

  const costN = Number.parseInt(nRaw, 10);
  const blockSizeR = Number.parseInt(rRaw, 10);
  const parallelizationP = Number.parseInt(pRaw, 10);
  if (
    !Number.isSafeInteger(costN) ||
    !Number.isSafeInteger(blockSizeR) ||
    !Number.isSafeInteger(parallelizationP) ||
    costN < 1024 ||
    blockSizeR < 1 ||
    parallelizationP < 1 ||
    saltHex.length !== 32 ||
    !/^[0-9a-f]+$/i.test(saltHex) ||
    hashHex.length === 0 ||
    hashHex.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(hashHex)
  ) {
    return false;
  }

  const expectedBuffer = Buffer.from(hashHex, 'hex');
  const actualBuffer = await deriveScryptKey(
    rawPassword,
    saltHex,
    costN,
    blockSizeR,
    parallelizationP,
    expectedBuffer.length,
  );

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
