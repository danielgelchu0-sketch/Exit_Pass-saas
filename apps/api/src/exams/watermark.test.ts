import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWatermarkToHtml,
  applyWatermarkToText,
  createWatermarkTag,
  extractWatermarkTagFromText,
} from './watermark.ts';

test('createWatermarkTag is deterministic per (userId, deviceId) and distinct across devices/users', () => {
  const tagA = createWatermarkTag('user-1', 'device-1');
  const tagASame = createWatermarkTag('user-1', 'device-1');
  const tagDiffDevice = createWatermarkTag('user-1', 'device-2');
  const tagDiffUser = createWatermarkTag('user-2', 'device-1');

  assert.equal(tagA, tagASame);
  assert.match(tagA, /^[0-9a-f]{12}$/);
  assert.notEqual(tagA, tagDiffDevice);
  assert.notEqual(tagA, tagDiffUser);
});

test('applyWatermarkToText preserves LaTeX math and Ethiopic text and round-trips extraction', () => {
  const tag = createWatermarkTag(
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
  );
  const source = 'Compute $\\int_0^1 x^2\\,dx$ (የሂሳብ ጥያቄ).';
  const watermarked = applyWatermarkToText(source, tag);

  assert.ok(watermarked.startsWith(source));
  assert.ok(watermarked.includes('$\\int_0^1 x^2\\,dx$'));
  assert.ok(watermarked.includes('የሂሳብ ጥያቄ'));
  assert.equal(extractWatermarkTagFromText(watermarked), tag);
  assert.equal(applyWatermarkToText(watermarked, tag), watermarked);
  assert.equal(extractWatermarkTagFromText(source), null);
});

test('applyWatermarkToHtml appends aria-hidden metadata span and handles null cleanly', () => {
  const tag = createWatermarkTag('user-1', 'device-1');
  assert.equal(applyWatermarkToHtml(null, tag), null);

  const html = '<p>Given <span class="ep-math-inline"><span class="katex">x</span></span></p>';
  const watermarked = applyWatermarkToHtml(html, tag);
  assert.equal(
    watermarked,
    `${html}<span class="ep-wm" aria-hidden="true" data-wm="${tag}"></span>`,
  );
  assert.equal(applyWatermarkToHtml(watermarked, tag), watermarked);
});
