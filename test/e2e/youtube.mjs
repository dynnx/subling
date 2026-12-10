// Live check on YouTube (needs network; no card media capture, so nothing moves the video behind the key checks): subtitles, a lookup, and that Subling's keys never also
// trigger YouTube's own (1–4 jump to 10–40 %, arrows seek / change volume, C toggles captions),
// while YouTube's keys Subling does not use (K J L M Space) keep working.
//   EXT=src CHROME=<Chrome for Testing binary> node test/e2e/youtube.mjs [videoId] [target] [native]
// (YouTube serves empty captions to browsers that look automated: Chrome for Testing with a normal UA works.)
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const ext = process.env.EXT ? resolve(process.env.EXT) : join(here, '..', '..', 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const [vid = 'iG9CE55wbtY', target = 'es', native = 'en'] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'subling-yt-'));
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
let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};
let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
await sw.evaluate(async ([t, n]) => chrome.storage.sync.set({ settings: { targetLang: t, nativeLang: n, onboarded: true, pauseOnHover: false, ankiUrl: 'http://127.0.0.1:9', ankiAudio: false, ankiScreenshot: false } }), [target, native]);
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();
await sw.evaluate(() => chrome.storage.local.set({ devOpenShadow: true })); // these checks look into the overlay (closed for pages)
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => /subling/i.test(m.text()) && logs.push(m.text()));
await page.goto(`https://www.youtube.com/watch?v=${vid}`, { waitUntil: 'domcontentloaded' });
// Consent wall (EU): accept so the player loads.
await page.locator('button:has-text("Accept all"), button:has-text("Reject all")').first().click({ timeout: 4000 }).catch(() => {});
await page.waitForTimeout(4000);
await page.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.currentTime = 60; } });
await page.waitForTimeout(1500);
await page.evaluate(() => { const v = document.querySelector('video'); if (v) v.pause(); });
let state = null;
let triedTranslate = false;
for (let i = 0; i < 20; i++) {
  await page.waitForTimeout(1500);
  state = await page.evaluate(() => {
    const h = document.querySelector('subling-ui');
    const sr = h && h.shadowRoot;
    const q = (s) => (sr && sr.querySelector(s) ? sr.querySelector(s).textContent : null);
    return { primary: q('.sl-primary'), secondary: q('.sl-secondary'), title: document.title };
  });
  if (state.primary && state.secondary) break;
  // No learning-language track on this video: the note offers YouTube's translation; take it once.
  if (!state.primary && !triedTranslate) {
    const note = await page.evaluate(() => {
      const sr = document.querySelector('subling-ui') && document.querySelector('subling-ui').shadowRoot;
      const b = sr && sr.querySelector('.nb');
      if (!b || b.closest('[hidden]')) return null;
      const text = (b.parentElement && b.parentElement.textContent) || '';
      b.click();
      return text;
    });
    if (note) {
      triedTranslate = true;
      console.log('no-target note:', note.trim());
      check('a video without learning-language subtitles says so and offers a translation', /No .+ subtitles on this video/.test(note), note.trim());
    }
  }
  // Tracks are in but no line at this moment (a pause in the talk): move on a little.
  if (state.secondary) await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime += 1.5; });
}
console.log(JSON.stringify(state, null, 1));
check('subtitles on YouTube', !!(state && state.primary), state && state.primary);

const yt = () =>
  page.evaluate(() => {
    const v = document.querySelector('video');
    const cc = document.querySelector('.ytp-subtitles-button');
    const mp = document.querySelector('#movie_player');
    return { t: +v.currentTime.toFixed(2), paused: v.paused, vol: +v.volume.toFixed(2), muted: mp && mp.isMuted ? mp.isMuted() : v.muted, cc: cc ? cc.getAttribute('aria-pressed') : null, fs: !!document.fullscreenElement };
  });
const ui = (src) => page.evaluate((s) => new Function('root', s)(document.querySelector('subling-ui').shadowRoot), src);
const press = async (k, wait = 400) => {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
};
// Keyboard focus on the player, the pointer away from the subtitles.
await page.locator('#movie_player').click({ position: { x: 30, y: 30 } }).catch(() => {});
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('video').pause());
await page.mouse.move(5, 300);
await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 60; });
await page.waitForTimeout(800);

