// Update test (and the bar on players that swallow mouse events): a page is open, Subling updates (the extension reloads from its folder), and the
// open tab must get the new copy by itself: one overlay, the new one, with the bar.
//   npm run build && node test/e2e/update.mjs      (OLD=<built folder> starts from another build)
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, cpSync, mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const built = process.env.EXT || join(root, 'dist', 'chrome');
const clip = readFileSync(join(here, 'site', 'media', 'clip16.webm'));
// Watch time counts on videos of a minute or more: a 70-second clip for the daily goal.
const longPath = join(here, 'site', 'media', 'clip70.webm');
if (!existsSync(longPath)) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x26333d:size=640x360:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '70', '-c:v', 'libvpx', '-b:v', '100k', '-c:a', 'libopus', longPath]);
}
const longClip = readFileSync(longPath);
const page = `<!doctype html><html><head><title>Update test</title><style>html,body{margin:0;background:#000}</style></head><body>
<video src="/clip.webm" muted autoplay loop style="width:960px;height:540px;display:block"></video></body></html>`;
// A player like some streaming sites': it stops every mouse event in its own window listener.
const blocker = page.replace('</body>', `<script>for (const t of ['mousemove', 'pointermove', 'pointerdown']) { window.addEventListener(t, (e) => e.stopImmediatePropagation(), true); document.addEventListener(t, (e) => e.stopImmediatePropagation(), true); }</script></body>`);
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/long.webm')) {
    // Byte ranges, so the video can seek.
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (!m) return res.writeHead(200, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': longClip.length }).end(longClip);
    const start = m[1] ? +m[1] : 0;
    const end = m[2] ? Math.min(+m[2], longClip.length - 1) : longClip.length - 1;
    return res.writeHead(206, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${longClip.length}`, 'Content-Length': end - start + 1 }).end(longClip.subarray(start, end + 1));
  }
  if (req.url.startsWith('/clip')) return res.writeHead(200, { 'Content-Type': 'video/webm' }).end(clip);
  if (req.url.startsWith('/es.vtt')) return res.writeHead(200, { 'Content-Type': 'text/vtt' }).end(readFileSync(join(here, 'site', 'subs', 'es.vtt')));
  if (req.url.startsWith('/recap')) return res.writeHead(200, { 'Content-Type': 'text/html' }).end(page.replace('<video src="/clip.webm" muted autoplay loop', '<video src="/long.webm" muted crossorigin="anonymous"').replace('</video>', '</video>').replace('</body>', `<script>setTimeout(() => fetch('/es.vtt').then((r) => r.text()), 600)</script></body>`));
  if (req.url.startsWith('/goal')) return res.writeHead(200, { 'Content-Type': 'text/html' }).end(page.replace('/clip.webm', '/long.webm').replace(' autoplay loop', ''));
  // The first page has Spanish text too, for page colouring across the update.
  const text = page.replace('</body>', '<p lang="es" style="color:#fff">El perro come pan en la cocina. Los gatos duermen todo el día.</p></body>');
  res.writeHead(200, { 'Content-Type': 'text/html' }).end(req.url.startsWith('/blocker') ? blocker : req.url === '/' ? text : page);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};

// Extensions.loadUnpacked needs Chromium itself (Playwright's own build, not headless-shell).
function chromiumPath() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!existsSync(base)) return undefined;
  for (const d of readdirSync(base).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    for (const m of readdirSync(join(base, d)).filter((n) => n.startsWith('chrome-mac'))) {
      for (const app of readdirSync(join(base, d, m)).filter((n) => n.endsWith('.app'))) {
        const dir = join(base, d, m, app, 'Contents', 'MacOS');
        const exe = existsSync(dir) && readdirSync(dir)[0];
        if (exe) return join(dir, exe);
      }
    }
  }
  return undefined;
}

const ext = mkdtempSync(join(tmpdir(), 'sl-upd-ext-'));
const profile = mkdtempSync(join(tmpdir(), 'sl-upd-prof-'));
cpSync(process.env.OLD || built, ext, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500);
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: chromiumPath(),
  headless: true,
  viewport: { width: 1100, height: 700 },
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--mute-audio', '--enable-unsafe-extension-debugging', `--remote-debugging-port=${port}`, '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
// Silent: the computer voice (speechSynthesis) speaks through the system, past --mute-audio.
await ctx.addInitScript(() => {
  if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = function (u) { setTimeout(() => { try { u.dispatchEvent(new Event('end')); } catch {} }, 30); };
});
try {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const cdp = await browser.newBrowserCDPSession();
  try {
    await cdp.send('Extensions.loadUnpacked', { path: ext });
  } catch (e) {
    console.log('– skipped: this browser cannot load extensions over CDP (' + String(e.message).slice(0, 80) + ')');
    process.exitCode = 0;
    throw Object.assign(new Error('skip'), { skip: true });
  }
  {
    // these checks look into the overlay: open its shadow root for them (it is closed for pages)
    const w0 = ctx.serviceWorkers().find((w) => w.url().includes('/bg/')) || (await ctx.waitForEvent('serviceworker'));
    await w0.evaluate(() => chrome.storage.local.set({ devOpenShadow: true }));
  }
  // Page colouring on: new words underlined in the page's text.
  const sw0 = ctx.serviceWorkers().find((w) => w.url().includes('/bg/')) || (await ctx.waitForEvent('serviceworker'));
  await sw0.evaluate(() => self.SL.setSettings({ targetLang: 'es', pageHighlight: true }));
  const p = await ctx.newPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForTimeout(3000);
  const underlined = () => p.evaluate(() => { const h = CSS.highlights.get('subling-new'); return h ? [...h].map((r) => r.toString()) : []; });
  const hl0 = await underlined();
  const hosts = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('subling-ui')].map((h) => ({
        old: h.getAttribute('data-test') === 'old',
        shown: getComputedStyle(h).display !== 'none',
        bar: !!(h.shadowRoot && h.shadowRoot.querySelector('.sl-top .tb')),
      }))
    );
  const before = await hosts();
  check('overlay before the update', before.length === 1 && before[0].bar, JSON.stringify(before));
  await p.evaluate(() => document.querySelector('subling-ui') && document.querySelector('subling-ui').setAttribute('data-test', 'old'));

  cpSync(built, ext, { recursive: true });
  await cdp.send('Extensions.loadUnpacked', { path: ext }); // same folder: an update
  await p.waitForTimeout(4000);
  await p.mouse.move(400, 250);
  await p.mouse.move(420, 260);
  await p.waitForTimeout(300);
  const after = await hosts();
  const shown = after.filter((h) => h.shown);
  check('the open tab runs the new copy after the update', shown.length === 1 && !shown[0].old, JSON.stringify(after));
  check('its bar is there and shows', shown.length === 1 && shown[0].bar && (await p.evaluate(() => !!document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'))));
  // Page colouring turned off after the update stays off when the page changes: the old copy,
  // cut off with the settings as they were, no longer colours the page.
  const sw1 = ctx.serviceWorkers().find((w) => w.url().includes('/bg/')) || (await ctx.waitForEvent('serviceworker'));
  await sw1.evaluate(() => self.SL.setSettings({ pageHighlight: false }));
  await p.waitForTimeout(800);
  await p.evaluate(() => document.body.appendChild(document.createElement('span')));
  await p.waitForTimeout(2500);
  const hl1 = await underlined();
  check('page colouring turned off after the update stays off', hl0.includes('perro') && !hl1.length, JSON.stringify({ hl0, hl1 }));
  const p2 = await ctx.newPage();
  await p2.goto(`http://127.0.0.1:${srv.address().port}/?2`);
  await p2.waitForTimeout(2500);
  check('a tab opened after the update has one overlay', (await p2.evaluate(() => document.querySelectorAll('subling-ui').length)) === 1);
  // The bar wakes on mouse movement even where the site's player swallows mouse events.
  const p3 = await ctx.newPage();
  await p3.goto(`http://127.0.0.1:${srv.address().port}/blocker`);
  await p3.waitForTimeout(2000);
  await p3.mouse.move(5, 650); // off the video
  await p3.waitForFunction(() => { const st = document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-stage'); return st && !st.classList.contains('bar-on'); }, null, { timeout: 8000 }).catch(() => {});
  const asleep = await p3.evaluate(() => !document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'));
  await p3.mouse.move(400, 250);
  await p3.mouse.move(430, 270);
  await p3.waitForTimeout(250);
  const awake = await p3.evaluate(() => !!document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'));
  check('the bar wakes on mouse movement even when the site’s player stops mouse events', asleep && awake, `asleep ${asleep}, awake ${awake}`);

  // Daily goal: today's watching 2 s short of a 5-minute goal; a few seconds of video reach it.
  const sw = ctx.serviceWorkers().find((w) => w.url().includes('/bg/')) || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async () => {
    await self.SL.setSettings({ goalMinutes: 5 });
    await chrome.storage.local.remove('goalDone');
    await chrome.storage.local.set({ activity: { [self.SL.dayKey()]: { es: { watch: 298, lines: 0, lookups: 0, cards: 0, known: 0, learning: 0, reviews: 0 } } } });
  });
  const p4 = await ctx.newPage();
  await p4.goto(`http://127.0.0.1:${srv.address().port}/goal`);
  await p4.waitForTimeout(1500);
  await p4.evaluate(() => document.querySelector('video').play());
  await p4.waitForTimeout(4500);
  await p4.evaluate(() => document.querySelector('video').pause()); // the pause sends the watched seconds
  let toastText = '';
  for (let i = 0; i < 20 && !/goal/i.test(toastText); i++) {
    await p4.waitForTimeout(150);
    toastText = await p4.evaluate(() => document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-toast')?.textContent || '');
  }
  const done = await sw.evaluate(async () => (await chrome.storage.local.get('goalDone')).goalDone === self.SL.dayKey());
  check('reaching the daily goal while watching says so, once a day', /Daily goal reached: 5 minutes/.test(toastText) && done, toastText);

  // Recap at the end of a video: a word looked up and marked known shows there; Practice opens the drill with it.
  await sw.evaluate(async () => {
    await self.SL.setSettings({ goalMinutes: 0, targetLang: 'es' });
    await chrome.storage.local.remove(['history', 'w:es']);
  });
  const p5 = await ctx.newPage();
  await p5.goto(`http://127.0.0.1:${srv.address().port}/recap`);
  await p5.waitForTimeout(1500);
  await p5.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 0.6; });
  const perro = p5.locator('subling-ui .sl-primary .w', { hasText: 'perro' });
  await perro.waitFor({ timeout: 8000 }).catch(() => {});
  await perro.click().catch(() => {});
  await p5.waitForTimeout(900);
  await p5.keyboard.press('3');
  await p5.waitForTimeout(400);
  await p5.keyboard.press('Escape');
  await p5.mouse.move(5, 660); // off the subtitles: pointing at them pauses the video
  // The subtitle browser's New words: most frequent first, without the known word; marking one updates the list.
  await p5.keyboard.press('g');
  await p5.waitForTimeout(500);
  const sr = (fn, arg) => p5.evaluate(fn, arg);
  await sr(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-panel [data-act="filter-words"]').click());
  await p5.waitForTimeout(300);
  const wl = await sr(() => [...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.plist .wrw')].map((r) => ({ w: r.querySelector('.w').textContent, n: parseInt(r.querySelector('.wn').textContent, 10) })));
  const sorted = wl.every((x, i) => !i || wl[i - 1].n >= x.n);
  check('New words lists the video’s new words, most frequent first, without known ones', wl.length > 3 && sorted && !wl.some((x) => x.w.toLowerCase() === 'perro'), JSON.stringify(wl.slice(0, 5)));
  const top = wl[0] && wl[0].w;
  await sr(() => document.querySelector('subling-ui').shadowRoot.querySelector('.plist .wrw .ws[data-s="1"]').click());
  await p5.waitForTimeout(500);
  const learnOn = await sr((t) => { const r = [...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.plist .wrw')].find((x) => x.querySelector('.w').textContent === t); return !!(r && r.querySelector('.ws.on[data-s="1"]') && r.querySelector('.w.st-learning')); }, top);
  await sr((t) => { const r = [...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.plist .wrw')].find((x) => x.querySelector('.w').textContent === t); r.querySelector('.ws[data-s="3"]').click(); }, top);
  await p5.waitForTimeout(500);
  const gone = await sr((t) => ![...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.plist .wrw .w')].some((x) => x.textContent === t), top);
  const ign = await sw.evaluate(async (t) => ((await chrome.storage.local.get('w:es'))['w:es'] || {})[self.SL.normWord(t, 'es')], top);
  check('marking a word there sets it (learning, then ignored leaves the list)', learnOn && gone && ign === 3, `${top}: learning ${learnOn}, gone ${gone}, stored ${ign}`);
  await p5.screenshot({ path: join(here, 'out', '9-newwords.png') }).catch(() => {});
  await p5.keyboard.press('g');
  await p5.waitForTimeout(300);
  // Dictation (H): the line plays hidden and stops at its end; typing and Enter check it word by word.
  await p5.evaluate(() => { document.querySelector('video').currentTime = 0.6; });
  await p5.waitForTimeout(400);
  await p5.keyboard.press('h');
  await p5.waitForTimeout(300);
  const ds = () => p5.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot; const v = document.querySelector('video'); const d = r.querySelector('.sl-dict'); return { t: v.currentTime, paused: v.paused, hidden: r.querySelector('.sl-stage').classList.contains('dictating'), box: d && !d.hidden, focus: r.activeElement && r.activeElement.className, res: d ? d.querySelector('.dres')?.textContent : '', parts: d ? [...d.querySelectorAll('.dw')].map((x) => x.className.replace('dw ', '') + ':' + x.textContent) : [] }; });
  const d0 = await ds();
  let d1 = d0;
  for (let i = 0; i < 30 && !d1.paused; i++) {
    await p5.waitForTimeout(150);
    d1 = await ds();
  }
  check('dictation plays the line with its text hidden and stops at its end', d0.box && d0.hidden && d0.focus === 'din' && d1.paused && d1.t > 2.3 && d1.t < 3.0, JSON.stringify({ d0, d1 }));
  await p5.keyboard.type('el perro come pan en la cosina');
  await p5.keyboard.press('Enter');
  await p5.waitForTimeout(300);
  const d2 = await ds();
  const cardShown = await p5.evaluate(() => !document.querySelector('subling-ui').shadowRoot.querySelector('.sl-dict [data-d="card"]').hidden);
  check('Enter checks it word by word (a typo is close, not missed)', /6 of 7 words, 1 spelled almost right/.test(d2.res) && d2.parts.includes('close:cocina') && !d2.parts.some((x) => /^(miss|extra):/.test(x)) && cardShown && !d2.hidden, JSON.stringify(d2));
  await p5.keyboard.press('Enter'); // next line: ¿Dónde está la biblioteca?
  await p5.waitForTimeout(300);
  let d3 = await ds();
  for (let i = 0; i < 30 && !d3.paused; i++) {
    await p5.waitForTimeout(150);
    d3 = await ds();
  }
  await p5.keyboard.type('donde esta la biblioteca');
  await p5.keyboard.press('Enter');
  await p5.waitForTimeout(300);
  const d4 = await ds();
  check('the next line follows; missing accents count as almost', d3.t > 4.5 && d3.t < 5.8 && /check the accents/.test(d4.res) && d4.parts.includes('near:Dónde') && d4.parts.includes('near:está'), JSON.stringify({ t: d3.t, d4 }));
  await p5.screenshot({ path: join(here, 'out', '9-dictation.png') }).catch(() => {});
  await p5.keyboard.press('Escape');
  await p5.waitForTimeout(200);
  const d5 = await ds();
  check('Esc stops dictation', !d5.box && !d5.hidden, JSON.stringify(d5));
  // Without a keyboard (iPhone): the button beside the line starts it too.
  await p5.evaluate(() => { document.querySelector('video').currentTime = 0.6; });
  await p5.waitForTimeout(400);
  await p5.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-dt').click());
  await p5.waitForTimeout(300);
  const d6 = await ds();
  check('the dictation button beside the line starts it', d6.box && d6.hidden, JSON.stringify(d6));
  await p5.keyboard.press('Escape');
  await p5.waitForTimeout(200);
  // Say it: speech recognition (a fake one here) gives the answer, checked like typing.
  await p5.evaluate(() => { document.documentElement.dataset.slFakeSpeech = 'El perro come pan en la cocina'; document.querySelector('video').currentTime = 0.6; });
  await p5.waitForTimeout(400);
  await p5.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-dt').click());
  await p5.waitForTimeout(300);
  await p5.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-dict [data-d="speak"]').click());
  await p5.waitForTimeout(500);
  const d7 = await ds();
  check('Say it checks what you said', /All right/.test(d7.res) && d7.parts.length === 7, JSON.stringify(d7));
  await p5.evaluate(() => { delete document.documentElement.dataset.slFakeSpeech; });
  await p5.keyboard.press('Escape');
  await p5.waitForTimeout(200);
  // Shadowing (P): the line plays with its text showing, then your turn is recorded (a fake
  // microphone here), then your take and the line play one after the other.
  await p5.mouse.move(5, 660);
  await p5.evaluate(() => { document.querySelector('video').currentTime = 0.6; });
  await p5.waitForTimeout(400);
  await p5.keyboard.press('p');
  const shs = () => p5.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot; const st = r.querySelector('.sl-dict.shadow .shst'); return { st: st ? st.textContent : '', rec: !!(st && st.classList.contains('rec')), text: !r.querySelector('.sl-stage').classList.contains('dictating') && /perro|biblioteca/.test(r.querySelector('.sl-primary').textContent), mine: !!r.querySelector('.sl-dict [data-sh=mine]:not([hidden])'), t: document.querySelector('video').currentTime }; });
  const seenSt = [];
  let sh = await shs();
  let textShown = false; // the line's text shows while it plays (polled: the first look can come before it draws)
  let recSeen = false;
  for (let i = 0; i < 100 && !/^Once more/.test(sh.st); i++) {
    if (sh.st && seenSt[seenSt.length - 1] !== sh.st) seenSt.push(sh.st);
    if (sh.text && (!sh.st || /^Listen/.test(sh.st))) textShown = true;
    if (sh.rec && !recSeen) await p5.screenshot({ path: join(here, 'out', '9-shadowing.png') }).catch(() => {});
    if (sh.rec) recSeen = true;
    await p5.waitForTimeout(200);
    sh = await shs();
  }
  seenSt.push(sh.st);
  check('Shadowing: listen with the text showing, your turn recorded, then you and the line', textShown && recSeen && sh.mine && seenSt.join(' > ') === 'Listen… > Your turn: say it the same way > You… > The line… > Once more (Enter), or the next line', seenSt.join(' > ') + JSON.stringify({ textShown, recSeen, mine: sh.mine }));
  await p5.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-dict [data-sh=next]').click());
  await p5.waitForTimeout(500);
  const sh2 = await shs();
  check('Shadowing: Next line goes on to the next line', sh2.st === 'Listen…' && sh2.t > 2.9 && sh2.t < 4.2, JSON.stringify(sh2));
  await p5.keyboard.press('Escape');
  await p5.waitForTimeout(200);
  const sh3 = await p5.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot; return { box: !r.querySelector('.sl-dict').hidden, cls: r.querySelector('.sl-stage').classList.contains('shadowing') }; });
  check('Esc stops shadowing', !sh3.box && !sh3.cls, JSON.stringify(sh3));
  // The last line running past the end of the video (57 s late here: 68.5–70.4 in a 70 s clip): your turn still comes.
  await sw.evaluate(() => self.SL.setSettings({ subtitleDelay: 57 }));
  await p5.waitForTimeout(300);
  await p5.evaluate(() => { document.querySelector('video').currentTime = 68.7; });
  await p5.waitForTimeout(300);
  await p5.keyboard.press('p');
  let shEnd = await shs();
  for (let i = 0; i < 25 && !/^Your turn/.test(shEnd.st); i++) {
    await p5.waitForTimeout(200);
    shEnd = await shs();
  }
  const ended = await p5.evaluate(() => document.querySelector('video').ended);
  check('Shadowing: your turn comes when the video ends inside the line', /^Your turn/.test(shEnd.st) && ended, JSON.stringify({ ...shEnd, ended }));
  await p5.keyboard.press('Escape');
  await sw.evaluate(() => self.SL.setSettings({ subtitleDelay: 0 }));
  await p5.waitForTimeout(300);
  await p5.mouse.move(5, 660);
  await p5.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 1; v.playbackRate = 16; v.play(); });
  const recap = () => p5.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-recap'); return r && !r.hidden ? { text: r.textContent.replace(/\s+/g, ' ').trim(), chips: [...r.querySelectorAll('.rwd')].map((b) => b.className + ':' + b.textContent), main: r.querySelectorAll('.rb.pri').length } : null; });
  let rc = null;
  for (let i = 0; i < 40 && !rc; i++) {
    await p5.waitForTimeout(250);
    rc = await recap();
  }
  check('a recap shows when the video ends', !!rc && /^This video You watched \d+ minutes?, looked up \d+ words?, now know 1 more word/.test(rc.text) && /1 Spanish word known \+1 in this video/.test(rc.text) && /typed 3 lines \(17 of 18 words right\)/.test(rc.text) && /said 1 line after the video\./.test(rc.text) && /Practice these words/.test(rc.text) && rc.main === 1 && rc.chips.some((c) => /st-known/.test(c) && /perro/.test(c)) && rc.chips.some((c) => /cocina/.test(c)), JSON.stringify(rc));
  await p5.screenshot({ path: join(here, 'out', '9-recap.png') }).catch(() => {});
  // Continue watching shows how much of each video you know.
  await p5.evaluate(() => document.querySelector('video').pause());
  await p5.waitForTimeout(800);
  const rk = await sw.evaluate(async () => ((await chrome.storage.local.get('recent')).recent || []).find((r) => /\/recap/.test(r.url)));
  const hp = await ctx.newPage();
  await hp.goto(`chrome-extension://${sw.url().split("/")[2]}/home/home.html`);
  await hp.waitForTimeout(1200);
  const lvTag = await hp.evaluate(() => [...document.querySelectorAll('#watch .vc .lv')].map((x) => x.dataset.lv + ':' + x.textContent));
  check('Continue watching shows how much of each video you know', !!rk && rk.known >= 0 && rk.known <= 100 && lvTag.some((t) => new RegExp(`^(easy|ok|mid|hard):(Easy|Comfortable|Challenging|Hard) · ${rk.known}%$`).test(t)), JSON.stringify({ known: rk && rk.known, lvTag }));
  await hp.locator('#watch').screenshot({ path: join(here, 'out', '9-home-known.png') }).catch(() => {});
  const tiles = await hp.evaluate(() => [...document.querySelectorAll('#tiles .tile')].map((t) => ({ l: t.querySelector('.tl').textContent, v: t.querySelector('.tv').textContent, cut: t.querySelector('.tl').scrollWidth > t.querySelector('.tl').clientWidth + 1 })));
  check('Home: the progress tiles show whole labels (Watched in minutes)', tiles.length === 5 && tiles.every((t) => !t.cut) && tiles.some((t) => t.l === 'Watched' && / min$/.test(t.v)), JSON.stringify(tiles));
  await hp.close();
  // The video playing again (watched again, or the next one in the same player) puts the recap away.
  await p5.evaluate(() => { const v = document.querySelector('video'); v.playbackRate = 1; v.currentTime = 1; return v.play(); });
  await p5.waitForTimeout(400);
  const recapGone = !(await recap());
  await p5.evaluate(() => document.querySelector('video').pause());
  check('the recap goes away when the video plays again', recapGone);
  const opened = ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null);
  await p5.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-recap [data-r="practice"]')?.click());
  const home = await opened;
  let drill = '';
  if (home) {
    await home.waitForLoadState().catch(() => {});
    await home.waitForFunction(() => { const d = document.getElementById('drill'); return d && !d.hidden; }, null, { timeout: 8000 }).catch(() => {});
    drill = await home.evaluate(() => { const d = document.getElementById('drill'); return d && !d.hidden ? d.textContent.replace(/\s+/g, ' ') : ''; });
  }
  check('Practice opens the drill with the video’s words', /perro|cocina/.test(drill) && /1 of 2/.test(drill), drill.slice(0, 120));

  // The toolbar button counts cards due for review (new cards count as due), and the switch turns it off.
  const badge = () => sw.evaluate(async () => ({ text: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({}) }));
  await sw.evaluate(async () => {
    await chrome.storage.local.remove('ankiQueue');
    await self.SL.cards.add({ word: 'gato', sentence: 'El gato duerme.', lang: 'es' });
    await self.SL.cards.add({ word: 'casa', sentence: 'Mi casa es tu casa.', lang: 'es' });
  });
  let bd = { text: '' };
  for (let i = 0; i < 20 && bd.text !== '2'; i++) {
    await p5.waitForTimeout(200);
    bd = await badge();
  }
  check('the toolbar button shows how many cards are due', bd.text === '2' && /2 cards to review/.test(bd.title), JSON.stringify(bd));
  await sw.evaluate(() => self.SL.setSettings({ badgeDue: false }));
  for (let i = 0; i < 20 && bd.text !== ''; i++) {
    await p5.waitForTimeout(200);
    bd = await badge();
  }
  check('…and not when that is turned off', bd.text === '' && !/review/.test(bd.title), JSON.stringify(bd));

  // Words met in videos are counted; the words page lists the frequent ones not known yet.
  const seen = await sw.evaluate(async () => (await chrome.storage.local.get('seen:es'))['seen:es'] || {});
  check('words met in subtitles are counted per language', seen.la && seen.la[0] >= 2 && /la/i.test(seen.la[2] || '') && seen.perro && seen.perro[0] >= 1 && !seen.perro[2], JSON.stringify(seen).slice(0, 160));
  // The word card says how often you met the word, and shows the line it was met in elsewhere.
  {
    // As if "la" was first met in another video: that line shows; one from this video would be under In this video.
    const ex = 'Mañana vamos a la playa con mis primos.';
    await sw.evaluate(async (x) => { const s = (await chrome.storage.local.get('seen:es'))['seen:es']; s.la[2] = x; await chrome.storage.local.set({ 'seen:es': s }); }, ex);
    const at = 3.6;
    await p5.evaluate((t) => { const v = document.querySelector('video'); v.pause(); v.playbackRate = 1; v.currentTime = t; }, at);
    await p5.waitForTimeout(600);
    const la = p5.locator('subling-ui .sl-primary .w', { hasText: /^la$/ });
    await la.first().click().catch(() => {});
    let met = null;
    for (let i = 0; i < 20 && !(met && met.chip); i++) {
      await p5.waitForTimeout(200);
      met = await p5.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot; const c = r.querySelector('.sl-card'); if (!c) return null; const sec = [...c.querySelectorAll('.sec')].find((x) => /From your videos/.test(x.textContent)); return { chip: c.querySelector('.freq.met')?.textContent || '', other: sec ? sec.querySelector('.ex').textContent.trim() : '' }; });
    }
    await p5.screenshot({ path: join(here, 'out', '9-card-met.png') }).catch(() => {});
    check('the word card shows how often you met it and a line from your videos', !!met && new RegExp(`^Met ${seen.la[0]}×$`).test(met.chip) && met.other === ex.trim(), JSON.stringify({ met, ex }));
    await p5.keyboard.press('Escape');
    await p5.waitForTimeout(200);
  }
  const extId = sw.url().split('/')[2];
  const lib = await ctx.newPage();
  await lib.goto(`chrome-extension://${extId}/library/library.html#words`);
  await lib.waitForTimeout(1200);
  await lib.click('#t-words [data-f="seen"]');
  await lib.waitForTimeout(300);
  const rows = await lib.evaluate(() => [...document.querySelectorAll('#wTable .wrow')].map((r) => (r.querySelector('.w').firstChild.textContent) + ' ' + r.querySelector('.when').textContent));
  const ex = await lib.evaluate(() => document.querySelector('#wTable .wrow[data-w="la"] .ex')?.innerHTML || '');
  check('each word to learn next shows a line it was met in, the word in bold', /<b>la<\/b>/i.test(ex), ex);
  const nextN = await lib.textContent('#wSeenN');
  check('the words page lists the words to learn next, most met first, without known or ignored ones', rows.length >= 1 && /^la 2×/.test(rows[0]) && !rows.some((r) => /^(perro|el) /.test(r)) && +nextN === rows.length, JSON.stringify({ rows, nextN }));
  await lib.screenshot({ path: join(here, 'out', '9-learn-next.png') }).catch(() => {});
  const topBtn = await lib.evaluate(() => { const b = document.getElementById('wLearnTop'); return b && !b.hidden ? b.textContent : ''; });
  check('a button practises the top words', /Practise this word/.test(topBtn), topBtn);
  await lib.click('#wTable .wrow[data-w="la"] [data-st="2"]');
  await lib.waitForTimeout(500);
  const lnAfter = await lib.evaluate(() => ({ la: !!document.querySelector('#wTable .wrow[data-w="la"]'), n: document.querySelector('#wSeenN').textContent }));
  check('marking one known takes it off the list', !lnAfter.la && +lnAfter.n === rows.length - 1, JSON.stringify(lnAfter));
  // With a word to learn next again, the button opens the home drill with it.
  await sw.evaluate(async () => { const r = await chrome.storage.local.get('seen:es'); const m = r['seen:es']; m.comer = [5, 'comer']; await chrome.storage.local.set({ 'seen:es': m }); });
  await lib.reload();
  await lib.waitForTimeout(1000);
  await lib.click('#t-words [data-f="seen"]');
  await lib.waitForTimeout(300);
  await lib.click('#wLearnTop');
  await lib.waitForFunction(() => location.pathname.endsWith('/home/home.html') && document.getElementById('drill') && !document.getElementById('drill').hidden, null, { timeout: 8000 }).catch(() => {});
  const drill2 = await lib.evaluate(() => (document.getElementById('drill') && !document.getElementById('drill').hidden ? document.getElementById('drill').textContent.replace(/\s+/g, ' ') : ''));
  check('…opening the practice drill with the most-met word first', /comer/.test(drill2) && /1 of \d/.test(drill2), drill2.slice(0, 100));

  // Met 15+ times and never looked up: offered as probably known; select them, mark Known.
  await sw.evaluate(async () => {
    const r = await chrome.storage.local.get(['seen:es', 'history']);
    const m = r['seen:es'];
    m.pues = [20, 'pues'];
    m.bueno = [31, 'bueno'];
    m.casa = [40, 'casa'];
    m.gente = [6, 'gente', 'La gente habla mucho.'];
    const h = Array.isArray(r.history) ? r.history : [];
    h.unshift({ word: 'casa', lang: 'es', sentence: 'Mi casa', ts: Date.now() });
    await chrome.storage.local.set({ 'seen:es': m, history: h });
  });
  const lk = await ctx.newPage();
  await lk.goto(`chrome-extension://${extId}/library/library.html#words`);
  await lk.waitForTimeout(1000);
  await lk.click('#t-words [data-f="seen"]');
  await lk.waitForTimeout(300);
  const sug = await lk.evaluate(() => (document.getElementById('wSug').hidden ? '' : document.getElementById('wSugT').textContent));
  await lk.click('#wSugSel');
  await lk.waitForTimeout(200);
  const selN = await lk.textContent('#wSelN');
  await lk.click('#wBulk [data-bulk="2"]');
  await lk.waitForTimeout(500);
  const left = await lk.evaluate(() => [...document.querySelectorAll('#wTable .wrow')].map((r) => r.dataset.w));
  check('words met 15+ times and never looked up are offered as probably known', /^2 words you have met 15 times/.test(sug) && /^2 selected/.test(selN) && !left.includes('pues') && !left.includes('bueno') && left.includes('casa'), JSON.stringify({ sug, selN, left }));
  // A click on a word to learn next shows its translation under it.
  await lk.click('#wTable .wrow[data-w="gente"] .w');
  await lk.waitForFunction(() => { const t = document.querySelector('#wTable .wrow[data-w="gente"] .tr'); return t && t.textContent !== '…'; }, null, { timeout: 10000 }).catch(() => {});
  const trText = await lk.evaluate(() => document.querySelector('#wTable .wrow[data-w="gente"] .tr')?.textContent || '');
  check('a click on a word to learn next shows its translation', !!trText && trText !== '…', trText);
  // Make cards: a card from the word and the line it was met in; the word becomes Learning.
  await lk.click('#wTable .wrow[data-w="gente"] [data-wsel]');
  await lk.waitForTimeout(150);
  await lk.click('#wBulkCards');
  await lk.waitForFunction(() => !document.getElementById('wBulkCards').disabled && /Make cards/.test(document.getElementById('wBulkCards').textContent), null, { timeout: 20000 }).catch(() => {});
  const made = await sw.evaluate(async () => {
    const c = (await self.SL.cards.list({ lang: 'es' })).find((x) => x.word === 'gente');
    const st = ((await chrome.storage.local.get('w:es'))['w:es'] || {}).gente;
    return { sentence: c && c.sentence, title: c && c.title, st };
  });
  check('Make cards turns words to learn next into cards with their line', made.sentence === 'La gente habla mucho.' && made.title === 'To learn next' && made.st === 1, JSON.stringify(made));
  await lk.close();

  // Check this tab (popup): what Subling sees on the video page.
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({})).find((t) => /\/recap/.test(t.url || '')).id);
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${extId}/popup/popup.html?tab=${tabId}`);
  await pop.waitForTimeout(800);
  await pop.click('#diagBtn');
  await pop.waitForFunction(() => !/Checking/.test(document.getElementById('diagList').textContent), null, { timeout: 5000 }).catch(() => {});
  const diag = await pop.evaluate(() => [...document.querySelectorAll('#diagList li')].map((li) => (li.className ? li.className + ' ' : '') + li.textContent));
  check('Check this tab reports the video, subtitles and bar', diag.some((r) => /^SublingRunning/.test(r)) && diag.some((r) => /^Video960×540/.test(r)) && diag.some((r) => /^PlayerAttached/.test(r)) && diag.some((r) => /^SubtitlesSpanish, \d+ lines/.test(r)) && diag.some((r) => /^Top bar(Ready|Showing)/.test(r)) && !diag.some((r) => /^bad/.test(r)), JSON.stringify(diag));
  await pop.screenshot({ path: join(here, 'out', '9-diag.png') }).catch(() => {});
  check('…with no errors on a working page', !diag.some((r) => /Errors/.test(r)), JSON.stringify(diag));
  // A settings listener that fails: the others still run, and the report names the error.
  await sw.evaluate((id) => chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.SL.watchSettings(() => { throw new Error('probe: a listener failed'); }) }), tabId);
  await sw.evaluate(() => self.SL.setSettings({ subtitleScale: 1.05 }));
  await p5.waitForTimeout(600);
  await pop.reload();
  await pop.waitForTimeout(600);
  await pop.click('#diagBtn');
  await pop.waitForFunction(() => !/Checking/.test(document.getElementById('diagList').textContent), null, { timeout: 5000 }).catch(() => {});
  const diag2 = await pop.evaluate(() => [...document.querySelectorAll('#diagList li')].map((li) => (li.className ? li.className + ' ' : '') + li.textContent));
  check('an error on the page shows in the report', diag2.some((r) => /^warn Errors1 on this page; the last: probe: a listener failed$/.test(r)), JSON.stringify(diag2));
  await sw.evaluate(() => self.SL.setSettings({ subtitleScale: 1 }));
  await pop.close();

  // Accent colour: one setting recolours the video overlay and Subling's pages.
  await sw.evaluate(() => self.SL.setSettings({ accent: 'orange' }));
  await p5.waitForTimeout(600);
  const ovl = await p5.evaluate(() => document.querySelector('subling-ui').style.getPropertyValue('--sl-accent'));
  const pg = await ctx.newPage();
  await pg.goto(`chrome-extension://${extId}/library/library.html#words`);
  await pg.waitForTimeout(800);
  const pageAcc = await pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  check('the accent colour setting recolours the overlay and the pages', ovl === '#e8590c' && pageAcc === '#e8590c', JSON.stringify({ ovl, pageAcc }));
  await pg.screenshot({ path: join(here, 'out', '9-accent-orange.png') }).catch(() => {});
  await sw.evaluate(() => self.SL.setSettings({ accent: 'blue' }));
} catch (e) {
  if (!e.skip) throw e;
} finally {
  await ctx.close();
  srv.close();
  rmSync(ext, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll update checks passed');
process.exit(failures ? 1 : 0);
