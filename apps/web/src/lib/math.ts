export type ResolvedMathContent =
  | { readonly mode: 'html'; readonly html: string }
  | { readonly mode: 'text'; readonly text: string };

/** Resolve pre-rendered KaTeX HTML if present, otherwise fall back safely to plain text. */
export function resolveMathContent(
  renderedHtml: string | null | undefined,
  fallbackText: string,
): ResolvedMathContent {
  if (typeof renderedHtml === 'string' && renderedHtml.trim().length > 0) {
    return { mode: 'html', html: renderedHtml };
  }
  return { mode: 'text', text: fallbackText };
}
