// End-to-end test: loads the built Chrome extension into headless Chromium, opens a local
// video page, and checks subtitles, lookups, word status, transcript, page lookup and an
// Anki card (against a mock AnkiConnect server), play modes, the corner button and video settings,
// the subtitle browser, keys and bookmarks.
//   npm run build && npm run e2e        (or EXT=src node test/e2e/run.mjs for the unbuilt source)
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const ext = process.env.EXT || join(root, 'dist', 'chrome'); // EXT=src runs against the unbuilt source
const out = join(here, 'out');
mkdirSync(out, { recursive: true });

const clip = join(here, 'site', 'media', 'clip16.webm');
const wordMp3 = join(here, 'site', 'media', 'word.mp3'); // a native speaker's recording, stubbed
if (!existsSync(wordMp3)) {
  mkdirSync(dirname(wordMp3), { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100', '-t', '0.6', '-c:a', 'libmp3lame', '-b:a', '64k', wordMp3]);
}
if (!existsSync(clip)) {
  mkdirSync(dirname(clip), { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x26333d:size=1280x720:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '16', '-c:v', 'libvpx', '-b:v', '400k', '-c:a', 'libopus', clip]);
}

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};

// ---------- local site ----------
const TYPES = { '.html': 'text/html', '.vtt': 'text/vtt', '.webm': 'video/webm' };
const site = http.createServer((req, res) => {
  const p = join(here, 'site', decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!existsSync(p)) return res.writeHead(404).end();
  const data = readFileSync(p);
  const range = req.headers.range;
  const type = TYPES[extname(p)] || 'application/octet-stream';
  if (range && type.startsWith('video')) {
    const [s, e] = range.replace('bytes=', '').split('-');
    const start = +s;
    const end = e ? +e : data.length - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Access-Control-Allow-Origin': '*' });
    return res.end(data.subarray(start, end + 1));
  }
  res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' });
  res.end(data);
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const siteUrl = `http://127.0.0.1:${site.address().port}/`;

// ---------- mock AnkiConnect ----------
const anki = [];
const ankiServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const j = JSON.parse(body || '{}');
    anki.push(j);
    const results = {
      requestPermission: { permission: 'granted', requireApikey: false, version: 6 },
      version: 6,
      deckNames: ['Default'],
      modelNames: ['Basic'],
      modelFieldNames: ['Front', 'Back'],
      createModel: {},
      createDeck: 1,
      storeMediaFile: (j.params && j.params.filename) || 'x',
      addNote: 1700000000000,
      findNotes: [],
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ result: j.action in results ? results[j.action] : null, error: null }));
  });
});
await new Promise((r) => ankiServer.listen(0, '127.0.0.1', r));
const ankiUrl = `http://127.0.0.1:${ankiServer.address().port}`;

// ---------- browser ----------
const profile = mkdtempSync(join(tmpdir(), 'subling-e2e-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 800 },
  args: ['--mute-audio', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
// Silent: the computer voice (speechSynthesis) speaks through the system, past --mute-audio.
await ctx.addInitScript(() => {
  if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = function (u) { setTimeout(() => { try { u.dispatchEvent(new Event('end')); } catch {} }, 30); };
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];
check('extension service worker started', !!extId, extId);

await sw.evaluate(async (ankiUrl) => {
  await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', ankiUrl, onboarded: true, pauseOnHover: false } });
  // The overlay's shadow root is closed for pages; these checks look into it, so open it for them
  // (the closed one is checked at the end).
  await chrome.storage.local.set({ devOpenShadow: true });
}, ankiUrl);

// The install tab with the welcome page opens by itself; close it.
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();

const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('crash', () => console.log('✖ page crashed'));
await page.goto(siteUrl);
await page.waitForFunction(() => window.__subsLoaded > 0);

// Helpers: the overlay lives in an open shadow root; settings and storage through the worker.
const sr = (fn, arg) => page.evaluate(([src, a]) => new Function('root', 'a', src)(document.querySelector('subling-ui').shadowRoot, a), [fn, arg]);
const vid = () => page.evaluate(() => { const v = document.getElementById('v'); return { t: v.currentTime, p: v.paused, r: v.playbackRate }; });
const setS = (patch) => sw.evaluate(async (patch) => {
  const s = (await chrome.storage.sync.get('settings')).settings || {};
  await chrome.storage.sync.set({ settings: Object.assign({}, s, patch) });
}, patch);
const getS = () => sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings || {});
const toastText = () => sr("const t = root.querySelector('.sl-toast.show'); return t ? t.textContent : '';");
const at = async (t, play) => {
  await page.evaluate(([t, play]) => { const v = document.getElementById('v'); v.currentTime = t; return play ? v.play() : v.pause(); }, [t, play]);
  await page.waitForTimeout(250);
};

// Start playback inside the first line.
await page.evaluate(() => {
  const v = document.getElementById('v');
  v.currentTime = 1.0;
  return v.play();
});
await page.waitForTimeout(500);
await page.evaluate(() => document.getElementById('v').pause());

const stage = page.locator('subling-ui .sl-stage');
await stage.waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
check('overlay attached to the video', (await stage.count()) === 1);

const primary = page.locator('subling-ui .sl-primary');
await page.waitForFunction(() => {
  const host = document.querySelector('subling-ui');
  const el = host && host.shadowRoot.querySelector('.sl-primary');
  return el && el.textContent.includes('perro');
}, null, { timeout: 8000 }).catch(() => {});
const pText = (await primary.textContent().catch(() => '')) || '';
check('Spanish subtitle captured from the network and shown', pText.includes('El perro come pan'), pText);

const secondary = page.locator('subling-ui .sl-secondary');
await page.waitForTimeout(1500);
const sText = (await secondary.textContent().catch(() => '')) || '';
check('English <track> subtitle shown as translation', sText.includes('The dog eats bread'), sText);

const words = await page.locator('subling-ui .sl-primary .w').count();
check('words are clickable spans', words === 7, `${words} words`);
const newCount = await page.locator('subling-ui .sl-primary .w.st-new').count();
check('unknown words are marked new', newCount === 7, `${newCount}`);

// A page's made-up key events are no shortcuts: Shift+K (the line is known) and B (bookmark) do nothing.
{
  const before = await sw.evaluate(async () => JSON.stringify([(await chrome.storage.local.get('w:es'))['w:es'] || {}, (await chrome.storage.local.get('bookmarks')).bookmarks || []]));
  await page.evaluate(() => {
    for (const [key, code, shiftKey] of [['K', 'KeyK', true], ['b', 'KeyB', false]]) {
      for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { key, code, shiftKey, bubbles: true, composed: true, cancelable: true }));
    }
  });
  await page.waitForTimeout(600);
  const after = await sw.evaluate(async () => JSON.stringify([(await chrome.storage.local.get('w:es'))['w:es'] || {}, (await chrome.storage.local.get('bookmarks')).bookmarks || []]));
  const known = await page.locator('subling-ui .sl-primary .w.st-new').count();
  check('key events made up by the page trigger no shortcut (Shift+K, B)', before === after && known === 7, `${known} new; ${before === after ? 'storage unchanged' : after}`);
}

// The bar at the top of the video is on by default (with its stats); the corner button steps aside.
const topBar = await sr("const t = root.querySelector('.sl-top'); return t ? { flag: !!t.querySelector('.tb .flag'), known: t.querySelector('.known').textContent, corner: getComputedStyle(root.querySelector('.sl-corner')).display } : null;");
check('the bar at the top of the video is built by default', !!topBar && topBar.flag && /known/.test(topBar.known) && topBar.corner === 'none', JSON.stringify(topBar));
await page.screenshot({ path: join(out, '1-subtitles.png') });

// The play-mode button opens its menu: the modes and the pausing switches (owner 2026-12-08).
await sr("root.querySelector('.tb [data-act=playmode]').click();");
await page.waitForTimeout(200);
const pmPop = await sr("const p = root.querySelector('.tpop'); return { open: !p.hidden && p.dataset.kind === 'pm', modes: p.querySelectorAll('[data-pmode]').length, sws: p.querySelectorAll('input[data-pset]').length };");
check('play-mode button opens a menu with the modes and switches', pmPop.open && pmPop.modes >= 8 && pmPop.sws >= 3, JSON.stringify(pmPop));
const hoverOn = (o) => o.pauseOnHover !== false; // a default (on) is not stored
const hoverWas = hoverOn(await getS());
await sr("root.querySelector('.tpop [data-pmode=hybrid]').click();");
await page.waitForTimeout(300);
await sr("root.querySelector('.tpop input[data-pset=pauseOnHover]').closest('label').click();");
await page.waitForTimeout(300);
const pmS = await getS();
const pmUi = await sr("const p = root.querySelector('.tpop'); return { open: !p.hidden, on: p.querySelector('[data-pmode=hybrid]').getAttribute('aria-checked'), wait: !!p.querySelector('[data-pun]') };");
check('…picking a mode and a switch saves them, the menu stays open', pmS.playMode === 'hybrid' && hoverOn(pmS) === !hoverWas && pmUi.open && pmUi.on === 'true' && pmUi.wait, JSON.stringify({ mode: pmS.playMode, hover: hoverOn(pmS), ...pmUi }));
await page.locator('subling-ui .tpop').screenshot({ path: join(out, '1b-playmode-menu.png') });
// The menu is a dialog (as its button says); the modes are a radio group in it, one Tab stop, arrows pick.
const pmAria = await sr("const p = root.querySelector('.tpop'); const g = p.querySelector('[role=radiogroup]'); const r = [...p.querySelectorAll('[data-pmode]')]; return { dialog: p.getAttribute('role'), btn: root.querySelector('.tb [data-act=playmode]').getAttribute('aria-haspopup'), group: !!g && r.every((x) => g.contains(x) && x.getAttribute('role') === 'radio'), stray: p.querySelectorAll('[role^=menuitem]').length, tabbable: r.filter((x) => x.tabIndex === 0).map((x) => x.dataset.pmode), order: r.map((x) => x.dataset.pmode) };");
check('…the play-mode menu is a dialog with the modes as one radio group (no menu items outside a menu)', pmAria.dialog === 'dialog' && pmAria.btn === 'dialog' && pmAria.group && !pmAria.stray && pmAria.tabbable.join() === 'hybrid', JSON.stringify(pmAria));
await sr("root.querySelector('.tpop [data-pmode=hybrid]').focus();");
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(400);
const after = pmAria.order[(pmAria.order.indexOf('hybrid') + 1) % pmAria.order.length];
const pmKey = await sr("const f = root.activeElement; return { focus: f && f.dataset.pmode, checked: f && f.getAttribute('aria-checked'), tab: f && f.tabIndex };");
const pmKeyS = await getS();
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(400);
const pmBack = (await getS()).playMode;
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const pmEsc = await sr("const f = root.activeElement; return { closed: root.querySelector('.tpop').hidden, focus: f && f.dataset.act, expanded: root.querySelector('.tb [data-act=playmode]').getAttribute('aria-expanded') };");
check('…↓ picks the next mode and keeps the focus on it, ↑ goes back, Esc closes and returns to the button', pmKeyS.playMode === after && pmKey.focus === after && pmKey.checked === 'true' && pmKey.tab === 0 && pmBack === 'hybrid' && pmEsc.closed && pmEsc.focus === 'playmode' && pmEsc.expanded === 'false', JSON.stringify({ after, mode: pmKeyS.playMode, ...pmKey, back: pmBack, ...pmEsc }));
await setS({ playMode: 'default', pauseOnHover: hoverWas });
await page.waitForTimeout(300);

// ---------- lookup card ----------
// Wiktionary's page for perro and Commons' MP3 copy of its recording are answered here (both
// services limit busy addresses), and every request for a recording is noted.
const natStub = (w) => w.evaluate((b64) => {
  if (globalThis.__natStub) return;
  globalThis.__natStub = true;
  const f = globalThis.fetch;
  globalThis.__natReq = [];
  const WT = '==Spanish==\n===Pronunciation===\n{{es-pr|+<audio:LL-Q1321 (spa)-Test-perro.wav<a:Spain>>}}\n* {{audio|es|Es-am-lat-perro.ogg|a=Latin America}}\n===Noun===\n';
  globalThis.fetch = (u, o) => {
    const url = String((u && u.url) || u);
    if (/en\.wiktionary\.org\/w\/api\.php\?action=parse&page=perro&/.test(url)) return Promise.resolve(new Response(JSON.stringify({ parse: { wikitext: WT } }), { headers: { 'content-type': 'application/json' } }));
    if (/upload\.wikimedia\.org/.test(url)) {
      globalThis.__natReq.push(url);
      return Promise.resolve(new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'audio/mpeg' } }));
    }
    return f(u, o);
  };
}, readFileSync(wordMp3).toString('base64'));
await natStub(sw);
await page.locator('subling-ui .sl-primary .w', { hasText: 'perro' }).click();
const card = page.locator('subling-ui .sl-card');
await card.waitFor({ timeout: 5000 }).catch(() => {});
check('lookup card opens on click', (await card.count()) === 1);
await page.waitForFunction(() => {
  const el = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card .gloss');
  return el && el.textContent.trim().length > 0;
}, null, { timeout: 10000 }).catch(() => {});
const gloss = (await page.locator('subling-ui .sl-card .gloss').textContent().catch(() => '')) || '';
check('Google translation in the card', /dog/i.test(gloss), gloss);
await page.waitForTimeout(2500);
const cardText = (await card.textContent()) || '';
check('Wiktionary definitions in the card', /Wiktionary/.test(cardText));
check('example sentences in the card', /Example sentences/.test(cardText) || /More examples/.test(cardText));
check('sentence translation in the card', /kitchen/i.test(cardText));
// A native speaker: the button shows when Wiktionary has recordings; each press plays the next.
const natBtn = page.locator('subling-ui .sl-card [data-act=native]');
check('native speaker: the button shows when Wiktionary has recordings', (await natBtn.count()) === 1);
await natBtn.click();
await page.waitForTimeout(1200);
const nat1 = await page.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card .nat')?.textContent || '');
const natReq1 = await sw.evaluate(() => globalThis.__natReq.slice());
check('native speaker: a press plays the recording’s MP3 copy and says whose it is', natReq1.length === 1 && /transcoded\/.*LL-Q1321_\(spa\)-Test-perro\.wav\.mp3$/.test(natReq1[0]) && nat1 === 'Spain · 1/2', `${nat1} ${natReq1.join(' ')}`);
const errToast = await page.evaluate(() => /didn’t load/.test(document.querySelector('subling-ui').shadowRoot.querySelector('.sl-toast')?.textContent || ''));
check('native speaker: it played (no fallback to the computer voice)', !errToast);
await page.keyboard.press('Shift+P');
await page.waitForTimeout(1200);
const nat2 = await page.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card .nat')?.textContent || '');
const natReq2 = await sw.evaluate(() => globalThis.__natReq.slice());
check('native speaker: Shift+P plays the next speaker', nat2 === 'Latin America · 2/2' && natReq2.length === 2 && /Es-am-lat-perro\.ogg\.mp3$/.test(natReq2[1]), `${nat2} ${natReq2.length}`);
await page.screenshot({ path: join(out, '2-card.png') });

