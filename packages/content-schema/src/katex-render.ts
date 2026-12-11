import katex from 'katex';
import { ContentSchemaValidationError } from './errors.ts';

export interface RenderKatexOptions {
  readonly path?: string | undefined;
  readonly inlineContainer?: boolean | undefined;
}

export interface RenderedQuestionContent {
  readonly stemRenderedHtml: string;
  readonly optionRenderedHtmlByIndex: ReadonlyMap<number, string>;
  readonly rationaleHtml: string;
}

type Segment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'inline-math'; readonly expr: string }
  | { readonly kind: 'display-math'; readonly expr: string };

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function tokenizeMarkdownWithMath(input: string, path: string): readonly Segment[] {
  const segments: Segment[] = [];
  let textBuffer = '';
  let i = 0;

  const flushText = (): void => {
    if (textBuffer.length > 0) {
      segments.push({ kind: 'text', value: textBuffer });
      textBuffer = '';
    }
  };

  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\' && input[i + 1] === '$') {
      textBuffer += '$';
      i += 2;
      continue;
    }

    if (ch === '$' && input[i + 1] === '$') {
      flushText();
      const start = i + 2;
      let end = start;
      let foundClose = false;
      while (end < input.length) {
        if (input[end] === '\\' && input[end + 1] === '$') {
          end += 2;
          continue;
        }
        if (input[end] === '$' && input[end + 1] === '$') {
          foundClose = true;
          break;
        }
        end += 1;
      }

      if (!foundClose) {
        throw new ContentSchemaValidationError('Unclosed display math delimiter', [
          {
            path,
            code: 'INVALID_FORMAT',
            message: `${path} has an unclosed $$ display math delimiter`,
          },
        ]);
      }

      const expr = input.slice(start, end).trim();
      if (expr.length === 0) {
        throw new ContentSchemaValidationError('Empty display math expression', [
          {
            path,
            code: 'INVALID_FORMAT',
            message: `${path} contains an empty $$...$$ math expression`,
          },
        ]);
      }

      segments.push({ kind: 'display-math', expr });
      i = end + 2;
      continue;
    }

    if (ch === '$') {
      flushText();
      const start = i + 1;
      let end = start;
      let foundClose = false;
      while (end < input.length) {
        if (input[end] === '\\' && input[end + 1] === '$') {
          end += 2;
          continue;
        }
        if (input[end] === '\n' && input[end + 1] === '\n') {
          break;
        }
        if (input[end] === '$') {
          foundClose = true;
          break;
        }
        end += 1;
      }

      if (!foundClose) {
        throw new ContentSchemaValidationError('Unclosed inline math delimiter', [
          {
            path,
            code: 'INVALID_FORMAT',
            message: `${path} has an unclosed $ math delimiter (use \\$ for a literal dollar sign)`,
          },
        ]);
      }

      const expr = input.slice(start, end).trim();
      if (expr.length === 0) {
        throw new ContentSchemaValidationError('Empty inline math expression', [
          {
            path,
            code: 'INVALID_FORMAT',
            message: `${path} contains an empty $...$ math expression`,
          },
        ]);
      }

      segments.push({ kind: 'inline-math', expr });
      i = end + 1;
      continue;
    }

    textBuffer += ch ?? '';
    i += 1;
  }

  flushText();
  return segments;
}

function renderLatexExpression(expr: string, displayMode: boolean, path: string): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'Invalid LaTeX syntax';
    throw new ContentSchemaValidationError(`Invalid KaTeX expression in ${path}: ${detail}`, [
      {
        path,
        code: 'INVALID_FORMAT',
        message: detail,
      },
    ]);
  }
}

function renderInlineTextChunk(text: string): string {
  return escapeHtml(text).replaceAll('\r\n', '\n').replaceAll('\n', '<br />');
}

/**
 * Pre-render Markdown text containing `$...$` inline and `$$...$$` display LaTeX math into
 * sanitized, CLS-free static KaTeX HTML for storage in `stem_rendered_html`, `body_rendered_html`,
 * and `rationale_html`.
 */
export function renderKatexMarkdown(markdown: string, options: RenderKatexOptions = {}): string {
  const path = options.path ?? 'content';
  const normalized = markdown.replaceAll('\r\n', '\n');
  const segments = tokenizeMarkdownWithMath(normalized, path);

  if (options.inlineContainer === true) {
    return segments
      .map((seg) => {
        if (seg.kind === 'text') {
          return renderInlineTextChunk(seg.value);
        }
        if (seg.kind === 'inline-math') {
          const html = renderLatexExpression(seg.expr, false, path);
          return `<span class="ep-math-inline">${html}</span>`;
        }
        const html = renderLatexExpression(seg.expr, true, path);
        return `<div class="ep-math-block">${html}</div>`;
      })
      .join('');
  }

  const blocks: string[] = [];
  let inlineParts: string[] = [];

  const flushParagraph = (): void => {
    const joined = inlineParts.join('').trim();
    inlineParts = [];
    if (joined.length > 0) {
      blocks.push(`<p>${joined}</p>`);
    }
  };

  for (const seg of segments) {
    if (seg.kind === 'display-math') {
      flushParagraph();
      const html = renderLatexExpression(seg.expr, true, path);
      blocks.push(`<div class="ep-math-block">${html}</div>`);
      continue;
    }

    if (seg.kind === 'inline-math') {
      const html = renderLatexExpression(seg.expr, false, path);
      inlineParts.push(`<span class="ep-math-inline">${html}</span>`);
      continue;
    }

    const paragraphs = seg.value.split(/\n{2,}/);
    paragraphs.forEach((para, idx) => {
      if (idx > 0) {
        flushParagraph();
      }
      if (para.length > 0) {
        inlineParts.push(renderInlineTextChunk(para));
      }
    });
  }

  flushParagraph();
  return blocks.join('');
}

/** Pre-render stem, all options, and explanation rationale for a question in one pass. */
export function renderQuestionContentHtml(input: {
  readonly stemMarkdown: string;
  readonly options: readonly { readonly optionIndex: number; readonly bodyMarkdown: string }[];
  readonly rationaleMarkdown: string;
}): RenderedQuestionContent {
  const stemRenderedHtml = renderKatexMarkdown(input.stemMarkdown, {
    path: 'question.stemMarkdown',
  });
  const optionRenderedHtmlByIndex = new Map<number, string>();
  for (let i = 0; i < input.options.length; i += 1) {
    const opt = input.options[i];
    if (opt === undefined) continue;
    optionRenderedHtmlByIndex.set(
      opt.optionIndex,
      renderKatexMarkdown(opt.bodyMarkdown, {
        path: `question.options[${i}].bodyMarkdown`,
        inlineContainer: true,
      }),
    );
  }
  const rationaleHtml = renderKatexMarkdown(input.rationaleMarkdown, {
    path: 'question.explanation.rationaleMarkdown',
  });

  return {
    stemRenderedHtml,
    optionRenderedHtmlByIndex,
    rationaleHtml,
  };
}
