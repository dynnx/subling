import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// ---------- fake browser (no network: fetch and AnkiConnect are stubbed per test) ----------
function area() {
  const data = {};
  return {
    data,
    async get(k) {
      if (k == null) return structuredClone(data);
      const out = {};
      for (const key of Array.isArray(k) ? k : [k]) if (key in data) out[key] = structuredClone(data[key]);
      return out;
    },
    async set(o) {
      for (const [k, v] of Object.entries(o)) data[k] = structuredClone(v);
    },
    async remove(k) {
      for (const key of Array.isArray(k) ? k : [k]) delete data[key];
    },
  };
}
const msgHandlers = [];
const tabs = new Map();
const created = [];
const menus = [];
const menuClicks = [];
let nextTab = 100;
globalThis.fetch = async () => {
  throw new Error('network disabled in tests');
};
globalThis.chrome = {
  storage: { local: area(), sync: area(), session: area(), onChanged: { addListener() {} } },
  runtime: {
    onMessage: { addListener: (f) => msgHandlers.push(f) },
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    getURL: (x) => 'ext://' + x,
    getManifest: () => ({ version: '2.1.0' }),
    sendMessage: async () => {},
    lastError: null,
  },
  alarms: { get: async () => null, create() {}, onAlarm: { addListener() {} } },
  action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
  contextMenus: {
    removeAll: (cb) => cb(),
    create: (o) => menus.push(o),
    onClicked: { addListener: (f) => menuClicks.push(f) },
  },
  windows: { update: async () => ({}) },
  tabs: {
    async query() {
      return [...tabs.values()];
    },
    async update(id) {
      return tabs.get(id);
    },
    async create(p) {
      const t = { id: nextTab++, url: p.url, active: true, windowId: 1 };
      created.push(t);
      return t;
    },
    async sendMessage() {
      throw new Error('Receiving end does not exist.');
    },
    onUpdated: { addListener() {} },
    onRemoved: { addListener() {} },
  },
};
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/anki.js', 'bg/sync.js', 'bg/home.js', 'bg/background.js', 'shared/changelog.js');
const local = chrome.storage.local.data;
const H = SL.home;

function send(type, data) {
  return new Promise((resolve) => msgHandlers[msgHandlers.length - 1](Object.assign({ type }, data), {}, resolve));
}
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

// ---------- days ----------
test('dayKey uses the local calendar day; prevDay crosses months, years and DST changes', () => {
  assert.equal(H.dayKey(at(2026, 12, 7, 0)), '2026-12-07');
  assert.equal(H.dayKey(at(2026, 12, 7, 23)), '2026-12-07');
  assert.equal(H.dayKey(new Date(2026, 0, 5, 9)), '2026-01-05');
  assert.equal(H.prevDay('2026-03-01'), '2026-02-28');
  assert.equal(H.prevDay('2024-03-01'), '2024-02-29');
  assert.equal(H.prevDay('2026-01-01'), '2025-12-31');
  assert.equal(H.prevDay('2026-03-09'), '2026-03-08');
  assert.equal(H.prevDay('2026-11-02'), '2026-11-01');
  assert.deepEqual(H.lastDays(3, '2026-12-01'), ['2026-12-01', '2026-11-30', '2026-11-29']);
});

test('addTo buckets by local day and language, clamps bad numbers and drops days older than 400', () => {
  let all = { '2025-01-01': { es: { watch: 5 } } };
  all = H.addTo(all, 'es', { watch: 12.34, lines: 3, junk: 9, lookups: -2, cards: NaN }, at(2026, 12, 7, 0, 5));
  all = H.addTo(all, 'es', { watch: 10, lines: 1 }, at(2026, 12, 7, 23));
  all = H.addTo(all, 'ja', { cards: 1 }, at(2026, 12, 7, 9));
  all = H.addTo(all, 'es', { lines: 2 }, at(2026, 12, 8, 0));
  assert.equal(all['2026-12-07'].es.watch, 22.3);
  assert.equal(all['2026-12-07'].es.lines, 4);
  assert.equal(all['2026-12-07'].es.lookups, 0);
  assert.equal(all['2026-12-07'].ja.cards, 1);
  assert.equal(all['2026-12-08'].es.lines, 2);
  assert.ok(!('2025-01-01' in all), 'older than 400 days is dropped');
  assert.equal(H.addTo({}, 'es', { watch: 0 }, at(2026, 12, 7))['2026-12-07'], undefined, 'nothing to add, no empty day');
});

