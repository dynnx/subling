import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// ---------- fake browser storage + runtime ----------
function area(name, listeners) {
  const data = {};
  return {
    data,
    async get(k) {
      if (k == null) return structuredClone(data);
      const keys = Array.isArray(k) ? k : [k];
      const out = {};
      for (const key of keys) if (key in data) out[key] = structuredClone(data[key]);
      return out;
    },
    async getKeys() {
      return Object.keys(data);
    },
    async set(o) {
      const changes = {};
      for (const [k, v] of Object.entries(o)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      for (const l of listeners) l(changes, name);
    },
    async remove(k) {
      const changes = {};
      for (const key of Array.isArray(k) ? k : [k]) {
        if (key in data) changes[key] = { oldValue: data[key] };
        delete data[key];
      }
      for (const l of listeners) l(changes, name);
    },
  };
}
const listeners = [];
const msgHandlers = [];
const alarms = {};
globalThis.chrome = {
  storage: { local: area('local', listeners), sync: area('sync', listeners), onChanged: { addListener: (f) => listeners.push(f) } },
  runtime: { onMessage: { addListener: (f) => msgHandlers.push(f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} }, getURL: (x) => x },
  alarms: { get: async (n) => alarms[n], create: (n, o) => (alarms[n] = Object.assign({ name: n }, o)), onAlarm: { addListener() {} } },
  action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
  tabs: {},
};
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/sync.js', 'bg/background.js');
const { merge, canon, normalize, wordsFromStorage, portable, settingsPatch } = SL.sync;
const local = chrome.storage.local.data;

function send(type, data) {
  return new Promise((resolve) => {
    const h = msgHandlers[0];
    h(Object.assign({ type }, data), {}, resolve);
  });
}
const settle = () => new Promise((r) => setTimeout(r, 20));

// ---------- merge ----------
test('words: larger ts wins, ties go to the higher status', () => {
  const a = { words: { es: { perro: [2, 10], gato: [1, 5], casa: [1, 7] } } };
  const b = { words: { es: { perro: [1, 9], gato: [3, 6], casa: [2, 7] }, fr: { chat: [2, 1] } } };
  const m = merge(a, b, 1e12);
  assert.deepEqual(m.words.es, { perro: [2, 10], gato: [3, 6], casa: [2, 7] });
  assert.deepEqual(m.words.fr, { chat: [2, 1] });
});

test('words: a newer removal (status 0) beats an older status, an older one does not', () => {
  const a = { words: { es: { perro: [0, 20], gato: [0, 1] } } };
  const b = { words: { es: { perro: [2, 10], gato: [2, 5] } } };
  const m = merge(a, b, 1e12);
  assert.deepEqual(m.words.es.perro, [0, 20]);
  assert.deepEqual(m.words.es.gato, [2, 5]);
  const { w, wt } = SL.sync.wordsToStorage(m.words.es);
  assert.deepEqual(w, { gato: 2 });
  assert.deepEqual(wt, { perro: 20, gato: 5 });
});

test('settings: larger _ts wins as a whole; ties keep the remote copy', () => {
  const l = { settings: { _ts: 5, targetLang: 'ja' } };
  const r = { settings: { _ts: 3, targetLang: 'es', nativeLang: 'de' } };
  assert.equal(merge(l, r).settings.targetLang, 'ja');
  assert.equal(merge(l, r).settings._ts, 5);
  assert.equal(merge({ settings: { _ts: 3, targetLang: 'fr' } }, r).settings.targetLang, 'es');
  assert.equal(merge({ settings: { _ts: 1, targetLang: 'fr' } }, { settings: null }).settings.targetLang, 'fr');
});

test('cards: union by id, minus sentCards, old ones dropped', () => {
  const now = 100 * 86400000;
  const a = { cards: [{ id: 'a', ts: now - 1, note: {} }, { id: 'b', ts: now - 2, note: {} }], sentCards: { b: now - 3 } };
  const b = { cards: [{ id: 'a', ts: now - 1, note: {} }, { id: 'c', ts: now - 5, note: {} }, { id: 'old', ts: now - 40 * 86400000, note: {} }], sentCards: { gone: now - 31 * 86400000 } };
  const m = merge(a, b, now);
  assert.deepEqual(m.cards.map((c) => c.id).sort(), ['a', 'c']);
  assert.deepEqual(Object.keys(m.sentCards), ['b']);
});

test('merge is idempotent and order-insensitive for words and cards', () => {
  const a = { words: { es: { x: [1, 3], y: [2, 2] } }, cards: [{ id: '1', ts: 9, note: {} }], settings: { _ts: 2, targetLang: 'es' } };
  const b = { words: { es: { x: [2, 1], z: [3, 4] } }, cards: [{ id: '2', ts: 8, note: {} }], sentCards: { 1: 10 }, settings: { _ts: 1, targetLang: 'ja' } };
  const m = merge(a, b, 1000);
  assert.equal(canon(merge(m, b, 1000)), canon(m));
  assert.equal(canon(merge(m, m, 1000)), canon(m));
  assert.equal(canon(merge(b, a, 1000)), canon(m));
  assert.deepEqual(m.cards.map((c) => c.id), ['2']);
});

test('canon ignores `updated` and key order', () => {
  const a = normalize({ updated: 1, words: { es: { a: [1, 1], b: [2, 2] } } });
  const b = normalize({ updated: 99, words: { es: { b: [2, 2], a: [1, 1] } } });
  assert.equal(canon(a), canon(b));
});

test('wordsFromStorage pairs w: and wt:, keeps tombstones, missing times are 0', () => {
  const words = wordsFromStorage({ 'w:es': { perro: 2, gato: 1 }, 'wt:es': { perro: 5, borrado: 7 }, history: [] });
  assert.deepEqual(words, { es: { perro: [2, 5], gato: [1, 0], borrado: [0, 7] } });
});

test('portable settings never include tokens, keys or URLs', () => {
  const p = portable(Object.assign({}, SL.DEFAULTS, { deeplKey: 'secret', ankiKey: 'k', targetLang: 'ja' }));
  for (const k of ['deeplKey', 'libreKey', 'libreUrl', 'ankiKey', 'ankiUrl', 'ankiFieldMap']) assert.ok(!(k in p), k);
  assert.equal(p.targetLang, 'ja');
  assert.ok('ankiDeckByLang' in p);
  const patch = settingsPatch({ _ts: 1, targetLang: 'fr', subtitleScale: 'big', deeplKey: 'x', ankiDeckByLang: { ja: 'JP' } });
  assert.deepEqual(patch, { targetLang: 'fr', ankiDeckByLang: { ja: 'JP' } });
});

// ---------- bookmarks ----------
const bm = (id, ts, extra) => Object.assign({ id, ts, url: 'https://www.youtube.com/watch?v=abc', time: 12.5, end: 14, text: 'Hola', lang: 'es' }, extra || {});

test('bookmarks: larger ts wins per id, tombstones included; old tombstones are dropped', () => {
  const now = 100 * 86400000;
  const a = { bookmarks: { x: bm('x', 10), y: { id: 'y', ts: now - 5, deleted: true }, old: { id: 'old', ts: now - 31 * 86400000, deleted: true } } };
  const b = { bookmarks: { x: bm('x', 12, { text: 'Hola!' }), y: bm('y', now - 10), z: bm('z', 5) } };
  const m = merge(a, b, now);
  assert.equal(m.bookmarks.x.text, 'Hola!');
  assert.deepEqual(m.bookmarks.y, { id: 'y', ts: now - 5, deleted: true });
  assert.equal(m.bookmarks.z.key, 'yt:abc');
  assert.ok(!('old' in m.bookmarks));
  // A tie goes to the removal, whichever side it is on.
  const t1 = merge({ bookmarks: { q: bm('q', now) } }, { bookmarks: { q: { id: 'q', ts: now, deleted: true } } }, now);
  const t2 = merge({ bookmarks: { q: { id: 'q', ts: now, deleted: true } } }, { bookmarks: { q: bm('q', now) } }, now);
  assert.equal(t1.bookmarks.q.deleted, true);
  assert.equal(canon(t1), canon(t2));
});

test('bookmarks: merge is idempotent and order-insensitive', () => {
  const a = { bookmarks: { x: bm('x', 3), y: bm('y', 9, { text: 'A' }) } };
  const b = { bookmarks: { y: bm('y', 9, { text: 'B' }), z: { id: 'z', ts: 4, deleted: true } } };
  const m = merge(a, b, 1e6);
  assert.equal(canon(merge(b, a, 1e6)), canon(m));
  assert.equal(canon(merge(m, b, 1e6)), canon(m));
  assert.equal(canon(merge(m, m, 1e6)), canon(m));
});

test('bookmarks: normalize keeps small thumbnails, drops big or odd ones and bad entries', () => {
  const small = 'data:image/jpeg;base64,' + 'A'.repeat(8000);
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(20000);
  const d = normalize({
    bookmarks: {
      a: bm('a', 1, { thumb: small }),
      b: bm('b', 1, { thumb: big }),
      c: bm('c', 1, { thumb: 'javascript:alert(1)' }),
      d: bm('d', 1, { url: 'javascript:alert(1)' }),
      e: bm('x', 1), // id doesn't match its key
      f: 'nope',
    },
  });
  assert.equal(d.bookmarks.a.thumb, small);
  assert.ok(d.bookmarks.b && !('thumb' in d.bookmarks.b));
  assert.ok(d.bookmarks.c && !('thumb' in d.bookmarks.c));
  assert.deepEqual(Object.keys(d.bookmarks).sort(), ['a', 'b', 'c']);
  // An older document without bookmarks reads as having none (no needless write-back).
  assert.equal(canon({ words: {} }), canon({ words: {}, bookmarks: {} }));
});

test('portable settings carry theme and the bookmark key, not renderMode', () => {
  const p = portable(Object.assign({}, SL.DEFAULTS, { theme: 'dark', keyBookmark: 'k', renderMode: 'light' }));
  assert.equal(p.theme, 'dark');
  assert.equal(p.keyBookmark, 'k');
  assert.ok(!('renderMode' in p));
  // A snapshot from before a key joined PORTABLE doesn't count as a local settings change.
  assert.equal(SL.sync.snapChanged(JSON.stringify({ targetLang: 'es' }), { targetLang: 'es', theme: 'dark' }), false);
  assert.equal(SL.sync.snapChanged(JSON.stringify({ targetLang: 'es' }), { targetLang: 'ja' }), true);
});

test('the video bar setting stays on this device', () => {
  const p = portable(Object.assign({}, SL.DEFAULTS, { toolbar: 'always' }));
  assert.ok(!('toolbar' in p));
  // An older device's synced toolbar value can't bring the bar back.
  assert.ok(!('toolbar' in settingsPatch({ toolbar: 'auto', targetLang: 'fr' })));
  // A snapshot taken while 'toolbar' was portable doesn't count as a local change.
  assert.equal(SL.sync.snapChanged(JSON.stringify({ targetLang: 'es', toolbar: 'auto' }), { targetLang: 'es' }), false);
});

// ---------- background: word times ----------
test('words.set records a time per change and keeps one for removals', async () => {
  let r = await send('words.set', { lang: 'es', words: ['Perro', 'gato'], status: 2 });
  assert.equal(r.ok, true);
  assert.deepEqual(local['w:es'], { perro: 2, gato: 2 });
  const t1 = local['wt:es'].perro;
  assert.ok(t1 > 0);
  r = await send('words.set', { lang: 'es', words: ['gato'], status: 0 });
  assert.deepEqual(local['w:es'], { perro: 2 });
  assert.ok(local['wt:es'].gato >= t1);
});

test('a direct write to w: (restore / clear) gets its times recorded', async () => {
  await chrome.storage.local.remove('w:es');
  await settle();
  const before = Date.now() - 1000;
  assert.ok(local['wt:es'].perro >= before);
  await chrome.storage.local.set({ 'w:de': { hund: 1 } });
  await settle();
  assert.ok(local['wt:de'].hund > 0);
});

// ---------- full sync against a fake GitHub ----------
function fakeGitHub() {
  const gists = new Map();
  let n = 0;
  const calls = [];
  const json = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: Object.assign({ 'content-type': 'application/json' }, headers) });
  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(method + ' ' + u.pathname);
    if (u.host === 'raw.example') return new Response(gists.get(u.pathname.slice(1)).content);
    const auth = (opts.headers || {}).Authorization;
    if (auth !== 'Bearer good' && auth !== 'Bearer classic-nogist') return json(401, { message: 'Bad credentials' });
    if (u.pathname === '/user') return json(200, { login: 'pilot' }, auth === 'Bearer classic-nogist' ? { 'x-oauth-scopes': 'repo' } : {});
    if (u.pathname === '/gists' && method === 'GET') {
      return json(200, [...gists.entries()].map(([id, g]) => ({ id, updated_at: new Date(g.t).toISOString(), html_url: 'https://gist.github.com/' + id, files: { [g.file]: {} } })));
    }
    if (u.pathname === '/gists' && method === 'POST') {
      const b = JSON.parse(opts.body);
      assert.equal(b.public, false);
      const id = 'g' + ++n;
      const [file, f] = Object.entries(b.files)[0];
      gists.set(id, { file, content: f.content, t: Date.now(), desc: b.description });
      return json(201, { id, html_url: 'https://gist.github.com/' + id });
    }
    const m = /^\/gists\/(.+)$/.exec(u.pathname);
    if (m) {
      const g = gists.get(m[1]);
      if (!g) return json(404, { message: 'Not Found' });
      if (method === 'PATCH') {
        const b = JSON.parse(opts.body);
        g.content = b.files[g.file].content;
        g.t = Date.now();
        return json(200, {});
      }
      const truncated = g.content.length > 5000;
      return json(200, { html_url: 'https://gist.github.com/' + m[1], files: { [g.file]: { content: truncated ? g.content.slice(0, 5000) : g.content, truncated, raw_url: 'https://raw.example/' + m[1] } } });
    }
    return json(404, { message: 'Not Found' });
  }
  return { fetch, gists, calls };
}

