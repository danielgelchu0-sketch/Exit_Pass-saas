import {
  etbToMinor,
  formatAddisAbabaDateTime,
  formatEtb,
  formatGeezDateLabel,
  minorToEtbString,
  splitVatInclusiveMinor,
} from '@exit-pass/shared';

const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const LOCAL_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/;

/** Return true when the signed-in user role may operate the single-owner admin console. */
export function isAdminRole(role: string | undefined | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'OPS_ADMIN';
}

/**
 * Convert an ISO-8601 UTC timestamp into `YYYY-MM-DDTHH:mm` in Africa/Addis_Ababa (UTC+3)
 * for `<input type="datetime-local">`.
 */
export function utcIsoToAddisInputValue(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const addisShifted = new Date(parsed.getTime() + ADDIS_OFFSET_MS);
  const year = addisShifted.getUTCFullYear();
  const month = String(addisShifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(addisShifted.getUTCDate()).padStart(2, '0');
  const hour = String(addisShifted.getUTCHours()).padStart(2, '0');
  const minute = String(addisShifted.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/**
 * Convert an Africa/Addis_Ababa `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`)
 * into an explicit ISO-8601 `+03:00` timestamp string.
 */
export function addisInputValueToIsoOffset(localValue: string, fieldLabel = 'Date & time'): string {
  const trimmed = localValue.trim();
  const match = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (match === null) {
    throw new Error(`${fieldLabel} must be a valid date and time`);
  }
  const datePart = match[1];
  const hmPart = match[2];
  const secPart = match[3] ?? '00';
  const iso = `${datePart}T${hmPart}:${secPart}+03:00`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${fieldLabel} is not a valid calendar date`);
  }
  return iso;
}

/** Format a UTC timestamp in Africa/Addis_Ababa (EAT) with compact Ge'ez secondary label. */
export function formatAddisWithGeez(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return `${formatAddisAbabaDateTime(parsed)} (${formatGeezDateLabel(parsed)})`;
}

export interface BlueprintModuleDraft {
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string;
  readonly weightPercent: number;
}

/** Sum integer weights across blueprint module drafts. */
export function sumBlueprintWeights(
  modules: ReadonlyArray<{ readonly weightPercent: number }>,
): number {
  let total = 0;
  for (const mod of modules) {
    if (Number.isFinite(mod.weightPercent)) {
      total += mod.weightPercent;
    }
  }
  return total;
}

/** Validate blueprint modules client-side before submitting (non-empty, unique codes, 100% sum). */
export function validateBlueprintDrafts(modules: readonly BlueprintModuleDraft[]): string | null {
  if (modules.length === 0) {
    return 'Add at least one topic module.';
  }
  const seen = new Set<string>();
  let total = 0;
  for (let i = 0; i < modules.length; i += 1) {
    const mod = modules[i];
    if (mod === undefined) continue;
    const code = mod.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,40}$/.test(code)) {
      return `Topic #${i + 1} code must be 2–40 characters (A-Z, 0-9, _, -).`;
    }
    if (seen.has(code)) {
      return `Duplicate topic code "${code}".`;
    }
    seen.add(code);
    if (mod.title.trim().length === 0) {
      return `Topic #${i + 1} needs a title.`;
    }
    if (!Number.isInteger(mod.weightPercent) || mod.weightPercent < 1 || mod.weightPercent > 100) {
      return `Topic "${code}" weight must be a whole number from 1 to 100.`;
    }
    total += mod.weightPercent;
  }
  if (total !== 100) {
    return `Topic weights must total exactly 100% (currently ${total}%).`;
  }
  return null;
}

export interface ParsedEtbPriceDraft {
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
}

/**
 * Parse decimal ETB string inputs (e.g. "299.00") into exact integer santim without floats.
 * When `isTaxInclusive` is true and `taxEtb` is blank, computes the 15% VAT component.
 */
export function parseEtbPriceDraft(input: {
  readonly amountEtb: string;
  readonly taxEtb?: string | undefined;
  readonly isTaxInclusive: boolean;
}): ParsedEtbPriceDraft {
  let amountMinor: number;
  try {
    amountMinor = etbToMinor(input.amountEtb);
  } catch {
    throw new Error('Enter a valid ETB price (e.g. 299 or 299.00).');
  }
  if (amountMinor <= 0) {
    throw new Error('Price must be greater than 0.00 ETB.');
  }

  let taxMinor: number;
  const trimmedTax = (input.taxEtb ?? '').trim();
  if (trimmedTax.length === 0) {
    taxMinor = input.isTaxInclusive ? splitVatInclusiveMinor(amountMinor, 1500).taxMinor : 0;
  } else {
    try {
      taxMinor = etbToMinor(trimmedTax);
    } catch {
      throw new Error('Enter a valid ETB tax amount (e.g. 39.00).');
    }
  }

  if (input.isTaxInclusive && taxMinor > amountMinor) {
    throw new Error('Tax amount cannot exceed the VAT-inclusive total price.');
  }

  return {
    amountMinor,
    taxMinor,
    isTaxInclusive: input.isTaxInclusive,
  };
}

export { formatEtb, minorToEtbString };
