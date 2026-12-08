import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [ext, target, shotDir] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'sl-ted-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME, headless: true, viewport: { width: 1400, height: 900 },
  ignoreDefaultArgs: ['--enable-automation'],
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-blink-features=AutomationControlled', '--autoplay-policy=no-user-gesture-required'],
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
await sw.evaluate(async (t) => chrome.storage.sync.set({ settings: { targetLang: t, nativeLang: 'en', onboarded: true } }), target);
const page = await ctx.newPage();
await page.goto('https://www.ted.com/talks/ken_robinson_do_schools_kill_creativity', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(6000);
await page.locator('button:has-text("Accept"), button:has-text("I Accept"), #onetrust-accept-btn-handler').first().click({ timeout: 3000 }).catch(() => {});
// start the player
await page.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play().catch(() => {}); } });
await page.locator('button[aria-label*="Play" i], [data-testid*="play" i]').first().click({ timeout: 4000 }).catch(() => {});
const st = () => page.evaluate(() => {
  const v = document.querySelector('video');
  const sr = document.querySelector('subling-ui') && document.querySelector('subling-ui').shadowRoot;
  const q = (s) => (sr && sr.querySelector(s) ? sr.querySelector(s).textContent.trim() : null);
  const nb = sr && sr.querySelector('.nb');
  return { video: !!v, t: v && Math.round(v.currentTime), paused: v && v.paused, ui: !!sr, primary: q('.sl-primary'), secondary: q('.sl-secondary'), note: nb && !nb.closest('[hidden]') ? nb.parentElement.textContent.trim() : null };
});
let s, clicked = false;
for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const v = document.querySelector('video'); if (v && v.paused) { v.muted = true; v.play().catch(() => {}); } });
  s = await st();
  if (s.note && !clicked) { console.log('note:', s.note); clicked = true; await page.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.nb').click()); }
  if (s.primary && (!clicked || !/^[\x00-\x7F]*$/.test(s.primary) || target !== 'yo') && s.t > 20) break;
}
console.log(JSON.stringify(s));
await page.screenshot({ path: join(shotDir, `ted-${target}.png`) });
await ctx.close();
