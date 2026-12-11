import { createHash } from 'node:crypto';

const WATERMARK_SENTINEL = '\u2060';
const ZERO_BIT_CHAR = '\u200B';
const ONE_BIT_CHAR = '\u200C';
const WATERMARK_TAG_HEX_LENGTH = 12;
const WATERMARK_BIT_LENGTH = WATERMARK_TAG_HEX_LENGTH * 4;
const WATERMARK_EXTRACT_REGEX = new RegExp(
  `${WATERMARK_SENTINEL}([${ZERO_BIT_CHAR}${ONE_BIT_CHAR}]{${WATERMARK_BIT_LENGTH}})${WATERMARK_SENTINEL}`,
);

/**
 * Derive a deterministic 12-hex-character forensic watermark tag bound to `(userId, deviceId)`.
 */
export function createWatermarkTag(userId: string, deviceId: string): string {
  return createHash('sha256')
    .update(`${userId}:${deviceId}`)
    .digest('hex')
    .slice(0, WATERMARK_TAG_HEX_LENGTH);
}

/** Encode a 12-hex-character watermark tag into a zero-width Unicode marker sequence. */
export function encodeZeroWidthWatermark(tag: string): string {
  if (!/^[0-9a-f]{12}$/i.test(tag)) {
    throw new Error('Watermark tag must be a 12-character hex string');
  }
  const bits: string[] = [];
  for (const hexChar of tag.toLowerCase()) {
    const nibble = Number.parseInt(hexChar, 16);
    for (let shift = 3; shift >= 0; shift -= 1) {
      bits.push(((nibble >> shift) & 1) === 1 ? ONE_BIT_CHAR : ZERO_BIT_CHAR);
    }
  }
  return `${WATERMARK_SENTINEL}${bits.join('')}${WATERMARK_SENTINEL}`;
}

/**
 * Embed a deterministic non-printing watermark at the end of Markdown/plain text without
 * altering inline `$...$` LaTeX delimiters or Ethiopic script characters.
 */
export function applyWatermarkToText(text: string, tag: string): string {
  if (WATERMARK_EXTRACT_REGEX.test(text)) {
    return text;
  }
  return `${text}${encodeZeroWidthWatermark(tag)}`;
}

/**
 * Embed an accessible (`aria-hidden="true"`), zero-layout-shift watermark element into
 * pre-rendered KaTeX HTML.
 */
export function applyWatermarkToHtml(html: string | null, tag: string): string | null {
  if (html === null) {
    return null;
  }
  if (!/^[0-9a-f]{12}$/i.test(tag)) {
    throw new Error('Watermark tag must be a 12-character hex string');
  }
  const normalizedTag = tag.toLowerCase();
  const marker = `<span class="ep-wm" aria-hidden="true" data-wm="${normalizedTag}"></span>`;
  if (html.includes(marker)) {
    return html;
  }
  return `${html}${marker}`;
}

/** Extract and decode a forensic watermark tag from copied/leaked text, or `null` if absent. */
export function extractWatermarkTagFromText(text: string): string | null {
  const match = WATERMARK_EXTRACT_REGEX.exec(text);
  const bitString = match?.[1];
  if (bitString === undefined) {
    return null;
  }

  let hex = '';
  for (let i = 0; i < bitString.length; i += 4) {
    let nibble = 0;
    for (let j = 0; j < 4; j += 1) {
      nibble = (nibble << 1) | (bitString[i + j] === ONE_BIT_CHAR ? 1 : 0);
    }
    hex += nibble.toString(16);
  }
  return hex;
}
