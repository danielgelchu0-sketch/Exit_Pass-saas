import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUPPORT_TELEGRAM_HANDLE,
  detectDefaultDataSaver,
  getTelegramHandle,
  getTelegramSupportUrl,
} from './support.ts';

test('getTelegramHandle and getTelegramSupportUrl normalize handles and fall back to Exit_pass', () => {
  assert.equal(getTelegramHandle(undefined), DEFAULT_SUPPORT_TELEGRAM_HANDLE);
  assert.equal(getTelegramHandle('   '), 'Exit_pass');
  assert.equal(getTelegramHandle('@Exit_pass'), 'Exit_pass');
  assert.equal(getTelegramHandle('@@CustomSupport'), 'CustomSupport');
  assert.equal(getTelegramSupportUrl('@Exit_pass'), 'https://t.me/Exit_pass');
  assert.equal(getTelegramSupportUrl('ExitPassTeam'), 'https://t.me/ExitPassTeam');
});

test('detectDefaultDataSaver returns true only when navigator.connection.saveData is true', () => {
  assert.equal(detectDefaultDataSaver(undefined), false);
  assert.equal(detectDefaultDataSaver({}), false);
  assert.equal(detectDefaultDataSaver({ connection: { saveData: false } }), false);
  assert.equal(detectDefaultDataSaver({ connection: { saveData: true } }), true);
});
