// Subling for the Mac's page bridge (mac/web/mpv-glue.js): synced lyrics (LRC) become subtitle lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadGlue() {
  const posted = [];
  const el = () => ({ style: {}, classList: { toggle() {} }, querySelector: () => null, dispatchEvent() {}, addEventListener() {} });
  const ctx = {
    SL: { sites: { SITES: [] }, parse: { cleanText: (s) => s.replace(/\s+/g, ' ').trim() } },
    webkit: { messageHandlers: { mpv: { postMessage: (m) => (posted.push(m), Promise.resolve(null)) } } },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, body: el(), addEventListener() {} },
    performance: { now: () => 0 },
    setInterval: () => 0,
    setTimeout: () => 0,
    clearTimeout() {},
    Event: class {},
    history: { replaceState() {} },
    location: { pathname: '/mac/overlay.html' },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(join(root, 'mac/web/mpv-glue.js'), 'utf8'), ctx);
  // Objects made in the bridge's own context: compare them as plain data.
  const plain = (x) => JSON.parse(JSON.stringify(x));
  return { api: { _parseLrc: (t, d) => plain(ctx.__slMpv._parseLrc(t, d)), _spreadLines: (t, d) => plain(ctx.__slMpv._spreadLines(t, d)) }, posted: { get 0() { return plain(posted[0]); } } };
}

test('the bridge says it is ready', () => {
  const { posted } = loadGlue();
  assert.deepEqual(posted[0], { op: 'ready' });
});

test('LRC lyrics: lines end where the next starts, tags and empty stamps are skipped, repeats fan out', () => {
  const { api } = loadGlue();
  const lrc = [
    '[ar:Stromae]',
    '[ti:Alors on danse]',
    '[00:07.33] Alors on',
    '[00:11.48] Alors on',
    '[00:15.37]',
    '[00:16.65] Qui dit étude dit travail',
    '[00:40.00][01:20.50] Alors on danse',
    '[01:59.9] ♪',
    'no stamp here',
  ].join('\n');
  const cues = api._parseLrc(lrc, 207);
  assert.deepEqual(
    cues.map((c) => [c.start, +c.end.toFixed(2), c.text]),
    [
      [7.33, 11.48, 'Alors on'],
      [11.48, 15.37, 'Alors on'],
      [16.65, 26.65, 'Qui dit étude dit travail'], // capped at 10 s
      [40, 50, 'Alors on danse'],
      [80.5, 90.5, 'Alors on danse'],
    ]
  );
});

test('LRC lyrics: the other voice of a duet goes on the other side, its mark out of the text', () => {
  const { api } = loadGlue();
  const cues = api._parseLrc('[00:01.00]v1: Hola\n[00:02.00]v2: Baby\n[00:03.00]V2: no es una voz\n[00:04.00]fin', 6);
  assert.deepEqual(cues.map((c) => [c.text, c.side || 'l']), [['Hola', 'l'], ['Baby', 'r'], ['V2: no es una voz', 'l'], ['fin', 'l']]);
});

test('LRC lyrics: the last line ends with the song, and short or odd stamps still read', () => {
  const { api } = loadGlue();
  const cues = api._parseLrc('[0:01] Hola\r\n[00:02.5] Qué tal\r\n[03:00:50] Adiós', 182);
  assert.deepEqual(cues.map((c) => [c.start, c.end, c.text]), [
    [1, 2.5, 'Hola'],
    [2.5, 12.5, 'Qué tal'],
    [180.5, 182, 'Adiós'],
  ]);
});

test('lyrics without times are spread over the song, in order, headings left out', () => {
  const { api } = loadGlue();
  const cues = api._spreadLines('[Chorus]\nshort\n\na much longer line that takes more time to sing\nlast', 200);
  assert.deepEqual(cues.map((c) => c.text), ['short', 'a much longer line that takes more time to sing', 'last']);
  assert.ok(cues[0].start > 0 && cues[2].end <= 200);
  assert.ok(cues[0].end === cues[1].start && cues[1].end === cues[2].start);
  assert.ok(cues[1].end - cues[1].start > cues[0].end - cues[0].start);
  assert.deepEqual(api._spreadLines('', 200), []);
});

test('the flowing lyrics style nothing of the player’s: they are drawn in the same shadow root', () => {
  const read = (f) => readFileSync(join(root, f), 'utf8');
  const flow = read('mac/web/flow.js');
  const box = /box\.className = '([\w-]+)'/.exec(flow)[1];
  const css = /const CSS = `([\s\S]*?)`;/.exec(flow)[1];
  // The bar's flag sits in .fl: styled as the lyrics' box it was cut to a sliver.
  assert.match(read('src/content/player.js'), /class="fl"/);
  assert.notEqual(box, 'fl');
  assert.doesNotMatch(css, /\.fl(?![-\w])/);
  assert.doesNotMatch(read('src/content/player.js') + read('src/content/styles.js'), new RegExp(`[."' ]${box}(?![-\\w])`));
});

// ui/nav.js on a page of the iPhone app, the Mac app or a browser.
function loadNav(shim) {
  const html = [];
  const classes = new Set();
  const el = () => ({
    classList: { add: (c) => classes.add(c), toggle() {} },
    dataset: {},
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    append() {},
    prepend() {},
    querySelector: () => el(),
    querySelectorAll: () => [],
    set innerHTML(h) {
      html.push(h);
    },
  });
  const ctx = {
    SL: {},
    __slShim: shim,
    document: { querySelector: () => null, createElement: el, documentElement: el(), body: el(), head: el() },
    location: { pathname: '/home/home.html', hash: '' },
    getComputedStyle: () => ({ backgroundColor: '#161618' }),
    matchMedia: () => el(),
    MutationObserver: class {
      observe() {}
    },
    addEventListener() {},
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(join(root, 'src/ui/nav.js'), 'utf8'), ctx);
  return { html: html.join(''), classes };
}

test('the sidebar: in the Mac app with Browse Music, in a browser without it, not in the iPhone app', () => {
  const mac = loadNav({ mac: true });
  assert.match(mac.html, /options\/options\.html/);
  assert.match(mac.html, /Browse Music/);
  assert.ok(mac.classes.has('sl-has-nav') && !mac.classes.has('sl-app'));
  const browser = loadNav(undefined);
  assert.match(browser.html, /options\/options\.html/);
  assert.doesNotMatch(browser.html, /Browse Music/);
  const phone = loadNav({ mac: false });
  assert.equal(phone.html, '');
  assert.ok(phone.classes.has('sl-app') && !phone.classes.has('sl-has-nav'));
});
