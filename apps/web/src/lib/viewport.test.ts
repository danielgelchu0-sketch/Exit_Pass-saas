import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPhoneMobileUserAgent, shouldUseDesktopLayout } from './viewport.ts';

test('isPhoneMobileUserAgent detects handheld Android and iPhone browsers', () => {
  assert.equal(
    isPhoneMobileUserAgent(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    ),
    true,
  );
  assert.equal(
    isPhoneMobileUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ),
    true,
  );
  assert.equal(
    isPhoneMobileUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ),
    false,
  );
});

test('shouldUseDesktopLayout keeps phones in mobile view until Desktop site is enabled', () => {
  const androidPhoneUa =
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const chromeDesktopSiteUa =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  // Even if landscape or custom Android DPI exceeds 900px, keep mobile view by default on phone UA.
  assert.equal(shouldUseDesktopLayout({ width: 360, userAgent: androidPhoneUa }), false);
  assert.equal(shouldUseDesktopLayout({ width: 980, userAgent: androidPhoneUa }), false);

  // Tablet <= 900px stays 1-column mobile/tablet view.
  assert.equal(shouldUseDesktopLayout({ width: 768, userAgent: chromeDesktopSiteUa }), false);
  assert.equal(shouldUseDesktopLayout({ width: 900, userAgent: chromeDesktopSiteUa }), false);

  // When Desktop site is enabled in Chrome (980px + desktop UA) or on real desktop (1280px), enable 2-column layout.
  assert.equal(shouldUseDesktopLayout({ width: 980, userAgent: chromeDesktopSiteUa }), true);
  assert.equal(shouldUseDesktopLayout({ width: 1280, userAgent: chromeDesktopSiteUa }), true);
});
