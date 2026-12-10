import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// ---------- fake browser ----------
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
    async set(o) {
      const changes = {};
      for (const [k, v] of Object.entries(o)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      for (const l of listeners) l(changes, name);
    },
    async remove(k) {
      for (const key of Array.isArray(k) ? k : [k]) delete data[key];
    },
  };
}
const listeners = [];
const msgHandlers = [];
const onUpdated = [];
const onRemoved = [];
const onCommand = [];
const tabs = new Map(); // id -> tab
const sent = []; // [tabId, message]
const created = [];
const broadcast = [];
let nextTab = 100;
let lastError = null;
globalThis.chrome = {
  storage: {
    local: area('local', listeners),
    sync: area('sync', listeners),
    session: area('session', listeners),
    onChanged: { addListener: (f) => listeners.push(f) },
  },
  runtime: {
    onMessage: { addListener: (f) => msgHandlers.push(f) },
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    getURL: (x) => x,
    sendMessage: async (m) => broadcast.push(m),
    get lastError() {
      return lastError;
    },
  },
  alarms: { get: async () => null, create() {}, onAlarm: { addListener() {} } },
  action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
  commands: { onCommand: { addListener: (f) => onCommand.push(f) } },
  windows: { update: async () => ({}) },
  tabs: {
    async query(q) {
      const all = [...tabs.values()];
      return q && q.active ? all.filter((t) => t.active) : all;
    },
    async get(id) {
      if (!tabs.has(id)) throw new Error('No tab with id: ' + id);
      return tabs.get(id);
    },
    async update(id, p) {
      for (const t of tabs.values()) if (p.active) t.active = t.id === id;
      return tabs.get(id);
    },
    async create(p) {
      const t = { id: nextTab++, url: p.url, active: true, windowId: 1 };
      created.push(t);
      return t;
    },
    async sendMessage(id, m) {
      const t = tabs.get(id);
      if (!t || t.noSubling) throw new Error('Could not establish connection. Receiving end does not exist.');
      sent.push([id, m]);
      return { ok: true };
    },
    onUpdated: { addListener: (f) => onUpdated.push(f) },
    onRemoved: { addListener: (f) => onRemoved.push(f) },
  },
};
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/sync.js', 'bg/background.js');
const local = chrome.storage.local.data;
const session = chrome.storage.session.data;

function send(type, data, sender) {
  return new Promise((resolve) => {
    const h = msgHandlers[msgHandlers.length - 1];
    h(Object.assign({ type }, data), sender || {}, resolve);
  });
}
const settle = () => new Promise((r) => setTimeout(r, 10));
const yt = (id, extra) => 'https://www.youtube.com/watch?v=' + id + (extra || '');
const line = (time, extra) => Object.assign({ url: yt('abc123'), title: 'Video', site: 'youtube', time, end: time + 2, text: 'Hola ' + time, translation: 'Hi', lang: 'es' }, extra || {});

// ---------- add / list / remove ----------
test('bookmarks.add stores the line with id, ts and video key; the same line twice is one bookmark', async () => {
  const r = await send('bookmarks.add', { bookmark: line(83.24) });
  assert.equal(r.ok, true, r.error);
  const b = r.data;
  assert.equal(b.key, 'yt:abc123');
  assert.equal(b.id, SL.hash('yt:abc123|' + Math.round(83.24 * 10)));
  assert.ok(b.ts > 0);
  assert.equal(b.text, 'Hola 83.24');
  assert.deepEqual(local.bookmarks[b.id], b);
  // Same video (other URL form), same line → the existing bookmark.
  const again = await send('bookmarks.add', { bookmark: line(83.21, { url: 'https://youtu.be/abc123', text: 'other' }) });
  assert.equal(again.data.id, b.id);
  assert.equal(again.data.text, 'Hola 83.24');
  assert.equal(Object.keys(local.bookmarks).length, 1);
});