// Status: press 3 (Known)
await page.keyboard.press('3');
await page.waitForTimeout(400);
const knownSpan = await page.locator('subling-ui .sl-primary .w.st-known', { hasText: 'perro' }).count();
check('pressing 3 marks the word known', knownSpan === 1);
const stored = await sw.evaluate(async () => (await chrome.storage.local.get('w:es'))['w:es']);
check('word status saved in storage', stored && stored.perro === 2, JSON.stringify(stored));

// Phrase: → extends the selection to the next word
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(300);
const hw = (await page.locator('subling-ui .sl-card .word').textContent()) || '';
check('→ extends the lookup to a phrase', hw.trim() === 'perro come', hw);
await page.keyboard.press('ArrowLeft');

// Anki: Q on the open card adds it in one key
anki.length = 0;
await page.keyboard.press('q');
await page.waitForFunction(() => {
  const el = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card .ft .primary');
  return el && /Added|Saved/.test(el.textContent);
}, null, { timeout: 30000 }).catch(() => {});
const actions = anki.map((a) => a.action);
check('AnkiConnect: built-in note type created', actions.includes('createModel'), actions.join(','));
const media = anki.filter((a) => a.action === 'storeMediaFile').map((a) => a.params.filename);
check('AnkiConnect: screenshot stored', media.some((f) => f.endsWith('.jpg')), media.join(','));
check('AnkiConnect: sentence audio stored', media.some((f) => /\.(webm|ogg|wav)$/.test(f)), media.join(','));
const add = anki.find((a) => a.action === 'addNote');
const f = add ? add.params.note.fields : {};
check('AnkiConnect: note added to the Subling deck', !!add && add.params.note.deckName === 'Subling');
check('note: sentence with the word in bold', /<b>perro<\/b>/.test(f.Sentence || ''), f.Sentence);
check('note: sentence translation', /kitchen/i.test(f.SentenceTranslation || ''), f.SentenceTranslation);
check('note: definition', /dog/i.test(f.Definition || ''), (f.Definition || '').slice(0, 80));
check('note: image + audio fields', /<img src=/.test(f.Image || '') && /\[sound:/.test(f.SentenceAudio || ''));
const audio = anki.find((a) => a.action === 'storeMediaFile' && /\.(webm|ogg|wav)$/.test(a.params.filename));
check('recorded audio is a real clip', audio && audio.params.data.length > 4000, audio ? `${audio.params.data.length} b64 chars` : '');
await page.screenshot({ path: join(out, '3-added.png') });
await page.keyboard.press('Escape');

// ---------- Anki closed: card waits in the queue, then goes out ----------
await setS({ ankiUrl: 'http://127.0.0.1:9', ankiScreenshot: false, ankiAudio: false });
await page.waitForTimeout(300);
await page.locator('subling-ui .sl-primary .w', { hasText: 'cocina' }).click();
await page.waitForTimeout(1500);
await page.keyboard.press('q');
await page.waitForTimeout(2500);
const queued = await sw.evaluate(async () => ((await chrome.storage.local.get('ankiQueue')).ankiQueue || []).length);
check('Anki closed: card is kept in the queue', queued === 1, `${queued} queued`);
const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
check('toolbar badge shows the waiting card', badge === '1', badge);
anki.length = 0;
await setS({ ankiUrl, ankiScreenshot: true, ankiAudio: true });
const flushed = await sw.evaluate(() => self.SL.anki.flush());
check('queued card is sent when Anki is back', flushed.sent === 1 && anki.some((a) => a.action === 'addNote'), JSON.stringify(flushed));
await page.keyboard.press('Escape');

// ---------- navigation keys ----------
await at(4, false);
await page.mouse.move(10, 10);
await page.keyboard.press('d');
await page.waitForTimeout(500);
const tNext = (await vid()).t;
check('D jumps to the next line', tNext > 5.6 && tNext < 7, tNext.toFixed(2));
await page.keyboard.press('a');
await page.waitForTimeout(400);
const tPrev = (await vid()).t;
check('A goes back a line', tPrev > 2.5 && tPrev < 4.2, tPrev.toFixed(2));
await at(4, false);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(400);
const tArr = (await vid()).t;
check('→ (arrow keys) jumps to the next line', tArr > 5.6 && tArr < 7, tArr.toFixed(2));
await page.evaluate(() => document.getElementById('v').pause());
const tA0 = (await vid()).t;
await page.keyboard.press('Alt+ArrowLeft');
await page.waitForTimeout(400);
const tA1 = (await vid()).t;
check('Alt+← goes back 5 seconds', Math.abs(tA0 - 5 - tA1) < 0.4 || (tA0 < 5 && tA1 < 0.3), `${tA0.toFixed(2)} → ${tA1.toFixed(2)}`);

// ---------- play mode: stop after lines (lines here are only 0.2 s apart) ----------
await setS({ playMode: 'hybrid' });
await page.waitForTimeout(200);
await at(1, true);
await page.waitForTimeout(2400);
const ap1 = await vid();
check('Stop after lines: pauses at the end of the line', ap1.p && ap1.t > 2.4 && ap1.t < 2.9, JSON.stringify(ap1));
await page.keyboard.press('d');
await page.waitForTimeout(1200);
const ap2 = await vid();
check('D after the stop plays the next line instead of stopping again', !ap2.p && ap2.t > 3.6, JSON.stringify(ap2));
await page.waitForTimeout(2200);
const ap3 = await vid();
check('…and stops at the end of that line', ap3.p && ap3.t > 5.1 && ap3.t < 5.6, JSON.stringify(ap3));
await page.keyboard.press('s');
await page.waitForTimeout(1000);
const ap4 = await vid();
check('S replays the line without stopping straight away', !ap4.p && ap4.t > 3.4 && ap4.t < 5.2, JSON.stringify(ap4));
await page.evaluate(() => document.getElementById('v').pause());
// Play on by itself after 2 s: a bar under the line runs out meanwhile, then the video plays on.
await setS({ unpauseAfter: 2 });
await page.mouse.move(2, 2); // off the subtitles: pointing at them keeps the stop
await at(4.2, true);
await page.waitForFunction(() => document.getElementById('v').paused, null, { timeout: 3000 }).catch(() => {});
await page.waitForTimeout(300);
const wait1 = await page.evaluate(() => { const w = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-wait'); const v = document.getElementById('v'); return { p: v.paused, t: +v.currentTime.toFixed(2), shown: !w.hidden && w.getBoundingClientRect().width > 20, scale: new DOMMatrix(getComputedStyle(w).transform).a }; });
await page.waitForTimeout(2200);
const wait2 = await page.evaluate(() => { const v = document.getElementById('v'); return { p: v.paused, t: +v.currentTime.toFixed(2), shown: !document.querySelector('subling-ui').shadowRoot.querySelector('.sl-wait').hidden }; });
check('Play on after a stop: the wait runs out under the line, then the video plays on', wait1.p && wait1.t > 5.1 && wait1.shown && wait1.scale < 0.95 && wait1.scale > 0.4 && !wait2.p && !wait2.shown && wait2.t > 5.5, JSON.stringify({ wait1, wait2 }));
await page.evaluate(() => document.getElementById('v').pause());
await setS({ unpauseAfter: 0 });

// A card made just after its line played: the sound and picture come from what played (tape.js),
// and the video stays where the play mode stopped it.
{
  anki.length = 0;
  const deckIds = await sw.evaluate(async () => Object.keys((await chrome.storage.local.get('deck')).deck || {}));
  await at(0, true);
  await page.waitForTimeout(3300);
  const before = await vid();
  await page.mouse.move(10, 10);
  await page.keyboard.press('q');
  const t0 = Date.now();
  let seeks = 0;
  while (Date.now() - t0 < 15000 && !anki.some((a) => a.action === 'addNote')) {
    const n = await vid();
    if (Math.abs(n.t - before.t) > 0.1) seeks++;
    await page.waitForTimeout(150);
  }
  const after = await vid();
  const files = anki.filter((a) => a.action === 'storeMediaFile').map((a) => a.params.filename);
  const wav = anki.find((a) => a.action === 'storeMediaFile' && /\.wav$/.test(a.params.filename));
  // the card it made goes again (the Cards checks count the deck)
  await sw.evaluate(async (old) => {
    const deck = (await chrome.storage.local.get('deck')).deck || {};
    for (const id of Object.keys(deck)) if (!old.includes(id)) await self.SL.cards.remove(id);
  }, deckIds);
  check('a card just after its line: sound and picture from what played, the video stays put', before.p && after.p && Math.abs(after.t - before.t) < 0.05 && !seeks && !!wav && wav.params.data.length > 20000 && files.some((f) => f.endsWith('.jpg')), JSON.stringify({ before, after, seeks, files, wav: wav && wav.params.data.length }));
}

// ---------- play mode: stop at new words ----------
// Every word of line 2 known: it plays through; line 3 (new words) stops.
const kept = await sw.evaluate(async () => {
  const w = (await chrome.storage.local.get('w:es'))['w:es'] || {};
  const before = { ...w };
  for (const k of ['dónde', 'está', 'la', 'biblioteca']) w[k] = 2;
  await chrome.storage.local.set({ 'w:es': w });
  return before;
});
await setS({ playMode: 'newWords' });
await page.waitForTimeout(500);
await at(2.85, true);
await page.waitForTimeout(3000);
const nw1 = await vid();
check('Stop at new words: a line of known words plays through', !nw1.p && nw1.t > 5.6, JSON.stringify(nw1));
await page.waitForTimeout(3200);
const nw2 = await vid();
check('…and it stops after the next line with new words', nw2.p && nw2.t > 8.1 && nw2.t < 8.8, JSON.stringify(nw2));
await page.evaluate(() => document.getElementById('v').pause());
await sw.evaluate(async (before) => chrome.storage.local.set({ 'w:es': before }), kept);
await page.waitForTimeout(300);

// ---------- play mode: translation first ----------
await setS({ playMode: 'primed' });
await page.waitForTimeout(200);
await at(2.3, true);
await page.waitForTimeout(1200);
const pr = await vid();
const prUi = await sr("const st = root.querySelector('.sl-stage'); return { hold: st.classList.contains('hold-sec'), sec: root.querySelector('.sl-secondary').textContent, pri: getComputedStyle(root.querySelector('.sl-primary')).display };");
check('Translation first: stops just before the next line', pr.p && pr.t > 2.6 && pr.t < 3.05, JSON.stringify(pr));
check('…showing only the translation', prUi.hold && prUi.pri === 'none' && /library/i.test(prUi.sec), JSON.stringify(prUi));
await page.screenshot({ path: join(out, '4-primed.png') });
await page.keyboard.press('d');
await page.waitForTimeout(600);
const pr2 = await vid();
const pr2Ui = await sr("return getComputedStyle(root.querySelector('.sl-primary')).display + '|' + root.querySelector('.sl-primary').textContent;");
check('D plays the waiting line, now with the line shown', !pr2.p && pr2.t > 3 && pr2.t < 4.2 && /biblioteca/.test(pr2Ui), `${JSON.stringify(pr2)} ${pr2Ui}`);
await page.evaluate(() => document.getElementById('v').pause());

// ---------- play mode: subtitles on pause ----------
await setS({ playMode: 'showOnPause' });
await at(3.5, true);
await page.waitForTimeout(300);
const sop1 = await sr("return root.querySelector('.sl-stage').classList.contains('m-hide');");
await page.evaluate(() => document.getElementById('v').pause());
await page.waitForTimeout(200);
const sop2 = await sr("return root.querySelector('.sl-stage').classList.contains('m-hide');");
check('Subtitles on pause: hidden while playing, shown when paused', sop1 && !sop2, `${sop1}/${sop2}`);

// V cycles play modes
await page.keyboard.press('v');
await page.waitForTimeout(300);
check('V moves to the next play mode', (await getS()).playMode === 'focus1t', (await getS()).playMode);
const chipV = await sr("const c = root.querySelector('.sl-modechip'); return !c.hidden && c.textContent;");
check('V names the new play mode on the picture', /One new word/.test(chipV || ''), String(chipV));
await page.waitForTimeout(2400);
await setS({ playMode: 'default' });
await page.waitForTimeout(400);
const chipS = await sr("const c = root.querySelector('.sl-modechip'); return !c.hidden && c.classList.contains('show');");
check('a play mode changed in the settings shows no label', !chipS);

// ---------- loop the line (O) and replay slower (Shift+S) ----------
await setS({ loopGap: 0.3 });
await at(3.4, true); // "¿Dónde está la biblioteca?" 3.0–5.5
await page.keyboard.press('o');
await page.waitForTimeout(300);
const loopOn = await sr("const b = root.querySelector('.sl-lp'); return b.classList.contains('on') && b.getAttribute('aria-pressed') === 'true';");
// The pause is short (loopGap 0.3 s): read the line in the same look that sees the pause.
const gapLine = await page
  .waitForFunction(() => {
    const v = document.getElementById('v');
    if (!(v.paused && v.currentTime > 5.2)) return null;
    return document.querySelector('subling-ui').shadowRoot.querySelector('.sl-primary').textContent || 'empty';
  }, null, { timeout: 6000, polling: 30 })
  .then((h) => h.jsonValue())
  .catch(() => 'the pause was not seen');
await page.screenshot({ path: join(out, '5b-loop.png') });
// After the line ends: a short pause, then back to its start.
await page.waitForFunction(() => { const t = document.getElementById('v').currentTime; return t > 2.8 && t < 4.2 && !document.getElementById('v').paused; }, null, { timeout: 6000 }).catch(() => {});
const loopBack = await page.evaluate(() => document.getElementById('v').currentTime);
const loopN = await sr("return root.querySelector('.sl-lp .n').textContent;");
check('…and the line stays on screen in the pause between passes', /biblioteca/.test(gapLine || ''), gapLine);
check('O loops the line: it starts again after it ends', loopOn && loopBack > 2.8 && loopBack < 4.2 && loopN === '2', `on ${loopOn}, t ${loopBack.toFixed(2)}, pass ${loopN}`);
await page.keyboard.press('o');
await page.waitForTimeout(200);
check('O again stops the loop', await sr("return !root.querySelector('.sl-lp').classList.contains('on');"));
// The last line running past the end of the video (here 3 s late: 14.5–16.4 in a 16 s clip) still loops.
await setS({ subtitleDelay: 3 });
await at(14.6, true);
await page.keyboard.press('o');
await page.waitForFunction(() => document.getElementById('v').ended, null, { timeout: 4000 }).catch(() => {});
await page.waitForFunction(() => { const v = document.getElementById('v'); return !v.paused && v.currentTime > 14 && v.currentTime < 15.5; }, null, { timeout: 3000 }).catch(() => {});
const endLoop = await page.evaluate(() => { const v = document.getElementById('v'); return { t: +v.currentTime.toFixed(2), p: v.paused, n: document.querySelector('subling-ui').shadowRoot.querySelector('.sl-lp .n').textContent }; });
check('O loops the last line when the video ends inside it', !endLoop.p && endLoop.t > 14 && endLoop.t < 15.5 && endLoop.n === '2', JSON.stringify(endLoop));
await page.keyboard.press('o');
await setS({ subtitleDelay: 0 });
// Another source in the same element (the next video, an ad): the loop belongs to the old one and stops.
await at(0.6, true);
await page.keyboard.press('o');
await page.waitForTimeout(200);
const loopWas = await sr("return root.querySelector('.sl-lp').classList.contains('on');");
await page.evaluate(() => document.getElementById('v').load());
await page.waitForTimeout(800);
const newSrc = await page.evaluate(() => { const v = document.getElementById('v'); return { t: +v.currentTime.toFixed(2), on: document.querySelector('subling-ui').shadowRoot.querySelector('.sl-lp').classList.contains('on') }; });
check('…and stops when the video changes under it', loopWas && !newSrc.on && newSrc.t < 0.5, JSON.stringify({ loopWas, ...newSrc }));
if (newSrc.on) await page.keyboard.press('o');
await page.evaluate(() => document.getElementById('v').pause());
await at(6.2, true); // "Los gatos duermen todo el día." 5.8–8.5
await page.keyboard.press('Shift+S');
await page.waitForTimeout(400);
const slowRate = await page.evaluate(() => document.getElementById('v').playbackRate);
const slowT = await page.evaluate(() => document.getElementById('v').currentTime);
await page.waitForFunction(() => document.getElementById('v').currentTime > 8.7, null, { timeout: 8000 }).catch(() => {});
await page.waitForTimeout(200);
const backRate = await page.evaluate(() => document.getElementById('v').playbackRate);
check('Shift+S replays the line slower, then normal speed comes back', Math.abs(slowRate - 0.7) < 0.01 && slowT < 6.6 && backRate === 1, `${slowRate} at ${slowT.toFixed(2)} → ${backRate}`);
await page.evaluate(() => document.getElementById('v').pause());
await setS({ loopGap: 1 });

// ---------- parts with no dialogue ----------
await setS({ skipSilence: '4' });
await page.waitForTimeout(200);
await page.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 8.7; return v.play(); });
await page.waitForFunction(() => document.getElementById('v').playbackRate === 4, null, { timeout: 1500 }).catch(() => {});
const sk1 = await vid();
check('Skip no dialogue: plays the gap at 4×', sk1.r === 4, JSON.stringify(sk1));
await page.waitForFunction(() => document.getElementById('v').playbackRate === 1, null, { timeout: 4000 }).catch(() => {});
const sk2 = await vid();
check('…and back to normal speed before the next line', sk2.r === 1 && sk2.t > 10.6 && sk2.t < 11.7, JSON.stringify(sk2));
await setS({ skipSilence: 'jump' });
await at(8.7, true);
await page.waitForTimeout(500);
const sk3 = await vid();
// 0.75 s after starting at 8.7 at normal speed: only a jump gets past 11.1 (to 0.3 s before the line).
check('Skip no dialogue (jump): goes straight to the next line', sk3.t > 11.1 && sk3.t < 12.1 && sk3.r === 1, JSON.stringify(sk3));
await setS({ skipSilence: 'off' });
await page.evaluate(() => document.getElementById('v').pause());

// ---------- remove bracketed text ----------
await at(12, false);
const br1 = (await primary.textContent()) || '';
await setS({ stripBrackets: true });
await page.waitForTimeout(400);
const br2 = (await primary.textContent()) || '';
const br2s = (await secondary.textContent()) || '';
check('bracketed text and speaker names shown by default', /música/.test(br1), br1);
check('Remove bracketed text: only the words are left', br2.trim() === 'Hola, amigo.' && br2s.trim() === 'Hello, friend.', `${br2} | ${br2s}`);
await setS({ stripBrackets: false });

// ---------- subtitle browser (G) ----------
await at(1, false);
await page.keyboard.press('g');
await page.waitForTimeout(500);
const rows = await page.locator('subling-ui .sl-panel .plist .row').count();
check('G opens the subtitle browser with every line', rows === 4, `${rows} rows`);
const panelTr = (await page.locator('subling-ui .sl-panel .row .s').first().textContent()) || '';
check('subtitle browser shows translations', /dog/i.test(panelTr), panelTr);
const curRow = await sr("const r = root.querySelector('.plist .row.cur'); return r ? r.dataset.i : null;");
check('subtitle browser marks the current line', curRow === '0', String(curRow));
await page.screenshot({ path: join(out, '5-browser.png') });
// Docked beside the page: the page is pushed left, so the (960 px) video stays fully visible.
await page.setViewportSize({ width: 1440, height: 800 });
await page.waitForTimeout(400);
const dockInfo = await page.evaluate(() => {
  const host = document.querySelector('subling-ui');
  const pr = host.shadowRoot.querySelector('.sl-panel').getBoundingClientRect();
  const vr = document.getElementById('v').getBoundingClientRect();
  return { panelLeft: Math.round(pr.left), videoLeft: Math.round(vr.left), videoRight: Math.round(vr.right), margin: getComputedStyle(document.documentElement).marginRight };
});
check('subtitle browser docks beside the video without covering it', dockInfo.videoRight <= dockInfo.panelLeft && dockInfo.videoLeft >= 0 && parseInt(dockInfo.margin) > 0, JSON.stringify(dockInfo));
const actW = await sr("const el = root.querySelector('.plist .row .acts'); return el ? getComputedStyle(el).position : '';");
check('hidden line buttons take no width in the list', actW === 'absolute', actW);
await page.screenshot({ path: join(out, '5b-browser-docked.png') });
await page.keyboard.press('g');
await page.waitForTimeout(300);
const undock = await page.evaluate(() => getComputedStyle(document.documentElement).marginRight);
check('closing the subtitle browser gives the page its width back', parseInt(undock) === 0, undock);
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(200);

// ---------- word status on the hovered word ----------
await at(1, false);
const pan = page.locator('subling-ui .sl-primary .w', { hasText: 'pan' });
await pan.hover();
await page.waitForTimeout(150);
await page.keyboard.press('2');
await page.waitForTimeout(400);
const st2 = await sw.evaluate(async () => (await chrome.storage.local.get('w:es'))['w:es']);
check('2 over a word marks it learning (no card open)', st2 && st2.pan === 1, JSON.stringify(st2));
await page.mouse.move(10, 10);

// ---------- ↑ / ⇧↑ (arrow keys): the learning-language line and the translation ----------
await page.mouse.move(10, 10);
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(300);
const upT = (await getS()).hideTarget === true;
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(300);
await page.keyboard.press('Shift+ArrowUp');
await page.waitForTimeout(300);
const upS = (await getS()).hideSecondary === true;
await page.keyboard.press('Shift+ArrowUp');
await page.waitForTimeout(300);
const upBack = !(await getS()).hideTarget && !(await getS()).hideSecondary;
check('↑ toggles the learning-language line, ⇧↑ the translation', upT && upS && upBack, `${upT}/${upS}/${upBack}`);
const tDown0 = (await vid()).t;
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(400);
const tDown = await vid();
check('↓ replays the line from its start', tDown.t >= 0.1 && tDown.t < 0.95, `${tDown0.toFixed(2)} → ${tDown.t.toFixed(2)}`);
await at(1, false);

// ---------- one-key line actions ----------
await page.keyboard.press('w');
await page.waitForTimeout(300);
const hidT = (await getS()).hideTarget === true && (await sr("return getComputedStyle(root.querySelector('.sl-primary')).display;")) === 'none';
await page.keyboard.press('w');
await page.waitForTimeout(300);
check('W hides and shows the learning-language line', hidT && !(await getS()).hideTarget);
await page.keyboard.press('r');
await page.waitForTimeout(200);
const offR = await sr("return root.querySelector('.sl-stage').classList.contains('off');");
await page.keyboard.press('r');
check('R hides all Subling subtitles', offR);
await page.keyboard.press('c');
await page.waitForTimeout(300);
check('C copies the line', /copied|copy/i.test(await toastText()), await toastText());
await page.keyboard.press('b');
await page.waitForTimeout(800);
const bms = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('bookmarks')).bookmarks || {}).filter((b) => !b.deleted));
check('B bookmarks the line', bms.length === 1 && /perro/.test(bms[0].text), JSON.stringify(bms.map((b) => b.text)));
const bmOn = await sr("return root.querySelector('.sl-bm').classList.contains('on');");
check('the bookmarked line shows its bookmark mark', bmOn);
{
  const lib = await ctx.newPage();
  await lib.goto(`chrome-extension://${extId}/library/library.html#bookmarks`);
  await lib.waitForTimeout(1200);
  const libText = (await lib.locator('.line .s').allTextContents().catch(() => [])).join(' | ');
  check('the library lists the bookmark', /perro/.test(libText), libText.slice(0, 80));
  // Going back: move the video away, then the bookmark's time button brings the tab back to the line.
  await page.evaluate(() => { const v = document.getElementById('v'); v.pause(); v.currentTime = 9; });
  const bmTime = bms[0].time;
  await lib.locator('.line .time[data-act=open]').first().click();
  let back = -1;
  for (let i = 0; i < 20 && Math.abs(back - bmTime) > 0.6; i++) {
    await page.waitForTimeout(250);
    back = await page.evaluate(() => document.getElementById('v').currentTime);
  }
  check('opening a bookmark goes back to its line', Math.abs(back - bmTime) <= 0.6, `${bmTime.toFixed(2)} → ${back.toFixed(2)}`);
  // Clicking the line opens it on the Study page, words tappable.
  const [study] = await Promise.all([ctx.waitForEvent('page'), lib.locator('.line .s[data-act=study]').first().click()]);
  await study.waitForLoadState('domcontentloaded');
  await study.waitForTimeout(1200);
  const words = await study.locator('.body .w').count();
  check('a bookmarked line opens on the Study page with tappable words', /study\/study\.html/.test(study.url()) && words >= 5, `${words} words`);
  await study.close();
  await lib.close();
  await page.bringToFront();
}
await page.keyboard.press('n');
await page.waitForTimeout(600);
const nWord = (await page.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '';
check('N looks up the first new word of the line', nWord.trim() === 'El', nWord);
await page.keyboard.press('n');
await page.waitForTimeout(600);
const nWord2 = (await page.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '';
check('N again moves to the next new word', nWord2.trim() === 'come', nWord2);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// Z picks a word with the keyboard: ← → move word by word, Enter looks it up, Esc leaves.
await page.keyboard.press('z');
await page.waitForTimeout(200);
const pick1 = await sr("const w = root.querySelector('.sl-primary .w.pk'); const l = root.querySelector('.sl-sr'); return { w: w && w.textContent, cur: w && w.getAttribute('aria-current'), live: l && l.getAttribute('aria-live'), say: l && l.textContent };");
check('Z picks the first new word of the line, and says it for screen readers', pick1.w === 'El' && pick1.cur === 'true' && pick1.live === 'polite' && /^El, new, word 1 of 7\. Left and right arrows move/.test(pick1.say || ''), JSON.stringify(pick1));
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(150);
const pick2 = await sr("return { w: root.querySelector('.sl-primary .w.pk')?.textContent, say: root.querySelector('.sl-sr')?.textContent, n: root.querySelectorAll('.sl-primary .w.pk').length };");
await page.keyboard.press('Enter');
await page.waitForTimeout(600);
const pickCard = ((await page.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '').trim();
check('→ moves to the next word (not the next line), Enter looks it up', pick2.w === 'perro' && pick2.n === 1 && /^perro, \w+, word 2 of 7\.$/.test(pick2.say || '') && pickCard === 'perro', JSON.stringify({ pick2, pickCard }));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const pickStill = await sr("return root.querySelectorAll('.sl-primary .w.pk').length;");
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const pickOff = await sr("return { n: root.querySelectorAll('.sl-primary .w.pk').length, say: root.querySelector('.sl-sr')?.textContent };");
check('Esc closes the card first, then leaves word picking', pickStill === 1 && pickOff.n === 0 && pickOff.say === 'Word picking off.', JSON.stringify({ pickStill, pickOff }));

// ---------- word level (Words page): a graph and a level; nothing is marked ----------
{
  const knownOnPage = () => page.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .w.st-known').length);
  const marks = () => sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('w:es'))['w:es'] || {}));
  const k0 = await knownOnPage();
  const m0 = await marks();
  const lv = await ctx.newPage();
  await lv.goto(`chrome-extension://${extId}/library/library.html#level`);
  await lv.waitForFunction(() => document.querySelectorAll('#wLevel .lv-col').length >= 5, null, { timeout: 30000 }).catch(() => {});
  const cols = await lv.locator('#wLevel .lv-col').count();
  check('word level: a graph of the most common words in five bands', cols === 5, `${cols} bands`);
  const navOn = await lv.evaluate(() => document.querySelector('.sl-nav [aria-current=page]')?.textContent.trim() || document.querySelector('.sl-nav .on')?.textContent.trim() || '');
  check('word level: the sidebar shows Words', /Words/.test(navOn), navOn);
  await lv.click('#wLevel .lv-col[data-lvl="2"]');
  await lv.waitForTimeout(400);
  const lvS = (await getS()).knownLevel || {};
  const lvUi = await lv.evaluate(() => ({ on: document.querySelectorAll('#wLevel .lv-col.on').length, txt: document.querySelector('#wLevel .muted')?.textContent || '' }));
  check('word level: a band picked sets the level (bands up to it shaded)', lvS.es === 2 && lvUi.on === 2 && /The 1,000 most common Spanish words count as known/.test(lvUi.txt), JSON.stringify({ lvS, ...lvUi }));
  await lv.locator('#wLevel').screenshot({ path: join(out, '6k-level.png') });
  await page.waitForTimeout(800);
  const k1 = await knownOnPage();
  check('word level: common words in the video lose their underline, none is marked', k1 > k0 && (await marks()) === m0, `known on screen ${k0} → ${k1}`);
  await lv.click('#wLevel .lv-seg [data-lvl="0"]');
  await page.waitForTimeout(800);
  check('word level: Off brings them back', (await knownOnPage()) === k0 && !((await getS()).knownLevel || {}).es, `${await knownOnPage()}`);
  await lv.close();
}

