import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// Minimal chrome.storage.sync mock.
const store = {};
globalThis.chrome = {
  storage: {
    sync: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) },
    onChanged: { addListener() {} },
  },
};
const SL = load('shared/langs.js', 'shared/settings.js');

test('settings store only what differs from defaults', async () => {
  const s = await SL.setSettings({ targetLang: 'ja', autoPause: true });
  assert.equal(s.targetLang, 'ja');
  assert.equal(s.autoPause, true);
  assert.deepEqual(Object.keys(store.settings).sort(), ['autoPause', 'targetLang'].concat(SL.DEFAULTS.nativeLang !== 'en' ? ['nativeLang'] : []).filter((k) => k in store.settings).sort());
  const back = await SL.getSettings();
  assert.equal(back.translationMode, 'show');
});

test('every built-in Anki field has a known source', () => {
  for (const [, src] of SL.ANKI_SOURCES) assert.ok(src in SL.SOURCE_LABELS, src);
});

test('shortcut defaults are unique single keys', () => {
  const keys = Object.entries(SL.DEFAULTS).filter(([k]) => /^key[A-Z]/.test(k)).map(([, v]) => v);
  assert.equal(new Set(keys).size, keys.length);
  keys.forEach((k) => assert.equal(k.length, 1));
});
