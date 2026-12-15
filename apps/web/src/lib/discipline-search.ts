export interface SearchableDiscipline {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

interface ScoredItem<T> {
  readonly item: T;
  readonly score: number;
}

const STOP_WORDS = new Set(['and', 'of', 'the', 'in', 'for']);

/** Normalize user query or department label into lowercase space-separated words. */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(normalized: string): readonly string[] {
  if (normalized.length === 0) return [];
  return normalized.split(/\s+/).filter((token) => token.length > 0);
}

function buildAcronym(words: readonly string[]): string {
  return words
    .filter((word) => !STOP_WORDS.has(word))
    .map((word) => word[0] ?? '')
    .join('');
}

function compactSubsequencePenalty(needle: string, haystack: string): number | null {
  let needleIdx = 0;
  let firstMatch = -1;
  let lastMatch = -1;

  for (let i = 0; i < haystack.length && needleIdx < needle.length; i += 1) {
    if (haystack[i] === needle[needleIdx]) {
      if (firstMatch === -1) {
        firstMatch = i;
      }
      lastMatch = i;
      needleIdx += 1;
    }
  }

  if (needleIdx < needle.length || firstMatch === -1 || lastMatch === -1) {
    return null;
  }

  const span = lastMatch - firstMatch + 1;
  const extraChars = span - needle.length;
  // Reject very sparse accidental matches on long department names.
  if (extraChars > needle.length * 4) {
    return null;
  }
  return Math.min(extraChars, 100);
}

/**
 * Compute relevance score (> 0 when matched, 0 when unmatched) for a department search query.
 */
export function scoreDisciplineMatch(item: SearchableDiscipline, rawQuery: string): number {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (normalizedQuery.length === 0) {
    return 1;
  }

  const normalizedName = normalizeSearchText(item.name);
  const normalizedCode = normalizeSearchText(item.code.replace(/_/g, ' '));
  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  const compactName = normalizedName.replace(/\s+/g, '');
  const compactCode = normalizedCode.replace(/\s+/g, '');

  if (
    normalizedName === normalizedQuery ||
    normalizedCode === normalizedQuery ||
    compactName === compactQuery ||
    compactCode === compactQuery
  ) {
    return 1000;
  }

  if (normalizedName.startsWith(normalizedQuery) || compactCode.startsWith(compactQuery)) {
    return 850;
  }

  const nameWords = tokenize(normalizedName);
  const acronym = buildAcronym(nameWords);
  if (acronym.length >= 2 && acronym.startsWith(compactQuery)) {
    return 760;
  }

  for (let i = 0; i < nameWords.length; i += 1) {
    const word = nameWords[i];
    if (word !== undefined && word.startsWith(normalizedQuery)) {
      return i === 0 ? 720 : Math.max(620, 700 - i * 15);
    }
  }

  const queryTokens = tokenize(normalizedQuery);
  if (queryTokens.length > 1) {
    const allWordPrefixes = queryTokens.every(
      (token) => nameWords.some((word) => word.startsWith(token)) || compactCode.includes(token),
    );
    if (allWordPrefixes) {
      return 540 + queryTokens.length * 10;
    }

    const allSubstrings = queryTokens.every(
      (token) => normalizedName.includes(token) || normalizedCode.includes(token),
    );
    if (allSubstrings) {
      return 420 + queryTokens.length * 10;
    }
  }

  const nameSubIdx = normalizedName.indexOf(normalizedQuery);
  if (nameSubIdx !== -1) {
    return 340 - Math.min(nameSubIdx, 90);
  }

  const codeSubIdx = normalizedCode.indexOf(normalizedQuery);
  if (codeSubIdx !== -1) {
    return 310 - Math.min(codeSubIdx, 90);
  }

  if (compactQuery.length >= 3) {
    const penalty = compactSubsequencePenalty(compactQuery, compactName);
    if (penalty !== null) {
      return 180 - penalty;
    }
  }

  return 0;
}

/**
 * Search and rank departments by match relevance (exact -> prefix -> acronym -> word/token -> substring -> fuzzy),
 * breaking ties alphabetically. Returns all items sorted alphabetically when the query is empty.
 */
export function searchAndRankDisciplines<T extends SearchableDiscipline>(
  items: readonly T[],
  rawQuery: string,
): readonly T[] {
  if (normalizeSearchText(rawQuery).length === 0) {
    return [...items].sort((a, b) => a.name.localeCompare(b.name));
  }

  const scored: ScoredItem<T>[] = [];
  for (const item of items) {
    const score = scoreDisciplineMatch(item, rawQuery);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.item.name.localeCompare(b.item.name);
  });

  return scored.map((entry) => entry.item);
}