// ---------- the bar at the top ----------
const vb = await page.locator('#v').boundingBox();
const wake = async () => {
  await page.mouse.move(vb.x + 300, vb.y + 200);
  await page.mouse.move(vb.x + 320, vb.y + 210);
  await page.waitForTimeout(300);
};
await wake();
const tbState = await sr(`const t = root.querySelector('.tb');
  return { vis: getComputedStyle(t).visibility, pct: t.querySelector('.pct b').textContent, lvl: t.querySelector('.lvl').textContent, comp: !t.querySelector('.comp').hidden };`);
check('the bar shows while the pointer moves: level, % understood', tbState.vis === 'visible' && tbState.comp && /^\d+%$/.test(tbState.pct) && !!tbState.lvl, JSON.stringify(tbState));
await page.screenshot({ path: join(out, '7a-top-bar.png') });
// Four buttons on the bar (Translation, Play mode, Save, More); the rest wait in More, by name with their keys.
const barDefault = await sr("return [...root.querySelectorAll('.tb .tbb.ib')].filter((b) => getComputedStyle(b).display !== 'none' && !b.closest('.unp')).map((b) => b.dataset.act);");
check('the bar has four buttons: Translation, Play mode, Save, More', barDefault.join() === 'cc,playmode,addline,more', barDefault.join());
await page.locator('subling-ui .tb [data-act=more]').click();
await page.waitForTimeout(300);
const morePop = await sr("const p = root.querySelector('.tpop'); return { open: !p.hidden && p.dataset.kind === 'more', acts: [...p.querySelectorAll('.pi[data-act]')].map((b) => b.dataset.act), keys: p.querySelectorAll('.pi kbd').length, pins: p.querySelectorAll('[data-mpin]').length, expanded: root.querySelector('.tb [data-act=more]').getAttribute('aria-expanded') };");
check('More lists every other button by name, with its key, and a pin for each bar button', morePop.open && ['subs', 'bookmark', 'sheet', 'dashboard', 'pin', 'fold', 'keys', 'loop'].every((a) => morePop.acts.includes(a)) && morePop.keys >= 3 && morePop.pins >= 6 && morePop.expanded === 'true', JSON.stringify(morePop));
await page.screenshot({ path: join(out, '7a0-more-menu.png') });
await page.locator('subling-ui .tpop [data-mpin=dashboard]').click();
await page.waitForTimeout(400);
const pinnedDash = await sr("return getComputedStyle(root.querySelector('.tb [data-act=dashboard]')).display;");
const pinS = (await getS()).barPins;
check('a pin in More keeps that button on the bar, and is saved', pinnedDash !== 'none' && JSON.stringify(pinS) === '["dashboard"]', JSON.stringify({ pinnedDash, pinS }));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc closes More', await sr("return root.querySelector('.tpop').hidden;"));
// Lobby (More → Key words): the words said most here and not known yet, each line to hear, then start.
{
  const t0 = await page.evaluate(() => { const v = document.getElementById('v'); v.pause(); const t = v.currentTime; v.currentTime = 9.5; return t; });
  await wake();
  await page.locator('subling-ui .tb [data-act=more]').click();
  await page.waitForTimeout(200);
  await page.locator('subling-ui .tpop [data-act=lobby]').click();
  await page.waitForTimeout(400);
  const lob = await sr("const r = root.querySelector('.sl-recap'); return r && !r.hidden ? { title: r.querySelector('.rh strong').textContent, words: [...r.querySelectorAll('.lob .rwd')].map((b) => b.firstChild.textContent), hear: r.querySelectorAll('.lob [data-r=lhear]').length, start: !!r.querySelector('[data-r=lstart]') } : null;");
  check('Lobby lists the words said most and not known yet, each with its line to hear', !!lob && lob.title === 'Before you watch' && lob.words.length >= 1 && lob.words.length <= 5 && lob.hear === lob.words.length && lob.start, JSON.stringify(lob));
  await page.screenshot({ path: join(out, '7a1-lobby.png') });
  if (lob && lob.hear) {
    await page.locator('subling-ui .sl-recap [data-r=lhear]').first().click();
    const played = await page.waitForFunction(() => { const v = document.getElementById('v'); return !v.paused && v.currentTime < 3; }, null, { timeout: 4000 }).then(() => true, () => false);
    const back = await page.waitForFunction(() => { const v = document.getElementById('v'); return v.paused && Math.abs(v.currentTime - 9.5) < 0.4; }, null, { timeout: 8000 }).then(() => true, () => false);
    const still = await sr("return !root.querySelector('.sl-recap').hidden;");
    check('…a word’s line plays, then the video goes back to where it was and the lobby stays', played && back && still, JSON.stringify({ played, back, still }));
    await page.locator('subling-ui .sl-recap [data-r=lstart]').click();
    await page.waitForTimeout(300);
    const started = await page.evaluate(() => { const v = document.getElementById('v'); return { playing: !v.paused, t: v.currentTime }; });
    check('…and Start the video plays on from there', started.playing && started.t >= 9.4 && (await sr("return root.querySelector('.sl-recap').hidden;")), JSON.stringify(started));
  }
  await page.evaluate((t) => { const v = document.getElementById('v'); v.pause(); v.currentTime = t; }, t0);
  await page.waitForTimeout(300);
}
// The checks below use every button, so all of them go on the bar.
await setS({ barPins: ['subs', 'bookmark', 'words', 'i1', 'sheet', 'dashboard', 'pin', 'fold'] });
await page.waitForTimeout(400);
await wake();
// Less room (a site's own buttons beside it): the least needed items go, no button is cut off.
const squeeze = (px) => sr(`root.querySelector('.sl-top').parentElement.style.setProperty('--tb-l', a + 'px'); root.querySelector('.sl-top').parentElement.style.setProperty('--tb-r', a + 'px');`, px);
await squeeze(240);
await page.waitForTimeout(300);
const fit = await sr(`const t = root.querySelector('.tb'); const r = t.getBoundingClientRect(); const fold = t.querySelector('[data-act=fold]').getBoundingClientRect();
  return { over: t.scrollWidth - t.clientWidth, foldIn: fold.right <= r.right + 1 && fold.width > 0, pct: getComputedStyle(t.querySelector('.pct')).display, w: Math.round(r.width) };`);