if (state && state.primary) {
  // Digits: YouTube would jump to 10–40 % of the video.
  for (const d of ['1', '2', '3', '4']) {
    const a = await yt();
    await press(d);
    const b = await yt();
    check(`${d} does not jump the video`, Math.abs(b.t - a.t) < 1, `${a.t} → ${b.t}`);
  }
  if (await page.locator('subling-ui .sl-card').count()) await press('Escape');
  // Arrows: lines, not YouTube's 5 s seek / volume.
  let a = await yt();
  await press('ArrowRight', 700);
  let b = await yt();
  check('→ goes to the next line, not +5 s', b.t > a.t && Math.abs(b.t - a.t - 5) > 0.25, `${a.t} → ${b.t}`);
  await page.evaluate(() => document.querySelector('video').pause());
  // Volume at 50 % and not muted, so YouTube's ↑ / ↓ (volume ± 5 %) would show.
  await page.evaluate(() => { const mp = document.querySelector('#movie_player'); if (mp && mp.setVolume) { mp.unMute(); mp.setVolume(50); } });
  await page.waitForTimeout(300);
  const settings = () => sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings || {});
  a = await yt();
  await press('ArrowUp');
  const hidT = (await settings()).hideTarget === true;
  await press('ArrowUp');
  await press('Shift+ArrowUp');
  const hidS = (await settings()).hideSecondary === true;
  await press('Shift+ArrowUp');
  await press('ArrowDown', 700);
  await page.evaluate(() => document.querySelector('video').pause());
  b = await yt();
  check('↑ / ⇧↑ / ↓ leave the volume alone', a.vol === b.vol && a.muted === b.muted, `${a.vol} → ${b.vol}, muted ${a.muted} → ${b.muted}`);
  const back = await settings();
  check('↑ hides the learning-language line, ⇧↑ the translation (and back)', hidT && hidS && !back.hideTarget && !back.hideSecondary, `${hidT}/${hidS}`);
  await page.evaluate(() => { const mp = document.querySelector('#movie_player'); if (mp && mp.mute) mp.mute(); });
  a = await yt();
  await press('Alt+ArrowLeft');
  b = await yt();
  check('Alt+← goes back 5 s', Math.abs(a.t - b.t - 5) < 0.6, `${a.t} → ${b.t}`);
  // Letters YouTube uses (C captions) or Subling uses: no YouTube action, Subling acts.
  a = await yt();
  await press('c');
  b = await yt();
  check('C copies the line, captions state unchanged', a.cc === b.cc, `cc ${a.cc} → ${b.cc}`);
  for (const [k, undo] of [['r', 'r'], ['w', 'w'], ['v', null], ['b', 'b']]) {
    a = await yt();
    await press(k);
    if (undo) await press(undo);
    b = await yt();
    check(`${k.toUpperCase()} does not move or restyle the video`, Math.abs(b.t - a.t) < 0.5 && a.cc === b.cc && a.vol === b.vol, `${a.t}→${b.t} cc ${a.cc}→${b.cc}`);
  }
  // V changed the play mode: back to normal.
  await sw.evaluate(async () => { const s = (await chrome.storage.sync.get('settings')).settings || {}; s.playMode = 'default'; await chrome.storage.sync.set({ settings: s }); });
  await press('g', 1200);
  check('G opens the subtitle browser', (await ui("return !root.querySelector('.sl-panel').hidden")) === true);
  const dock = await page.evaluate(() => {
    const pr = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-panel').getBoundingClientRect();
    const vr = document.querySelector('video').getBoundingClientRect();
    return { panel: Math.round(pr.left), left: Math.round(vr.left), right: Math.round(vr.right), w: Math.round(vr.width) };
  });
  check('the subtitle browser docks beside the video (whole video visible)', dock.right <= dock.panel + 1 && dock.left >= 0 && dock.w > 480, JSON.stringify(dock));
  await page.screenshot({ path: join(out, 'youtube-browser.png') });
  await press('g', 800);
  const free = await page.evaluate(() => Math.round(document.querySelector('ytd-app').getBoundingClientRect().width) === innerWidth);
  check('closing it gives YouTube its full width back', free);
  a = await yt();
  await press('n', 900);
  const nCard = await page.locator('subling-ui .sl-card').count();
  check('N looks up a new word of the line', nCard === 1);
  await press('2');
  b = await yt();
  check('2 on the open card does not jump the video', Math.abs(b.t - a.t) < 1, `${a.t} → ${b.t}`);
  await page.screenshot({ path: join(out, 'youtube-card.png') });
  await press('Escape');
  await press('e', 900);
  const editing = await ui("const c = root.querySelector('.sl-card'); return !!c && c.classList.contains('editing');");
  check('E opens the card editor', editing);
  await press('Escape');
  await press('Escape');
  // YouTube's own keys still work where Subling doesn't use them.
  await page.mouse.move(5, 300);
  a = await yt();
  await press('k', 600);
  b = await yt();
  check('K still plays / pauses (YouTube)', a.paused !== b.paused, `${a.paused} → ${b.paused}`);
  await page.evaluate(() => document.querySelector('video').pause());
  a = await yt();
  await press('l', 600);
  b = await yt();
  check('L still skips 10 s (YouTube)', b.t - a.t > 8, `${a.t} → ${b.t}`);
  a = await yt();
  await press('j', 600);
  b = await yt();
  check('J still goes back 10 s (YouTube)', a.t - b.t > 8, `${a.t} → ${b.t}`);
  a = await yt();
  await press('m');
  b = await yt();
  check('M still mutes (YouTube)', a.muted !== b.muted);
  a = await yt();
  await press(' ', 600);
  b = await yt();
  check('Space still plays / pauses (YouTube)', a.paused !== b.paused);
  await page.evaluate(() => document.querySelector('video').pause());
}

await page.mouse.move(700, 300);
await page.mouse.move(720, 320);
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, 'youtube.png') });
const corner = page.locator('subling-ui .sl-corner');
if (await corner.isVisible().catch(() => false)) {
  await corner.click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, 'youtube-settings.png') });
  await press('Escape');
}
console.log(logs.slice(0, 10).join('\n'));
await ctx.close();
rmSync(profile, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
