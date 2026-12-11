import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentSchemaValidationError,
  renderKatexMarkdown,
  renderQuestionContentHtml,
} from './index.ts';

test('renderKatexMarkdown pre-renders inline and display math with scrollable containers', () => {
  const stem = 'Compute the sum:\n\n$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$\n\nWhere $n \\ge 1$.';
  const html = renderKatexMarkdown(stem, { path: 'question.stemMarkdown' });

  assert.ok(html.includes('<div class="ep-math-block">'));
  assert.ok(html.includes('<span class="ep-math-inline">'));
  assert.ok(html.includes('class="katex-display"'));
  assert.ok(html.includes('class="katex"'));
  assert.ok(html.includes('<p>Compute the sum:</p>'));
  assert.ok(html.includes('<p>Where <span class="ep-math-inline">'));
});

test('renderKatexMarkdown escapes raw HTML tags, preserves escaped dollar signs, and supports Ethiopic text', () => {
  const input = 'ባይናሪ ሰርች <script>alert(1)</script> costs \\$50 and runs in $O(\\log n)$.';
  const html = renderKatexMarkdown(input, { inlineContainer: true });

  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('$50'));
  assert.ok(html.includes('ባይናሪ ሰርች'));
  assert.ok(html.includes('<span class="ep-math-inline">'));
});

test('renderKatexMarkdown rejects unclosed delimiters and malformed LaTeX syntax', () => {
  assert.throws(
    () => renderKatexMarkdown('Unclosed $x + 1', { path: 'question.stemMarkdown' }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.path === 'question.stemMarkdown' && i.code === 'INVALID_FORMAT'),
  );

  assert.throws(
    () => renderKatexMarkdown('$$\\frac{1}{$$', { path: 'question.stemMarkdown' }),
    (err: unknown) =>
      err instanceof ContentSchemaValidationError &&
      err.issues.some((i) => i.path === 'question.stemMarkdown' && i.code === 'INVALID_FORMAT'),
  );
});

test('renderQuestionContentHtml renders stem, inline options, and rationale together', () => {
  const rendered = renderQuestionContentHtml({
    stemMarkdown: 'Solve $x^2 = 9$.',
    options: [
      { optionIndex: 0, bodyMarkdown: '$x = \\pm 3$' },
      { optionIndex: 1, bodyMarkdown: '$x = 9$' },
    ],
    rationaleMarkdown: 'Taking the square root gives $x = \\pm 3$.',
  });

  assert.ok(rendered.stemRenderedHtml.includes('class="katex"'));
  assert.ok(rendered.optionRenderedHtmlByIndex.get(0)?.includes('<span class="ep-math-inline">'));
  assert.equal(rendered.optionRenderedHtmlByIndex.get(0)?.startsWith('<p>'), false);
  assert.ok(rendered.rationaleHtml.includes('class="katex"'));
});
