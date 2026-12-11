import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveMathContent } from './math.ts';

test('resolveMathContent prefers pre-rendered KaTeX HTML and falls back safely to text', () => {
  const withHtml = resolveMathContent('<p><span class="katex">x</span></p>', 'x');
  assert.deepEqual(withHtml, {
    mode: 'html',
    html: '<p><span class="katex">x</span></p>',
  });

  assert.deepEqual(resolveMathContent(null, 'Fallback stem'), {
    mode: 'text',
    text: 'Fallback stem',
  });
  assert.deepEqual(resolveMathContent('   ', 'Fallback stem'), {
    mode: 'text',
    text: 'Fallback stem',
  });
});
