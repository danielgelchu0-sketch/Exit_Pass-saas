import {
  etbToMinor,
  formatAddisAbabaDateTime,
  formatEtb,
  formatGeezDateLabel,
  minorToEtbString,
  splitVatInclusiveMinor,
} from '@exit-pass/shared';
import type { AdminBulkImportQuestionItem, LicenceStatus, OrderStatus } from './api-client.ts';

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

export interface QuestionOptionDraft {
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly isCorrect: boolean;
}

/** Return 4 blank multiple-choice option drafts (`A`–`D`), defaulting `A` as correct. */
export function createDefaultOptionDrafts(): readonly QuestionOptionDraft[] {
  return [
    { optionIndex: 0, label: 'A', bodyMarkdown: '', isCorrect: true },
    { optionIndex: 1, label: 'B', bodyMarkdown: '', isCorrect: false },
    { optionIndex: 2, label: 'C', bodyMarkdown: '', isCorrect: false },
    { optionIndex: 3, label: 'D', bodyMarkdown: '', isCorrect: false },
  ];
}

/** Validate a single question draft before submitting to `/v1/admin/questions`. */
export function validateQuestionDraft(input: {
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly stemMarkdown: string;
  readonly provenanceNote: string;
  readonly licenceStatus: LicenceStatus;
  readonly mediaObjectKey: string;
  readonly mediaAltText: string;
  readonly options: readonly QuestionOptionDraft[];
  readonly rationaleMarkdown: string;
  readonly publishNow: boolean;
}): string | null {
  if (!input.disciplineId.trim()) return 'Select a discipline.';
  if (!input.blueprintModuleId.trim()) return 'Select a blueprint topic module.';
  if (!input.stemMarkdown.trim()) return 'Question stem is required.';
  if (!input.provenanceNote.trim()) return 'Provenance / source note is required.';
  if (input.mediaObjectKey.trim() && !input.mediaAltText.trim()) {
    return 'Media alt text is required when a media object key is set.';
  }
  if (input.options.length < 2) return 'Add at least 2 answer options.';
  let correctCount = 0;
  for (let i = 0; i < input.options.length; i += 1) {
    const opt = input.options[i];
    if (opt === undefined) continue;
    if (!opt.label.trim()) return `Option #${i + 1} needs a label.`;
    if (!opt.bodyMarkdown.trim()) return `Option ${opt.label} needs option text.`;
    if (opt.isCorrect) correctCount += 1;
  }
  if (correctCount !== 1) return 'Select exactly 1 correct option.';
  if (!input.rationaleMarkdown.trim()) return 'Explanation rationale is required.';
  if (
    input.publishNow &&
    input.licenceStatus !== 'ORIGINAL_OWNED' &&
    input.licenceStatus !== 'LICENSED_PARTNER'
  ) {
    return 'Only ORIGINAL_OWNED or LICENSED_PARTNER questions can be published immediately.';
  }
  return null;
}

/**
 * Parse a bulk JSON import string (`[...]` or `{ "questions": [...] }`) into typed items
 * for `POST /v1/admin/questions/import`.
 */
export function parseBulkQuestionImportJson(
  rawJson: string,
): readonly AdminBulkImportQuestionItem[] {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    throw new Error('Paste or load a JSON array (or { "questions": [...] } object) to import.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('Invalid JSON syntax. Check brackets, quotes, and commas.');
  }

  let itemsRaw: unknown;
  if (Array.isArray(parsed)) {
    itemsRaw = parsed;
  } else if (
    typeof parsed === 'object' &&
    parsed !== null &&
    Array.isArray((parsed as Record<string, unknown>)['questions'])
  ) {
    itemsRaw = (parsed as Record<string, unknown>)['questions'];
  } else {
    throw new Error('JSON must be an array of questions or an object with a "questions" array.');
  }

  if (!Array.isArray(itemsRaw) || itemsRaw.length === 0) {
    throw new Error('The "questions" array must contain at least 1 question.');
  }

  return itemsRaw.map((item, idx) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error(`questions[${idx}] must be a JSON object.`);
    }
    return item as AdminBulkImportQuestionItem;
  });
}

/** Format an admin re-verify outcome into a concise operator status message. */
export function formatAdminReverifyNotice(result: {
  readonly orderStatus: OrderStatus;
  readonly outcome: string;
  readonly txRef: string | null;
}): string {
  const refSuffix = result.txRef !== null ? ` (${result.txRef})` : '';
  switch (result.outcome) {
    case 'activated':
      return `Chapa verified payment${refSuffix}. Order is PAID and Season Pass is now ACTIVE.`;
    case 'already_settled':
    case 'already_processed':
      return `Order is already settled as ${result.orderStatus}${refSuffix}. No changes made.`;
    case 'disputed':
      return `Chapa reported an amount/currency mismatch${refSuffix}. Order flagged DISPUTED.`;
    case 'failed':
      return `Chapa reported payment failure${refSuffix}. Order marked FAILED.`;
    case 'pending':
      return `Chapa still reports payment pending${refSuffix}.`;
    case 'verification_deferred':
      return `Chapa has not registered ${result.txRef ?? 'this transaction'} yet. Retry shortly.`;
    case 'no_payment_attempts':
      return 'Order has no Chapa payment attempt yet.';
    case 'no_initiated_payment':
      return `Order has no pending Chapa attempt to verify (current status: ${result.orderStatus}).`;
    default:
      return `Order verification checked${refSuffix}: ${result.orderStatus}.`;
  }
}

export { formatEtb, minorToEtbString };
