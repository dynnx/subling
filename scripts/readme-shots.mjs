// The README's pictures of a website, a film and the Mac app's lyrics window (docs/images/*.jpg):
// the real extension and the Mac app's own page, in a hidden browser.
//   npm run build && node scripts/readme-shots.mjs [web] [film] [mac]
// To picture a release instead: SUBLING_EXT=<unzipped subling-chrome> SUBLING_MAC=<its mac/web>.
// Needs the internet: Spanish Wikipedia, and Blender's open film Sintel from Wikimedia Commons
// (docs/CREDITS.md). The song, its words and its cover are made up here.
import { chromium } from 'playwright';
import http from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { expandBoot } from './content-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.env.SUBLING_EXT || join(root, 'dist', 'chrome');
const macWeb = process.env.SUBLING_MAC || join(root, 'mac', 'web');
const out = join(root, 'docs', 'images');
mkdirSync(out, { recursive: true });
const want = process.argv.slice(2);
const doing = (n) => !want.length || want.includes(n);
const tmp = mkdtempSync(join(tmpdir(), 'subling-readme-'));

const KNOWN = 'la ciudad se y el mar a tu voz en para un una poco más que noche es con luna si te vas mañana empieza cantar conmigo hasta escuchar de los las por no me lo su al del como pero ya esta este tiene muy todo también uno dos casa día vida tiempo agua mundo amor hombre mujer niño amigo bueno grande pequeño nuevo viejo hacer decir ir ver dar saber querer llegar pasar deber poner parecer quedar creer hablar llevar dejar seguir encontrar llamar venir pensar salir volver tomar conocer vivir sentir tratar mirar contar esperar buscar hey quieto'.split(' ');
const LEARNING = ['satélite', 'superficie', 'brillante', 'baila', 'guardo', 'arena', 'quédate'];

/** A browser with Subling in it, as someone a few months into Spanish has it. */
async function open(ext, name, viewport, colorScheme, settings) {
  const ctx = await chromium.launchPersistentContext(join(tmp, name), {
    channel: 'chromium', headless: true, viewport, deviceScaleFactor: 1.5, colorScheme,
    args: ['--mute-audio', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async ([known, learning, more]) => {
    const w = {}, wt = {};
    for (const k of known) w[k] = 2;
    for (const k of learning) w[k] = 1;
    for (const k of Object.keys(w)) wt[k] = Date.now();
    await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true, ankiUse: 'off', ...more } });
    await chrome.storage.local.set({ devOpenShadow: true, 'w:es': w, 'wt:es': wt });
  }, [KNOWN, LEARNING, settings || {}]);
  return ctx;
}
const save = async (page, name) => {
  await page.screenshot({ path: join(out, name), type: 'jpeg', quality: 88 });
  console.log('docs/images/' + name);
};
async function serve(files) {
  const s = http.createServer((q, r) => {
    const f = files[q.url.split('?')[0]];
    if (!f) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': f[0] }).end(f[1]);
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}

// ---------- a website: a word looked up on Spanish Wikipedia
async function web() {
  const ctx = await open(src, 'web', { width: 1280, height: 760 }, 'light', { pageHighlight: true, knownLevel: { es: 4 } });
  const page = await ctx.newPage();
  await page.route(/page\/summary|ext\.popups/, (r) => r.abort()); // Wikipedia's own previews
  await page.goto('https://es.wikipedia.org/wiki/Luna');
  await page.waitForTimeout(5000);
  const at = await page.evaluate(() => {
    for (const p of document.querySelectorAll('#mw-content-text p')) {
      const it = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n; (n = it.nextNode()); ) {
        const i = n.data.indexOf('satélite');
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 8);
        const b = r.getBoundingClientRect();
        if (b.width) return [b.x + b.width / 2, b.y + b.height / 2];
      }
    }
  });
  await page.mouse.move(at[0] - 60, at[1]);
  await page.keyboard.down('Shift');
  await page.mouse.move(at[0], at[1], { steps: 5 });
  await page.waitForTimeout(700);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(7000);
  await save(page, 'any-website.jpg');
  await ctx.close();
}