test('bookmarks.add fills a missing thumbnail on an existing line and rejects bad input', async () => {
  const thumb = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
  const before = (await send('bookmarks.list', {})).data[0];
  const r = await send('bookmarks.add', { bookmark: line(83.24, { thumb }) });
  assert.equal(r.data.thumb, thumb);
  assert.ok(r.data.ts > before.ts);
  assert.equal((await send('bookmarks.add', { bookmark: line(1, { url: 'javascript:alert(1)' }) })).ok, false);
  assert.equal((await send('bookmarks.add', { bookmark: line(NaN) })).ok, false);
  const huge = await send('bookmarks.add', { bookmark: line(2, { thumb: 'data:image/jpeg;base64,' + 'A'.repeat(100000) }) });
  assert.equal(huge.ok, true);
  assert.ok(!('thumb' in huge.data));
  const xss = await send('bookmarks.add', { bookmark: line(3, { thumb: 'data:text/html;base64,AAAA' }) });
  assert.ok(!('thumb' in xss.data));
});

test('bookmarks.list: newest first, only that video when a key is given, no tombstones', async () => {
  await send('bookmarks.add', { bookmark: line(10, { url: yt('other') }) });
  await settle();
  await send('bookmarks.add', { bookmark: line(20) });
  const all = (await send('bookmarks.list', {})).data;
  assert.ok(all.length >= 4);
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].ts >= all[i].ts);
  const mine = (await send('bookmarks.list', { key: 'yt:abc123' })).data;
  assert.ok(mine.every((b) => b.key === 'yt:abc123'));
  assert.equal((await send('bookmarks.list', { key: 'yt:other' })).data.length, 1);
});

test('bookmarks.remove leaves a tombstone; adding the line again brings it back newer', async () => {
  broadcast.length = 0;
  tabs.set(1, { id: 1, url: yt('abc123', '&t=5s'), active: false, windowId: 1 });
  tabs.set(2, { id: 2, url: 'https://example.com/', active: true, windowId: 1 });
  sent.length = 0;
  const b = (await send('bookmarks.list', { key: 'yt:abc123' })).data.find((x) => x.time === 20);
  const r = await send('bookmarks.remove', { id: b.id });
  assert.equal(r.data, true);
  assert.equal(local.bookmarks[b.id].deleted, true);
  assert.ok(local.bookmarks[b.id].ts >= b.ts);
  assert.ok(!(await send('bookmarks.list', {})).data.some((x) => x.id === b.id));
  // Players showing that video are told; other tabs aren't.
  assert.deepEqual(sent, [[1, { type: 'bookmarks.changed', key: 'yt:abc123' }]]);
  assert.ok(broadcast.some((m) => m.type === 'bookmarks.changed' && m.key === 'yt:abc123'));
  const tomb = local.bookmarks[b.id];
  const back = await send('bookmarks.add', { bookmark: line(20) });
  assert.equal(back.data.id, b.id);
  assert.ok(back.data.ts > tomb.ts);
  assert.equal((await send('bookmarks.remove', { id: 'nope' })).data, true);
});

test('cap: past 5000 live bookmarks the oldest become tombstones; old tombstones are purged', async () => {
  const all = {};
  const now = Date.now();
  for (let i = 0; i < 5000; i++) {
    const id = 'n' + i;
    all[id] = { id, ts: now - 100000 + i, key: 'k', url: 'https://example.com/v', time: i, end: i, text: '', translation: '', title: '', site: '', lang: '' };
  }
  all.oldTomb = { id: 'oldTomb', ts: now - 31 * 86400000, deleted: true };
  all.newTomb = { id: 'newTomb', ts: now - 86400000, deleted: true };
  await chrome.storage.local.set({ bookmarks: all });
  const r = await send('bookmarks.add', { bookmark: line(999) });
  assert.equal(r.ok, true);
  const live = Object.values(local.bookmarks).filter((b) => !b.deleted);
  assert.equal(live.length, 5000);
  assert.equal(local.bookmarks.n0.deleted, true);
  assert.ok(!local.bookmarks.n1.deleted);
  assert.ok(!('oldTomb' in local.bookmarks));
  assert.ok('newTomb' in local.bookmarks);
  await chrome.storage.local.set({ bookmarks: {} });
});

