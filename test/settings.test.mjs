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

// The extension pages' colours (ui/base.css): text keeps 4.5:1 (WCAG AA) on the page, the cards,
// the grey fills of segmented controls and the sidebar, in light and dark, with every accent.
test('page text colours keep 4.5:1 contrast in light and dark, with every accent', async () => {
  const { readFileSync } = await import('node:fs');
  const css = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
  const base = css('ui/base.css');
  const nav = css('ui/nav.css');
  const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const light = vars(base.slice(base.indexOf(':root{'), base.indexOf('}', base.indexOf(':root{'))));
  const darkBlock = base.slice(base.indexOf(':root[data-theme=dark]{'));
  const dark = Object.assign({}, light, vars(darkBlock.slice(0, darkBlock.indexOf('}'))));
  // The system dark theme repeats the forced one.
  const sys = base.slice(base.indexOf(':root:not([data-theme=light]){'));
  assert.deepEqual(vars(sys.slice(0, sys.indexOf('}'))), vars(darkBlock.slice(0, darkBlock.indexOf('}'))));
  const navBg = { light: nav.match(/--sl-nav-bg:(#\w+)/)[1], dark: nav.match(/data-theme=dark\]\{--sl-nav-bg:(#\w+)/)[1] };

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const over = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a));
  const rgba = (s) => s.match(/[\d.]+/g).map(Number);
  const mix = (c, p, o) => c.map((v, i) => v * p + o[i] * (1 - p));
  const lum = (c) => {
    const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  // color-mix(in srgb,var(--accent) N%,#xxx)
  const mixed = (v, accent) => {
    const m = v.match(/var\(--accent\) (\d+)%,(#\w+)\)/);
    return mix(rgb(accent), +m[1] / 100, rgb(m[2]));
  };
  const bad = [];
  for (const [theme, V] of [['light', light], ['dark', dark]]) {
    const bg2 = rgb(V.bg2);
    const grounds = { bg: rgb(V.bg), bg2, bg3: rgb(V.bg3), fill: over(rgba(V.fill), bg2), nav: rgb(navBg[theme]) };
    const need = (what, fg, on, min = 4.5) => {
      for (const [g, c] of Object.entries(on)) {
        const r = ratio(fg, c);
        if (r < min) bad.push(`${theme} ${what} on ${g}: ${r.toFixed(2)}`);
      }
    };
    need('--text2', rgb(V.text2), grounds);
    need('--text3', rgb(V.text3), { bg: grounds.bg, bg2 });
    for (const k of ['good', 'warn', 'bad']) need('--' + k, rgb(V[k]), { bg2 });
    need('--bad (a danger button)', rgb(V.bad), { bg3: grounds.bg3 });
    for (const [name, accent] of Object.entries(SL.ACCENTS)) {
      const soft = over([...rgb(accent), name === 'blue' ? rgba(V['accent-soft'])[3] : 0.16], bg2);
      need(`--link (${name})`, mixed(V.link, accent), { bg: grounds.bg, bg2, soft });
      need(`white on --accent-strong (${name})`, [255, 255, 255], { strong: mixed(V['accent-strong'], accent) });
    }
  }
  assert.deepEqual(bad, []);
});

test('a backup file never carries the keys and tokens of your own', async () => {
  const s = SL.settingsWithoutSecrets(Object.assign({}, SL.DEFAULTS, { deeplKey: 'k:fx', libreKey: 'l', ankiKey: 'a', someApiKey: 'x', githubToken: 't', clientSecret: 'c', password: 'p', targetLang: 'ja' }));
  for (const k of ['deeplKey', 'libreKey', 'ankiKey', 'someApiKey', 'githubToken', 'clientSecret', 'password']) assert.ok(!(k in s), k);
  assert.equal(s.targetLang, 'ja');
  assert.equal(s.pageLookupKey, SL.DEFAULTS.pageLookupKey, 'a modifier key is a setting, not a secret');
  assert.equal(s.keyPlayMode, SL.DEFAULTS.keyPlayMode, 'shortcuts stay');
  // Every secret the settings know of is caught.
  for (const k of Object.keys(SL.DEFAULTS)) if (/key$/i.test(k) && !/^key|LookupKey$/.test(k)) assert.ok(SL.isSecretSetting(k), k + ' would go into a backup');
  // The settings page and the popup write and restore backups through it.
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
  assert.match(src('options/options.js'), /settings: SL\.settingsWithoutSecrets\(S\)/);
  assert.match(src('options/options.js'), /await save\(SL\.settingsWithoutSecrets\(data\.settings\)\)/);
  assert.match(src('popup/popup.js'), /settings: SL\.settingsWithoutSecrets\(await SL\.getSettings\(\)\)/);
});

test('reset settings keeps your languages, level and keys, and nothing else', () => {
  const s = SL.settingsAfterReset({ targetLang: 'ja', nativeLang: 'de', knownLevel: { ja: 2 }, deeplKey: 'k:fx', ankiKey: 'a', libreUrl: 'https://l', translationMode: 'hide', subtitleScale: 1.4 });
  assert.deepEqual(s, { onboarded: true, targetLang: 'ja', nativeLang: 'de', knownLevel: { ja: 2 }, deeplKey: 'k:fx', ankiKey: 'a', libreUrl: 'https://l' });
  assert.deepEqual(SL.settingsAfterReset(undefined), { onboarded: true });
});

test('restoring a backup never loses what is newer here', () => {
  const backup = {
    'w:es': { gato: 1, perro: 2 },
    history: [{ word: 'gato', lang: 'es', at: 100 }, { word: 'casa', lang: 'es', at: 50 }],
    recent: [{ key: 'yt:a', title: 'old', at: 10 }, { key: 'yt:b', at: 5 }],
    readerTexts: [{ id: 't1', title: 'old', at: 1 }],
    activity: { '2026-01-01': { es: { watch: 30, lookups: 2 } }, '2026-01-02': { es: { watch: 5 } } },
    'seen:es': { gato: [3, 'gato'], sol: [1, 'sol'] },
    remindHour: 9,
    chromePacks: ['es'],
    syncConfig: { token: 'x' },
    ankiQueue: [1],
    deck: { c1: {} },
    bookmarks: { b: {} },
  };
  const here = {
    'w:es': { gato: 2 },
    history: [{ word: 'Gato', lang: 'es', at: 200 }],
    recent: [{ key: 'yt:a', title: 'new', at: 20 }],
    readerTexts: [{ id: 't1', title: 'new', at: 9 }, { id: 't2', at: 8 }],
    activity: { '2026-01-01': { es: { watch: 10, lookups: 7 } }, '2026-01-03': { es: { watch: 1 } } },
    'seen:es': { gato: [5, 'gato'] },
    remindHour: 20,
  };
  const out = SL.mergeRestore(backup, here);
  assert.deepEqual(out['w:es'], { gato: 2, perro: 2 }, 'a word here keeps its status, one from the backup is added');
  assert.deepEqual(out.history.map((h) => [h.word, h.at]), [['Gato', 200], ['casa', 50]]);
  assert.deepEqual(out.recent.map((r) => r.title || r.key), ['new', 'yt:b']);
  assert.deepEqual(out.readerTexts.map((t) => t.title || t.id), ['new', 't2']);
  assert.deepEqual(out.activity['2026-01-01'].es, { watch: 30, lookups: 7 }, 'the larger count of each day');
  assert.ok(out.activity['2026-01-02'] && out.activity['2026-01-03'], 'days from both');
  assert.deepEqual(out['seen:es'], { gato: [5, 'gato'], sol: [1, 'sol'] });
  assert.ok(!('remindHour' in out), 'a value here stays');
  assert.deepEqual(out.chromePacks, ['es'], 'a missing value is filled in');
  for (const k of ['syncConfig', 'ankiQueue', 'deck', 'bookmarks']) assert.ok(!(k in out), k);
});

test('the popup and the settings page leave the same things out of a backup', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
  assert.match(src('popup/popup.js'), /const notBackedUp = SL\.notBackedUp;/);
  assert.match(src('options/options.js'), /const notBackedUp = SL\.notBackedUp;/);
  assert.match(src('options/options.js'), /SL\.mergeRestore\(local, /);
  for (const k of ['syncConfig', 'syncState', 'syncSettingsTs', 'ankiQueue', 'updateCheck', 'wt:es', 'transcripts', 'tr:abc']) assert.ok(SL.notBackedUp(k), k);
  for (const k of ['w:es', 'history', 'activity', 'recent', 'readerTexts', 'deck', 'bookmarks']) assert.ok(!SL.notBackedUp(k), k);
});

test('the backup offer comes once a month, only with sync off and 100+ words', () => {
  const day = 86400000;
  const now = 100 * day;
  assert.equal(SL.backupNudgeDue({ words: 150 }, now), true);
  assert.equal(SL.backupNudgeDue({ words: 99 }, now), false, 'too few words to worry');
  assert.equal(SL.backupNudgeDue({ words: 500, syncOn: true }, now), false, 'sync keeps them');
  assert.equal(SL.backupNudgeDue({ words: 500, lastNudge: now - 10 * day }, now), false, 'offered 10 days ago');
  assert.equal(SL.backupNudgeDue({ words: 500, lastBackup: now - 29 * day }, now), false, 'a backup this month');
  assert.equal(SL.backupNudgeDue({ words: 500, lastNudge: now - 31 * day, lastBackup: now - 40 * day }, now), true);
  assert.ok(SL.notBackedUp('backupAt') && SL.notBackedUp('backupNudgeAt'));
});

// One set of settings groups: the menu's settings pages and the settings page have the same
// groups, names and order (ui/settings-schema.js), and every setting has a control on the page.
test('the settings page has a section for each settings group, and a control for each setting', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
  load('ui/settings-schema.js');
  const ids = SL.SETTINGS_SCHEMA.map((g) => g.id);
  assert.deepEqual(ids, ['language', 'video', 'play', 'lookup', 'anki', 'web', 'look', 'sync', 'keys']);
  assert.deepEqual(SL.SETTINGS_SCHEMA.map((g) => g.title), ['Language', 'Subtitles', 'Playing', 'Looking up words', 'Cards & Anki', 'Web pages & sites', 'Appearance', 'Sync, backup & help', 'Shortcuts']);
  for (const to of Object.values(SL.SETTINGS_ALIAS)) assert.ok(ids.includes(to), `alias to ${to}`);
  const html = src('options/options.html');
  const js = src('options/options.js');
  for (const id of ids) assert.match(html, new RegExp(`<section id="${id}" class="page">`), `section ${id}`);
  const keys = SL.SETTINGS_SCHEMA.flatMap((g) => g.sections.flatMap((s) => s.items)).map((i) => i.key).filter(Boolean);
  assert.ok(keys.length > 80);
  for (const k of keys) {
    const on =
      html.includes(`data-k="${k}"`) ||
      html.includes(`data-pad="${k}"`) ||
      (k.startsWith('customMode.') && html.includes(`data-cm="${k.slice(11)}"`)) ||
      (/^key[A-Z]/.test(k) && js.includes(`'${k}'`)) ||
      (k === 'playMode' && html.includes('id="modes"'));
    assert.ok(on, `${k} has no control on the settings page`);
  }
});

test('the bar buttons that can be kept on it are the same in Settings and on the video', async () => {
  const { readFileSync } = await import('node:fs');
  const player = readFileSync(new URL('../src/content/player.js', import.meta.url), 'utf8');
  const block = player.slice(player.indexOf('const MORE_ITEMS = ['), player.indexOf('const PINNABLE'));
  const pins = [...block.matchAll(/\['[^']+', '[^']+', '[^']+', '[^']*', '([^']+)'\]/g)].map((m) => m[1]);
  assert.deepEqual(SL.BAR_PINS.map((p) => p[0]), pins);
  assert.equal(SL.DEFAULTS.keyPick, 'z');
  assert.equal(SL.DEFAULTS.toneColors, true);
});
