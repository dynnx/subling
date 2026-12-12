// The Chrome Web Store pictures (store/*.png, docs/STORE.md): the real extension over a drawn scene.
//   npm run build && node scripts/store-shots.mjs
// Look-ups use the real services, so it needs the internet, and ffmpeg for the scene's video.
import { chromium } from 'playwright';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'dist', 'chrome');
const out = join(root, 'store');
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'subling-store-'));

const LINES = [
  ['Mira, ya se ve el pueblo desde aquí.', 'Look, you can see the village from here.'],
  ['Mi abuela vivía en aquella casa blanca.', 'My grandmother lived in that white house.'],
  ['Cada verano cenábamos junto al mar.', 'Every summer we had dinner by the sea.'],
  ['¿Te acuerdas del olor del pan recién hecho?', 'Do you remember the smell of fresh bread?'],
  ['Claro que sí, nunca lo voy a olvidar.', 'Of course, I will never forget it.'],
  ['Entonces vamos, todavía queda luz.', 'Then let’s go, there is still some light.'],
  ['Espera, quiero hacer una foto.', 'Wait, I want to take a picture.'],
  ['Date prisa, que el sol ya se esconde.', 'Hurry up, the sun is already setting.'],
];
const stamp = (s) => `00:00:${String(s).padStart(2, '0')}.000`;
const vtt = (i) => 'WEBVTT\n\n' + LINES.map((l, n) => `${stamp(n * 4)} --> ${stamp(n * 4 + 4)}\n${l[i]}\n`).join('\n');

// The scene: a village by the sea at sunset.
const house = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/><path d="M${x - 5} ${y}L${x + w / 2} ${y - h * 0.42}L${x + w + 5} ${y}Z" fill="#8a3f3a"/><rect x="${x + w * 0.2}" y="${y + h * 0.28}" width="${w * 0.18}" height="${h * 0.24}" fill="#ffd27a"/><rect x="${x + w * 0.62}" y="${y + h * 0.28}" width="${w * 0.18}" height="${h * 0.24}" fill="#5b4a63"/>`;
const scene = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 800" width="1280" height="800" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3168"/><stop offset=".45" stop-color="#a6527c"/><stop offset=".75" stop-color="#f2895f"/><stop offset="1" stop-color="#ffc27a"/></linearGradient>
<linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e08a6c"/><stop offset="1" stop-color="#3a3b6b"/></linearGradient>
<radialGradient id="g"><stop offset="0" stop-color="#fff0c2"/><stop offset=".3" stop-color="#ffd58a" stop-opacity=".7"/><stop offset="1" stop-color="#ffb070" stop-opacity="0"/></radialGradient></defs>
<rect width="1280" height="800" fill="url(#s)"/><circle cx="455" cy="440" r="230" fill="url(#g)"/><circle cx="455" cy="440" r="42" fill="#fff3d0"/>
<path d="M0 480L150 400L300 470L420 452L640 480L0 480Z" fill="#7c4a78"/><rect y="478" width="1280" height="322" fill="url(#m)"/>
${[492, 506, 524, 548, 580].map((y, i) => `<rect x="${430 - i * 22}" y="${y}" width="${50 + i * 44}" height="${3 + i}" rx="2" fill="#ffe2ad" opacity="${0.75 - i * 0.12}"/>`).join('')}
<path d="M640 800C700 560 860 420 1010 350C1110 310 1200 300 1280 296V800Z" fill="#4a3558"/><path d="M560 800C700 690 860 600 1280 560V800Z" fill="#31264a"/>
${house(850, 440, 64, 56, '#f4e3d3')}${house(925, 398, 74, 66, '#ead0c0')}${house(1010, 360, 62, 62, '#fff1e2')}${house(1088, 392, 80, 64, '#e6c4b4')}${house(1180, 350, 70, 70, '#f4e3d3')}${house(890, 510, 82, 66, '#fff1e2')}${house(990, 470, 78, 72, '#f0d8c6')}${house(1096, 486, 90, 74, '#fbe8d8')}${house(1204, 468, 80, 78, '#e6c4b4')}
<rect x="1040" y="258" width="34" height="110" fill="#fff1e2"/><path d="M1034 258L1057 214L1080 258Z" fill="#8a3f3a"/><rect x="1050" y="276" width="14" height="22" rx="7" fill="#5b4a63"/>
<path d="M0 800V690C160 640 330 700 560 800Z" fill="#1e1a35"/></svg>`;