// ---------- open / jump ----------
test('bookmarks.open focuses a tab already on that video and tells it to seek', async () => {
  tabs.clear();
  tabs.set(1, { id: 1, url: yt('abc123', '&list=x'), active: false, windowId: 1 });
  tabs.set(2, { id: 2, url: 'https://example.com/', active: true, windowId: 1 });
  const b = (await send('bookmarks.add', { bookmark: line(42.5) })).data;
  sent.length = 0;
  const r = await send('bookmarks.open', { id: b.id });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.reused, true);
  assert.equal(tabs.get(1).active, true);
  assert.deepEqual(sent, [[1, { type: 'seek', time: 42.5 }]]);
  assert.equal(created.length, 0);
});

test('bookmarks.open opens only web addresses (a synced or restored bookmark may carry anything)', async () => {
  tabs.clear();
  await chrome.storage.local.set({ bookmarks: { evil: { id: 'evil', url: 'javascript:alert(1)', key: 'x:1', time: 3, at: 1 } } });
  created.length = 0;
  const r = await send('bookmarks.open', { id: 'evil' });
  assert.equal(r.ok, false);
  assert.equal(created.length, 0);
  await chrome.storage.local.set({ bookmarks: {} });
});

test('bookmarks.open opens a new tab (YouTube with &t=) and the player takes the jump once', async () => {
  tabs.clear();
  const b = (await send('bookmarks.add', { bookmark: line(83.9) })).data;
  const r = await send('bookmarks.open', { id: b.id });
  assert.equal(r.data.reused, false);
  assert.equal(created.at(-1).url, yt('abc123', '&t=83s'));
  assert.ok(session.pendingJumps['yt:abc123']);
  const j = await send('jump.take', { url: yt('abc123', '&t=83s') });
  assert.deepEqual(j.data, { time: 83.9 });
  assert.equal((await send('jump.take', { url: yt('abc123') })).data, null);
  assert.ok(!session.pendingJumps['yt:abc123']);
  assert.equal((await send('jump.take', { url: 'https://example.com/' })).data, null);
});

test('a pending jump survives a service-worker restart and expires after 2 minutes', async () => {
  tabs.clear();
  const page = { url: 'http://127.0.0.1:8080/video.html', time: 61, end: 63, text: 'x', lang: 'es' };
  const b = (await send('bookmarks.add', { bookmark: page })).data;
  await send('bookmarks.open', { id: b.id });
  assert.equal(created.at(-1).url, page.url, 'non-YouTube pages open as they are');
  // "Restart": a fresh copy of the background with empty memory, same storage.
  load('bg/background.js');
  assert.deepEqual((await send('jump.take', { url: page.url + '?t=3#y' })).data, { time: 61 });
  // Expired.
  await chrome.storage.session.set({ pendingJumps: { [b.key]: { time: 5, at: Date.now() - 121000 } } });
  assert.equal((await send('jump.take', { url: page.url })).data, null);
});

test('bookmarks.open on a tab without Subling yet remembers the jump instead', async () => {
  tabs.clear();
  tabs.set(5, { id: 5, url: yt('abc123'), active: false, windowId: 1, noSubling: true });
  const b = (await send('bookmarks.add', { bookmark: line(7) })).data;
  const r = await send('bookmarks.open', { id: b.id });
  assert.equal(r.data.pending, true);
  assert.deepEqual((await send('jump.take', { url: yt('abc123') })).data, { time: 7 });
  assert.equal((await send('bookmarks.open', { id: 'gone' })).ok, false);
});

// ---------- capture permission ----------
test('capture.status: unsupported without tabCapture (Firefox, Safari)', async () => {
  const r = await send('capture.status', { tabId: 1 });
  assert.deepEqual(r.data, { supported: false, allowed: false });
  const a = await send('capture.allow', { tabId: 1 });
  assert.equal(a.data.ok, false);
  assert.equal(a.data.supported, false);
});