check('a squeezed bar drops what matters least and keeps every button on it', fit.over <= 1 && fit.foldIn && fit.pct === 'none', JSON.stringify(fit));
await page.screenshot({ path: join(out, '7a2-top-bar-squeezed.png') });
await squeeze(0);
await page.waitForTimeout(300);
const unfit = await sr("return getComputedStyle(root.querySelector('.tb .pct')).display;");
check('…and shows them again with room', unfit !== 'none', unfit);
await page.locator('subling-ui .tb [data-act=fold]').click();
await page.waitForTimeout(400);
await wake();
const folded = await sr("return { tb: getComputedStyle(root.querySelector('.tb')).display, tab: getComputedStyle(root.querySelector('.sl-tab')).visibility };");
check('the bar folds into a small tab', folded.tb === 'none' && folded.tab === 'visible', JSON.stringify(folded));
await page.screenshot({ path: join(out, '7a-folded.png') });
await page.locator('subling-ui .sl-tab').click();
await page.waitForTimeout(400);
await wake();
const unfolded = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
check('the tab opens the bar again', unfolded === 'visible', unfolded);
// No on/off switch on the picture; turned off in the menu, Subling leaves the video whole, and comes back.
const offState = () => sr("return { stages: root.querySelectorAll('.sl-stage').length, sw: root.querySelectorAll('[data-act=power]').length, line: (root.querySelector('.sl-primary') || {}).textContent || '' };");
const on0 = await offState();
check('no on/off switch on the video', on0.stages === 1 && on0.sw === 0, JSON.stringify(on0));
await setS({ enabled: false });
await page.waitForTimeout(800);
await wake();
const off1 = await offState();
check('turned off in the menu: nothing is left on the video', off1.stages === 0 && off1.sw === 0, JSON.stringify(off1));
await setS({ enabled: true });
await page.waitForFunction(() => document.querySelector('subling-ui').shadowRoot.querySelector('.tb .comp'), null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(600);
const on1 = await offState();
check('…and turned on again, with the line back', on1.stages === 1 && !!on1.line.trim(), JSON.stringify(on1));
await wake();
const [dash] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), page.locator('subling-ui .tb [data-act=dashboard]').click()]);
check('the bar opens Subling (home page)', !!dash && /home\/home\.html/.test(dash.url()), dash && dash.url());
if (dash) await dash.close();
await page.bringToFront();
await wake();
// The flag: change the learning language right from the video.
await page.locator('subling-ui .tb [data-act=lang]').click();
await page.waitForTimeout(400);
const langPop = await sr("const p = root.querySelector('.tpop'); return p && !p.hidden ? { kind: p.dataset.kind, heads: [...p.querySelectorAll('h4')].map((h) => h.textContent), on: p.querySelector('.pi.on')?.dataset.code, n: p.querySelectorAll('[data-code]').length } : null;");
check('the flag opens the language menu (this video’s subtitles first)', !!langPop && langPop.kind === 'lang' && langPop.heads[0] === 'Subtitles on this video' && langPop.on === 'es' && langPop.n > 5, JSON.stringify(langPop));
await page.screenshot({ path: join(out, '7c-language-menu.png') });
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
const arrowFocus = await sr("const el = root.activeElement; return el && el.dataset ? el.dataset.code || el.tagName : null;");
check('↓ moves through the language menu', !!arrowFocus && arrowFocus !== 'INPUT', arrowFocus);
await page.keyboard.press('ArrowUp');
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(100);
await page.keyboard.type('fren');
await page.waitForTimeout(200);
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
const toFr = (await getS()).targetLang;
check('typing a name and Enter switches the learning language', toFr === 'fr', toFr);
const frFlag = await sr("const b = root.querySelector('.tb .lang'); return { title: b.title, warn: b.classList.contains('warn') };");
check('the flag shows French, marked: the subtitles here are Spanish', /^Learning French\. No French subtitles here: these are Spanish/.test(frFlag.title) && frFlag.warn, JSON.stringify(frFlag));
await wake();
await page.locator('subling-ui .tb [data-act=lang]').click();
// The marked flag opens the menu with "Why no subtitles?" checked: the tab check says why, with the fix.
await page.waitForFunction(() => { const b = document.querySelector('subling-ui').shadowRoot.querySelector('.tpop .pwhy'); return b && !/Checking/.test(b.textContent); }, null, { timeout: 5000 }).catch(() => {});
const why = await sr("const b = root.querySelector('.tpop .pwhy'); return b ? { title: b.querySelector('.wt').textContent, live: b.getAttribute('aria-live'), fixes: [...b.querySelectorAll('[data-why]')].map((x) => x.dataset.why + ':' + x.textContent), focus: root.activeElement && root.activeElement.dataset.why } : null;");
check('a marked flag says why: the subtitles are Spanish, with “Learn Spanish” to press', !!why && why.title === 'These subtitles are in Spanish, not French.' && why.live === 'polite' && why.fixes[0] === 'learn:Learn Spanish' && why.focus === 'learn', JSON.stringify(why));
await page.screenshot({ path: join(out, '7c1-why-no-subtitles.png') });
await page.locator('subling-ui .tpop [data-why=learn]').click();
await page.waitForTimeout(1200);
const backEs = await sr("return { lang: root.querySelector('.tb .lang').title, text: root.querySelector('.sl-primary')?.textContent || '', focus: !!root.querySelector('.sl-top :focus') };");
check('picking Spanish again brings the Spanish subtitles back (no focus left on the bar)', /Spanish/.test(backEs.lang) && /perro|gatos/.test(backEs.text) && !backEs.focus, JSON.stringify(backEs));
// Bookmarks: the count next to the bookmark opens this video's bookmarks; one goes back to its line.
await wake();
const bmCount = await sr("const b = root.querySelector('.tb .bmc'); return b && !b.hidden ? b.textContent.trim() : '';");
check('the bar counts this video’s bookmarks', bmCount === '1', bmCount);
await page.evaluate(() => { const v = document.getElementById('v'); v.pause(); v.currentTime = 9; });
await page.locator('subling-ui .tb .bmc').click();
await page.waitForTimeout(300);
const bmRows = await sr("return [...root.querySelectorAll('.tpop .bgo')].map((b) => b.textContent);");
check('the bookmarks menu lists the bookmarked line', bmRows.length === 1 && /perro/.test(bmRows[0]), JSON.stringify(bmRows));
await page.screenshot({ path: join(out, '7d-bookmarks-menu.png') });
await page.locator('subling-ui .tpop .bgo').first().click();
await page.waitForTimeout(500);
const bmBack = await page.evaluate(() => document.getElementById('v').currentTime);
check('a bookmark in the menu goes back to its line', Math.abs(bmBack - bms[0].time) <= 0.6, `${bms[0].time.toFixed(2)} → ${bmBack.toFixed(2)}`);
await page.evaluate(() => document.getElementById('v').pause());
await wake();
const [wordsPage] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), page.locator('subling-ui .tb .known').click()]);
check('the known count opens your words', !!wordsPage && /library\/library\.html#words\/es/.test(wordsPage.url()), wordsPage && wordsPage.url());
{
  const stored = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('w:es'))['w:es'] || {}).filter((v) => v === 2).length);
  const shownBar = ((await page.locator('subling-ui .tb .known b').textContent()) || '').replace(/\D/g, '');
  check('the bar’s known count is the number of known words in the flag’s language', +shownBar === stored, `${shownBar} vs ${stored}`);
  // A language with known words but no subtitles here (the flag's language, not the video's).
  await sw.evaluate(async () => chrome.storage.local.set({ 'w:fr': { bonjour: 2, merci: 2, chat: 1 } }));
  await setS({ targetLang: 'fr' });
  await page.waitForTimeout(700);
  const frBar = ((await page.locator('subling-ui .tb .known b').textContent()) || '').trim();
  check('…also for a language with no subtitles on this video', frBar === '2', frBar);
  await setS({ targetLang: 'es' });
  await page.waitForTimeout(500);
}
if (wordsPage) {
  // The words page: header counts, filter from the counts, select rows and change them at once.
  await wordsPage.waitForTimeout(800);
  const hero = await wordsPage.evaluate(() => ({ known: document.getElementById('wKnownN').textContent, saved: document.getElementById('wSavedN').textContent, rows: document.querySelectorAll('.wrow').length }));
  const st = await sw.evaluate(async () => (await chrome.storage.local.get('w:es'))['w:es'] || {});
  check('words page: the header counts known and saved words', +hero.known.replace(/\D/g, '') === Object.values(st).filter((v) => v === 2).length && +hero.saved.replace(/\D/g, '') === Object.keys(st).length && hero.rows === Object.keys(st).length, JSON.stringify(hero));
  await wordsPage.locator('.whero .wknown').click();
  const knownRows = await wordsPage.locator('.wrow').count();
  check('words page: the known count shows only known words', knownRows === Object.values(st).filter((v) => v === 2).length, String(knownRows));
  await wordsPage.locator('.whero .wknown').click(); // back to all
  await wordsPage.locator('#wSort').selectOption('az');
  const az = await wordsPage.evaluate(() => [...document.querySelectorAll('.wrow')].map((r) => r.dataset.w));
  check('words page: sort A to Z', az.join('|') === [...az].sort((a, b) => a.localeCompare(b, 'es')).join('|'), az.slice(0, 4).join(', '));
  const two = az.slice(0, 2);
  for (const w of two) await wordsPage.locator(`.wrow[data-w="${w}"] [data-wsel]`).check();
  const selN = (await wordsPage.locator('#wSelN').textContent()) || '';
  await wordsPage.locator('#wBulk [data-bulk="3"]').click();
  await wordsPage.waitForTimeout(400);
  const after = await sw.evaluate(async () => (await chrome.storage.local.get('w:es'))['w:es'] || {});
  check('words page: two selected words marked ignored at once', /^2 selected/.test(selN) && two.every((w) => after[w] === 3), `${selN}: ${two.map((w) => w + '=' + after[w]).join(', ')}`);
  await wordsPage.screenshot({ path: join(out, '7e-words-page.png') });
  // Put them back as they were.
  await sw.evaluate(async (prev) => { const w = (await chrome.storage.local.get('w:es'))['w:es'] || {}; Object.assign(w, prev); await chrome.storage.local.set({ 'w:es': w }); }, Object.fromEntries(two.map((w) => [w, st[w]])));
  await wordsPage.close();
}
await page.bringToFront();
// Know every word of "Los gatos duermen todo el día" but "día": that line becomes i+1.
await sw.evaluate(async () => {
  const w = (await chrome.storage.local.get('w:es'))['w:es'] || {};
  for (const k of ['los', 'gatos', 'duermen', 'todo', 'el']) w[k] = 2;
  await chrome.storage.local.set({ 'w:es': w });
});
await page.waitForTimeout(800);
await wake();
if (await sr("return !root.querySelector('.tb .i1n').hidden;")) {
  await page.locator('subling-ui .tb .i1n').click();
  await page.waitForTimeout(400);
  const i1f = await sr("return { open: !root.querySelector('.sl-panel').hidden, chip: root.querySelector('.sl-panel [data-act=filter-i1]').getAttribute('aria-pressed') };");
  check('the i+1 count opens the subtitle browser on those lines', i1f.open && i1f.chip === 'true', JSON.stringify(i1f));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
} else console.log('… no i+1 lines on the test video — i+1 button not counted');
await wake();
// CC: the subtitle tracks, right from the bar.
await page.locator('subling-ui .tb [data-act=cc]').click();
await page.waitForTimeout(300);
const ccRows = await sr("return [...root.querySelectorAll('.tpop [data-trk]')].map((b) => b.dataset.trk + ':' + b.querySelector('.nm').textContent + (b.classList.contains('on') ? '*' : ''));");
check('CC lists the tracks to learn from and the translation', ccRows.some((r) => /^primary:Spanish.*\*$/.test(r)) && ccRows.some((r) => /^secondary:English.*\*$/.test(r)) && ccRows.some((r) => /^secondary:None/.test(r)), JSON.stringify(ccRows));
await page.screenshot({ path: join(out, '7f-cc-menu.png') });
await page.locator('subling-ui .tpop [data-trk=secondary][data-id=off]').click();
await page.waitForTimeout(600);
const secOff = (await sr("return root.querySelector('.sl-secondary')?.textContent || '';")).trim();
check('choosing no translation in CC removes the translated line', secOff === '', secOff);
await wake();
await page.locator('subling-ui .tb [data-act=cc]').click();
await page.waitForTimeout(300);
await page.locator('subling-ui .tpop [data-trk=secondary]:not([data-id=off]):not([data-id=machine])').first().click();
await page.waitForTimeout(800);
const secBack = (await sr("return root.querySelector('.sl-secondary')?.textContent || '';")).trim();
check('…and choosing English brings it back', /dog|cats|kitchen/i.test(secBack), secBack);
// The lock keeps the bar on screen while the video plays.
await wake();
await page.locator('subling-ui .tb [data-act=pin]').click();
await page.waitForTimeout(300);
await page.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 0.5; v.play(); });
await page.mouse.move(2, 2);
await page.waitForTimeout(2900);
const pinnedVis = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
const pinPressed = await sr("return root.querySelector('.tb [data-act=pin]').getAttribute('aria-pressed');");
check('the lock keeps the bar on screen while playing', pinnedVis === 'visible' && pinPressed === 'true', `${pinnedVis} / ${pinPressed}`);
await page.locator('subling-ui .tb [data-act=pin]').click();
await page.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 0.5; v.play(); });
await page.mouse.move(2, 2);
await page.waitForTimeout(2900);
const unpinnedVis = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
await page.evaluate(() => document.getElementById('v').pause());
check('…and unlocking lets it fade again', unpinnedVis === 'hidden', unpinnedVis);
await wake();
// One button per job: no two buttons on the bar do the same thing.
const barActs = await sr("return [...root.querySelectorAll('.tb [data-act]')].map((b) => b.dataset.act);");
check('every button on the bar does something different', new Set(barActs).size === barActs.length && !barActs.includes('keys') && !barActs.includes('trmode'), barActs.join(' '));
await page.locator('subling-ui .tb [data-act=sheet]').click();
await page.waitForTimeout(300);
const sheetKeys = await sr("const s = root.querySelector('.sl-sheet'); return !s.hidden && !!s.querySelector('.keys details') && root.querySelector('.tb [data-act=sheet].ib').classList.contains('on');");
check('the settings button opens the sheet, with the keyboard shortcuts in it', sheetKeys);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// The subtitle browser button (it also shows the level) opens and closes the browser.
await wake();
await page.locator('subling-ui .tb .comp').click();
await page.waitForTimeout(300);
const compOpen = await sr("return !!root.querySelector('.sl-panel:not([hidden])') && root.querySelector('.tb .comp').getAttribute('aria-expanded') === 'true';");
check('the level button opens the subtitle browser', compOpen);
await page.locator('subling-ui .tb .comp').click();
await page.waitForTimeout(300);
// Translation shown / blurred / hidden lives in the CC menu now.
await wake();
await page.locator('subling-ui .tb [data-act=cc]').click();
await page.locator('subling-ui .tpop [data-cc=tr-blur]').click();
await page.waitForTimeout(300);
const trS = (await getS()).translationMode;
const trBtn = await sr("const b = root.querySelector('.tpop:not([hidden]) [data-cc=tr-blur]'); return b ? b.classList.contains('on') : 'menu closed';");
const blurOn = trS === 'blur' && trBtn === true;
await page.locator('subling-ui .tpop [data-cc=tr-show]').click();
await page.waitForTimeout(300);
const trS2 = (await getS()).translationMode;
const trOpen = await sr("return !!root.querySelector('.tpop:not([hidden]) [data-cc=tr-show]');");
check('the CC menu shows, blurs or hides the translation', blurOn && (trS2 || 'show') === 'show', `${trS} ${trBtn} → ${trS2}, menu open ${trOpen}`);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// ---------- corner button + video settings (bar off) ----------
await setS({ toolbar: 'hidden' });
await page.mouse.move(2, 2);
await page.waitForTimeout(2800);
const cornerBefore = await sr("return getComputedStyle(root.querySelector('.sl-corner')).visibility;");
await page.mouse.move(vb.x + 300, vb.y + 200);
await page.mouse.move(vb.x + 320, vb.y + 210);
await page.waitForTimeout(350);
const cornerOn = await sr("return getComputedStyle(root.querySelector('.sl-corner')).visibility;");
check('corner button hidden at rest, shows while the pointer moves over the video', cornerBefore === 'hidden' && cornerOn === 'visible', `${cornerBefore} → ${cornerOn}`);
await page.locator('subling-ui .sl-corner').click();
await page.waitForTimeout(300);
const sheet = page.locator('subling-ui .sl-sheet');
check('corner button opens the video settings', await sheet.isVisible());
const sub = (await page.locator('subling-ui .sh-sub').textContent()) || '';
check('video settings show the track and comprehension', /Spanish/.test(sub) && /% known/.test(sub), sub);
check('9 play modes to choose from', (await page.locator('subling-ui .sl-sheet .mode').count()) === 9);
const sheetTabs = await sr("const s = root.querySelector('.sl-sheet'); return { tabs: [...s.querySelectorAll('[role=tab]')].map((t) => t.textContent + (t.getAttribute('aria-selected') === 'true' ? '*' : '')), panes: [...s.querySelectorAll('[role=tabpanel]')].filter((p) => !p.hidden).map((p) => p.dataset.pane), groups: [...s.querySelectorAll('.mgh')].map((h) => h.textContent) };");
check('video settings come in three tabs, Play first, with the play modes in three groups', sheetTabs.tabs.join() === 'Play*,Subtitles,Look' && sheetTabs.panes.join() === 'play' && sheetTabs.groups.join() === 'Just watch,Pause for me,Test me', JSON.stringify(sheetTabs));
await page.screenshot({ path: join(out, '6-video-settings.png') });
await page.locator('subling-ui .sl-sheet .mode[data-mode=listening]').click();
await page.waitForTimeout(300);
check('choosing a play mode saves it', (await getS()).playMode === 'listening');
// The words' translations are answered here: the free translators limit busy addresses (Google
// sends its "sorry" page to a machine running many tests), and then only "come" got one and the
// checks below failed (e2e:live covers the real services).
// "come" comes back with the wrong meaning ("comes"), and its other meanings are ["comes", "eats"]:
// the line's translation ("The dog eats bread…") has "eats", so that one goes under it.
await sw.evaluate(() => {
  const SL = self.SL;
  SL.__realGlosses = SL.glosses;
  const EN = { el: 'the', perro: 'dog', come: 'comes', pan: 'bread', en: 'in', la: 'the', cocina: 'kitchen', dónde: 'where', está: 'is', biblioteca: 'library' };
  SL.glosses = async (w, sl, tl) => (sl === 'es' && tl === 'en' ? Object.fromEntries(w.map((x) => SL.normWord(x, sl)).filter((k) => EN[k]).map((k) => [k, EN[k]])) : {});
  SL.__realAlts = SL.dict.glossAlts;
  SL.dict.glossAlts = async (words) => (words.includes('come') ? { come: ['comes', 'eats'] } : {});
});
// Relax / Study / Listening test: one press sets play mode, translation and word meanings.
await page.locator('subling-ui .sl-sheet [data-preset=listen]').click();
await page.waitForTimeout(300);
const preS = await getS();
check('the Listening test preset sets play mode, translation and word meanings together', preS.playMode === 'listening' && preS.translationMode === 'hide' && (preS.wordGlosses || 'none') === 'none' && (await sr("return root.querySelector('.sl-sheet [data-preset=listen]').getAttribute('aria-pressed');")) === 'true', JSON.stringify({ m: preS.playMode, t: preS.translationMode, g: preS.wordGlosses }));
await setS({ playMode: 'listening', translationMode: 'show' });
await page.waitForTimeout(300);
await page.locator('subling-ui .sl-sheet [role=tab][data-tab=subs]').click();
await page.waitForTimeout(200);
await page.locator('subling-ui .sl-sheet [data-seg=wordGlosses] button[data-v=all]').click();
await page.waitForTimeout(300);
check('Word translations setting saved', (await getS()).wordGlosses === 'all');
await page.locator('subling-ui .sl-sheet input[data-set=stripBrackets]').evaluate((i) => i.click());
await page.waitForTimeout(300);
check('switches write settings live', (await getS()).stripBrackets === true);
// ← → move between the tabs.
await page.locator('subling-ui .sl-sheet [role=tab][data-tab=subs]').focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
const lookTab = await sr("const s = root.querySelector('.sl-sheet'); return { focus: root.activeElement && root.activeElement.dataset.tab, pane: [...s.querySelectorAll('[role=tabpanel]')].filter((p) => !p.hidden).map((p) => p.dataset.pane).join() };");
check('→ on the tabs opens Look', lookTab.focus === 'look' && lookTab.pane === 'look', JSON.stringify(lookTab));
await page.locator('subling-ui .sl-sheet [data-step=subtitleScale][data-d="1"]').click();
await page.waitForTimeout(300);
check('size stepper writes settings', Math.abs(((await getS()).subtitleScale || 1) - 1.1) < 0.001, String((await getS()).subtitleScale));
await page.locator('subling-ui .sl-sheet [data-look=clean]').click();
await page.waitForTimeout(400);
const lookS = await getS();
const shadeNow = await sr("return root.querySelector('.sl-stage').classList.contains('no-shade');");
check('a subtitle look (Clean) shows on the video at once and is marked', lookS.subShade === false && (lookS.subtitleScale || 1) === 1 && shadeNow && (await sr("return root.querySelector('.sl-sheet [data-look=clean]').getAttribute('aria-checked');")) === 'true', JSON.stringify({ shade: lookS.subShade, scale: lookS.subtitleScale, shadeNow }));
await page.screenshot({ path: join(out, '7-video-settings-look.png') });
await setS({ subShade: true, subtitleScale: 1.1 });
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '7-video-settings-2.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc closes the video settings', !(await sheet.isVisible()));
// The popup's "Video settings" button sends { type: 'videoSettings' } to the tab.
const vsRes = await sw.evaluate(async (url) => {
  const [t] = await chrome.tabs.query({ url: url + '*' });
  return t ? chrome.tabs.sendMessage(t.id, { type: 'videoSettings' }) : null;
}, siteUrl);
await page.waitForTimeout(300);
check('popup "Video settings" opens the sheet on the tab', !!(vsRes && vsRes.ok) && (await sheet.isVisible()), JSON.stringify(vsRes));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// Bar off removes it; back on builds it again.
const barGone = await sr("return root.querySelectorAll('.sl-top').length === 0;");
await setS({ toolbar: 'top' });
await page.waitForTimeout(400);
const barBack = await sr("return root.querySelectorAll('.sl-top').length === 1;");
check('the bar is removed when off and built again when on', barBack && barGone, `${barBack}/${barGone}`);
await setS({ playMode: 'default', stripBrackets: false, subtitleScale: 1 });
await page.waitForTimeout(400);
// Playing and left alone, the bar fades; a tap on a touch screen brings it back.
await page.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 0.5; v.play(); });
await page.mouse.move(2, 2);
await page.waitForTimeout(2900);
const idleVis = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
await page.evaluate(() => { const v = document.getElementById('v'); const r = v.getBoundingClientRect(); document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); });
await page.waitForTimeout(400);
const tapVis = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
check('the bar fades while playing and a touch-screen tap brings it back', idleVis === 'hidden' && tapVis === 'visible', `${idleVis} → ${tapVis}`);
// The pointer left resting on the bar (or a button that still has the focus) does not keep it there.
await page.evaluate(() => { const v = document.getElementById('v'); v.loop = true; v.currentTime = 0.5; v.play(); });
await wake();
const tbAt = await sr("const r = root.querySelector('.tb [data-act=more]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };");
await page.mouse.move(tbAt.x - 3, tbAt.y);
await page.mouse.move(tbAt.x, tbAt.y);
await page.waitForTimeout(1200);
const restSoon = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
await page.waitForTimeout(3600);
const restLate = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
check('the bar fades while playing with the pointer resting on it', restSoon === 'visible' && restLate === 'hidden', `${restSoon} → ${restLate}`);
await page.mouse.move(tbAt.x - 6, tbAt.y + 2);
await page.waitForTimeout(300);
const moved = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
check('…and moving the pointer brings it back', moved === 'visible', moved);
await page.keyboard.press('Tab');
await sr("root.querySelector('.tb [data-act=more]').focus({ focusVisible: true });");
await page.mouse.move(2, 2);
await page.waitForTimeout(5200);
const focusLate = await sr("return getComputedStyle(root.querySelector('.tb')).visibility;");
check('…and a button that has the focus does not hold it either', focusLate === 'hidden', focusLate);
await page.evaluate(() => { document.getElementById('v').loop = false; });
// Fullscreen: the bar comes along.
const fsOk = await page.evaluate(() => document.getElementById('v').parentElement.requestFullscreen().then(() => true, () => false));
if (fsOk) {
  await page.waitForTimeout(800);
  const vb2 = await page.locator('#v').boundingBox();
  await page.mouse.move(vb2.x + 200, vb2.y + 200);
  await page.mouse.move(vb2.x + 220, vb2.y + 210);
  await page.waitForTimeout(400);
  const fsBar = await sr("const t = root.querySelector('.tb'); const r = t.getBoundingClientRect(); return { vis: getComputedStyle(t).visibility, top: Math.round(r.top), inFs: document.fullscreenElement.contains(root.host) };");
  await page.screenshot({ path: join(out, '7e-fullscreen.png') });
  check('in fullscreen the bar shows at the top', fsBar.vis === 'visible' && fsBar.inFs && fsBar.top >= 0 && fsBar.top < 40, JSON.stringify(fsBar));
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForTimeout(500);
} else console.log('… fullscreen refused in this browser — not counted');
await page.evaluate(() => document.getElementById('v').pause());