// ---------- a film: Sintel, with the subtitles Wikimedia Commons has for it
async function film() {
  const FILE = 'Sintel movie 4K.webm';
  const subs = async (l) => {
    const u = 'https://commons.wikimedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&titles=' + encodeURIComponent(`TimedText:${FILE}.${l}.srt`);
    const j = await (await fetch(u, { headers: { 'user-agent': 'subling-readme-shots' } })).json();
    return 'WEBVTT\n\n' + Object.values(j.query.pages)[0].revisions[0].slots.main['*'].replace(/(\d\d:\d\d:\d\d),/g, '$1.');
  };
  const video = 'https://upload.wikimedia.org/wikipedia/commons/transcoded/f/f1/Sintel_movie_4K.webm/Sintel_movie_4K.webm.1080p.vp9.webm';
  const site = await serve({
    '/es.vtt': ['text/vtt', await subs('es')],
    '/en.vtt': ['text/vtt', await subs('en')],
    '/': ['text/html', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Sintel</title><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:cover}</style><video id="v" muted preload="auto" src="${video}"><track kind="subtitles" srclang="es" label="Español" src="/es.vtt"><track kind="subtitles" srclang="en" label="English" src="/en.vtt"></video>`],
  });
  const ctx = await open(src, 'film', { width: 1280, height: 640 }, 'dark', { knownLevel: { es: 4 } });
  const page = await ctx.newPage();
  await page.goto(site.url + '/');
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('v'); v.onseeked = r; v.currentTime = 211.5; setTimeout(r, 20000); }));
  await page.waitForTimeout(3500);
  await page.mouse.move(640, 200);
  await page.waitForTimeout(800);
  await save(page, 'movies.jpg');
  await ctx.close();
  site.close();
}

// ---------- the Mac app: its lyrics window (mac/web), with the app's side of the bridge played here
async function mac() {
  const ext = join(tmp, 'mac-ext');
  cpSync(src, ext, { recursive: true });
  cpSync(macWeb, join(ext, 'mac'), { recursive: true });
  writeFileSync(join(ext, 'mac', 'shim.js'), `globalThis.webkit = { messageHandlers: { mpv: { postMessage: () => Promise.resolve(null) } } };
document.addEventListener('mac-msg', (e) => globalThis.__slMpv.recv(JSON.parse(e.detail)));`);
  // Like the Mac app: every content script listed (no content/boot.js), the bridge before main.js.
  const manifest = expandBoot(JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8')), ext);
  for (const c of manifest.content_scripts) {
    const i = c.js.indexOf('content/main.js');
    if (i >= 0) c.js.splice(i, 0, 'mac/shim.js', ...(existsSync(join(ext, 'mac', 'flow.js')) ? ['mac/flow.js'] : []), 'mac/mpv-glue.js');
  }
  writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest));
  const site = await serve({ '/mac/overlay.html': ['text/html', readFileSync(join(macWeb, 'overlay.html'))] });
  const ctx = await open(ext, 'mac', { width: 1180, height: 700 }, 'dark');

  const waves = ['#8b3a78', '#6b2f70', '#4b2766', '#33205a', '#1f184a'].map((c, i) => { const y = 370 + i * 48; return `<path d="M0 ${y}Q75 ${y - 35} 150 ${y}T300 ${y}T450 ${y}T600 ${y}V600H0Z" fill="${c}"/>`; }).join('');
  const draw = await ctx.newPage();
  await draw.setViewportSize({ width: 600, height: 600 });
  await draw.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1f5e"/><stop offset=".55" stop-color="#c0467a"/><stop offset="1" stop-color="#ff9a62"/></linearGradient></defs><rect width="600" height="600" fill="url(#a)"/><circle cx="300" cy="270" r="105" fill="#ffe9c4"/>${waves}</svg>`);
  const cover = (await draw.screenshot({ type: 'jpeg', quality: 92 })).toString('base64');

  const page = await ctx.newPage();
  await page.goto(site.url + '/mac/overlay.html');
  await page.waitForTimeout(1000);
  const send = (m) => page.evaluate((d) => document.dispatchEvent(new CustomEvent('mac-msg', { detail: d })), JSON.stringify(m));
  const id = 'song-demo';
  const title = 'Hasta el alba';
  const lines = ['La ciudad se queda dormida', 'y el mar empieza a cantar', 'guardo tu voz en la arena', 'para volverla a escuchar', 'Quédate un poco más', 'esta noche es para los dos', 'baila conmigo hasta el alba', 'con la luna descalza', 'y si mañana te vas', 'deja encendida la estrella'];
  const lrc = lines.map((l, i) => `[00:${String(2 + i * 4).padStart(2, '0')}.00]${l}`).join('\n');
  await send({ t: 'media', id, title, duration: 184, time: 26.5, paused: true, w: 1180, h: 700 });
  await send({ t: 'art', music: true, title, artist: 'Demo song', source: 'Apple Music', image: cover });
  await send({ t: 'rect', x: 0, y: 28, w: 1180, h: 672 });
  await send({ t: 'lyrics', media: id, state: 'ok', lrc, title, source: 'LRCLIB' });
  await page.waitForTimeout(2500);
  await send({ t: 'state', time: 26.8, paused: true, duration: 184, restart: true });
  await page.waitForTimeout(11000);
  const shot = (await page.screenshot()).toString('base64');

  // In its window: the Mac draws the frame, so it is drawn here.
  await draw.setViewportSize({ width: 1280, height: 800 });
  await draw.setContent(`<style>body{margin:0;width:1280px;height:800px;display:grid;place-items:center;background:linear-gradient(135deg,#39406f,#8d5a86 55%,#e39a7b)}
    .w{position:relative;width:1180px;height:700px;border-radius:14px;overflow:hidden;box-shadow:0 24px 60px #0008,0 0 0 1px #fff3}.w img{width:100%;height:100%;display:block}
    i{position:absolute;top:9px;width:12px;height:12px;border-radius:50%}</style>
    <div class="w"><img src="data:image/png;base64,${shot}"><i style="left:12px;background:#ff5f57"></i><i style="left:32px;background:#febc2e"></i><i style="left:52px;background:#28c840"></i></div>`);
  await draw.waitForTimeout(400);
  await save(draw, 'mac-lyrics.jpg');
  await ctx.close();
  site.close();
}

try {
  if (doing('web')) await web();
  if (doing('film')) await film();
  if (doing('mac')) await mac();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