test('sync.config.set rejects bad tokens with a clear message and stores nothing', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  let r = await send('sync.config.set', { token: 'nope' });
  assert.equal(r.ok, false);
  assert.match(r.error, /didn't accept this token/);
  r = await send('sync.config.set', { token: 'classic-nogist' });
  assert.equal(r.ok, false);
  assert.match(r.error, /gist scope/);
  assert.equal(local.syncConfig, undefined);
});

test('a token GitHub stops taking: asks to sign in again, stops trying on its own, and disconnects', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  for (const k of Object.keys(local)) delete local[k];
  local.syncConfig = { token: 'revoked', gistId: null, auto: true, login: 'pilot' };
  assert.equal((await send('sync.now')).ok, false);
  let st = (await send('sync.status')).data;
  assert.equal(st.connected, true);
  assert.equal(st.signinAgain, true);
  const n = gh.calls.length;
  assert.deepEqual(await SL.sync.now({ auto: true }), { ok: false, skipped: true });
  assert.equal(gh.calls.length, n);
  // Signing in again is enough.
  assert.equal((await send('sync.config.set', { token: 'good' })).ok, true);
  st = (await send('sync.status')).data;
  assert.equal(st.signinAgain, false);
  assert.equal(st.lastError, null);
  // Disconnected while a sync with a refused token is still on its way: no error comes back after it.
  local.syncConfig = { token: 'revoked', gistId: null, auto: true };
  const late = send('sync.now');
  await send('sync.disconnect');
  await late;
  st = (await send('sync.status')).data;
  assert.equal(st.connected, false);
  assert.equal(st.lastError, null);
  for (const k of Object.keys(local)) delete local[k];
});