// Word translations above words (the background's "glosses", answered above).
await at(1, false);
await page.waitForFunction(() => document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .gl').length > 0, null, { timeout: 8000 }).catch(() => {});
const gl = await sr("return [...root.querySelectorAll('.sl-primary .gl')].map((g) => g.textContent);");
// Each translation's place against its word: under by default, above with glossPosition 'above'.
const glPlace = () => sr("return [...root.querySelectorAll('.sl-primary .w.has-gl')].map((w) => { const g = w.querySelector('.gl').getBoundingClientRect(); const t = w.querySelector('.wt').getBoundingClientRect(); return g.top >= t.bottom - 2 ? 'under' : g.bottom <= t.top + 2 ? 'above' : 'overlap'; });");
if (gl.length) {
  const under = await glPlace();
  const fit = await sr("const w = [...root.querySelectorAll('.sl-primary .w.has-gl')].find((x) => x.querySelector('.wt').textContent === 'come'); return w ? w.querySelector('.gl').textContent : '';");
  check('the translation under a word is the meaning its line has (come: eats, not comes)', fit === 'eats', fit);
  check('word translations show under the words', gl.length >= 3 && under.length && under.every((x) => x === 'under'), gl.join(', ') + ' · ' + under.join(','));
  await page.screenshot({ path: join(out, '8-glosses.png') });
  await setS({ glossPosition: 'above' });
  await page.waitForTimeout(500);
  const above = await glPlace();
  check('…or above them, when chosen', above.length && above.every((x) => x === 'above'), above.join(','));
  await page.screenshot({ path: join(out, '8-glosses-above.png') });
  await setS({ glossPosition: 'below' });
} else check('word translations show under the words', false, 'none shown');
// 'unknown': only new and learning words get one (perro is known by now).
{
  const probe = await ctx.newPage();
  await probe.goto(`chrome-extension://${extId}/library/library.html`);
  const has = await probe.evaluate(() => chrome.runtime.sendMessage({ type: 'glosses', words: ['perro'], sl: 'es', tl: 'en' }).then((r) => !!r && typeof r.ok === 'boolean', () => false));
  await probe.close();
  await page.bringToFront();
  if (!has) console.log('… word translations (unknown words): the background has no "glosses" handler yet — skipped');
  else {
    await setS({ wordGlosses: 'unknown' });
    await at(1.1, false);
    await page.waitForFunction(() => document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .gl').length > 0, null, { timeout: 8000 }).catch(() => {});
    const glu = await sr("const ws = [...root.querySelectorAll('.sl-primary .w')]; return { new: ws.filter((w) => !w.classList.contains('st-known') && w.querySelector('.gl')).length, known: ws.filter((w) => w.classList.contains('st-known') && w.querySelector('.gl')).length };");
    if (glu.new || glu.known) check('word translations (unknown words): only on words not known', glu.new > 0 && glu.known === 0, JSON.stringify(glu));
    else check('word translations (unknown words): only on words not known', false, 'none shown');
  }
}
await setS({ wordGlosses: 'none' });
await sw.evaluate(() => {
  self.SL.glosses = self.SL.__realGlosses;
  self.SL.dict.glossAlts = self.SL.__realAlts;
});

// ---------- word families: comer known → "come" known, until it is set New by hand ----------
{
  const saved = await sw.evaluate(async () => {
    const g = await chrome.storage.local.get(['w:es', 'wt:es']);
    const w = Object.assign({}, g['w:es']);
    const t = Object.assign({}, g['wt:es']);
    delete w.come;
    delete t.come;
    w.comer = 2;
    await chrome.storage.local.set({ 'w:es': w, 'wt:es': t });
    return g;
  });
  await at(1, false);
  const come = page.locator('subling-ui .sl-primary .w', { hasText: /^come$/ });
  // the families download once (the real Spanish list; skipped offline)
  const inh = await page
    .waitForFunction(() => [...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .w')].some((w) => w.textContent.trim().startsWith('come') && !w.textContent.includes('comer') && w.classList.contains('st-known')), null, { timeout: 30000 })
    .then(() => true, () => false);
  if (!inh) console.log('… word families: the Spanish list did not come (offline?) — not counted');
  else {
    check('word families: a form of a known word shows known (comer → come)', true);
    await come.first().click();
    await page.waitForTimeout(600);
    const note = (await page.locator('subling-ui .sl-card .famn').textContent().catch(() => '')) || '';
    check('…and the card says why', /Known as a form of comer/.test(note), note);
    const baseRow = (await page.locator('subling-ui .sl-card .base').textContent({ timeout: 5000 }).catch(() => '')) || '';
    check('…and gives its base form (from the family list when the translator has none)', /Base form\s*comer/.test(baseRow), baseRow);
    await page.screenshot({ path: join(out, '8a-family.png') });
    await page.keyboard.press('1');
    await page.waitForTimeout(500);
    const after = await sr("const w = [...root.querySelectorAll('.sl-primary .w')].find((x) => x.textContent.trim().startsWith('come')); return w ? w.className : '';");
    const kept = await sw.evaluate(async () => {
      const g = await chrome.storage.local.get(['w:es', 'wt:es']);
      return { own: (g['w:es'] || {}).come || 0, time: !!(g['wt:es'] || {}).come };
    });
    check('…New set on that form keeps it New', /st-new/.test(after) && kept.own === 0 && kept.time, after + ' ' + JSON.stringify(kept));
    await page.keyboard.press('Escape');
  }
  await sw.evaluate(async (g) => chrome.storage.local.set({ 'w:es': g['w:es'] || {}, 'wt:es': g['wt:es'] || {} }), saved);
}

// ---------- page reading lookup (Shift + hover) ----------
const box = await page.locator('#article').boundingBox();
await page.keyboard.down('Shift');
await page.mouse.move(box.x + 30, box.y + box.height / 2);
await page.mouse.move(box.x + 32, box.y + box.height / 2);
await page.waitForTimeout(800);
await page.keyboard.up('Shift');
const pageCard = (await page.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '';
check('Shift + hover looks up a word on the page', pageCard.length > 0, pageCard);
await page.screenshot({ path: join(out, '8b-page-lookup.png') });
await page.keyboard.press('Escape');

// ---------- beside the page (Chrome's side panel), opened as a page that follows the video's tab ----------
{
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => (t.url || '').startsWith(u)).id, siteUrl);
  const side = await ctx.newPage();
  const sideErr = [];
  side.on('pageerror', (e) => sideErr.push(e.message));
  await side.setViewportSize({ width: 380, height: 760 });
  await side.goto(`chrome-extension://${extId}/sidepanel/panel.html?tab=${tabId}`);
  await side.waitForSelector('.ln', { timeout: 8000 }).catch(() => {});
  const rows = await side.$$eval('.ln', (l) => l.map((x) => [x.querySelector('.t').textContent, x.querySelector('.tx').textContent, x.querySelector('.tr').textContent]));
  check('Beside the page lists the lines with their translations', rows.length >= 3 && rows.some((r) => /perro/.test(r[1]) && /dog/.test(r[2])), JSON.stringify(rows.slice(0, 2)));
  await side.locator('.ln').last().locator('.t').click();
  await side.waitForTimeout(500);
  const t = await vid();
  const want = await side.evaluate(() => document.querySelector('.ln:last-child .t').title);
  const [mm, ss] = (want.match(/(\d+):(\d+)/) || [0, -9, 0]).slice(1).map(Number);
  check('…a click on a time takes the video there', Math.abs(t.t - (mm * 60 + ss)) < 1.5 && (await side.locator('.ln:last-child.now').count()) === 1, JSON.stringify({ t, want }));
  await page.evaluate(() => document.getElementById('v').play().catch(() => {}));
  await page.waitForTimeout(600);
  const exact = await side.evaluate(async (id) => (await chrome.tabs.sendMessage(id, { type: 'lines', ids: [], cues: false })) || {}, tabId);
  const now = await vid();
  check('…the page gives its exact time (lines message)', isFinite(exact.time) && exact.time % 1 !== 0 && Math.abs(exact.time - now.t) < 1, JSON.stringify({ exact, now }));
  await side.locator('.ln').first().locator('.w').first().click();
  await side.waitForTimeout(800);
  check('…a click on a word opens the word card there', await side.evaluate(() => SL.Card.isOpen()));
  check('…and pauses the video (pause message)', (await vid()).p, JSON.stringify(await vid()));
  await side.keyboard.press('Escape');
  await side.screenshot({ path: join(out, '8c-beside-the-page.png') });
  check('…with no errors', !sideErr.length, sideErr.join(' | '));
  await side.close();
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${extId}/popup/popup.html?tab=${tabId}`);
  await pop.waitForTimeout(1000);
  check('popup: Beside the page shows on a video with lines', await pop.locator('#besideBtn').isVisible());
  await pop.close();
}

// ---------- popup + options render ----------
const pop = await ctx.newPage();
await pop.setViewportSize({ width: 360, height: 640 });
await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
await pop.waitForTimeout(1200);
check('popup renders', ((await pop.locator('#langTitle').textContent()) || '').trim() === 'Spanish', await pop.locator('#langTitle').textContent());
await pop.screenshot({ path: join(out, '9-popup.png') });
// Picture and audio on cards: one switch turns both off (nothing is recorded for a card), and on.
{
  const was = await getS().then((s) => ({ ankiScreenshot: s.ankiScreenshot, ankiAudio: s.ankiAudio }));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.sync.get('settings'); await chrome.storage.sync.set({ settings: { ...settings, ankiScreenshot: true, ankiAudio: true } }); });
  await pop.reload();
  await pop.waitForTimeout(800);
  const on0 = await pop.isChecked('#cardMedia');
  await pop.locator('#mediaRow .switch').click();
  await pop.waitForTimeout(400);
  const off = await getS().then((s) => [s.ankiScreenshot, s.ankiAudio]);
  const sub = (await pop.locator('#mediaSub').textContent()) || '';
  check('popup: Picture and audio on cards turns both off in one switch', on0 && off[0] === false && off[1] === false && /nothing is recorded/.test(sub), JSON.stringify({ on0, off, sub }));
  await sw.evaluate(async (w) => { const { settings } = await chrome.storage.sync.get('settings'); await chrome.storage.sync.set({ settings: { ...settings, ...w } }); }, was);
}
// My level: the popup picks the word level; nothing is marked.
{
  const before = await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('w:es'))['w:es'] || {}));
  await pop.locator('#knowSel').selectOption('3');
  await pop.waitForTimeout(400);
  const lvl = ((await getS()).knownLevel || {}).es;
  const after = await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('w:es'))['w:es'] || {}));
  check('popup: My level sets the word level and marks nothing', lvl === 3 && after === before, JSON.stringify({ lvl, same: after === before }));
  await pop.locator('#knowSel').selectOption('0');
  await pop.waitForTimeout(300);
  check('…Off clears it', !((await getS()).knownLevel || {}).es);
}
await pop.locator('#trSel').selectOption('blur');
await pop.waitForTimeout(300);
check('Translation: Blur is saved', (await getS()).translationMode === 'blur');
await pop.locator('#trSel').selectOption('show');
await pop.waitForTimeout(300);
// The flag at the top left changes the learning language; with saved words it asks first.
{
  await pop.locator('#langBtn').click();
  const sheetL = pop.locator('.ls-sheet');
  await sheetL.waitFor({ timeout: 3000 }).catch(() => {});
  check('the flag at the top left opens the language sheet', await sheetL.isVisible());
  await pop.locator('.ls-search input').fill('germ');
  await pop.locator('.ls-list .ls-li[data-code=de]').click();
  const conf = ((await pop.locator('.ls-confirm h3').textContent().catch(() => '')) || '').trim();
  check('leaving a language with saved words asks first', /Switch to German/.test(conf), conf);
  await pop.locator('.ls-confirm [data-ls=ok]').click();
  await pop.waitForTimeout(500);
  const t1 = ((await pop.locator('#langTitle').textContent()) || '').trim();
  check('switching sets the learning language', (await getS()).targetLang === 'de' && t1 === 'German' && !(await sheetL.isVisible()), `${(await getS()).targetLang} / ${t1}`);
  await pop.locator('#langBtn').click();
  const star = pop.locator('.ls-grid .ls-lang[data-code=es] .ls-star');
  check('the language with saved words is starred', (await star.count()) === 1);
  await pop.locator('.ls-grid .ls-lang[data-code=es]').click();
  await pop.waitForTimeout(500);
  const t2 = ((await pop.locator('#langTitle').textContent()) || '').trim();
  check('switching back to Spanish (German has no words, no question)', ((await getS()).targetLang || 'es') === 'es' && t2 === 'Spanish', `${(await getS()).targetLang} / ${t2}`);
}
// Study page (the iPhone app opens it from Words and Bookmarks): every word opens the card.
{
  const st = await ctx.newPage();
  await st.setViewportSize({ width: 390, height: 844 });
  const h = new URLSearchParams({ s: 'El perro come pan en la cocina.', t: 'The dog eats bread in the kitchen.', w: 'cocina', l: 'es', title: 'Test video', time: '1' }).toString();
  await st.goto(`chrome-extension://${extId}/study/study.html#${h}`);
  await st.waitForTimeout(2000);
  const first = ((await st.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '').trim();
  check('Study page: the asked-for word opens its card', first === 'cocina', first);
  await st.locator('.body .w', { hasText: 'pan' }).click();
  await st.waitForTimeout(800);
  const second = ((await st.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '').trim();
  check('Study page: tapping another word of the line opens its card', second === 'pan', second);
  check('Study page: the translation shows', ((await st.locator('#tr').textContent()) || '').includes('kitchen'));
  await st.screenshot({ path: join(out, '9b-study.png') });
  await st.close();
}
// Cards page: every card made is kept in Subling (picture, audio, video moment) and studied on a schedule.
{
  const cp = await ctx.newPage();
  await cp.setViewportSize({ width: 1200, height: 860 });
  await cp.goto(`chrome-extension://${extId}/cards/cards.html`);
  await cp.waitForTimeout(1500);
  const tiles = await cp.locator('.tile').count();
  check('Cards: the cards made earlier are listed', tiles >= 1, `${tiles} cards`);
  const imgs = await cp.locator('.tile .ph img').count();
  check('Cards: a card shows the picture of its moment', imgs >= 1, `${imgs} pictures`);
  await cp.screenshot({ path: join(out, '9c-cards.png') });
  await cp.locator('.tile').first().click();
  await cp.waitForTimeout(600);
  check('Cards: a card opens with its answer and schedule', !(await cp.locator('#viewer').isHidden()) && (await cp.locator('#vBody .ans').count()) === 1 && (await cp.locator('#vBody .sched').count()) === 1);
  await cp.screenshot({ path: join(out, '9d-card.png') });
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(200);
  check('Cards: Esc closes the card', await cp.locator('#viewer').isHidden());
  await cp.click('#study');
  await cp.waitForTimeout(1000);
  check('Cards: studying shows the front first', !(await cp.locator('#rv').isHidden()) && (await cp.locator('#rMain .ans').isHidden()));
  await cp.screenshot({ path: join(out, '9e-study-front.png') });
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(400);
  const labels = (await cp.locator('#rFoot [data-g]').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
  check('Cards: the answer offers Again / Hard / Good / Easy with their times', labels.length === 4 && /Again ?1m/.test(labels[0]) && /Good ?10m/.test(labels[2]) && /Easy ?1[3-9]d/.test(labels[3]), labels.join(' | '));
  // A native speaker beside the word, with the answer (the stubbed recordings of perro).
  await natStub(ctx.serviceWorkers()[0] || sw);
  const natCard = await cp.evaluate(() => ({ word: document.querySelector('#rMain .ans .aw')?.firstChild?.textContent || '', btn: !!document.querySelector('#rMain .ans .aw .natbtn') }));
  if (natCard.word === 'perro') {
    await cp.keyboard.press('w');
    await cp.waitForTimeout(800);
    const who = await cp.evaluate(() => document.querySelector('#rMain .natwho')?.textContent || '');
    check('Cards: the answer has a native speaker beside the word, and W plays the next one', natCard.btn && who === 'Spain · 1/2', JSON.stringify(natCard) + ' ' + who);
  } else check('Cards: the answer has a native speaker beside the word (first card is perro)', false, JSON.stringify(natCard));
  await cp.screenshot({ path: join(out, '9f-study-back.png') });
  // Remember: aiming for less recall spaces cards out further; the choice is kept.
  const easyDays = (l) => +((l.match(/Easy ?(\d+)d/) || [])[1] || 0);
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  await cp.selectOption('#retain', '0.85');
  await cp.waitForTimeout(300);
  await cp.click('#study');
  await cp.waitForTimeout(800);
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(400);
  const labels85 = (await cp.locator('#rFoot [data-g]').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
  const kept = await sw.evaluate(async () => ((await chrome.storage.sync.get('settings')).settings || {}).cardsRetain);
  check('Cards, Remember 85%: Easy comes back later, and the choice is kept', easyDays(labels85[3]) > easyDays(labels[3]) && kept === 0.85, labels85[3] + ' vs ' + labels[3] + ' kept ' + kept);
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  await cp.selectOption('#retain', '0.9');
  await cp.waitForTimeout(300);
  await cp.click('#study');
  await cp.waitForTimeout(800);
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(400);
  const answered = () => sw.evaluate(async () => Object.values((await chrome.storage.local.get('deck')).deck || {}).filter((c) => c.srs && c.srs.reps > 0).map((c) => c.srs.state));
  await cp.keyboard.press('3');
  await cp.waitForTimeout(700);
  const st = await answered();
  check('Cards: Good on a new card moves it to learning', st.length === 1 && st[0] === 'learning', st.join(','));
  await cp.keyboard.press('z');
  await cp.waitForTimeout(700);
  const st2 = await answered();
  check('Cards: Undo puts the card back as it was', st2.length === 0, st2.join(','));
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  check('Cards: Esc stops studying', await cp.locator('#rv').isHidden());
  // Listening: the line is heard first; its text shows with the answer.
  await cp.selectOption('#front', 'listen');
  await cp.waitForTimeout(300);
  // As cards made without a recording (from To learn next): the voice reads them.
  const audioFlags = await sw.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck');
    const was = {};
    for (const c of Object.values(deck || {})) { was[c.id] = !!(c.media && c.media.audio); if (c.media) c.media.audio = false; }
    await chrome.storage.local.set({ deck });
    return was;
  });
  await cp.waitForTimeout(300);
  await cp.click('#study');
  await cp.waitForTimeout(1000);
  const lf = await cp.evaluate(() => ({ sent: !document.querySelector('#rMain .sent').hidden, btn: !!document.querySelector('#rMain .listen:not([hidden])'), ans: !document.querySelector('#rMain .ans').hidden }));
  check('Cards, Listening: the front plays the line and hides its text', !lf.sent && lf.btn && !lf.ans, JSON.stringify(lf));
  // R plays the line: the card's recording, or the voice reading it.
  const heard = await cp.evaluate(async () => {
    const got = [];
    const op = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { got.push('audio'); return op.apply(this, arguments); };
    const os = SL.send;
    SL.send = (type, data) => { if (type === 'tts.play') got.push('tts:' + data.text); return os(type, data); };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    await new Promise((r) => setTimeout(r, 800));
    HTMLMediaElement.prototype.play = op;
    SL.send = os;
    return got;
  });
  check('Cards, Listening: a card without a recording is read aloud', heard.some((x) => x.startsWith('tts:') && x.length > 8), heard.join(', '));
  await sw.evaluate(async (was) => {
    const { deck } = await chrome.storage.local.get('deck');
    for (const c of Object.values(deck || {})) if (c.media && was[c.id]) c.media.audio = true;
    await chrome.storage.local.set({ deck });
  }, audioFlags);
  await cp.screenshot({ path: join(out, '9e2-study-listen.png') });
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(400);
  const lb = await cp.evaluate(() => ({ sent: !document.querySelector('#rMain .sent').hidden, btn: !!document.querySelector('#rMain .listen:not([hidden])'), again: !!document.querySelector('#rMain .f-row [data-act=say]'), ans: !document.querySelector('#rMain .ans').hidden }));
  check('Cards, Listening: the answer shows the line written, with Play again', lb.sent && !lb.btn && lb.again && lb.ans, JSON.stringify(lb));
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  const front = await getS().then((s) => s.cardsFront);
  check('Cards: the card front choice is kept', front === 'listen', front);
  // Say it: the meaning first, the line (and its sound) with the answer.
  await cp.selectOption('#front', 'say');
  await cp.waitForTimeout(300);
  await cp.click('#study');
  await cp.waitForTimeout(1000);
  const sf = await cp.evaluate(() => ({ prompt: document.querySelector('#rMain .prompt .pq')?.textContent || '', hint: document.querySelector('#rMain .prompt .phint')?.textContent || '', sent: !document.querySelector('#rMain .sent').hidden }));
  check('Cards, Say it: the front shows the meaning and asks for the line', /kitchen/.test(sf.prompt) && sf.hint === 'Say it in Spanish' && !sf.sent, JSON.stringify(sf));
  const said = await cp.evaluate(async () => {
    const got = [];
    const op = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { got.push('audio'); return op.apply(this, arguments); };
    const os = SL.send;
    SL.send = (type, data) => { if (type === 'tts.play') got.push('tts'); return os(type, data); };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await new Promise((r) => setTimeout(r, 800));
    HTMLMediaElement.prototype.play = op;
    SL.send = os;
    return { got, sent: !document.querySelector('#rMain .sent').hidden, again: !!document.querySelector('#rMain .f-row [data-act=say]'), dup: [...document.querySelectorAll('#rMain .ans .at')].some((x) => /kitchen/.test(x.textContent)) };
  });
  check('Cards, Say it: the answer shows and plays the line, without the meaning twice', said.sent && said.again && said.got.length > 0 && !said.dup, JSON.stringify(said));
  await cp.screenshot({ path: join(out, '9e3-study-say.png') });
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  // Fill the gap: the line without the word and its meaning; Enter checks what was typed.
  await cp.selectOption('#front', 'gap');
  await cp.waitForTimeout(300);
  const gapRound = async (answer) => {
    await cp.click('#study');
    await cp.waitForTimeout(800);
    const front = await cp.evaluate(() => ({ id: document.querySelector('#rMain .face').dataset.id, sent: document.querySelector('#rMain .sent').textContent, input: document.activeElement && document.activeElement.id, hint: (document.querySelector('#rMain .phint') || {}).textContent, check: document.getElementById('rShow').textContent }));
    const word = await sw.evaluate(async (id) => (await chrome.storage.local.get('deck')).deck[id].word, front.id);
    await cp.keyboard.type(answer(word));
    await cp.keyboard.press('Enter');
    await cp.waitForTimeout(500);
    const back = await cp.evaluate(() => ({ mark: (document.querySelector('#rMain .sent mark') || {}).className, mtext: (document.querySelector('#rMain .sent mark') || {}).textContent, res: document.querySelector('#rMain .phint').textContent, again: !!document.querySelector('#rMain [data-act=say]'), primary: document.querySelector('#rFoot .primary').dataset.g }));
    await cp.keyboard.press('Escape');
    await cp.waitForTimeout(300);
    return { front, word, back };
  };
  const g1 = await gapRound(() => 'zzz');
  check('Cards, Fill the gap: the line shows without the word, with its meaning, and the box has the focus', !g1.front.sent.toLowerCase().includes(g1.word.toLowerCase()) && /^Meaning: /.test(g1.front.hint) && g1.front.input === 'gapIn' && /^Check/.test(g1.front.check), JSON.stringify(g1.front));
  check('Cards, Fill the gap: a wrong word is marked, shown struck through, and Again is suggested', g1.back.mark === 'gap-wrong' && g1.back.mtext === g1.word && /You wrote zzz/.test(g1.back.res) && g1.back.primary === '1' && g1.back.again, JSON.stringify(g1.back));
  const g2 = await gapRound((w) => w.toUpperCase());
  check('Cards, Fill the gap: the right word (any case) is marked right and Good is suggested', g2.back.mark === 'gap-right' && g2.back.res === 'Right' && g2.back.primary === '3', JSON.stringify(g2.back));
  await cp.click('#study');
  await cp.waitForTimeout(800);
  await cp.keyboard.type('x');
  await cp.screenshot({ path: join(out, '9e4-study-gap.png') });
  await cp.keyboard.press('Enter');
  await cp.waitForTimeout(400);
  await cp.screenshot({ path: join(out, '9e5-study-gap-back.png') });
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  // Mix: each card is studied one of the ways, and a different way the next time it comes back.
  await cp.selectOption('#front', 'mix');
  await cp.waitForTimeout(300);
  const mixOpen = async () => {
    await cp.click('#study');
    await cp.waitForTimeout(800);
    const r = await cp.evaluate(() => ({ id: document.querySelector('#rMain .face')?.dataset.id, mode: document.getElementById('rMain').dataset.mode }));
    await cp.keyboard.press('Escape');
    await cp.waitForTimeout(300);
    return r;
  };
  const mx1 = await mixOpen();
  const mixReps = (d) => sw.evaluate(async ({ id, d }) => {
    const { deck } = await chrome.storage.local.get('deck');
    deck[id].srs = { ...(deck[id].srs || {}), reps: ((deck[id].srs && deck[id].srs.reps) || 0) + d };
    await chrome.storage.local.set({ deck });
  }, { id: mx1.id, d });
  await mixReps(1);
  const mx2 = await mixOpen();
  await mixReps(-1);
  const mixSaved = await getS().then((s) => s.cardsFront);
  check('Cards, Mix: the choice is kept and a card comes back a different way', mixSaved === 'mix' && ['read', 'listen', 'say', 'gap'].includes(mx1.mode) && mx2.id === mx1.id && mx2.mode !== mx1.mode, JSON.stringify({ mixSaved, mx1, mx2 }));
  check('Cards: Mark remembered words known is on by default', await cp.isChecked('#cardsKnown'));
  await cp.selectOption('#front', 'read');
  await cp.waitForTimeout(300);
  // Forgotten for the 8th time: the card is paused, said so with an Edit button; Undo resumes it.
  const saved = await sw.evaluate(async () => {
    const d = (await chrome.storage.local.get('deck')).deck;
    const out = {};
    for (const c of Object.values(d)) if (!c.deleted) out[c.id] = c.srs;
    const now = Date.now();
    for (const id of Object.keys(out)) await SL.cards.update(id, { srs: { state: 'review', due: now - 1000, ivl: 3, ease: 2.3, step: 0, reps: 12, lapses: 7, last: now - 3 * 864e5, stab: 3, diff: 8 } });
    return out;
  });
  await cp.click('#study');
  await cp.waitForTimeout(800);
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(300);
  await cp.keyboard.press('1');
  await cp.waitForTimeout(700);
  const leech = await cp.evaluate(() => ({ text: document.getElementById('toast').textContent, shown: document.getElementById('toast').classList.contains('show'), edit: !!document.querySelector('#toast button') }));
  const paused = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('deck')).deck).filter((c) => c.suspended).length);
  await cp.screenshot({ path: join(out, '9e6-study-leech.png') });
  check('Cards: a card forgotten 8 times is paused, with a note and an Edit button', leech.shown && /forgotten .* 8 times, so it’s paused/.test(leech.text) && leech.edit && paused === 1, JSON.stringify(leech) + ' paused ' + paused);
  // The Again on that review card counts as forgotten (and Undo takes it back).
  const forgotToday = () => sw.evaluate(async () => (await SL.home.getActivity({ days: 1, lang: 'es' })).today.forgot || 0);
  const forgot = await forgotToday();
  await cp.keyboard.press('z');
  await cp.waitForTimeout(700);
  const resumed = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('deck')).deck).filter((c) => c.suspended).length);
  const forgotAfter = await forgotToday();
  check('Cards: Undo resumes the paused card and takes the forgotten review back', resumed === 0 && forgotAfter === forgot - 1, `${resumed} ${forgot} → ${forgotAfter}`);
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(300);
  await sw.evaluate(async (srs) => {
    for (const [id, s] of Object.entries(srs)) await SL.cards.update(id, { srs: s });
  }, saved);
  // One forgotten and 9 remembered: the page shows 90 %.
  await sw.evaluate(async () => SL.home.addActivity('es', { recalled: 9, forgot: 1 }));
  await cp.reload();
  await cp.waitForTimeout(1200);
  const ahead = await cp.evaluate(() => ({ hidden: document.getElementById('tAhead').hidden, text: document.getElementById('tAhead').textContent }));
  await cp.locator('#today').screenshot({ path: join(out, '9c2-cards-ahead.png') });
  // A review card due tomorrow shows in the 7-day forecast.
  const one = Object.keys(saved)[0];
  await sw.evaluate(async (id) => SL.cards.update(id, { srs: { state: 'review', due: SL.srs.dayEnd() + 3600e3, ivl: 2, ease: 2.5, step: 0, reps: 3, lapses: 0, last: Date.now(), stab: 2, diff: 5 } }), one);
  await cp.reload();
  await cp.waitForTimeout(1200);
  const fc = await cp.evaluate(() => ({ text: document.getElementById('tAhead').textContent, }));
  await cp.locator('#today').screenshot({ path: join(out, '9c3-cards-forecast.png') });
  check('Cards: the next 7 days show what is coming', /^Next 7 days: 1 review, 1 tomorrow · You remembered/.test(fc.text), JSON.stringify(fc));
  await sw.evaluate(async ([id, srs]) => SL.cards.update(id, { srs }), [one, saved[one]]);
  check('Cards: a forgotten review is counted, and the page shows how much you remember', forgot === 1 && !ahead.hidden && /You remembered 90% of 10 reviews in 30 days \(aim 90%\)/.test(ahead.text), forgot + ' ' + JSON.stringify(ahead));
  // Daily reminder: the hour sets a daily alarm (Off clears it); at the alarm, a notification with the
  // cards due, once a day. (The notifications permission can't be granted headless: a stand-in.)
  const remindOpts = await cp.evaluate(() => ({ shown: !document.getElementById('remindBox').hidden, n: document.getElementById('remind').options.length }));
  await sw.evaluate(() => chrome.storage.local.set({ remindHour: 19 }));
  await cp.waitForTimeout(400);
  const alarm = await sw.evaluate(async () => { const a = await chrome.alarms.get('sl-remind'); return a && { h: new Date(a.scheduledTime).getHours(), m: new Date(a.scheduledTime).getMinutes(), p: a.periodInMinutes }; });
  check('Cards: the daily reminder offers Off and 7:00–22:00, and an hour sets a daily alarm', remindOpts.shown && remindOpts.n === 17 && alarm && alarm.h === 19 && alarm.m === 0 && alarm.p === 1440, JSON.stringify({ remindOpts, alarm }));
  await sw.evaluate(() => { self.__notes = []; chrome.notifications = { create: (id, o) => self.__notes.push(o) }; return chrome.storage.local.remove('remindDay'); });
  await cp.evaluate(() => SL.send('remind.now'));
  await cp.evaluate(() => SL.send('remind.now')); // a second alarm the same day stays quiet
  const notes = await sw.evaluate(() => self.__notes);
  check('Cards: the reminder says how many cards are ready, once a day', notes.length === 1 && /^\d+ Spanish cards? (is|are) ready to review\.$/.test(notes[0].message) && notes[0].title === 'Time for your cards', JSON.stringify(notes));
  await sw.evaluate(() => chrome.storage.local.set({ remindHour: 0 }));
  await cp.waitForTimeout(400);
  check('Cards: Off clears the reminder', !(await sw.evaluate(() => chrome.alarms.get('sl-remind'))));
  await sw.evaluate(() => { delete chrome.notifications; return chrome.storage.local.remove(['remindDay', 'remindHour']); });
  // Hands-free: the cards shown play one after another (line, translation, line), with pause, next and stop.
  await cp.click('#listenAll');
  await cp.waitForTimeout(500);
  const hf = () => cp.evaluate(() => ({ shown: !document.getElementById('lbar').hidden, n: document.getElementById('lbN').textContent, s: document.getElementById('lbS').textContent, t: document.getElementById('lbT').textContent, pause: document.getElementById('lbPause').getAttribute('aria-label') }));
  const hf1 = await hf();
  check('Cards, Listen: hands-free starts on the first card shown, with its translation', hf1.shown && /^1 of 2$/.test(hf1.n) && !!hf1.s && !!hf1.t, JSON.stringify(hf1));
  await cp.click('#lbNext');
  await cp.waitForTimeout(300);
  const hf2 = await hf();
  await cp.keyboard.press('Space');
  await cp.waitForTimeout(200);
  const hf3 = await hf();
  await cp.keyboard.press('Escape');
  await cp.waitForTimeout(200);
  const hf4 = await hf();
  check('Cards, Listen: Next, Space to pause, Esc to stop', /^2 of 2$/.test(hf2.n) && !!hf2.s && hf3.pause === 'Go on' && !hf4.shown, JSON.stringify({ hf2, hf3: hf3.pause, stopped: !hf4.shown }));
  await cp.click('#listenAll');
  await cp.waitForFunction(() => document.getElementById('lbN').textContent === '2 of 2', null, { timeout: 40000 }).catch(() => {});
  const hf5 = await hf();
  check('Cards, Listen: it goes on to the next card by itself', hf5.shown && hf5.n === '2 of 2', JSON.stringify(hf5));
  await cp.keyboard.press('Escape');
  await cp.goto(`chrome-extension://${extId}/home/home.html`);
  await cp.waitForTimeout(1500);
  const hc = await cp.locator('#cardsStudy').textContent();
  check('Home: the Your cards panel offers what is due', /Study \d+ cards?/.test(hc || ''), hc);
  await cp.locator('#cardsCard').screenshot({ path: join(out, '9g-home-cards.png') });
  await cp.close();
}
const opt = await ctx.newPage();
await opt.goto(`chrome-extension://${extId}/options/options.html#anki`);
await opt.waitForTimeout(1500);
check('options: Anki page connects to AnkiConnect', /Connected/.test((await opt.locator('#ankiState').textContent()) || ''));
await opt.screenshot({ path: join(out, '10-options-anki.png'), fullPage: true });
await opt.goto(`chrome-extension://${extId}/options/options.html#welcome`);
await opt.waitForTimeout(500);
await opt.screenshot({ path: join(out, '11-welcome.png'), fullPage: true });

