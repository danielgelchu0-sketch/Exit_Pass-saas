import { createHash, randomBytes } from 'node:crypto';

const UNAMBIGUOUS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeSeatCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashSeatCode(raw: string): string {
  return createHash('sha256').update(normalizeSeatCode(raw)).digest('hex');
}

export function generatePlainSeatCode(): string {
  const chars: string[] = [];
  const bytes = randomBytes(8);
  for (let i = 0; i < 8; i += 1) {
    const byte = bytes[i] ?? 0;
    chars.push(UNAMBIGUOUS.charAt(byte % UNAMBIGUOUS.length));
  }
  const code = chars.join('');
  return `EP-${code.slice(0, 4)}-${code.slice(4)}`;
}
