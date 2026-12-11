export const CURRENCY_ETB = 'ETB' as const;
export const SANTIM_PER_ETB = 100 as const;

/** Integer ETB minor units (santim: 100 = 1.00 ETB). */
export type EtbMinor = number;

export interface VatBreakdown {
  readonly netMinor: EtbMinor;
  readonly taxMinor: EtbMinor;
  readonly totalMinor: EtbMinor;
}

/** Validate that a monetary value is a non-negative safe integer in santim. */
export function assertMinorUnits(amountMinor: number, fieldName = 'amountMinor'): EtbMinor {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError(`${fieldName} must be a non-negative safe integer (santim)`);
  }
  return amountMinor;
}

/**
 * Convert whole ETB integer or decimal string (max 2 fractional digits) to integer santim
 * without floating-point arithmetic.
 */
export function etbToMinor(value: number | string): EtbMinor {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(
        'Numeric ETB input must be a non-negative safe integer; pass strings for decimals',
      );
    }
    return assertMinorUnits(value * SANTIM_PER_ETB, 'etbToMinor');
  }

  const trimmed = value.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (match === null) {
    throw new RangeError(`Invalid ETB decimal string: "${value}"`);
  }

  const wholePart = match[1] ?? '0';
  const fracPart = (match[2] ?? '').padEnd(2, '0');
  const total = Number(wholePart) * SANTIM_PER_ETB + Number(fracPart);
  return assertMinorUnits(total, 'etbToMinor');
}

/** Format integer santim as an exact decimal ETB string (e.g. 29900 -> "299.00"). */
export function minorToEtbString(amountMinor: EtbMinor): string {
  const valid = assertMinorUnits(amountMinor);
  const whole = Math.floor(valid / SANTIM_PER_ETB);
  const frac = valid % SANTIM_PER_ETB;
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

/** Format integer santim for learner-facing ETB display (e.g. 29900 -> "299.00 ETB"). */
export function formatEtb(amountMinor: EtbMinor): string {
  return `${minorToEtbString(amountMinor)} ${CURRENCY_ETB}`;
}

/** Add two non-negative minor-unit amounts safely. */
export function addMinor(leftMinor: EtbMinor, rightMinor: EtbMinor): EtbMinor {
  const left = assertMinorUnits(leftMinor, 'leftMinor');
  const right = assertMinorUnits(rightMinor, 'rightMinor');
  return assertMinorUnits(left + right, 'sum');
}

/** Multiply a minor-unit price by a non-negative integer quantity. */
export function multiplyMinor(unitAmountMinor: EtbMinor, quantity: number): EtbMinor {
  const unit = assertMinorUnits(unitAmountMinor, 'unitAmountMinor');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError('quantity must be a non-negative safe integer');
  }
  return assertMinorUnits(unit * quantity, 'total');
}

/**
 * Split a VAT-inclusive minor-unit amount into integer net + tax components.
 * Uses integer half-up rounding and guarantees netMinor + taxMinor === totalMinor.
 * Default Ethiopian VAT rate is 15% (1500 basis points).
 */
export function splitVatInclusiveMinor(totalMinor: EtbMinor, vatRateBps = 1500): VatBreakdown {
  const total = assertMinorUnits(totalMinor, 'totalMinor');
  if (!Number.isSafeInteger(vatRateBps) || vatRateBps < 0 || vatRateBps > 10_000) {
    throw new RangeError('vatRateBps must be an integer between 0 and 10000');
  }

  const denom = 10_000 + vatRateBps;
  const netMinor = Math.floor((total * 10_000 + Math.floor(denom / 2)) / denom);
  const taxMinor = total - netMinor;

  return {
    netMinor,
    taxMinor,
    totalMinor: total,
  };
}