// ---------- no subtitles in the learning language: the note offers a machine translation ----------
{
  const before = await getS();
  await setS({ targetLang: 'fr' });
  const mt = await ctx.newPage();
  await mt.goto(siteUrl);
  await mt.evaluate(() => { const v = document.getElementById('v'); v.muted = true; v.currentTime = 1.0; return v.play(); }).catch(() => {});
  const shadow = (fn) => mt.evaluate(fn).catch(() => null);
  let note = null;
  for (let i = 0; i < 20 && !note; i++) {
    await mt.waitForTimeout(500);
    note = await shadow(() => {
      const sr = document.querySelector('subling-ui') && document.querySelector('subling-ui').shadowRoot;
      const b = sr && sr.querySelector('.nb');
      return b && !b.closest('[hidden]') ? b.parentElement.textContent : null;
    });
  }
  check('no French subtitles: the note says so and offers a machine translation', !!note && /No French subtitles/.test(note), note || 'no note');
  await shadow(() => document.querySelector('subling-ui').shadowRoot.querySelector('.nb').click());
  await mt.evaluate(() => { const v = document.getElementById('v'); v.pause(); v.currentTime = 1.0; });
  let fr = '';
  for (let i = 0; i < 60 && (!fr || /perro|dog/i.test(fr)); i++) {
    await mt.waitForTimeout(500);
    fr = (await shadow(() => {
      const sr = document.querySelector('subling-ui').shadowRoot;
      const n = sr.querySelector('.nb');
      const p = sr.querySelector('.sl-primary');
      return n && n.closest('[hidden]') && p ? p.textContent.trim() : '';
    })) || '';
  }
  check('the machine translation becomes the French line (note gone)', !!fr && !/perro|dog/i.test(fr), fr || 'nothing');
  await mt.close();
  await setS({ targetLang: before.targetLang || 'es' });
}

