import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadDataSaverOverride,
  resolveEffectiveDataSaver,
  resolveQuestionMediaUrl,
  saveDataSaverOverride,
  shouldLoadMediaImage,
  type StorageLike,
} from './data-saver.ts';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('resolveEffectiveDataSaver auto-enables when navigator.connection.saveData is true', () => {
  const autoEnabled = resolveEffectiveDataSaver({
    profilePref: false,
    localOverride: null,
    navigatorLike: { connection: { saveData: true } },
  });
  assert.deepEqual(autoEnabled, { enabled: true, source: 'browser-save-data' });

  const defaultOff = resolveEffectiveDataSaver({
    profilePref: false,
    localOverride: null,
    navigatorLike: { connection: { saveData: false } },
  });
  assert.deepEqual(defaultOff, { enabled: false, source: 'default' });
});

test('resolveEffectiveDataSaver honors saved profile preference and manual override in both directions', () => {
  assert.deepEqual(
    resolveEffectiveDataSaver({
      profilePref: true,
      localOverride: null,
      navigatorLike: { connection: { saveData: false } },
    }),
    { enabled: true, source: 'profile' },
  );

  // Manual override OFF beats navigator.connection.saveData === true (NFR-012 manual override).
  assert.deepEqual(
    resolveEffectiveDataSaver({
      profilePref: false,
      localOverride: false,
      navigatorLike: { connection: { saveData: true } },
    }),
    { enabled: false, source: 'manual-override' },
  );

  // Manual override ON beats profilePref === false and saveData === false.
  assert.deepEqual(
    resolveEffectiveDataSaver({
      profilePref: false,
      localOverride: true,
      navigatorLike: { connection: { saveData: false } },
    }),
    { enabled: true, source: 'manual-override' },
  );
});

test('loadDataSaverOverride and saveDataSaverOverride persist and clear per-user overrides', () => {
  const storage = createMemoryStorage();
  assert.equal(loadDataSaverOverride('user-1', storage), null);

  saveDataSaverOverride('user-1', true, storage);
  assert.equal(loadDataSaverOverride('user-1', storage), true);
  assert.equal(loadDataSaverOverride('user-2', storage), null);

  saveDataSaverOverride('user-1', false, storage);
  assert.equal(loadDataSaverOverride('user-1', storage), false);

  saveDataSaverOverride('user-1', null, storage);
  assert.equal(loadDataSaverOverride('user-1', storage), null);
});

test('shouldLoadMediaImage blocks image fetch when Data-Saver is active until Load image is tapped', () => {
  assert.equal(
    shouldLoadMediaImage({
      dataSaverActive: true,
      mediaObjectKey: 'diagrams/ecg-1.png',
      loadedMediaKeys: {},
    }),
    false,
  );

  assert.equal(
    shouldLoadMediaImage({
      dataSaverActive: true,
      mediaObjectKey: 'diagrams/ecg-1.png',
      loadedMediaKeys: { 'diagrams/other.png': true },
    }),
    false,
  );

  assert.equal(
    shouldLoadMediaImage({
      dataSaverActive: true,
      mediaObjectKey: 'diagrams/ecg-1.png',
      loadedMediaKeys: { 'diagrams/ecg-1.png': true },
    }),
    true,
  );

  assert.equal(
    shouldLoadMediaImage({
      dataSaverActive: false,
      mediaObjectKey: 'diagrams/ecg-1.png',
      loadedMediaKeys: {},
    }),
    true,
  );

  assert.equal(
    shouldLoadMediaImage({
      dataSaverActive: false,
      mediaObjectKey: null,
      loadedMediaKeys: {},
    }),
    false,
  );
});

test('resolveQuestionMediaUrl resolves safe relative/CDN URLs and rejects unsafe schemes or traversal', () => {
  assert.equal(resolveQuestionMediaUrl(null), null);
  assert.equal(resolveQuestionMediaUrl('   '), null);
  assert.equal(
    resolveQuestionMediaUrl('diagrams/heart-anatomy.png'),
    '/media/diagrams/heart-anatomy.png',
  );
  assert.equal(
    resolveQuestionMediaUrl('diagrams/heart-anatomy.png', 'https://cdn.example.et/assets/'),
    'https://cdn.example.et/assets/diagrams/heart-anatomy.png',
  );
  assert.equal(resolveQuestionMediaUrl('/static/chart.webp'), '/static/chart.webp');
  assert.equal(
    resolveQuestionMediaUrl('https://cdn.example.et/diagram.png'),
    'https://cdn.example.et/diagram.png',
  );

  assert.equal(resolveQuestionMediaUrl('../secrets.png'), null);
  assert.equal(resolveQuestionMediaUrl('diagrams\\win.png'), null);
  assert.equal(resolveQuestionMediaUrl('//evil.example/a.png'), null);
  assert.equal(resolveQuestionMediaUrl('javascript:alert(1)'), null);
  assert.equal(resolveQuestionMediaUrl('data:image/svg+xml,<svg></svg>'), null);
});