test('connect, push, merge with a second device, write back only on change', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  // Fresh state for this device.
  for (const k of Object.keys(local)) delete local[k];
  await send('words.set', { lang: 'es', words: ['perro', 'gato'], status: 2 });

  let r = await send('sync.config.set', { token: 'good' });
  assert.equal(r.ok, true, r.error);
  assert.equal(gh.gists.size, 1);
  const [id, g] = [...gh.gists.entries()][0];
  assert.equal(g.desc, 'Subling sync');
  assert.equal(g.file, 'subling-sync.json');
  let doc = JSON.parse(g.content);
  assert.equal(doc.format, 'subling-sync');
  assert.equal(doc.words.es.perro[0], 2);
  assert.ok(!JSON.stringify(doc).includes('good'), 'token must never reach the gist');
  assert.equal(local.syncConfig.gistId, id);

  // Second device: removes "gato" later, adds "casa", changes settings later.
  const later = Date.now() + 5000;
  doc.words.es.gato = [0, later];
  doc.words.es.casa = [1, later];
  doc.settings = Object.assign({}, doc.settings, { _ts: later, targetLang: 'es', subtitleScale: 1.3 });
  doc.cards = [];
  g.content = JSON.stringify(doc);

  r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(local['w:es'], { perro: 2, casa: 1 });
  assert.equal(local['wt:es'].gato, later);
  assert.equal((await SL.getSettings()).subtitleScale, 1.3);
  assert.equal(r.data.pulled, 2);

  // Nothing changed since: no PATCH.
  await settle();
  gh.calls.length = 0;
  r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.ok(!gh.calls.some((c) => c.startsWith('PATCH')), gh.calls.join(', '));

  // Local change goes up.
  await send('words.set', { lang: 'es', words: ['nuevo'], status: 1 });
  r = await send('sync.now');
  doc = JSON.parse(gh.gists.get(id).content);
  assert.equal(doc.words.es.nuevo[0], 1);
  assert.equal(doc.words.es.gato[0], 0);
  // Applying remote settings must not count as a local change.
  assert.equal(doc.settings._ts, later);

  // Big file: read through raw_url.
  for (let i = 0; i < 400; i++) doc.words.es['w' + i] = [1, 1];
  gh.gists.get(id).content = JSON.stringify(doc);
  r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.equal(local['w:es'].w399, 1);

  // A deleted gist is found again or re-created.
  gh.gists.clear();
  r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.equal(gh.gists.size, 1);

  const st = await send('sync.status');
  assert.equal(st.data.connected, true);
  assert.ok(!JSON.stringify(st.data).includes('good'));
  await send('sync.disconnect');
  assert.equal(local.syncConfig.token, undefined);
  assert.equal((await send('sync.status')).data.connected, false);
});