const page$ = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Un verano en el pueblo</title>
<style>html,body{margin:0;height:100%;background:#0e0d14;overflow:hidden}video{width:100%;height:100%;object-fit:cover;display:block}</style>
<video id="v" src="/scene.webm" muted playsinline crossorigin="anonymous"><track kind="subtitles" srclang="en" label="English" src="/en.vtt"></video>
<script>fetch('/es.vtt').then(r=>r.text()).then(t=>{window.__subs=t.length})</script></html>`;

const files = { '/': ['text/html', () => page$], '/es.vtt': ['text/vtt', () => vtt(0)], '/en.vtt': ['text/vtt', () => vtt(1)], '/scene.webm': ['video/webm', () => readFileSync(join(tmp, 'scene.webm'))] };
const site = http.createServer((req, res) => {
  const f = files[req.url.split('?')[0]];
  if (!f) return res.writeHead(404).end();
  const data = Buffer.from(f[1]());
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  if (!m) return res.writeHead(200, { 'content-type': f[0], 'content-length': data.length, 'accept-ranges': 'bytes' }).end(data);
  const end = m[2] ? +m[2] : data.length - 1;
  res.writeHead(206, { 'content-type': f[0], 'accept-ranges': 'bytes', 'content-range': `bytes ${m[1]}-${end}/${data.length}`, 'content-length': end - m[1] + 1 }).end(data.subarray(+m[1], end + 1));
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${site.address().port}/`;

const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, colorScheme: 'light',
  args: ['--mute-audio', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
await ctx.addInitScript(() => { if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = () => {}; });
try {
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const id = sw.url().split('/')[2];

  const draw = await ctx.newPage();
  await draw.setContent(`<style>body{margin:0}</style>${scene}`);
  await draw.screenshot({ path: join(tmp, 'scene.png') });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', join(tmp, 'scene.png'), '-t', '34', '-r', '10', '-c:v', 'libvpx', '-b:v', '3M', '-pix_fmt', 'yuv420p', join(tmp, 'scene.webm')]);

  // Someone a few months in: common words known, a few being learned, some cards.
  await sw.evaluate(async () => {
    await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true, pauseOnHover: false, ankiUse: 'off' } });
    await chrome.storage.local.set({ devOpenShadow: true });
  });
  for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__subs > 0);
  const at = async (n) => { await page.evaluate((t) => { const v = document.getElementById('v'); v.currentTime = t; v.pause(); }, n * 4 + 1.5); await page.waitForTimeout(1200); };
  await page.evaluate(() => document.getElementById('v').play());
  await page.waitForTimeout(1500);
  const KNOWN = 'mira ya se ve el la desde aquí mi en casa blanca cada verano al te del pan claro que sí nunca lo a vamos una foto espera quiero hacer de sol pueblo voy abuela queda luz mar'.split(' ');
  const LEARNING = ['vivía', 'junto', 'olor', 'entonces', 'todavía'];
  await page.evaluate(() => document.getElementById('v').pause());
  await sw.evaluate(async ([known, learning]) => {
    const w = {}, wt = {};
    for (const k of known) w[k] = 2;
    for (const k of learning) w[k] = 1;
    for (const k of Object.keys(w)) wt[k] = Date.now();
    await chrome.storage.local.set({ 'w:es': w, 'wt:es': wt });
  }, [KNOWN, LEARNING]);
  const word = (w) => page.locator('subling-ui .sl-primary .w', { hasText: w }).first();
  const shot = async (p, name) => { await p.screenshot({ path: join(out, name) }); console.log('store/' + name); };
  const quiet = () => page.mouse.move(640, 300);

  await at(1);
  await quiet();
  await page.waitForTimeout(600);
  await shot(page, '1-two-subtitles.png');

  await at(3);
  await word('olor').click();
  // Until the dictionary has answered too (its grey bars are gone).
  await page.waitForFunction(() => {
    const c = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-card');
    return c && /whiff/.test(c.textContent) && /insoportable|Hueles/.test(c.textContent);
  }, null, { timeout: 25000 }).catch(() => console.log('note: no Wiktionary answer'));
  await page.waitForTimeout(500);
  await shot(page, '2-click-a-word.png');

  // Real cards, made from the video as a person would, for the study page.
  for (const [n, w] of [[3, 'olor'], [1, 'aquella'], [4, 'olvidar'], [2, 'cenábamos']]) {
    await page.keyboard.press('Escape');
    await at(n);
    await word(w).click();
    await page.waitForTimeout(3000);
    await page.locator('subling-ui .sl-card button', { hasText: 'Add card' }).click().catch((e) => console.log('card:', e.message.split('\n')[0]));
    await page.waitForTimeout(3500);
  }
  await page.keyboard.press('Escape');

  await at(2);
  await page.keyboard.press('g');
  await quiet();
  await page.waitForTimeout(4500);
  await shot(page, '3-every-line.png');
  await page.keyboard.press('g');

  console.log('cards:', await sw.evaluate(async () => Object.keys((await chrome.storage.local.get('deck')).deck || {}).length));
  const cards = await ctx.newPage();
  await cards.goto(`chrome-extension://${id}/cards/cards.html`);
  await cards.waitForTimeout(1200);
  await cards.click('#study');
  await cards.waitForTimeout(1200);
  await cards.keyboard.press('Space');
  await cards.waitForTimeout(1200);
  await shot(cards, '4-study-cards.png');

  // The small promo tile.
  const icon = readFileSync(join(root, 'src/icons/icon-128.png')).toString('base64');
  const tile = await ctx.newPage();
  await tile.setViewportSize({ width: 440, height: 280 });
  await tile.setContent(`<style>body{margin:0;width:440px;height:280px;overflow:hidden;position:relative;font-family:-apple-system,Inter,"Segoe UI",sans-serif;color:#fff}
    svg{position:absolute;inset:0;width:440px;height:280px}.sh{position:absolute;inset:0;background:linear-gradient(#14122acc,#14122a66 55%,#14122acc)}
    .in{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}img{width:64px;height:64px}
    h1{margin:0;font-size:38px;letter-spacing:-.02em}p{margin:0;font-size:17px;font-weight:500;opacity:.94}</style>${scene}<div class="sh"></div>
    <div class="in"><img src="data:image/png;base64,${icon}"><h1>Subling</h1><p>Learn languages from what you watch</p></div>`);
  await tile.waitForTimeout(300);
  await shot(tile, 'promo-440x280.png');
} finally {
  await ctx.close();
  site.close();
  rmSync(tmp, { recursive: true, force: true });
}