// ---------- a line that only names a sound is not dialogue ----------
{
  const sp = await ctx.newPage();
  await sp.route('**/subs/es.vtt', (r) =>
    r.fulfill({ contentType: 'text/vtt', body: 'WEBVTT\n\n00:00.500 --> 00:03.000\nEl perro come pan.\n\n00:03.200 --> 00:06.000\n[música de suspenso]\n\n00:06.200 --> 00:09.000\n(risas) La casa es grande.\n' })
  );
  await sp.goto(siteUrl);
  const go = (t) => sp.evaluate((t) => { const v = document.getElementById('v'); v.muted = true; v.pause(); v.currentTime = t; }, t);
  await sp.evaluate(() => { const v = document.getElementById('v'); v.muted = true; v.currentTime = 1; return v.play().then(() => v.pause()); }).catch(() => {});
  const look = () => sp.evaluate(() => {
    const h = document.querySelector('subling-ui');
    if (!h) return { text: '', words: [], buttons: 0 };
    const r = h.shadowRoot;
    return {
      text: (r.querySelector('.sl-primary') || {}).textContent || '',
      words: [...r.querySelectorAll('.sl-primary .w')].map((w) => w.textContent),
      buttons: [...r.querySelectorAll('.sl-subs > button')].filter((b) => getComputedStyle(b).display !== 'none').length,
    };
  });
  const until = async (re) => { let l; for (let i = 0; i < 24; i++) { l = await look(); if (re.test(l.text)) break; await sp.waitForTimeout(250); } return l; };
  const a = await until(/perro/);
  await go(4);
  const b = await until(/música/);
  await sp.screenshot({ path: join(out, '40-sound-line.png') });
  await go(7);
  const c = await until(/casa/);
  check('a spoken line has words and buttons', a.words.length === 4 && a.buttons > 0, JSON.stringify(a));
  check('a sound-only line is shown, with no words and no buttons', /música de suspenso/.test(b.text) && !b.words.length && !b.buttons, JSON.stringify(b));
  check('a sound inside a spoken line is no word, the rest are', /risas/.test(c.text) && c.words.length === 4 && !c.words.includes('risas') && c.buttons > 0, JSON.stringify(c));
  await sp.close();
}

