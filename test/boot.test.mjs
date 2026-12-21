// content/boot.js (the small part on every page) asks for the rest only when the frame needs it,
// and content/inject.js keeps only a bounded copy of what the page reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BOOT = readFileSync(join(root, 'src/content/boot.js'), 'utf8');
const INJECT = readFileSync(join(root, 'src/content/inject.js'), 'utf8');
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// Each frame's look-out stops once its extension is gone (an old copy after an update).
const frames = [];
test.afterEach(() => frames.splice(0).forEach((ctx) => (ctx.chrome.runtime.id = undefined)));

/** A frame with boot.js in it. videos: [{ w, h }]; settings: what storage.sync holds. */
function frame({ host = 'example.com', path = '/', videos = [], settings = {}, top = true } = {}) {
  const docL = {};
  const winL = {};
  const msgL = [];
  const changeL = [];
  const sent = [];
  const video = (v) => ({ tagName: 'VIDEO', getBoundingClientRect: () => ({ width: v.w, height: v.h }) });
  const document = {
    hidden: false,
    documentElement: {},
    vids: videos.map(video),
    getElementsByTagName() {
      return this.vids;
    },
    querySelectorAll: () => [],
    addEventListener: (t, fn) => (docL[t] = (docL[t] || []).concat(fn)),
    hasFocus: () => true,
  };
  const ctx = {
    location: { hostname: host, pathname: path },
    document,
    setTimeout,
    clearTimeout,
    Promise,
    Object,
    String,
    window: null,
    chrome: {
      runtime: {
        id: 'test',
        sendMessage: async (m) => {
          sent.push(m);
          return { ok: true, data: true };
        },
        onMessage: { addListener: (fn) => msgL.push(fn) },
      },
      storage: {
        sync: { get: async () => ({ settings }) },
        onChanged: { addListener: (fn) => changeL.push(fn) },
      },
    },
  };
  ctx.window = { top: null, addEventListener: (t, fn) => (winL[t] = (winL[t] || []).concat(fn)) };
  if (top) ctx.window.top = ctx.window;
  ctx.globalThis = ctx;
  createContext(ctx);
  // boot.js compares window with window.top: the frame's own window is the context's `window`.
  runInContext(`var window = this.window; ${BOOT}`, ctx);
  const fire = (t, e) => (docL[t] || []).forEach((fn) => fn(e));
  const key = (e) => (winL.keydown || []).forEach((fn) => fn(e));
  const setSettings = (s) => changeL.forEach((fn) => fn({ settings: { newValue: s } }, 'sync'));
  const message = (m) =>
    new Promise((resolve) => {
      let async = false;
      for (const fn of msgL) async = fn(m, {}, resolve) || async;
      if (!async) resolve(undefined);
    });
  frames.push(ctx);
  const win = (t, e) => (winL[t] || []).forEach((fn) => fn(e));
  return { ctx, document, sent, fire, key, win, setSettings, message, video, loads: () => sent.filter((m) => m.type === 'content.load') };
}

test('boot: a page with no video, no subtitles and no look-up loads nothing', async () => {
  const f = frame({ videos: [{ w: 120, h: 80 }] }); // a small looping clip is not a video to watch
  await wait(1200);
  assert.equal(f.loads().length, 0);
  assert.equal(f.ctx.__sublingContent, true, 'Check this tab still sees Subling in the frame');
});

test('boot: a video big enough to watch loads the rest, once', async () => {
  const f = frame({ videos: [{ w: 960, h: 540 }] });
  await wait(300);
  f.fire('play', { target: { tagName: 'VIDEO' } });
  await wait(300);
  assert.equal(f.loads().length, 1);
  assert.equal(f.loads()[0].why, 'video');
});

test('boot: a video that appears later is found', async () => {
  const f = frame();
  await wait(200);
  assert.equal(f.loads().length, 0);
  f.document.vids.push(f.video({ w: 640, h: 360 }));
  f.fire('loadedmetadata', { target: { tagName: 'VIDEO' } });
  await wait(300);
  assert.equal(f.loads().length, 1);
});

test('boot: never where Subling is off for the site, until it is turned on there', async () => {
  const f = frame({ host: 'example.com', videos: [{ w: 960, h: 540 }], settings: { disabledSites: ['example.com'] } });
  await wait(300);
  f.fire('subling:page', { detail: JSON.stringify({ kind: 'subs', url: 'x.vtt', text: 'WEBVTT' }) });
  f.key({ key: 'Shift', target: {} });
  await wait(200);
  assert.equal(f.loads().length, 0);
  f.setSettings({ disabledSites: [] });
  await wait(300);
  assert.equal(f.loads().length, 1);
});

test('boot: turned off everywhere, a video does not load it until it is turned on', async () => {
  const f = frame({ host: 'example.com', videos: [{ w: 960, h: 540 }], settings: { enabled: false } });
  await wait(300);
  f.fire('subling:page', { detail: JSON.stringify({ kind: 'subs', url: 'x.vtt', text: 'WEBVTT' }) });
  await wait(200);
  assert.equal(f.loads().length, 0);
  f.setSettings({ enabled: true });
  await wait(300);
  assert.equal(f.loads().length, 1);
});

test('boot: turned off everywhere, a YouTube video still loads it (the button in its toolbar); a look-up key does not', async () => {
  const f = frame({ host: 'www.youtube.com', settings: { enabled: false } });
  await wait(100);
  f.key({ key: 'Shift', target: {} });
  await wait(200);
  assert.equal(f.loads().length, 0);
  f.document.vids.push(f.video({ w: 960, h: 540 }));
  f.fire('play', { target: { tagName: 'VIDEO' } });
  await wait(300);
  assert.equal(f.loads().length, 1);
});

