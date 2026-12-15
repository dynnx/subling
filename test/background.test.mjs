// The service worker (bg/background.js) as Chrome runs it: listeners added when the script runs
// (so an event wakes a sleeping worker), only its own messages answered, one offscreen document,
// one daily reminder alarm, and the badge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// ---------- fake Chrome ----------
const ev = () => {
  const ls = [];
  return { ls, addListener: (f) => ls.push(f), removeListener: (f) => ls.splice(ls.indexOf(f), 1), hasListener: (f) => ls.includes(f) };
};
function area(name, onChanged) {
  const data = {};
  return {
    data,
    async get(k) {
      if (k == null) return structuredClone(data);
      const out = {};
      for (const key of Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k)) if (key in data) out[key] = structuredClone(data[key]);
      return out;
    },
    async set(o) {
      const changes = {};
      for (const [k, v] of Object.entries(o)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      for (const l of onChanged.ls) l(changes, name);
    },
    async remove(k) {
      const changes = {};
      for (const key of Array.isArray(k) ? k : [k]) {
        if (key in data) changes[key] = { oldValue: data[key] };
        delete data[key];
      }
      if (Object.keys(changes).length) for (const l of onChanged.ls) l(changes, name);
    },
  };
}

const onChanged = ev();
const alarms = new Map();
const alarmLog = [];
let contexts = []; // open offscreen documents
const offscreenLog = [];
const badge = { text: '', color: '', title: '' };
const menusMade = [];

const events = {
  onMessage: ev(), onInstalled: ev(), onStartup: ev(), onAlarm: ev(), onCommand: ev(), menuClicked: ev(),
  tabUpdated: ev(), tabRemoved: ev(), notifClicked: ev(), permAdded: ev(),
};

globalThis.chrome = {
  storage: { local: area('local', onChanged), sync: area('sync', onChanged), session: area('session', onChanged), onChanged },
  runtime: {
    id: 'abc',
    onMessage: events.onMessage,
    onInstalled: events.onInstalled,
    onStartup: events.onStartup,
    getURL: (p) => 'chrome-extension://abc/' + p,
    getManifest: () => ({ action: { default_title: 'Subling' }, content_scripts: [] }),
    async getContexts(f) {
      return contexts.filter((c) => f.documentUrls.includes(c.documentUrl));
    },
    async sendMessage(m) {
      if (m.target === 'offscreen') {
        if (!contexts.length) throw new Error('Could not establish connection. Receiving end does not exist.');
        offscreenLog.push(m.type);
        return m.data === 'bad' ? { ok: false, error: 'NotSupportedError' } : { ok: true };
      }
      throw new Error('Could not establish connection. Receiving end does not exist.');
    },
    lastError: null,
  },
  offscreen: {
    async createDocument(o) {
      await new Promise((r) => setTimeout(r, 5));
      if (contexts.length) throw new Error('Only a single offscreen document may be created.');
      offscreenLog.push('create');
      contexts.push({ contextType: 'OFFSCREEN_DOCUMENT', documentUrl: 'chrome-extension://abc/' + o.url });
    },
  },
  alarms: {
    async get(n) {
      return alarms.get(n);
    },
    async create(n, o) {
      alarmLog.push(['create', n]);
      alarms.set(n, { name: n, scheduledTime: o.when || Date.now() + (o.delayInMinutes || o.periodInMinutes) * 60e3, periodInMinutes: o.periodInMinutes });
    },
    async clear(n) {
      alarmLog.push(['clear', n]);
      return alarms.delete(n);
    },
    onAlarm: events.onAlarm,
  },
  action: {
    async setBadgeText(o) {
      badge.text = o.text;
    },
    async setBadgeBackgroundColor(o) {
      badge.color = o.color;
    },
    async setTitle(o) {
      badge.title = o.title;
    },
  },
  contextMenus: {
    removeAll(cb) {
      menusMade.length = 0;
      cb && cb();
    },
    create(o, cb) {
      if (menusMade.includes(o.id)) throw new Error('Cannot create item with duplicate id ' + o.id);
      menusMade.push(o.id);
      cb && cb();
    },
    onClicked: events.menuClicked,
  },
  commands: { onCommand: events.onCommand },
  notifications: { onClicked: events.notifClicked, create() {}, clear() {} },
  permissions: { onAdded: events.permAdded },
  tabs: {
    async query() {
      return [];
    },
    async create(p) {
      return { id: 1, url: p.url };
    },
    async sendMessage() {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    },
    onUpdated: events.tabUpdated,
    onRemoved: events.tabRemoved,
  },
};

const BG = ['shared/langs.js', 'shared/settings.js', 'shared/srs.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js', 'bg/anki.js', 'bg/cards.js', 'bg/sync.js', 'bg/home.js', 'bg/background.js'];
const SL = load(...BG);
// Taken before any await: what Chrome sees when the worker's script has run.
const atStart = Object.fromEntries(Object.entries(events).map(([k, e]) => [k, e.ls.length]));

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
/** Sends like chrome.runtime.sendMessage to the background's listener: [returned, response]. */
function send(msg, sender = {}) {
  return new Promise((resolve) => {
    let returned;
    const t = setTimeout(() => resolve([returned, undefined]), 300);
    returned = events.onMessage.ls[0](msg, sender, (r) => {
      clearTimeout(t);
      resolve([returned, r]);
    });
    if (returned !== true) {
      clearTimeout(t);
      resolve([returned, undefined]);
    }
  });
}

