export const ADDIS_ABABA_TIME_ZONE = 'Africa/Addis_Ababa' as const;

const ETHIOPIC_EPOCH_JDN_OFFSET = 1723856;

const ETHIOPIAN_MONTH_NAMES: readonly string[] = [
  'Meskerem',
  'Tikimt',
  'Hidar',
  'Tahsas',
  'Tir',
  'Yekatit',
  'Megabit',
  'Miazia',
  'Ginbot',
  'Sene',
  'Hamle',
  'Nehase',
  'Pagume',
];

export interface GregorianYmd {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface EthiopianDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly monthName: string;
}

const ADDIS_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: ADDIS_ABABA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ADDIS_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: ADDIS_ABABA_TIME_ZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

const ADDIS_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: ADDIS_ABABA_TIME_ZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function assertValidDate(date: Date): void {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new RangeError('Invalid Date');
  }
}

/** Extract Gregorian year, month (1-12), and day (1-31) in Africa/Addis_Ababa (EAT, UTC+3). */
export function getAddisAbabaYmd(date: Date): GregorianYmd {
  assertValidDate(date);
  const parts = ADDIS_DATE_PARTS_FORMATTER.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  return { year, month, day };
}

/** Format a UTC Date as a primary Gregorian date in Africa/Addis_Ababa (e.g. "Dec 10, 2026"). */
export function formatAddisAbabaDate(date: Date): string {
  assertValidDate(date);
  return ADDIS_DATE_FORMATTER.format(date);
}

/** Format a UTC Date as date + time in Africa/Addis_Ababa with EAT label. */
export function formatAddisAbabaDateTime(date: Date): string {
  assertValidDate(date);
  return `${ADDIS_DATETIME_FORMATTER.format(date)} EAT`;
}

/** Convert a UTC Date (using its Africa/Addis_Ababa calendar day) to an Ethiopian (Ge'ez) date. */
export function toEthiopianDate(date: Date): EthiopianDate {
  const { year, month, day } = getAddisAbabaYmd(date);

  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const jdn =
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045;

  const r = (jdn - ETHIOPIC_EPOCH_JDN_OFFSET) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);

  const ethYear =
    4 * Math.floor((jdn - ETHIOPIC_EPOCH_JDN_OFFSET) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const ethMonth = Math.floor(n / 30) + 1;
  const ethDay = (n % 30) + 1;
  const monthName = ETHIOPIAN_MONTH_NAMES[ethMonth - 1];
  if (monthName === undefined) {
    throw new RangeError(`Unexpected Ethiopian month index: ${ethMonth}`);
  }

  return {
    year: ethYear,
    month: ethMonth,
    day: ethDay,
    monthName,
  };
}

/** Format secondary Ethiopian (Ge'ez) calendar label (e.g. "Tahsas 1, 2019 E.C."). */
export function formatGeezDateLabel(date: Date): string {
  const eth = toEthiopianDate(date);
  return `${eth.monthName} ${eth.day}, ${eth.year} E.C.`;
}
