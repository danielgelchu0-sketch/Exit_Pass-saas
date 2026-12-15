import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAY_TWA_SESSION_KEY, resolvePlayTwaMode, type TwaStorageLike } from './twa.ts';

function createMemoryStorage(initial: Record<string, string> = {}): TwaStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

test('resolvePlayTwaMode detects TWA launch params and persists across navigation', () => {
  const storage = createMemoryStorage();

  assert.equal(resolvePlayTwaMode({ search: '', referrer: '', storage }), false);
  assert.equal(resolvePlayTwaMode({ search: '?source=twa', referrer: '', storage }), true);
  assert.equal(storage.getItem(PLAY_TWA_SESSION_KEY), '1');

  // Subsequent SPA route without query param stays in Companion Mode
  assert.equal(resolvePlayTwaMode({ search: '', referrer: '', storage }), true);

  // Explicit web override clears TWA flag
  assert.equal(resolvePlayTwaMode({ search: '?source=web', referrer: '', storage }), false);
  assert.equal(storage.getItem(PLAY_TWA_SESSION_KEY), null);
});

test('resolvePlayTwaMode detects android-app referrer and env flag', () => {
  const storage = createMemoryStorage();
  assert.equal(
    resolvePlayTwaMode({
      search: '',
      referrer: 'android-app://et.exitpass.app/',
      storage,
    }),
    true,
  );
  assert.equal(
    resolvePlayTwaMode({
      search: '',
      referrer: '',
      storage: createMemoryStorage(),
      envFlag: 'true',
    }),
    true,
  );
});