test('desktop hands phone cards to Anki once and records them in sentCards', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  const added = [];
  SL.anki = { add: async (n) => (added.push(n), { queued: true }), queue: async () => [] };
  await send('sync.config.set', { token: 'good' });
  const [id, g] = [...gh.gists.entries()][0];
  const doc = JSON.parse(g.content);
  doc.cards = [{ id: 'c1', ts: Date.now(), from: 'iphone', note: { word: 'perro', sentence: 'El perro', deck: 'Spanish' } }];
  g.content = JSON.stringify(doc);
  let r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.cards, 1);
  assert.equal(added.length, 1);
  assert.equal(added[0].deck, 'Spanish');
  const after = JSON.parse(gh.gists.get(id).content);
  assert.equal(after.cards.length, 0);
  assert.ok(after.sentCards.c1 > 0);
  r = await send('sync.now');
  assert.equal(added.length, 1);
  await send('sync.disconnect');
});

test('a browser that doesn\'t use Anki leaves phone cards in the gist for one that does', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  const tried = [];
  let answer = { offline: true };
  SL.anki = { add: async (n, o) => (tried.push(o), answer), queue: async () => [] };
  await SL.setSettings({ ankiUse: 'off' });
  await chrome.storage.local.remove('ankiSeen');
  await send('sync.config.set', { token: 'good' });
  const [id, g] = [...gh.gists.entries()][0];
  const doc = JSON.parse(g.content);
  doc.cards = [1, 2].map((i) => ({ id: 'p' + i, ts: Date.now(), from: 'iphone', note: { word: 'w' + i, sentence: 'S ' + i } }));
  g.content = JSON.stringify(doc);
  let r = await send('sync.now');
  let after = JSON.parse(gh.gists.get(id).content);
  assert.equal(tried.length, 0, 'Anki off: not even tried');
  assert.equal(after.cards.length, 2);
  // 'auto' on a computer that never reached Anki: tried without queueing; Anki closed, so they stay.
  await SL.setSettings({ ankiUse: 'auto' });
  r = await send('sync.now');
  after = JSON.parse(gh.gists.get(id).content);
  assert.equal(r.data.cards, 0);
  assert.deepEqual(tried, [{ noQueue: true }], 'one try is enough to know Anki is closed');
  assert.equal(after.cards.length, 2);
  assert.equal(local.ankiQueue, undefined);
  // Anki answers: sent, and this computer counts as one with Anki from now on.
  answer = { noteId: 7 };
  r = await send('sync.now');
  after = JSON.parse(gh.gists.get(id).content);
  assert.equal(r.data.cards, 2);
  assert.equal(after.cards.length, 0);
  assert.ok(after.sentCards.p1 && after.sentCards.p2);
  assert.ok(local.ankiSeen > 0);
  await send('sync.disconnect');
});