// ---------- set expressions: one translation, and a status of their own ----------
{
  const before = await getS();
  await sw.evaluate(() => {
    const SL = self.SL;
    SL.__rg = SL.glosses;
    // (no other meanings from the network either: they would replace the stand-ins that don't fit the line)
    SL.__ra = SL.dict.glossAlts;
    SL.dict.glossAlts = async () => ({});
    SL.glosses = async (w) => Object.fromEntries(w.map((x) => [x, x === 'il y a' ? 'there is' : x === "d'accord" ? 'okay' : 'G:' + x]));
  });
  await setS({ targetLang: 'fr', wordGlosses: 'unknown', glossPosition: 'below' });
  const xp = await ctx.newPage();
  await xp.goto(siteUrl + 'fr.html');
  await xp.evaluate(() => { const v = document.getElementById('v'); v.muted = true; v.currentTime = 1.0; return v.play(); }).catch(() => {});
  await xp.waitForTimeout(1500);
  await xp.evaluate(() => document.getElementById('v').pause());
  const glossesNow = () => xp.evaluate(() => {
    const r = document.querySelector('subling-ui').shadowRoot;
    return { xp: [...r.querySelectorAll('.sl-primary .xp > .gl')].map((g) => g.textContent), words: [...r.querySelectorAll('.sl-primary .w.has-gl')].map((w) => w.querySelector('.wt').textContent + '=' + w.querySelector('.gl').textContent) };
  });
  await xp.waitForFunction(() => document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .xp > .gl').length >= 2, null, { timeout: 8000 }).catch(() => {});
  const g1 = await glossesNow();
  check('set expressions get one translation, not one per word', g1.xp.join() === 'okay,there is' && !g1.words.some((w) => /^(il|y|a|accord|D')=/.test(w)) && g1.words.includes('problème=G:problème'), JSON.stringify(g1));
  await xp.screenshot({ path: join(out, '8c-expressions.png') });
  await xp.locator('subling-ui .sl-primary .xp > .gl', { hasText: 'there is' }).click();
  await xp.waitForTimeout(500);
  const cardWord = (await xp.locator('subling-ui .sl-card .stw').textContent().catch(() => '')) || '';
  check('a click on it looks up the expression whole', cardWord.trim() === 'il y a', cardWord);
  await xp.keyboard.press('3');
  await xp.waitForTimeout(600);
  await xp.keyboard.press('Escape');
  await xp.waitForTimeout(400);
  const g2 = await glossesNow();
  const st = await sw.evaluate(async () => ((await chrome.storage.local.get('w:fr'))['w:fr'] || {})['il y a']);
  check('…and once it is known, its words get their own again', st === 2 && g2.xp.join() === 'okay' && g2.words.includes('il=G:il') && g2.words.includes('y=G:y'), JSON.stringify({ st, g2 }));
  // ne … plus / (ne) pas: the negation's meaning under "ne" (or a "pas" on its own), none under "plus"
  await xp.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 7; });
  await xp.waitForFunction(() => /sais plus/.test(document.querySelector('subling-ui').shadowRoot.querySelector('.sl-primary').textContent) && document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-primary .w.has-gl').length >= 3, null, { timeout: 8000 }).catch(() => {});
  const g3 = await glossesNow();
  check('French negation: “ne … plus” reads as one meaning under ne, “plus” is not “more”; a lone “pas” reads “not”', g3.words.includes('ne=G:ne plus') && !g3.words.some((w) => /^plus=/.test(w)) && g3.words.includes('pas=G:ne pas'), JSON.stringify(g3));
  await xp.close();
  await sw.evaluate(async () => {
    self.SL.glosses = self.SL.__rg;
    self.SL.dict.glossAlts = self.SL.__ra;
    const w = (await chrome.storage.local.get('w:fr'))['w:fr'] || {};
    delete w['il y a'];
    await chrome.storage.local.set({ 'w:fr': w });
  });
  await setS({ targetLang: before.targetLang || 'es', wordGlosses: before.wordGlosses || 'none', glossPosition: before.glossPosition || 'below' });
}

// ---------- the overlay as pages see it: a closed shadow root ----------
{
  await sw.evaluate(async () => chrome.storage.local.remove('devOpenShadow'));
  const cp = await ctx.newPage();
  await cp.goto(siteUrl);
  await cp.waitForFunction(() => window.__subsLoaded > 0).catch(() => {});
  await cp.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 1.0; return v.play().then(() => v.pause()); }).catch(() => {});
  await cp.waitForFunction(() => !!document.querySelector('subling-ui'), null, { timeout: 8000 }).catch(() => {});
  const fromPage = await cp.evaluate(() => {
    const h = document.querySelector('subling-ui');
    return { host: !!h, root: h ? h.shadowRoot : 'none' };
  });
  check('pages cannot open the overlay: its shadow root is closed', fromPage.host && fromPage.root === null, JSON.stringify(fromPage));
  // Look in through the DevTools protocol, as the page cannot.
  const cdp = await ctx.newCDPSession(cp);
  const inRoot = async (fn) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n) => {
      if (n.localName === 'subling-ui' && n.shadowRoots && n.shadowRoots[0]) return n.shadowRoots[0];
      for (const c of n.children || []) {
        const f = find(c);
        if (f) return f;
      }
      return null;
    };
    const sr = find(root);
    if (!sr) return null;
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: sr.backendNodeId });
    const r = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, returnByValue: true });
    return r.result.value;
  };
  let line = '';
  for (let i = 0; i < 40 && !/perro/.test(line || ''); i++) {
    await cp.waitForTimeout(200);
    line = await inRoot("function () { const p = this.querySelector('.sl-primary'); return p ? p.textContent : ''; }");
  }
  check('…and the subtitles still show in it', /perro/.test(line || ''), line);
  // Real clicks still reach it: a word opens its card, a click elsewhere closes it.
  const box = await inRoot("function () { const w = [...this.querySelectorAll('.sl-primary .w')].find((x) => /perro/.test(x.textContent)); if (!w) return null; const r = w.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }");
  if (box) await cp.mouse.click(box.x, box.y);
  await cp.waitForTimeout(800);
  const opened = await inRoot("function () { return !!this.querySelector('.sl-card'); }");
  await cp.mouse.click(30, 30);
  await cp.waitForTimeout(600);
  const closed = await inRoot("function () { return !this.querySelector('.sl-card'); }");
  check('…a word opens its card on a click, a click elsewhere closes it', !!box && opened && closed, JSON.stringify({ box: !!box, opened, closed }));
  await cdp.detach().catch(() => {});
  await cp.close();
}

const errors = logs.filter((l) => /error|Subling/i.test(l) && !/favicon|ERR_FILE_NOT_FOUND|404/.test(l));
if (errors.length) console.log('page console:\n  ' + errors.join('\n  '));

await ctx.close();
site.close();
ankiServer.close();
rmSync(profile, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