test('boot: subtitles the page downloaded load it; so does the look-up key, but not while typing', async () => {
  const a = frame();
  await wait(100);
  a.fire('subling:page', { detail: JSON.stringify({ kind: 'ready' }) });
  await wait(50);
  assert.equal(a.loads().length, 0, 'the page bridge saying hello is not subtitles');
  a.fire('subling:page', { detail: JSON.stringify({ kind: 'netflix-tracks', tracks: [] }) });
  await wait(50);
  assert.equal(a.loads()[0].why, 'subtitles');

  const b = frame();
  await wait(100);
  b.key({ key: 'Shift', target: { tagName: 'INPUT' } });
  b.key({ key: 'a', target: {} });
  await wait(50);
  assert.equal(b.loads().length, 0);
  b.key({ key: 'Shift', target: { tagName: 'P' } });
  await wait(50);
  assert.equal(b.loads()[0].why, 'lookup');

  const c = frame({ settings: { pageLookupKey: 'Alt' } });
  await wait(100);
  c.key({ key: 'Shift', target: {} });
  await wait(50);
  assert.equal(c.loads().length, 0, 'only the look-up key picked in settings');
});

test('boot: colours on page text and chats load it straight away', async () => {
  const a = frame({ settings: { pageHighlight: true } });
  const b = frame({ host: 'www.youtube.com', path: '/live_chat', videos: [] });
  const c = frame({ host: 'www.youtube.com', path: '/feed', videos: [] });
  await wait(300);
  assert.equal(a.loads()[0].why, 'colours');
  assert.equal(b.loads()[0].why, 'chat');
  assert.equal(c.loads().length, 0);
});

test('boot: the toolbar menu hears "no video" from the top frame before the rest runs', async () => {
  const f = frame();
  await wait(50);
  const st = await f.message({ type: 'state' });
  assert.equal(st.noPlayer, true);
  assert.equal(st.host, 'example.com');
  const sub = frame({ top: false });
  await wait(50);
  assert.equal(await sub.message({ type: 'state' }), undefined, 'frames inside the page stay quiet');
  f.ctx.__sublingAnswers = true;
  assert.equal(await f.message({ type: 'state' }), undefined, 'main.js answers once it runs');
});

/** inject.js in a page whose own fetch answers with `next()`. */
function page(next) {
  const docL = {};
  const ctx = {
    location: { hostname: 'example.com', pathname: '/watch', search: '?v=1' },
    document: { readyState: 'loading', addEventListener: (t, fn) => (docL[t] = (docL[t] || []).concat(fn)), dispatchEvent: (e) => (docL[e.type] || []).forEach((fn) => fn(e)) },
    CustomEvent: class {
      constructor(type, o) {
        this.type = type;
        this.detail = o && o.detail;
      }
    },
    XMLHttpRequest: function () {},
    performance: { getEntriesByType: () => [] },
    setInterval: () => 0,
    setTimeout,
    fetch: async () => next(),
  };
  ctx.XMLHttpRequest.prototype = { open() {}, send() {} };
  ctx.window = ctx;
  createContext(ctx);
  runInContext(INJECT, ctx);
  return ctx;
}

test('inject: what is kept for a late content script stays small and belongs to this video only', async () => {
  let n = 0;
  let len = 0;
  const vtt = () => ({
    url: 'https://e.com/s' + ++n + '.vtt',
    headers: { get: (h) => (h === 'content-type' ? 'text/vtt' : '') },
    clone: () => ({ text: async () => 'WEBVTT\n\n00:00.000 --> 00:01.000\n' + 'x'.repeat(len) }),
  });
  const q = page(vtt);
  const download = async (size, times) => {
    len = size;
    for (let i = 0; i < times; i++) {
      await q.fetch('https://e.com/x.vtt'); // the page's player, through inject.js's hook
      await wait(2);
    }
  };
  const replayed = async () => {
    const got = [];
    q.document.addEventListener('subling:page', (e) => got.push(JSON.parse(e.detail)));
    q.document.dispatchEvent(new q.CustomEvent('subling:cmd', { detail: JSON.stringify({ id: 'r', cmd: 'replay' }) }));
    await wait(1);
    return got.filter((m) => m.kind === 'subs');
  };
  await download(1000, 20);
  assert.equal((await replayed()).length, 12, 'at most 12 files');
  await download(3_000_000, 3);
  const kept = await replayed();
  assert.ok(kept.length >= 1 && kept.reduce((s, m) => s + m.text.length, 0) <= 8_000_000, 'about 8 MB at most');
  // Another video on the same document: the last one's files are let go.
  q.location.search = '?v=2';
  assert.equal((await replayed()).length, 0);
});

test('boot: pointer movement listened for at document_start reaches the bar once main.js is in', async () => {
  const f = frame();
  const got = [];
  f.win('mousemove', { clientX: 1 }); // nothing loaded yet: no error, nothing to wake
  f.ctx.__sublingWake = (e, ms) => got.push([e.clientX, ms]);
  f.win('mousemove', { clientX: 2 });
  f.win('pointerdown', { pointerType: 'mouse' });
  f.win('pointerdown', { pointerType: 'touch', clientX: 3 });
  assert.deepEqual(got, [[2, undefined], [3, 4000]]);
});

test('boot: keys listened for at document_start reach the key hub that loads later (core.js)', async () => {
  const f = frame();
  const got = [];
  f.ctx.__sublingEarly.keydown.push((e) => got.push('down ' + e.key));
  f.ctx.__sublingEarly.keyup.push((e) => got.push('up ' + e.key));
  f.win('keydown', { key: 'a', target: {} });
  f.win('keyup', { key: 'a', target: {} });
  assert.deepEqual(got, ['down a', 'up a']);
});
