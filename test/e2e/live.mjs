// Live check on any video site (needs network): opens a page, plays the first video and reports
// what Subling shows — the learning-language line, the translation, the tracks it found.
//   [CLICK='text=Play Now'] node test/e2e/live.mjs <url> [target] [native] [link-regex]
// With link-regex, opens the page, follows the first link whose href matches, then checks that page.
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const ext = process.env.EXT ? resolve(process.env.EXT) : join(here, '..', '..', 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const [url, target = 'en', native = 'es', linkRe] = process.argv.slice(2);
if (!url) throw new Error('usage: live.mjs <url> [target] [native] [link-regex]');
const profile = mkdtempSync(join(tmpdir(), 'subling-live-'));
const ctx = await chromium.launchPersistentContext(profile, {
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chromium' }),
  headless: true,
  viewport: { width: 1400, height: 900 },
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--mute-audio', '--disable-blink-features=AutomationControlled', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
// Silent: the computer voice (speechSynthesis) speaks through the system, past --mute-audio.
await ctx.addInitScript(() => {
  if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = function (u) { setTimeout(() => { try { u.dispatchEvent(new Event('end')); } catch {} }, 30); };
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
await sw.evaluate(async ([t, n]) => chrome.storage.sync.set({ settings: { targetLang: t, nativeLang: n, onboarded: true, pauseOnHover: false, ankiUrl: 'http://127.0.0.1:9' } }), [target, native]);
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();
await sw.evaluate(() => chrome.storage.local.set({ devOpenShadow: true })); // these checks look into the overlay (closed for pages)
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
const worlds = [];
cdp.on('Runtime.executionContextCreated', (e) => { if (/subling/i.test(e.context.name) && e.context.auxData && e.context.auxData.isDefault === false) worlds.push(e.context.id); });
await cdp.send('Runtime.enable');
/** Evaluates in Subling's content-script world (newest top-frame context that has SL.player). */
const inSL = async (expr) => {
  for (const id of worlds.slice().reverse()) {
    const r = await cdp.send('Runtime.evaluate', { contextId: id, expression: `(() => { if (!globalThis.SL || !SL.player) return null; return JSON.stringify(${expr}); })()`, returnByValue: true }).catch(() => null);
    if (r && r.result && r.result.value) return JSON.parse(r.result.value);
  }
  return null;
};
const logs = [];
const subReqs = [];
page.on('request', (r) => /\.(vtt|webvtt|srt|ttml|dfxp|m3u8)(\?|$)|subtit|caption/i.test(r.url()) && subReqs.push(r.url().slice(0, 160)));
page.on('console', (m) => /subling/i.test(m.text()) && logs.push(m.text()));
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(5000);
if (linkRe) {
  const re = new RegExp(linkRe);
  const href = await page.evaluate((src) => { const r = new RegExp(src); const a = [...document.querySelectorAll('a[href]')].find((a) => r.test(a.href)); return a ? a.href : null; }, re.source);
  console.log('following', href);
  if (!href) { await page.screenshot({ path: join(out, 'live-index.png') }); process.exit(2); }
  await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(5000);
}
// CLICK="<playwright selector>": click it first (a site's own Play button).
if (process.env.CLICK) {
  await page.locator(process.env.CLICK).first().click({ timeout: 8000 }).catch((e) => console.log('click failed:', e.message.split('\n')[0]));
  await page.waitForTimeout(6000);
}
const host = new URL(page.url()).hostname.replace(/^www\./, '');
const state = () => page.evaluate(() => {
  const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  const ui = document.querySelector('subling-ui');
  const sr = ui && ui.shadowRoot;
  const q = (s) => (sr && sr.querySelector(s) ? sr.querySelector(s).textContent.trim() : '');
  return {
    video: v ? { t: +v.currentTime.toFixed(1), dur: Math.round(v.duration || 0), paused: v.paused, w: v.clientWidth, tracks: v.textTracks ? v.textTracks.length : 0 } : null,
    ui: !!ui,
    primary: q('.sl-primary').slice(0, 120),
    secondary: q('.sl-secondary').slice(0, 120),
    note: (() => { const n = sr && sr.querySelector('.sl-note'); return n && !n.closest('[hidden]') && n.offsetParent !== null ? n.textContent.trim().slice(0, 160) : ''; })(),
  };
});
let s = await state();
for (let i = 0; i < 40 && !s.primary; i++) {
  if (s.video && s.video.paused) await page.evaluate(() => { const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; v.muted = true; v.play().catch(() => {}); });
  await page.waitForTimeout(1500);
  s = await state();
}
const seen = { primary: new Set(), secondary: new Set(), notes: new Set() };
const note = (x) => { if (x.primary) seen.primary.add(x.primary); if (x.secondary) seen.secondary.add(x.secondary); if (x.note) seen.notes.add(x.note); };
note(s);
for (let i = 0; i < 25; i++) { await page.waitForTimeout(1000); s = await state(); note(s); }
console.log(JSON.stringify(s.video));
console.log('lines seen:', [...seen.primary].slice(-4));
console.log('translations seen:', [...seen.secondary].slice(-4));
console.log('notes seen:', [...seen.notes]);
console.log('player:', JSON.stringify(await inSL("({ primary: SL.player.primaryId, secondary: SL.player.secondaryId, machine: SL.player.machine.size, tracks: SL.Tracks.list().map((t) => [t.id, t.lang, t.source, t.cues.length]), native: SL.S.nativeLang, src: SL.S.translationSource, light: SL.S.renderMode, vw: SL.player.video.clientWidth, vdur: Math.round(SL.player.video.duration), tt: [...SL.player.video.textTracks].map((t) => t.kind + '/' + t.language + '/' + t.mode + '/' + (t.cues ? t.cues.length : null)), videos: document.querySelectorAll('video').length })")));
s = { primary: [...seen.primary][0], secondary: [...seen.secondary][0] };
const tracks = await sw.evaluate(async () => {
  const [t] = await chrome.tabs.query({ active: true });
  return t ? chrome.tabs.sendMessage(t.id, { type: 'tracks.list' }).catch((e) => 'n/a: ' + e.message) : null;
});
console.log('tracks:', String(JSON.stringify(tracks)).slice(0, 600));
await page.screenshot({ path: join(out, `live-${host}.png`) });
console.log('subtitle-like requests:\n  ' + [...new Set(subReqs)].slice(0, 25).join('\n  '));
if (logs.length) console.log('console:\n  ' + logs.slice(0, 15).join('\n  '));
console.log(s.primary ? `✔ ${host}: subtitles shown` : `✖ ${host}: no learning-language line`);
console.log(s.secondary ? `✔ ${host}: translation shown` : `✖ ${host}: no translation line`);
await ctx.close();
rmSync(profile, { recursive: true, force: true });
if (!s.primary || !s.secondary) process.exit(1);
