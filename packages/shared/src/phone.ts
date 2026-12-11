/** Strict E.164 pattern for Ethiopian mobile numbers (+2519XXXXXXXX or +2517XXXXXXXX). */
export const ETHIOPIAN_E164_PATTERN = /^\+251[79]\d{8}$/;

const SEPARATORS_PATTERN = /[\s\-().]+/g;
const LOCAL_MOBILE_BODY = /^([79]\d{8})$/;

/**
 * Normalize an Ethiopian mobile phone number into strict E.164 (`+2519XXXXXXXX` or `+2517XXXXXXXX`).
 * Accepts `+251...`, `00251...`, `251...`, `09...`/`07...`, and `9...`/`7...` with optional spacing/hyphens.
 * Returns `null` if the input is not a valid Ethiopian mobile number.
 */
export function normalizeEthiopianPhone(raw: string): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const cleaned = raw.trim().replace(SEPARATORS_PATTERN, '');
  if (cleaned.length === 0) {
    return null;
  }

  let nationalNumber: string;
  if (cleaned.startsWith('+251')) {
    nationalNumber = cleaned.slice(4);
  } else if (cleaned.startsWith('+')) {
    return null;
  } else if (cleaned.startsWith('00251')) {
    nationalNumber = cleaned.slice(5);
  } else if (cleaned.startsWith('251')) {
    nationalNumber = cleaned.slice(3);
  } else if (cleaned.startsWith('0')) {
    nationalNumber = cleaned.slice(1);
  } else {
    nationalNumber = cleaned;
  }

  if (!LOCAL_MOBILE_BODY.test(nationalNumber)) {
    return null;
  }

  return `+251${nationalNumber}`;
}

/** Check whether a string is already a canonical Ethiopian mobile E.164 number. */
export function isValidEthiopianE164(value: string): boolean {
  return ETHIOPIAN_E164_PATTERN.test(value);
}