test('iPhone moves its Anki queue into the gist (no audio) and clears it after the write', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 } });
  try {
    let q = [{ queuedAt: Date.now(), word: 'gato', sentence: 'Un gato', image: 'AAAA', audio: { data: 'BBBB', ext: 'webm' }, deck: 'Spanish' }];
    let cleared = 0;
    const late = { queuedAt: Date.now() + 1, word: 'perro', sentence: 'Un perro' };
    const takeQueue = async (ids, idOf) => {
      const taken = q.filter((p) => ids.has(idOf(p)));
      q = q.filter((p) => !ids.has(idOf(p)));
      cleared += taken.length;
      return taken;
    };
    SL.anki = {
      // A card made on the phone while the sync talks to GitHub stays queued for the next sync.
      queue: async () => q.slice(),
      takeQueue: async (ids, idOf) => (q.push(late), takeQueue(ids, idOf)),
      clearQueue: async () => assert.fail('only the cards in the gist leave the queue'),
      add: async () => assert.fail('phone must not call Anki'),
    };
    const r = await send('sync.config.set', { token: 'good' });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.data.cards, 1);
    const doc = JSON.parse([...gh.gists.values()][0].content);
    assert.equal(doc.cards.length, 1);
    assert.equal(doc.cards[0].from, 'iphone');
    assert.equal(doc.cards[0].note.word, 'gato');
    assert.equal(doc.cards[0].note.audio, undefined);
    assert.equal(cleared, 1);
    assert.deepEqual(q, [late]);
    const st = await send('sync.status');
    assert.equal(st.data.platform, 'iphone');
    await send('sync.disconnect');
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
  }
});

test('a browser joining later takes the shared settings, even if its own are newer', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  SL.anki = { add: async () => ({}), queue: async () => [] };
  const later = Date.now() + 60000;
  const shared = { format: 'subling-sync', version: 1, updated: 1, words: { es: { mesa: [2, 5] } }, settings: { _ts: 1000, targetLang: 'es', subtitleScale: 1.4 }, cards: [], sentCards: {} };
  gh.gists.set('gx', { file: 'subling-sync.json', content: JSON.stringify(shared), t: Date.now(), desc: 'Subling sync' });
  await SL.setSettings({ targetLang: 'ja', subtitleScale: 0.9 });
  local.syncSettingsTs = later; // e.g. just went through onboarding
  const r = await send('sync.config.set', { token: 'good' });
  assert.equal(r.ok, true, r.error);
  const S = await SL.getSettings();
  assert.equal(S.targetLang, 'es');
  assert.equal(S.subtitleScale, 1.4);
  assert.equal(local['w:es'].mesa, 2);
  assert.equal(JSON.parse(gh.gists.get('gx').content).settings.targetLang, 'es');
  await send('sync.disconnect');
});

test('Safari: the token comes from the app, and Disconnect is not undone by it', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  SL.anki = { add: async () => ({}), queue: async () => [] };
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  // iPadOS: Mac user agent and no maxTouchPoints in a service worker; getPlatformInfo says ios.
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' } });
  let asked = 0;
  chrome.runtime.sendNativeMessage = async (app, m) => (asked++, assert.equal(m.type, 'sync.config'), { token: 'good', gistId: null });
  chrome.runtime.getPlatformInfo = async () => ({ os: 'ios' });
  try {
    for (const k of Object.keys(local)) delete local[k];
    let r = await send('sync.now');
    assert.equal(r.ok, true, r.error);
    assert.equal(asked, 1);
    const st = await send('sync.status');
    assert.equal(st.data.connected, true);
    assert.equal(st.data.fromApp, true);
    assert.equal(st.data.platform, 'ipad');
    await send('sync.disconnect');
    r = await send('sync.now');
    assert.equal(r.ok, false);
    assert.match(r.error, /not set up/);
    assert.equal(asked, 1);
  } finally {
    delete chrome.runtime.sendNativeMessage;
    delete chrome.runtime.getPlatformInfo;
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
  }
});

