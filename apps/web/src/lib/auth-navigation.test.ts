import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePostAuthRoute } from './auth-navigation.ts';

test('new accounts finish department setup before returning to checkout', () => {
  assert.equal(
    resolvePostAuthRoute({ hasDiscipline: false, returnToCheckout: true }),
    'onboarding',
  );
});

test('sign-in returns to checkout only when the user chose a paid plan before authentication', () => {
  assert.equal(resolvePostAuthRoute({ hasDiscipline: true, returnToCheckout: true }), 'checkout');
  assert.equal(resolvePostAuthRoute({ hasDiscipline: true, returnToCheckout: false }), 'home');
});