test('streak counts back from today or yesterday; best is the longest run', () => {
  const t = '2026-12-07';
  assert.deepEqual(H.streaks([], t), { streak: 0, best: 0 });
  assert.deepEqual(H.streaks(['2026-12-07', '2026-12-06', '2026-12-05'], t), { streak: 3, best: 3 });
  assert.deepEqual(H.streaks(['2026-12-06', '2026-12-05'], t), { streak: 2, best: 2 }, 'not yet today: still alive');
  assert.deepEqual(H.streaks(['2026-12-05', '2026-12-04'], t), { streak: 0, best: 2 }, 'missed yesterday: broken');
  const long = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'];
  assert.deepEqual(H.streaks(long.concat(['2026-12-06', '2026-12-07']), t), { streak: 2, best: 7 });
  assert.deepEqual(H.streaks(['2026-03-01', '2026-02-28', '2026-02-27'], '2026-03-01'), { streak: 3, best: 3 });
});

test('summarize: days in range, one language or all, today and the last 7 days', () => {
  const all = {
    '2026-12-07': { es: { watch: 60, lines: 10 }, ja: { lookups: 2 } },
    '2026-12-06': { es: { cards: 1 } },
    '2026-12-01': { ja: { known: 3 } },
    '2026-11-30': { es: { watch: 0 } },
    '2026-11-01': { es: { lines: 1 } },
  };
  const s = H.summarize(all, { today: '2026-12-07' });
  assert.deepEqual(Object.keys(s.days).sort(), ['2026-11-01', '2026-12-01', '2026-12-06', '2026-12-07']);
  assert.deepEqual(s.today, { watch: 60, lines: 10, lookups: 2, cards: 0, known: 0, learning: 0, reviews: 0, recalled: 0, forgot: 0 });
  assert.equal(s.week.watch, 60);
  assert.equal(s.week.known, 3);
  assert.equal(s.week.lines, 10, '2026-11-30 is outside the last 7 days and empty anyway');
  assert.equal(s.streak, 2);
  const es = H.summarize(all, { today: '2026-12-07', lang: 'es', days: 7 });
  assert.deepEqual(Object.keys(es.days).sort(), ['2026-12-06', '2026-12-07']);
  assert.equal(es.today.lookups, 0);
  const ja = H.summarize(all, { today: '2026-12-08', lang: 'ja' });
  assert.equal(ja.streak, 1);
  assert.deepEqual(ja.today, { watch: 0, lines: 0, lookups: 0, cards: 0, known: 0, learning: 0, reviews: 0, recalled: 0, forgot: 0 });
});

// ---------- messages ----------
test('activity.add / activity.get through the background', async () => {
  delete local.activity;
  assert.equal((await send('activity.add', { lang: 'es-ES', watch: 15, lines: 4 })).data, true);
  await send('activity.add', { lang: 'es', watch: 15 });
  const r = (await send('activity.get', {})).data;
  assert.equal(r.today.watch, 30);
  assert.equal(r.today.lines, 4);
  assert.equal(r.streak, 1);
  assert.ok(local.activity[H.dayKey()].es);
});

test('words.set, history.add and anki.add count for today', async () => {
  delete local.activity;
  await send('words.set', { lang: 'es', words: ['perro', 'gato', 'casa'], status: 2 });
  await send('words.set', { lang: 'es', words: ['perro'], status: 2 }); // no change, not counted
  await send('words.set', { lang: 'es', words: ['mesa'], status: 1 });
  await send('words.set', { lang: 'es', words: ['silla'], status: 3 }); // ignored: not counted
  await send('history.add', { entry: { word: 'perro', lang: 'es' } });
  const realAdd = SL.anki.add;
  SL.anki.add = async () => ({ noteId: 1, deck: 'Subling' });
  await send('anki.add', { note: { lang: 'es', word: 'perro' } });
  SL.anki.add = async () => ({ queued: true, pending: 1 });
  await send('anki.add', { note: { lang: 'es', word: 'gato' } });
  SL.anki.add = async () => {
    throw new Error('Anki said no');
  };
  assert.equal((await send('anki.add', { note: { lang: 'es' } })).ok, false);
  SL.anki.add = realAdd;
  const t = (await send('activity.get', { lang: 'es' })).data.today;
  assert.equal(t.known, 3);
  assert.equal(t.learning, 1);
  assert.equal(t.lookups, 1);
  assert.equal(t.cards, 2);
});