test('bookmarks travel through the gist: add, remove on another device, big thumbnails stay local', async () => {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetch;
  SL.anki = { add: async () => ({}), queue: async () => [] };
  chrome.tabs.query = async () => [];
  chrome.runtime.sendMessage = async () => {};
  for (const k of Object.keys(local)) delete local[k];
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(30000);
  const r1 = await send('bookmarks.add', { bookmark: { url: 'https://www.youtube.com/watch?v=vid1', title: 'T', site: 'youtube', time: 10, end: 12, text: 'uno', lang: 'es', thumb: big } });
  const r2 = await send('bookmarks.add', { bookmark: { url: 'https://www.youtube.com/watch?v=vid1', time: 20, end: 22, text: 'dos', lang: 'es' } });
  assert.equal(r1.ok, true, r1.error);
  let r = await send('sync.config.set', { token: 'good' });
  assert.equal(r.ok, true, r.error);
  const [id, g] = [...gh.gists.entries()][0];
  let doc = JSON.parse(g.content);
  assert.equal(Object.keys(doc.bookmarks).length, 2);
  assert.equal(doc.bookmarks[r1.data.id].text, 'uno');
  assert.ok(!('thumb' in doc.bookmarks[r1.data.id]), 'big thumbnail must not reach the gist');

  // Another device removes "dos" and adds "tres".
  const later = Date.now() + 5000;
  doc.bookmarks[r2.data.id] = { id: r2.data.id, ts: later, deleted: true };
  doc.bookmarks.t3 = { id: 't3', ts: later, url: 'https://www.youtube.com/watch?v=vid2', time: 5, end: 6, text: 'tres', lang: 'es' };
  g.content = JSON.stringify(doc);
  const seen = [];
  chrome.tabs.query = async () => [{ id: 7, url: 'https://www.youtube.com/watch?v=vid2' }];
  chrome.tabs.sendMessage = async (tabId, m) => seen.push([tabId, m]);
  r = await send('sync.now');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.bookmarks, 2);
  const list = (await send('bookmarks.list', {})).data;
  assert.deepEqual(list.map((b) => b.text).sort(), ['tres', 'uno']);
  assert.equal(list.find((b) => b.text === 'uno').thumb, big, 'local thumbnail kept');
  assert.equal(list.find((b) => b.text === 'tres').key, 'yt:vid2');
  assert.ok(seen.some(([t, m]) => t === 7 && m.type === 'bookmarks.changed' && m.key === 'yt:vid2'));
  // Nothing new: no write.
  await settle();
  gh.calls.length = 0;
  r = await send('sync.now');
  assert.ok(!gh.calls.some((c) => c.startsWith('PATCH')), gh.calls.join(', '));
  // A local removal goes up as a tombstone.
  await send('bookmarks.remove', { id: r1.data.id });
  r = await send('sync.now');
  doc = JSON.parse(gh.gists.get(id).content);
  assert.equal(doc.bookmarks[r1.data.id].deleted, true);
  await send('sync.disconnect');
});

test('thumbnail budget: only the newest bookmarks carry thumbnails in the gist, and merging settles', () => {
  const S = SL.sync;
  const thumb = (n) => 'data:image/jpeg;base64,' + 'A'.repeat(n);
  const mk = (id, ts, t) => ({ id, ts, key: 'yt:v', url: 'https://www.youtube.com/watch?v=v', title: '', site: 'youtube', time: ts, end: ts, text: id, translation: '', lang: 'es', thumb: t });
  const map = { a: mk('a', 3, thumb(100)), b: mk('b', 2, thumb(100)), c: mk('c', 1, thumb(100)) };
  const before = JSON.stringify(map);
  const out = S.thumbBudget(Object.assign({}, map), 250);
  assert.ok(out.a.thumb && out.b.thumb);
  assert.ok(!('thumb' in out.c));
  assert.equal(JSON.stringify(map), before, 'inputs are not changed');
  // The stripped entry wins the tie against the local one with a thumbnail, so the merge is stable.
  assert.equal(S.pickBookmark(map.c, out.c), out.c);
  assert.equal(S.pickBookmark(out.c, map.c), out.c);
});

// ---------- words named like Object.prototype's own properties ----------
test('words such as "constructor" and "toString" sync like any other word', () => {
  const local = { words: { en: { constructor: [2, 10], tostring: [1, 5], valueof: [0, 7] } } };
  const remote = { words: { en: { cat: [1, 3], hasownproperty: [2, 4] } } };
  for (const m of [merge(local, remote, 1e12), merge(remote, local, 1e12)]) {
    assert.deepEqual(m.words.en, { constructor: [2, 10], tostring: [1, 5], valueof: [0, 7], cat: [1, 3], hasownproperty: [2, 4] });
    const { w, wt } = SL.sync.wordsToStorage(m.words.en);
    assert.deepEqual(w, { constructor: 2, tostring: 1, cat: 1, hasownproperty: 2 });
    assert.deepEqual(wt, { constructor: 10, tostring: 5, valueof: 7, cat: 3, hasownproperty: 4 });
  }
  // a word only one side has the time of; a status only stored without a time
  assert.deepEqual(wordsFromStorage({ 'w:en': { cat: 1 }, 'wt:en': { constructor: 5 } }), { en: { cat: [1, 0], constructor: [0, 5] } });
  assert.deepEqual(wordsFromStorage({ 'w:en': { constructor: 2 } }), { en: { constructor: [2, 0] } });
  const d = SL.sync.diffWords({ en: { cat: [1, 3] } }, { en: { cat: [1, 3], constructor: [2, 1] } });
  assert.deepEqual(d, { entries: 1, statuses: 1, langs: ['en'] });
  assert.deepEqual(SL.sync.diffWords({ en: { constructor: [2, 1] } }, { en: { constructor: [2, 1] } }).entries, 0);
});

