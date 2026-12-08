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

test('shortcut defaults are unique, and single keys or Modifier+Key combos', () => {
  const keys = Object.entries(SL.DEFAULTS).filter(([k]) => /^key[A-Z]/.test(k)).map(([, v]) => v).filter(Boolean);
  assert.equal(new Set(keys.map((k) => k.toLowerCase())).size, keys.length);
  keys.forEach((k) => assert.match(k, /^(?:(?:Shift|Alt|Ctrl|Meta)\+)*(?:[a-z0-9]|Arrow(?:Left|Right|Up|Down)|[A-Z])$/));
  for (const fixed of ['1', '2', '3', '4', 'u', 't', 'k', 'i']) assert.ok(!keys.includes(fixed), fixed + ' is a fixed status key');
});

test('default shortcuts leave YouTube’s own player keys alone (J/L ±10 s, K and Space play, M mute, F full screen)', () => {
  const keys = Object.entries(SL.DEFAULTS).filter(([k]) => /^key[A-Z]/.test(k)).map(([, v]) => String(v).toLowerCase());
  for (const yt of ['j', 'l', 'k', 'm', 'f', ' ']) assert.ok(!keys.includes(yt), `the default ${yt} belongs to YouTube`);
});

test('every shortcut setting is listed in the video sheet, the options page and synced', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
  const player = src('content/player.js');
  const list = player.slice(player.indexOf('keyList() {'), player.indexOf('renderKeys() {'));
  const options = src('options/options.js');
  const sync = src('bg/sync.js');
  const keys = Object.keys(SL.DEFAULTS).filter((k) => /^key[A-Z]/.test(k) && SL.DEFAULTS[k]);
  assert.ok(keys.length > 15);
  for (const k of keys) {
    assert.ok(list.includes('S.' + k), `${k} is missing from the shortcuts in the video sheet`);
    assert.ok(options.includes(`'${k}'`), `${k} is missing from the options page`);
    assert.ok(sync.includes(`'${k}'`), `${k} is not synced`);
  }
});
