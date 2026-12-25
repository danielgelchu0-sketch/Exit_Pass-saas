export const PAYMENT_NOT_LIVE_YET_MESSAGE = 'Full Exam Access payments are not available yet.';

const PLACEHOLDER_CHAPA_SECRET_KEY_MARKERS = [
  'placeholder',
  'changeme',
  'change_me',
  'replace_me',
  'your_chapa_secret_key',
  'your_secret_key',
  'xxxxxxxx',
] as const;

export function isPaymentsLaunchingSoon(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase();
  return value === 'true' || value === '1' || value === 'yes' || value === 'on';
}

export function isPlaceholderChapaSecretKey(secretKey: string | undefined): boolean {
  if (secretKey === undefined) {
    return true;
  }
  const trimmed = secretKey.trim();
  if (trimmed.length === 0) {
    return true;
  }
  if (/^<.*>$/.test(trimmed)) {
    return true;
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === 'chapa_secret_key' || normalized === 'chapa-secret-key') {
    return true;
  }
  return PLACEHOLDER_CHAPA_SECRET_KEY_MARKERS.some((marker) => normalized.includes(marker));
}

export function isPaymentsLive(options: {
  readonly chapaSecretKey: string | undefined;
  readonly paymentsLaunchingSoon: boolean;
}): boolean {
  return !isPlaceholderChapaSecretKey(options.chapaSecretKey) && !options.paymentsLaunchingSoon;
}
