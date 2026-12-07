// Live check on YouTube (needs network). Usage: node test/e2e/youtube.mjs [videoId] [target] [native]
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', '..', 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const [vid = 'iG9CE55wbtY', target = 'es', native = 'en'] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'subling-yt-'));
const ctx = await chromium.launchPersistentContext(profile, {
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  ...(process.env.CHROME ? {} : { channel: 'chromium' }), headless: true, viewport: { width: 1400, height: 900 },
  // YouTube serves empty captions to browsers that look automated.
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--disable-blink-features=AutomationControlled', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
await sw.evaluate(async ([t, n]) => chrome.storage.sync.set({ settings: { targetLang: t, nativeLang: n, onboarded: true, pauseOnHover: false } }), [target, native]);
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => /subling/i.test(m.text()) && logs.push(m.text()));
await page.goto(`https://www.youtube.com/watch?v=${vid}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
await page.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.currentTime = 60; } });
await page.waitForTimeout(1500);
await page.evaluate(() => { const v = document.querySelector('video'); if (v) v.pause(); });
let state = null;
for (let i = 0; i < 20; i++) {
  await page.waitForTimeout(1500);
  state = await page.evaluate(() => {
    const SLs = document.querySelector('subling-ui');
    const sr = SLs && SLs.shadowRoot;
    return {
      primary: sr && sr.querySelector('.sl-primary') ? sr.querySelector('.sl-primary').textContent : null,
      secondary: sr && sr.querySelector('.sl-secondary') ? sr.querySelector('.sl-secondary').textContent : null,
      src: sr && sr.querySelector('.sl-bar .src') ? sr.querySelector('.sl-bar .src').textContent : null,
      title: document.title,
    };
  });
  if (state.primary && state.secondary) break;
}
console.log(JSON.stringify(state, null, 1));
// click a word to check lookups work on YouTube too
const w = page.locator('subling-ui .sl-primary .w').nth(1);
if (await w.count()) {
  await w.click();
  await page.waitForTimeout(3500);
  console.log('card:', ((await page.locator('subling-ui .sl-card .gloss').textContent().catch(() => '')) || '').slice(0, 80));
  await page.screenshot({ path: join(out, 'youtube-card.png') });
  await page.keyboard.press('Escape');
}
await page.mouse.move(500, 300); await page.mouse.move(520, 320);
await page.screenshot({ path: join(out, 'youtube.png') });
console.log(logs.slice(0, 10).join('\n'));
await ctx.close();
rmSync(profile, { recursive: true, force: true });