test('capture.allow remembers the tab until it goes to another site or closes', async () => {
  let invoked = new Set();
  chrome.offscreen = { createDocument: async () => {} };
  chrome.tabCapture = {
    getMediaStreamId(o, cb) {
      if (invoked.has(o.targetTabId)) {
        lastError = null;
        cb('stream-' + o.targetTabId);
      } else {
        lastError = { message: 'Extension has not been invoked for the current page (see activeTab permission). Chrome pages cannot be captured.' };
        cb(undefined);
      }
      lastError = null;
    },
  };
  try {
    tabs.clear();
    tabs.set(9, { id: 9, url: 'https://www.youtube.com/watch?v=abc123', active: true, windowId: 1 });
    let r = await send('capture.allow', { tabId: 9 });
    assert.equal(r.data.ok, false);
    assert.match(r.data.error, /Alt\+R/);
    assert.deepEqual((await send('capture.status', { tabId: 9 })).data, { supported: true, allowed: false });

    invoked.add(9);
    r = await send('capture.allow', { tabId: 9 });
    assert.deepEqual(r.data, { ok: true, supported: true });
    assert.deepEqual(session.captureTabs, { 9: true });
    assert.equal((await send('capture.status', {}, { tab: { id: 9 } })).data.allowed, true);

    // Same site: kept. Another site: cleared.
    onUpdated.forEach((f) => f(9, { url: 'https://www.youtube.com/watch?v=zzz' }));
    await settle();
    assert.equal((await send('capture.status', { tabId: 9 })).data.allowed, true);
    onUpdated.forEach((f) => f(9, { url: 'https://example.com/' }));
    await settle();
    assert.equal((await send('capture.status', { tabId: 9 })).data.allowed, false);

    await send('capture.allow', { tabId: 9 });
    onRemoved.forEach((f) => f(9));
    await settle();
    assert.deepEqual(session.captureTabs, {});

    // Recording without a grant explains how to give one.
    invoked = new Set();
    const rec = await send('tabAudio.start', {}, { tab: { id: 9 } });
    assert.equal(rec.ok, false);
    assert.match(rec.error, /Alt\+R/);

    // The allow-capture command: allows the active tab and shows a toast there.
    invoked.add(9);
    tabs.set(9, { id: 9, url: 'https://www.youtube.com/watch?v=abc123', active: true, windowId: 1 });
    sent.length = 0;
    await onCommand.at(-1)('allow-capture', tabs.get(9));
    assert.deepEqual(sent, [[9, { type: 'toast', text: 'Image and audio capture allowed on this tab', kind: 'ok' }]]);
    assert.equal((await send('capture.status', { tabId: 9 })).data.allowed, true);
    invoked.clear();
    sent.length = 0;
    await onCommand.at(-1)('allow-capture', tabs.get(9));
    assert.equal(sent[0][1].kind, 'error');
    assert.equal((await send('capture.status', { tabId: 9 })).data.allowed, false);

    // While the tab is being recorded Chrome refuses a second stream id: that still means allowed,
    // and an unrelated error doesn't wipe a remembered grant.
    invoked.add(9);
    await send('capture.allow', { tabId: 9 });
    const real = chrome.tabCapture.getMediaStreamId;
    chrome.tabCapture.getMediaStreamId = (o, cb) => {
      lastError = { message: 'Cannot capture a tab with an active stream.' };
      cb(undefined);
      lastError = null;
    };
    assert.deepEqual((await send('capture.allow', { tabId: 9 })).data, { ok: true, supported: true });
    const busy = await send('tabAudio.start', {}, { tab: { id: 9 } });
    assert.match(busy.error, /already recording/);
    assert.equal((await send('capture.status', { tabId: 9 })).data.allowed, true);
    chrome.tabCapture.getMediaStreamId = real;
  } finally {
    delete chrome.offscreen;
    delete chrome.tabCapture;
  }
});

// ---------- light mode ----------
test('readings: nothing in light mode', async () => {
  await SL.setSettings({ renderMode: 'light' });
  const r = await send('readings', { words: ['食べる'], lang: 'ja' });
  assert.deepEqual(r.data, []);
  await SL.setSettings({ renderMode: 'full' });
});
