import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadStoredTheme, resolveInitialTheme, saveStoredTheme } from './theme.ts';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length(): number {
      return data.size;
    },
    clear(): void {
      data.clear();
    },
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    key(index: number): string | null {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string): void {
      data.delete(key);
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

test('resolveInitialTheme respects saved preference over system color scheme', () => {
  const storage = createMemoryStorage();
  assert.equal(resolveInitialTheme({ storage, prefersDark: false }), 'light');
  assert.equal(resolveInitialTheme({ storage, prefersDark: true }), 'dark');

  saveStoredTheme('dark', storage);
  assert.equal(loadStoredTheme(storage), 'dark');
  assert.equal(resolveInitialTheme({ storage, prefersDark: false }), 'dark');

  saveStoredTheme('light', storage);
  assert.equal(resolveInitialTheme({ storage, prefersDark: true }), 'light');
});

test('loadStoredTheme ignores unexpected values safely', () => {
  const storage = createMemoryStorage();
  storage.setItem('exitpass.theme.v1', 'neon');
  assert.equal(loadStoredTheme(storage), null);
});