test('stats.words counts statuses and buckets learning/known by the day they last changed', async () => {
  local['w:fr'] = { a: 2, b: 2, c: 1, d: 3, e: 1 };
  local['wt:fr'] = { a: at(2026, 12, 7, 1), b: at(2026, 12, 6, 23), c: at(2026, 12, 7, 22), d: at(2026, 12, 7), e: 0, gone: at(2026, 12, 7) };
  const r = (await send('stats.words', { lang: 'fr' })).data;
  assert.deepEqual(r, {
    lang: 'fr',
    known: 2,
    learning: 2,
    ignored: 1,
    total: 5,
    byDay: { '2026-12-07': { known: 1, learning: 1 }, '2026-12-06': { known: 1, learning: 0 } },
  });
  assert.equal((await send('stats.words', {})).data.lang, 'es', 'defaults to the target language');
});

test('recent: how much of a video is known is kept (0–100) and survives a visit without it', async () => {
  delete local.recent;
  await send('recent.update', { entry: { url: 'https://www.youtube.com/watch?v=k1', title: 'K', lang: 'es', time: 5, duration: 100, known: 87.6, used: true } });
  let list = (await send('recent.list', {})).data;
  assert.equal(list[0].known, 88);
  await send('recent.update', { entry: { url: 'https://www.youtube.com/watch?v=k1', time: 9, duration: 100 } });
  list = (await send('recent.list', {})).data;
  assert.equal(list[0].known, 88);
  assert.equal(list[0].time, 9);
  await send('recent.update', { entry: { url: 'https://www.youtube.com/watch?v=k1', time: 9, duration: 100, known: 140 } });
  assert.equal((await send('recent.list', {})).data[0].known, 100);
  await send('recent.update', { entry: { url: 'https://www.youtube.com/watch?v=k2', time: 1, duration: 100, known: 'x', used: true } });
  assert.equal('known' in (await send('recent.list', {})).data[0], false);
});

test('recent: newest first, one entry per video, at most 50; remove; bad input refused', async () => {
  delete local.recent;
  const yt = (id) => 'https://www.youtube.com/watch?v=' + id;
  for (let i = 0; i < 55; i++) {
    const r = await send('recent.update', { entry: { url: yt('v' + i), title: 'T' + i, site: 'youtube', lang: 'es', time: i, duration: 100, used: true } });
    assert.equal(r.data, true);
  }
  let list = (await send('recent.list', {})).data;
  assert.equal(list.length, 50);
  assert.equal(list[0].key, 'yt:v54');
  assert.equal(list[49].key, 'yt:v5');
  // Same video by another URL: moves to the front, replaces the old entry, keeps its title.
  await send('recent.update', { entry: { url: 'https://youtu.be/v10', time: 33.33, duration: 100 } });
  list = (await send('recent.list', {})).data;
  assert.equal(list.length, 50);
  assert.equal(list[0].key, 'yt:v10');
  assert.equal(list[0].time, 33.3);
  assert.equal(list[0].title, 'T10');
  assert.equal(list.filter((x) => x.key === 'yt:v10').length, 1);
  assert.ok(list[0].at > 0);
  assert.deepEqual(Object.keys(list[0]).sort(), ['at', 'duration', 'key', 'lang', 'site', 'thumb', 'time', 'title', 'url', 'used']);
  assert.equal((await send('recent.remove', { key: 'yt:v10' })).data, true);
  assert.equal((await send('recent.list', {})).data[0].key, 'yt:v54');
  assert.equal((await send('recent.update', { entry: { url: 'javascript:alert(1)' } })).ok, false);
  await send('recent.update', { entry: { url: yt('x'), thumb: 'javascript:1', used: true } });
  assert.equal((await send('recent.list', {})).data[0].thumb, '');
});