test('"__proto__" in a gist or backup is dropped, never a map\'s prototype', () => {
  const doc = JSON.parse(
    '{"words":{"__proto__":{"x":[2,1]},"en":{"__proto__":[2,1],"b":[1,1]}},"sentCards":{"__proto__":5,"k":1},' +
      '"bookmarks":{"__proto__":{"id":"__proto__","ts":1,"url":"https://a.b/","text":"x"}},"cards":[{"id":"constructor","ts":1e12,"note":{}}]}'
  );
  const n = normalize(doc);
  assert.deepEqual(Object.keys(n.words), ['en']);
  assert.equal(Object.getPrototypeOf(n.words), Object.prototype);
  assert.equal(Object.getPrototypeOf(n.words.en), Object.prototype);
  assert.deepEqual(n.words.en, { b: [1, 1] });
  assert.equal(Object.getPrototypeOf(n.sentCards), Object.prototype);
  assert.deepEqual(n.sentCards, { k: 1 });
  assert.equal(Object.getPrototypeOf(n.bookmarks), Object.prototype);
  // a card whose id is "constructor" is not taken for already sent
  assert.deepEqual(merge(n, {}, 1e12).cards.map((c) => c.id), ['constructor']);
  assert.equal({}.x, undefined, 'Object.prototype untouched');
  assert.deepEqual(wordsFromStorage(JSON.parse('{"w:__proto__":{"a":1},"w:en":{"__proto__":2,"a":1}}')), { en: { a: [1, 0] } });
});

// ---------- Sign in with GitHub (device flow) ----------
test('Sign in with GitHub: code, wait, slow down, then connected with the token GitHub gives', async () => {
  const gh = fakeGitHub();
  let polls = 0;
  const seen = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.host !== 'github.com') return gh.fetch(url, opts);
    const p = Object.fromEntries(new URLSearchParams(opts.body));
    seen.push(u.pathname + ' ' + JSON.stringify(p));
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers.Accept, 'application/json');
    const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/login/device/code') {
      assert.deepEqual(p, { client_id: 'Iv-test', scope: 'gist' });
      return json({ device_code: 'dev-1', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 });
    }
    if (u.pathname === '/login/oauth/access_token') {
      assert.equal(p.device_code, 'dev-1');
      assert.equal(p.grant_type, 'urn:ietf:params:oauth:grant-type:device_code');
      polls++;
      if (polls === 1) return json({ error: 'authorization_pending' });
      if (polls === 2) return json({ error: 'slow_down', interval: 10 });
      return json({ access_token: 'good', token_type: 'bearer', scope: 'gist' });
    }
    return json({ error: 'not_found' });
  };
  for (const k of Object.keys(local)) delete local[k];

  const ask = async (type, data) => {
    const r = await send(type, data);
    return r.ok ? r.data : r;
  };
  SL.sync.CLIENT_ID = '';
  let st = await ask('sync.status');
  assert.equal(st.signin, false, 'no button without an OAuth app');
  let r = await ask('sync.signin.start');
  assert.equal(r.ok, false);
  assert.match(r.error, /token instead/);

  SL.sync.CLIENT_ID = 'Iv-test';
  st = await ask('sync.status');
  assert.equal(st.signin, true);
  const start = await ask('sync.signin.start');
  assert.equal(start.code, 'WDJB-MJHT');
  assert.equal(start.url, 'https://github.com/login/device');
  assert.ok(!('device_code' in start) && !JSON.stringify(start).includes('dev-1'), 'the device code stays in the engine');

  r = await ask('sync.signin.poll', { id: start.id });
  assert.deepEqual([r.pending, r.interval], [true, 5]);
  r = await ask('sync.signin.poll', { id: start.id });
  assert.deepEqual([r.pending, r.interval], [true, 10]);
  r = await ask('sync.signin.poll', { id: start.id });
  assert.equal(r.done, true);
  assert.equal(r.login, 'pilot');
  assert.equal(local.syncConfig.token, 'good');
  assert.equal(local.syncConfig.login, 'pilot');
  assert.ok(gh.gists.size === 1, 'the first sync made the gist');

  r = await ask('sync.signin.poll', { id: start.id });
  assert.equal(r.ok, false, 'a finished sign-in cannot be polled again');
  SL.sync.CLIENT_ID = '';
});

