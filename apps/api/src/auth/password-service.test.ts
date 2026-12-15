import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  validatePasswordInput,
  verifyPassword,
} from './password-service.ts';

test('validatePasswordInput accepts valid length passwords and rejects invalid ones', () => {
  assert.equal(validatePasswordInput('pass1234'), 'pass1234');
  assert.equal(
    validatePasswordInput('x'.repeat(MAX_PASSWORD_LENGTH)),
    'x'.repeat(MAX_PASSWORD_LENGTH),
  );

  assert.throws(
    () => validatePasswordInput('1234567'),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'VALIDATION_ERROR' &&
      error.message.includes(String(MIN_PASSWORD_LENGTH)),
  );

  assert.throws(
    () => validatePasswordInput(' '.repeat(8)),
    (error: unknown) => error instanceof AppError && error.code === 'VALIDATION_ERROR',
  );

  assert.throws(
    () => validatePasswordInput('x'.repeat(MAX_PASSWORD_LENGTH + 1)),
    (error: unknown) => error instanceof AppError && error.code === 'VALIDATION_ERROR',
  );
});

test('hashPassword creates unique salted scrypt hashes and verifies accurately', async () => {
  const hashA = await hashPassword('Haramaya@2026');
  const hashB = await hashPassword('Haramaya@2026');

  assert.ok(hashA.startsWith('scrypt$'));
  assert.notEqual(hashA, hashB);
  assert.equal(await verifyPassword('Haramaya@2026', hashA), true);
  assert.equal(await verifyPassword('Haramaya@2026', hashB), true);
  assert.equal(await verifyPassword('WrongPass@2026', hashA), false);
});

test('verifyPassword safely rejects malformed or tampered hashes', async () => {
  const hash = await hashPassword('StrongPass1!');
  const tampered = `${hash.slice(0, -1)}${hash.endsWith('0') ? '1' : '0'}`;

  assert.equal(await verifyPassword('StrongPass1!', tampered), false);
  assert.equal(await verifyPassword('StrongPass1!', 'not-a-hash'), false);
  assert.equal(await verifyPassword('StrongPass1!', 'scrypt$16384$8$1$short$abcd'), false);
  assert.equal(await verifyPassword('', hash), false);
});