test('every listener is added while the script runs, not after an await', () => {
  for (const k of ['onMessage', 'onInstalled', 'onStartup', 'onAlarm', 'onCommand', 'menuClicked', 'tabUpdated', 'tabRemoved', 'notifClicked']) {
    assert.ok(atStart[k] >= 1, k);
  }
  assert.equal(atStart.onMessage, 1, 'one message router');
});

test('the router keeps quiet about messages that are not its own', async () => {
  for (const m of [null, {}, { type: 'bookmarks.changed', key: 'x' }, { type: 'cards.changed' }, { type: 'no.such.thing' }, { target: 'offscreen', type: 'play' }]) {
    const [returned, res] = await send(m);
    assert.equal(returned, false, JSON.stringify(m));
    assert.equal(res, undefined);
  }
});

test('the router answers its own messages, once, asynchronously, with ok or an error', async () => {
  const [returned, res] = await send({ type: 'words.set', lang: 'es', words: ['hola'], status: 2 });
  assert.equal(returned, true);
  assert.deepEqual(res, { ok: true, data: 1 });
  const [r2, bad] = await send({ type: 'openPage', path: 'https://example.com/' });
  assert.equal(r2, true);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Not a Subling page/);
});

test('one offscreen document, made again after Chrome closed it', async () => {
  const b64 = Buffer.from('x').toString('base64');
  const runs = await Promise.all([1, 2, 3].map(() => send({ type: 'audio.play', data: b64, mime: 'audio/mpeg' })));
  for (const [, r] of runs) assert.deepEqual(r, { ok: true, data: true });
  assert.deepEqual(offscreenLog.filter((x) => x === 'create').length, 1);
  assert.equal(offscreenLog.filter((x) => x === 'play').length, 3);
  // Chrome closes an audio offscreen document after 30 s of silence.
  contexts = [];
  const [, again] = await send({ type: 'audio.play', data: b64, mime: 'audio/mpeg' });
  assert.deepEqual(again, { ok: true, data: true });
  assert.equal(offscreenLog.filter((x) => x === 'create').length, 2);
  // A document made by someone else in between is used, not an error.
  contexts = [];
  const make = chrome.offscreen.createDocument;
  chrome.offscreen.createDocument = async (o) => {
    contexts.push({ documentUrl: 'chrome-extension://abc/' + o.url });
    throw new Error('Only a single offscreen document may be created.');
  };
  try {
    assert.deepEqual((await send({ type: 'audio.play', data: b64 }))[1], { ok: true, data: true });
  } finally {
    chrome.offscreen.createDocument = make;
  }
  // The offscreen document's own failure reaches the page.
  const [, failed] = await send({ type: 'audio.play', data: 'bad' });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /NotSupportedError/);
});

test('the daily reminder alarm is set once for its hour, not again on every worker start', async () => {
  await settle();
  assert.ok(!alarms.has('sl-remind'), 'off by default');
  alarmLog.length = 0;
  await chrome.storage.local.set({ remindHour: 9 });
  await settle();
  const a = alarms.get('sl-remind');
  assert.ok(a);
  assert.equal(new Date(a.scheduledTime).getHours(), 9);
  assert.equal(a.periodInMinutes, 1440);
  // The worker starts again (any event wakes it): the alarm is kept as it is.
  alarmLog.length = 0;
  load('bg/background.js');
  await settle();
  assert.deepEqual(alarmLog.filter(([, n]) => n === 'sl-remind'), []);
  // Another hour: set again.
  await chrome.storage.local.set({ remindHour: 18 });
  await settle();
  assert.equal(new Date(alarms.get('sl-remind').scheduledTime).getHours(), 18);
  // Off: gone.
  await chrome.storage.local.set({ remindHour: 0 });
  await settle();
  assert.ok(!alarms.has('sl-remind'));
  // Periodic alarms are made once too.
  assert.ok(alarms.has('sl-flush') && alarms.has('sl-sync'));
  assert.ok(!alarmLog.some(([k, n]) => k === 'create' && (n === 'sl-flush' || n === 'sl-sync')));
});

test('context menus are made again on update without duplicates', () => {
  for (const reason of ['install', 'update', 'update']) for (const l of events.onInstalled.ls) l({ reason });
  for (const l of events.onStartup.ls) l();
  assert.deepEqual(menusMade.slice().sort(), ['sl-anki', 'sl-home', 'sl-lookup']);
});

test('the badge shows cards waiting for Anki, else cards due, and follows changes made elsewhere', async () => {
  await chrome.storage.local.set({ ankiQueue: [{ id: 1 }, { id: 2 }] });
  await settle(900);
  assert.equal(badge.text, '2');
  assert.match(badge.title, /2 cards waiting for Anki/);
  // Emptied by a restore or "Clear all data" on the options page, not through the background.
  await chrome.storage.local.remove('ankiQueue');
  await settle(900);
  assert.equal(badge.text, '');
  assert.equal(badge.title, 'Subling');
  // A card due now.
  const c = await SL.cards.add({ word: 'hola', lang: 'es', sentence: 'hola amigo' });
  assert.ok(c && c.id);
  await settle(900);
  assert.equal(badge.text, '1');
  assert.match(badge.title, /1 card to review/);
});