test('Sign in with GitHub: cancelled on GitHub, or expired, ends with a clear message', async () => {
  const ask = async (type, data) => {
    const r = await send(type, data);
    return r.ok ? r.data : r;
  };
  let answer = 'access_denied';
  globalThis.fetch = async (url) => {
    const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/device/code')) return json({ device_code: 'd', user_code: 'AAAA-BBBB', verification_uri: 'https://evil.example/', expires_in: 900, interval: 1 });
    return json({ error: answer });
  };
  SL.sync.CLIENT_ID = 'Iv-test';
  let s = await ask('sync.signin.start');
  assert.equal(s.url, 'https://github.com/login/device', 'only ever sends people to github.com');
  assert.equal(s.interval, 5, 'never polls faster than GitHub allows');
  let r = await ask('sync.signin.poll', { id: s.id });
  assert.match(r.error, /cancelled on GitHub/);
  answer = 'expired_token';
  s = await ask('sync.signin.start');
  r = await ask('sync.signin.poll', { id: s.id });
  assert.match(r.error, /expired/);
  s = await ask('sync.signin.start');
  assert.equal(await ask('sync.signin.cancel', { id: s.id }), true);
  r = await ask('sync.signin.poll', { id: s.id });
  assert.match(r.error, /ended/);
  SL.sync.CLIENT_ID = '';
});

test('made-subtitles settings: what is learned travels, what belongs to a device stays, newer keys survive an older app', () => {
  const p = portable(Object.assign({}, SL.DEFAULTS, { madeFixes: { fr: { '*': { toun: 'Tounsy' } } }, slang: false, madeEngine: 'mac', madeSites: ['www.twitch.tv'], madeDelay: 12 }));
  assert.deepEqual(p.madeFixes, { fr: { '*': { toun: 'Tounsy' } } });
  assert.equal(p.slang, false);
  for (const k of ['madeEngine', 'madeSites', 'madeDelay', 'madeSecondPass']) assert.ok(!(k in p), k);
  assert.deepEqual(settingsPatch({ madeFixes: { fr: {} }, madeLines: 'one', madeEngine: 'mac', future: 1 }), { madeFixes: { fr: {} }, madeLines: 'one' });
  // A device that doesn't know a key (an app not updated yet) changes a setting: the key stays in the shared document.
  const older = normalize({ settings: { targetLang: 'fr', _ts: 20 } });
  const shared = normalize({ settings: { targetLang: 'es', future: { a: 1 }, _ts: 10 } });
  const m = merge(older, shared);
  assert.deepEqual([m.settings.targetLang, m.settings.future], ['fr', { a: 1 }]);
});

// ---------- shared lists ----------
test('sharing makes a secret gist with only the list, and a shared link is read with no sign-in', async () => {
  const calls = [];
  let made = null;
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ method: opts.method || 'GET', host: u.host, path: u.pathname, auth: (opts.headers || {}).Authorization || null });
    if (u.pathname === '/gists' && opts.method === 'POST') {
      made = JSON.parse(opts.body);
      return json(201, { id: 'ab12ab12ab12ab12ab12ab12ab12ab12', html_url: 'https://gist.github.com/pilot/ab12ab12ab12ab12ab12ab12ab12ab12' });
    }
    if (u.pathname === '/gists/ab12ab12ab12ab12ab12ab12ab12ab12') return json(200, { html_url: 'x', owner: { login: 'pilot' }, files: { 'subling-share.json': { content: made ? made.files['subling-share.json'].content : '' } } });
    if (u.pathname === '/gists/cd34cd34cd34cd34cd34cd34cd34cd34') return json(200, { files: { 'subling-share.json': { truncated: true, raw_url: 'https://evil.example/raw' } } });
    return json(404, { message: 'Not Found' });
  };
  for (const k of Object.keys(local)) delete local[k];
  const doc = { format: 'subling-share', version: 1, kind: 'words', lang: 'es', title: 'Food', items: ['casa', 'perro'] };
  let r = await send('share.create', { doc });
  assert.equal(r.ok, false);
  assert.match(r.error, /Turn on Sync/);
  local.syncConfig = { token: 'good', gistId: 'g1', auto: false, login: 'pilot' };
  r = await send('share.create', { doc });
  assert.equal(r.ok, true, r.error);
  assert.match(r.data.url, /^https:\/\/gist\.github\.com\//);
  assert.equal(made.public, false);
  assert.deepEqual(Object.keys(made.files), ['subling-share.json']);
  assert.deepEqual(JSON.parse(made.files['subling-share.json'].content), doc);
  assert.equal(calls.at(-1).auth, 'Bearer good');
  r = await send('share.read', { id: 'ab12ab12ab12ab12ab12ab12ab12ab12' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(JSON.parse(r.data.text), doc);
  assert.equal(r.data.owner, 'pilot');
  assert.equal(calls.at(-1).auth, null, 'the token is not sent to read a shared link');
  assert.equal((await send('share.read', { id: '../user' })).ok, false);
  r = await send('share.read', { id: 'cd34cd34cd34cd34cd34cd34cd34cd34' });
  assert.equal(r.ok, false);
  assert.ok(!calls.some((c) => c.host === 'evil.example'), 'a raw address off GitHub is never fetched');
  assert.match((await send('share.read', { id: 'ef56ef56ef56ef56ef56ef56ef56ef56' })).error, /deleted/);
  for (const k of Object.keys(local)) delete local[k];
});
