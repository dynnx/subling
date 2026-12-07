// End-to-end test: loads the built Chrome extension into headless Chromium, opens a local
// video page, and checks subtitles, lookups, word status, transcript, page lookup and an
// Anki card (against a mock AnkiConnect server).
//   npm run build && npm run e2e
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

const clip = join(here, 'site', 'media', 'clip.webm');
if (!existsSync(clip)) {
  mkdirSync(dirname(clip), { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x26333d:size=1280x720:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '10', '-c:v', 'libvpx', '-b:v', '400k', '-c:a', 'libopus', clip]);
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
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];
check('extension service worker started', !!extId, extId);

await sw.evaluate(async (ankiUrl) => {
  await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', ankiUrl, onboarded: true, pauseOnHover: false } });
}, ankiUrl);

// The install tab with the welcome page opens by itself; close it.
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();

const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(siteUrl);
await page.waitForFunction(() => window.__subsLoaded > 0);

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

await page.screenshot({ path: join(out, '1-subtitles.png') });

// ---------- lookup card ----------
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

// Anki: press E
anki.length = 0;
await page.keyboard.press('e');
await page.waitForFunction(() => {
  const el = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card .ft .primary');
  return el && /Added|Saved/.test(el.textContent);
}, null, { timeout: 30000 }).catch(() => {});
const actions = anki.map((a) => a.action);
check('AnkiConnect: built-in note type created', actions.includes('createModel'), actions.join(','));
const media = anki.filter((a) => a.action === 'storeMediaFile').map((a) => a.params.filename);
check('AnkiConnect: screenshot stored', media.some((f) => f.endsWith('.jpg')), media.join(','));
check('AnkiConnect: sentence audio stored', media.some((f) => /\.(webm|ogg)$/.test(f)), media.join(','));
const add = anki.find((a) => a.action === 'addNote');
const f = add ? add.params.note.fields : {};
check('AnkiConnect: note added to the Subling deck', !!add && add.params.note.deckName === 'Subling');
check('note: sentence with the word in bold', /<b>perro<\/b>/.test(f.Sentence || ''), f.Sentence);
check('note: sentence translation', /kitchen/i.test(f.SentenceTranslation || ''), f.SentenceTranslation);
check('note: definition', /dog/i.test(f.Definition || ''), (f.Definition || '').slice(0, 80));
check('note: image + audio fields', /<img src=/.test(f.Image || '') && /\[sound:/.test(f.SentenceAudio || ''));
const audio = anki.find((a) => a.action === 'storeMediaFile' && /\.(webm|ogg)$/.test(a.params.filename));
check('recorded audio is a real clip', audio && audio.params.data.length > 4000, audio ? `${audio.params.data.length} b64 chars` : '');
await page.screenshot({ path: join(out, '3-added.png') });
await page.keyboard.press('Escape');

// ---------- Anki closed: card waits in the queue, then goes out ----------
await sw.evaluate(async () => {
  const s = (await chrome.storage.sync.get('settings')).settings;
  await chrome.storage.sync.set({ settings: Object.assign({}, s, { ankiUrl: 'http://127.0.0.1:9', ankiScreenshot: false, ankiAudio: false }) });
});
await page.waitForTimeout(300);
await page.locator('subling-ui .sl-primary .w', { hasText: 'cocina' }).click();
await page.waitForTimeout(1500);
await page.keyboard.press('e');
await page.waitForTimeout(2500);
const queued = await sw.evaluate(async () => ((await chrome.storage.local.get('ankiQueue')).ankiQueue || []).length);
check('Anki closed: card is kept in the queue', queued === 1, `${queued} queued`);
const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
check('toolbar badge shows the waiting card', badge === '1', badge);
anki.length = 0;
await sw.evaluate(async (ankiUrl) => {
  const s = (await chrome.storage.sync.get('settings')).settings;
  await chrome.storage.sync.set({ settings: Object.assign({}, s, { ankiUrl, ankiScreenshot: true, ankiAudio: true }) });
}, ankiUrl);
const flushed = await sw.evaluate(() => self.SL.anki.flush());
check('queued card is sent when Anki is back', flushed.sent === 1 && anki.some((a) => a.action === 'addNote'), JSON.stringify(flushed));
await page.keyboard.press('Escape');

// ---------- navigation keys ----------
await page.evaluate(() => {
  const v = document.getElementById('v');
  v.currentTime = 4;
});
await page.waitForTimeout(300);
await page.mouse.move(10, 10);
await page.keyboard.press('d');
await page.waitForTimeout(500);
const tNext = await page.evaluate(() => document.getElementById('v').currentTime);
check('D jumps to the next line', tNext > 5.6 && tNext < 7, tNext.toFixed(2));
await page.keyboard.press('a');
await page.waitForTimeout(400);
const tPrev = await page.evaluate(() => document.getElementById('v').currentTime);
check('A goes back a line', tPrev > 2.5 && tPrev < 4.2, tPrev.toFixed(2));
await page.evaluate(() => document.getElementById('v').pause());

// ---------- auto-pause (lines here are only 0.2 s apart) ----------
await page.keyboard.press('q');
await page.evaluate(() => {
  const v = document.getElementById('v');
  v.currentTime = 1;
  return v.play();
});
await page.waitForTimeout(2600);
const ap1 = await page.evaluate(() => ({ p: document.getElementById('v').paused, t: document.getElementById('v').currentTime }));
check('Q: pauses at the end of the line', ap1.p && ap1.t > 2.4 && ap1.t < 2.9, JSON.stringify(ap1));
await page.keyboard.press('d');
await page.waitForTimeout(1200);
const ap2 = await page.evaluate(() => ({ p: document.getElementById('v').paused, t: document.getElementById('v').currentTime }));
check('D after auto-pause plays the next line instead of pausing again', !ap2.p && ap2.t > 3.6, JSON.stringify(ap2));
await page.waitForTimeout(2200);
const ap3 = await page.evaluate(() => ({ p: document.getElementById('v').paused, t: document.getElementById('v').currentTime }));
check('…and pauses at the end of that line', ap3.p && ap3.t > 5.1 && ap3.t < 5.6, JSON.stringify(ap3));
await page.keyboard.press('s');
await page.waitForTimeout(1000);
const ap4 = await page.evaluate(() => ({ p: document.getElementById('v').paused, t: document.getElementById('v').currentTime }));
check('S replays the line without pausing straight away', !ap4.p && ap4.t > 3.4 && ap4.t < 5.2, JSON.stringify(ap4));
await page.keyboard.press('q');
await page.evaluate(() => document.getElementById('v').pause());

// ---------- transcript ----------
await page.keyboard.press('h');
await page.waitForTimeout(500);
const rows = await page.locator('subling-ui .sl-panel .row').count();
check('H opens the transcript with every line', rows === 3, `${rows} rows`);
const panelTr = (await page.locator('subling-ui .sl-panel .row .s').first().textContent()) || '';
check('transcript shows translations', /dog/i.test(panelTr), panelTr);
await page.screenshot({ path: join(out, '4-transcript.png') });
await page.keyboard.press('h');

// ---------- toolbar ----------
await page.mouse.move(400, 200);
await page.mouse.move(420, 220);
await page.waitForTimeout(300);
const comp = (await page.locator('subling-ui .sl-bar .comp').textContent()) || '';
check('toolbar shows comprehension %', /% known/.test(comp), comp);
await page.screenshot({ path: join(out, '5-toolbar.png') });

// ---------- page reading lookup (Shift + hover) ----------
const box = await page.locator('#article').boundingBox();
await page.keyboard.down('Shift');
await page.mouse.move(box.x + 30, box.y + box.height / 2);
await page.mouse.move(box.x + 32, box.y + box.height / 2);
await page.waitForTimeout(800);
await page.keyboard.up('Shift');
const pageCard = (await page.locator('subling-ui .sl-card .word').textContent().catch(() => '')) || '';
check('Shift + hover looks up a word on the page', pageCard.length > 0, pageCard);
await page.screenshot({ path: join(out, '6-page-lookup.png') });
await page.keyboard.press('Escape');

// ---------- popup + options render ----------
const pop = await ctx.newPage();
await pop.setViewportSize({ width: 360, height: 640 });
await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
await pop.waitForTimeout(1200);
check('popup renders', (await pop.locator('#targetLang').inputValue()) === 'es');
await pop.screenshot({ path: join(out, '7-popup.png') });
const opt = await ctx.newPage();
await opt.goto(`chrome-extension://${extId}/options/options.html#anki`);
await opt.waitForTimeout(1500);
check('options: Anki page connects to AnkiConnect', /Connected/.test((await opt.locator('#ankiState').textContent()) || ''));
await opt.screenshot({ path: join(out, '8-options-anki.png'), fullPage: true });
await opt.goto(`chrome-extension://${extId}/options/options.html#welcome`);
await opt.waitForTimeout(500);
await opt.screenshot({ path: join(out, '9-welcome.png'), fullPage: true });

const errors = logs.filter((l) => /error|Subling/i.test(l) && !/favicon|ERR_FILE_NOT_FOUND|404/.test(l));
if (errors.length) console.log('page console:\n  ' + errors.join('\n  '));

await ctx.close();
site.close();
ankiServer.close();
rmSync(profile, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