test('recent: only videos Subling was used on are listed; once listed, later visits update them', async () => {
  delete local.recent;
  const yt = (id) => 'https://www.youtube.com/watch?v=' + id;
  // Watched only: skipped.
  assert.equal((await send('recent.update', { entry: { url: yt('w1'), time: 5, duration: 100 } })).data, false);
  assert.deepEqual((await send('recent.list', {})).data, []);
  // A lookup (used): listed; a later plain visit moves its place on.
  assert.equal((await send('recent.update', { entry: { url: yt('w1'), time: 6, duration: 100, used: true } })).data, true);
  assert.equal((await send('recent.update', { entry: { url: yt('w1'), time: 40, duration: 100 } })).data, true);
  let list = (await send('recent.list', {})).data;
  assert.equal(list.length, 1);
  assert.equal(list[0].time, 40);
  assert.equal(list[0].used, true);
  // Entries from before the rule (no used) are hidden and dropped on the next write.
  local.recent = [{ key: 'yt:old', url: yt('old'), title: 'Old', time: 1, duration: 9, at: 1 }].concat(local.recent);
  assert.deepEqual((await send('recent.list', {})).data.map((x) => x.key), ['yt:w1']);
  await send('recent.update', { entry: { url: yt('w2'), time: 1, duration: 9, used: true } });
  assert.deepEqual(local.recent.map((x) => x.key), ['yt:w2', 'yt:w1']);
});

test('recent.open opens the video at its time with a pending jump', async () => {
  tabs.clear();
  await send('recent.update', { entry: { url: 'https://www.youtube.com/watch?v=abc', time: 95.6, duration: 300, used: true } });
  const r = await send('recent.open', { key: 'yt:abc' });
  assert.equal(r.ok, true, r.error);
  assert.equal(created.at(-1).url, 'https://www.youtube.com/watch?v=abc&t=95s');
  assert.equal(r.data.tabId, created.at(-1).id);
  assert.deepEqual((await send('jump.take', { url: 'https://www.youtube.com/watch?v=abc' })).data, { time: 95.6 });
  assert.equal((await send('recent.open', { key: 'nope' })).ok, false);
});

test('anki.stats: ok:false when Anki is closed, never throws; numbers and 60 s cache when open', async () => {
  H._clearAnkiCache();
  const real = SL.anki.call;
  SL.anki.call = async () => {
    throw new SL.anki.AnkiOffline('Anki is not running.');
  };
  const off = await send('anki.stats', {});
  assert.equal(off.ok, true);
  assert.equal(off.data.ok, false);
  assert.match(off.data.error, /not running/);
  assert.equal(off.data.deck, 'Subling');
  let calls = 0;
  const queries = [];
  SL.anki.call = async (action, params) => {
    calls++;
    if (action === 'getNumCardsReviewedByDay') return [['2026-12-07', 12], ['2026-12-06', 0], ['bad', 3]];
    queries.push(params.query);
    if (action === 'findNotes') return [1, 2, 3];
    if (/is:due/.test(params.query)) return [1, 2];
    if (/is:new/.test(params.query)) return [1];
    return [1, 2, 3, 4, 5];
  };
  const on = (await send('anki.stats', {})).data;
  assert.deepEqual(on, { ok: true, deck: 'Subling', due: 2, new: 1, total: 5, madeBySubling: 3, reviewsByDay: { '2026-12-07': 12 } });
  assert.ok(queries.includes('deck:"Subling" is:due'));
  assert.ok(queries.includes('note:"Subling Sentence"'));
  const n = calls;
  await send('anki.stats', {});
  assert.equal(calls, n, 'cached');
  const reviews = [];
  SL.anki.call = async (action, params) => reviews.push([action, params]);
  assert.deepEqual((await send('anki.review', {})).data, { ok: true });
  assert.deepEqual(reviews, [['guiDeckReview', { name: 'Subling' }]]);
  SL.anki.call = async () => {
    throw new Error('closed');
  };
  assert.deepEqual((await send('anki.review', { deck: 'X' })).data, { ok: false, error: 'closed' });
  SL.anki.call = real;
});

// ---------- updates ----------
test('cmpVersion compares versions numerically, releases above pre-releases', () => {
  const c = H.cmpVersion;
  assert.equal(c('2.1.0', '2.0.0'), 1);
  assert.equal(c('2.0.0', '2.1.0'), -1);
  assert.equal(c('2.10.0', '2.9.9'), 1);
  assert.equal(c('v2.1.0', '2.1.0'), 0);
  assert.equal(c('2.1', '2.1.0'), 0);
  assert.equal(c('2.1.0.1', '2.1.0'), 1);
  assert.equal(c('2.1.0-beta.1', '2.1.0'), -1);
  assert.equal(c('2.1.0', '2.1.0-rc.1'), 1);
  assert.equal(c('2.1.0-beta.2', '2.1.0-beta.10'), -1);
  assert.equal(c('2.1.0-alpha', '2.1.0-beta'), -1);
  assert.equal(c('3.0.0-beta', '2.9.0'), 1);
});

test('updates.get: fetches at most every 12 h, caches, falls back offline', async () => {
  delete local.updateCheck;
  const real = SL.net.fetchT;
  let fetches = 0;
  let reply = { tag_name: 'v2.2.0', html_url: 'https://github.com/dynnx/subling/releases/tag/v2.2.0', body: 'Notes' };
  SL.net.fetchT = async (url) => {
    fetches++;
    assert.equal(url, 'https://api.github.com/repos/dynnx/subling/releases/latest');
    if (!reply) throw new Error('offline');
    return { ok: true, status: 200, json: async () => reply };
  };
  const a = (await send('updates.get', {})).data;
  assert.equal(a.current, '2.1.0');
  assert.equal(a.latest, '2.2.0');
  assert.equal(a.available, true);
  assert.equal(a.url, 'https://github.com/dynnx/subling/releases/tag/v2.2.0');
  assert.equal(a.notes, 'Notes');
  assert.ok(a.checkedAt > 0);
  assert.equal(local.updateCheck.latest, '2.2.0');
  await send('updates.get', {});
  assert.equal(fetches, 1, 'cached for 12 h');
  reply = { tag_name: '2.1.0', html_url: 'https://evil.example/', body: '' };
  const b = (await send('updates.get', { force: true })).data;
  assert.equal(fetches, 2);
  assert.equal(b.available, false);
  assert.equal(b.url, 'https://github.com/dynnx/subling/releases/latest');
  // Offline: the last good answer.
  reply = null;
  local.updateCheck.checkedAt = Date.now() - 13 * 3600 * 1000;
  const c = (await send('updates.get', {})).data;
  assert.equal(c.latest, '2.1.0');
  // Offline with nothing cached: latest null, and no retry for an hour unless forced.
  delete local.updateCheck;
  const d = (await send('updates.get', {})).data;
  assert.equal(d.latest, null);
  assert.equal(d.available, false);
  const n = fetches;
  await send('updates.get', {});
  assert.equal(fetches, n);
  SL.net.fetchT = real;
});

// ---------- pages, menu, changelog ----------
test('openPage allows the home page; the toolbar menu opens it', async () => {
  const r = await send('openPage', { path: 'home/home.html' });
  assert.equal(r.ok, true, r.error);
  assert.equal(created.at(-1).url, 'ext://home/home.html');
  // menus() runs on install; call the installed listener path directly.
  const item = { menuItemId: 'sl-home' };
  menuClicks.at(-1)(item, undefined);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(created.at(-1).url, 'ext://home/home.html');
});

test('SL.CHANGELOG: newest first, dated, plain items', () => {
  assert.ok(Array.isArray(SL.CHANGELOG) && SL.CHANGELOG.length >= 3);
  // The newest entry is the version being built.
  assert.equal(SL.CHANGELOG[0].version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  for (let i = 0; i < SL.CHANGELOG.length; i++) {
    const e = SL.CHANGELOG[i];
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(e.items.length && e.items.every((x) => typeof x === 'string' && x));
    if (i) assert.equal(H.cmpVersion(SL.CHANGELOG[i - 1].version, e.version), 1);
  }
});

test('one day off a week keeps the streak', () => {
  const t = '2026-12-07';
  assert.deepEqual(H.streaks(['2026-12-05', '2026-12-04'], t, 1), { streak: 2, best: 2, off: ['2026-12-06'] }, 'missed yesterday: a day off');
  assert.equal(H.streaks(['2026-12-07', '2026-12-05', '2026-12-04'], t, 1).streak, 3, 'a gap between two active days');
  assert.deepEqual(H.streaks(['2026-12-04', '2026-12-03'], t, 1).streak, 0, 'two missed days break it');
  // Two gaps within a week: only the newer one is a day off.
  const two = H.streaks(['2026-12-07', '2026-12-05', '2026-12-03', '2026-12-02'], t, 1);
  assert.deepEqual([two.streak, two.off], [2, ['2026-12-06']]);
  // A week apart, both are days off.
  const apart = H.streaks(['2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-29', '2026-11-28'], t, 1);
  assert.deepEqual([apart.streak, apart.off], [9, ['2026-11-30']]);
  const weekly = H.streaks(['2026-12-07', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-28'], t, 1);
  assert.deepEqual([weekly.streak, weekly.off], [8, ['2026-12-06', '2026-11-29']]);
  assert.deepEqual(H.summarize({ '2026-12-05': { es: { watch: 5 } } }, { today: t }).off, ['2026-12-06'], 'activity.get carries the days off');
});
