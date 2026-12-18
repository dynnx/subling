// End-to-end test of the extension pages (home, words, bookmarks, history, reader, popup, settings)
// without a video: empty and heavy data, right-to-left text, keyboard and screen-reader basics,
// colour contrast in light and dark, and settings that save and apply.
//   npm run build && node test/e2e/pages.mjs        (EXT=src for the unbuilt source)
import { chromium } from 'playwright';
import http from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const ext = process.env.EXT || join(root, 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};

// Continue watching opens its videos here (a refused port would leave a blank tab).
const site = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>video</title>'));
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const siteUrl = `http://127.0.0.1:${site.address().port}/`;

// Its own profile, so other test runs can go on at the same time.
async function launch(colorScheme) {
  for (let i = 0; ; i++) {
    const profile = mkdtempSync(join(tmpdir(), 'subling-e2e-pages-'));
    try {
      const ctx = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        colorScheme,
        viewport: { width: 1280, height: 800 },
        args: ['--mute-audio', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
      });
      let sw = ctx.serviceWorkers()[0];
      if (!sw) sw = await ctx.waitForEvent('serviceworker');
      const extId = sw.url().split('/')[2];
      await new Promise((r) => setTimeout(r, 400));
      for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();
      const close = async () => {
        await ctx.close();
        rmSync(profile, { recursive: true, force: true });
      };
      return { ctx, sw, url: (p) => `chrome-extension://${extId}/${p}`, close };
    } catch (e) {
      rmSync(profile, { recursive: true, force: true });
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 + i * 1000));
    }
  }
}

const errors = [];
function watch(page) {
  page.on('pageerror', (e) => errors.push(`${page.url().split('/').slice(3).join('/')}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/srcdoc|Failed to load resource/.test(m.text()) && errors.push(`${page.url().split('/').slice(3).join('/')}: ${m.text()}`));
  return page;
}

// Text that fails 4.5:1 (3:1 when large) against what is drawn behind it, in the page as shown.
const contrastAudit = () => {
  const parse = (c) => {
    const v = (c.match(/[\d.]+/g) || []).map(Number);
    if (/^color\(srgb/.test(c)) return [v[0] * 255, v[1] * 255, v[2] * 255, v.length > 3 ? v[3] : 1];
    return v.length ? v : [0, 0, 0, 0];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const behind = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      const a = c.length > 3 ? c[3] : 1;
      if (a > 0) {
        stack.push([c.slice(0, 3), a]);
        if (a >= 1) break;
      }
    }
    let col = matchMedia('(prefers-color-scheme: dark)').matches ? [0, 0, 0] : [255, 255, 255];
    for (let i = stack.length - 1; i >= 0; i--) col = col.map((v, k) => v * (1 - stack[i][1]) + stack[i][0][k] * stack[i][1]);
    return col;
  };
  const bad = [];
  const seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden],:disabled,[disabled]') || +cs.opacity === 0) continue;
    const bg = behind(el);
    const fg = parse(cs.color);
    const a = fg.length > 3 ? fg[3] : 1;
    const c = fg.slice(0, 3).map((v, k) => v * a + bg[k] * (1 - a));
    const ratio = (Math.max(lum(c), lum(bg)) + 0.05) / (Math.min(lum(c), lum(bg)) + 0.05);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (+cs.fontWeight >= 700 && size >= 18.66);
    if (ratio < (large ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} “${n.textContent.trim().slice(0, 30)}”`);
  }
  return bad;
};

// ---------- a new user, light and dark: empty states and contrast ----------
for (const scheme of ['light', 'dark']) {
  const B = await launch(scheme);
  await B.sw.evaluate(() => chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true } }));
  const low = [];
  for (const p of ['home/home.html', 'library/library.html#words', 'library/library.html#bookmarks', 'library/library.html#history', 'reader/reader.html', 'options/options.html#languages', 'popup/popup.html']) {
    const page = watch(await B.ctx.newPage());
    if (p.startsWith('popup')) await page.setViewportSize({ width: 380, height: 600 });
    await page.goto(B.url(p));
    await page.waitForTimeout(900);
    if (scheme === 'light') {
      const empty = await page.evaluate((p) => {
        const vis = (id) => {
          const el = document.getElementById(id);
          return !!el && !el.closest('[hidden]') && el.getBoundingClientRect().height > 0;
        };
        if (p.startsWith('home')) return vis('watchEmpty');
        if (p.endsWith('#words')) return vis('wEmpty');
        if (p.endsWith('#bookmarks')) return vis('empty');
        if (p.endsWith('#history')) return vis('hEmpty');
        return true;
      }, p);
      check(`new user: ${p} shows its empty state`, empty);
    }
    for (const x of await page.evaluate(contrastAudit)) low.push(`${p.split('/')[0]}: ${x}`);
    // A toast with Undo (its colours are the other theme's), with every accent.
    if (p.endsWith('#words') || p.startsWith('reader')) {
      for (const accent of ['blue', 'teal', 'orange', 'red', 'graphite']) {
        await B.sw.evaluate((accent) => chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true, accent } }), accent);
        await page.waitForTimeout(250);
        const bad = await page.evaluate((audit) => {
          const t = document.getElementById('toast');
          t.innerHTML = 'Word removed<button>Undo</button>';
          t.className = 'toast act show';
          t.style.transition = 'none';
          const r = new Function(`return (${audit})()`)().filter((x) => /“(Undo|Word removed)/.test(x));
          t.className = 'toast';
          return r;
        }, contrastAudit.toString());
        for (const x of bad) low.push(`${p.split('/')[0]} toast (${accent}): ${x}`);
      }
      await B.sw.evaluate(() => chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true } }));
    }
    await page.close();
  }
  check(`text contrast is 4.5:1 or more on every page (${scheme})`, !low.length, low.slice(0, 6).join(' · '));
  await B.close();
}

// ---------- a heavy user ----------
const B = await launch('light');
const { ctx, sw, url } = B;
await sw.evaluate(async (siteUrl) => {
  await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true } });
  const syl = ['ca', 'sa', 'me', 'lo', 'ri', 'ta', 'pe', 'no', 'du', 'ga', 'ble', 'tri', 'ñu', 'ción', 'é'];
  const word = (i) => {
    let s = '';
    let k = i;
    do {
      s += syl[k % syl.length];
      k = Math.floor(k / syl.length);
    } while (k);
    return s;
  };
  const now = Date.now();
  const w = {};
  const wt = {};
  const seen = {};
  for (let i = 0; i < 12000; i++) (w[word(i)] = 1 + (i % 3)), (wt[word(i)] = now - i * 60000);
  for (let i = 12000; i < 15000; i++) seen[word(i)] = [2 + (i % 30), word(i), `Una frase con ${word(i)} en medio.`];
  const bookmarks = {};
  for (let i = 0; i < 3000; i++) {
    const v = i % 60;
    const ar = v % 10 === 0;
    bookmarks['b' + i] = {
      id: 'b' + i,
      ts: now - i * 1000,
      lang: ar ? 'ar' : 'es',
      url: `https://www.youtube.com/watch?v=vid${v}`,
      key: 'yt:vid' + v,
      site: 'youtube',
      title: ar ? 'درس اللغة العربية رقم ' + v : 'Vídeo número ' + v + (v === 1 ? ' con un título muy largo'.repeat(10) : ''),
      time: i * 3,
      text: ar ? 'هذه جملة باللغة العربية رقم ' + i : 'Esta es la frase número ' + i,
      translation: 'This is line ' + i,
    };
  }
  const history = Array.from({ length: 500 }, (_, i) => ({ word: word(i), lang: 'es', sentence: 'Frase con ' + word(i), url: 'https://www.youtube.com/watch?v=x', title: 'Vídeo', at: now - i * 60000 }));
  const recent = Array.from({ length: 6 }, (_, i) => ({ key: 'r' + i, url: siteUrl + 'v' + i, title: i === 1 ? 'عنوان فيديو باللغة العربية' : 'Video ' + i, site: 'generic', lang: 'es', time: 60, duration: 1200, used: true, known: 80, at: now - i * 1000 }));
  await chrome.storage.local.set({ 'w:es': w, 'wt:es': wt, 'seen:es': seen, bookmarks, history, recent });
  // Every message the pages send, counted by type.
  globalThis.__msgs = {};
  chrome.runtime.onMessage.addListener((m) => {
    if (m && m.type) globalThis.__msgs[m.type] = (globalThis.__msgs[m.type] || 0) + 1;
  });
}, siteUrl);
const msgs = (type) => sw.evaluate((t) => globalThis.__msgs[t] || 0, type);

// Words: 12,000 words, a few hundred drawn; search as you type; the level graph.
{
  const page = watch(await ctx.newPage());
  const t0 = Date.now();
  await page.goto(url('library/library.html#words'));
  await page.waitForSelector('#wTable .wrow');
  const rows = await page.locator('#wTable .wrow').count();
  check('words: 12,000 words open quickly, a few hundred rows drawn', rows <= 300 && Date.now() - t0 < 5000, `${rows} rows, ${Date.now() - t0} ms`);
  await page.waitForSelector('#wLevel .lv-col', { timeout: 30000 }).catch(() => {});
  const lb0 = await msgs('words.levelBands');
  await page.locator('#wq').pressSequentially('cas', { delay: 30 });
  await page.waitForTimeout(500);
  const found = await page.evaluate(() => [...document.querySelectorAll('#wTable .wrow')].map((r) => r.dataset.w));
  check('words: search as you type finds the words', found.length > 0 && found.every((w) => w.includes('cas')), `${found.length} found`);
  check('words: typing a search does not ask for the level graph again', (await msgs('words.levelBands')) === lb0, `${(await msgs('words.levelBands')) - lb0} requests`);
  await page.fill('#wq', '');
  await page.waitForTimeout(400);
  const t1 = Date.now();
  await page.selectOption('#wSort', 'az');
  await page.waitForFunction(() => {
    const w = [...document.querySelectorAll('#wTable .wrow')].map((r) => r.dataset.w);
    return w.length > 2 && w[0].localeCompare(w[1], 'es') <= 0;
  });
  check('words: A to Z sorts 12,000 words quickly', Date.now() - t1 < 1500, `${Date.now() - t1} ms`);
  // A word opens beside the list: its meaning, the lines it was met in, its card and its history.
  {
    const w0 = await page.evaluate(() => document.querySelector('#wTable .wrow').dataset.w);
    await page.locator('#wTable .wrow').first().locator('[data-wopen]').click();
    await page.waitForFunction(() => !document.getElementById('wPanel').hidden && document.querySelector('#wpHist li'));
    const wp = await page.evaluate(() => ({ word: document.getElementById('wpWord').textContent, lines: document.querySelectorAll('#wpLines li').length, hist: document.getElementById('wpHist').textContent, card: document.getElementById('wpCard').textContent, focus: document.activeElement.id }));
    check('words: a word opens its panel (meaning, lines, card, history)', wp.word === w0 && wp.lines >= 1 && /Marked|Looked up|Met/.test(wp.hist) && wp.card.length > 0 && wp.focus === 'wpClose', JSON.stringify(wp));
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => document.getElementById('wPanel').hidden && document.activeElement.matches('[data-wopen]'));
    check('words: Escape closes it and the keyboard goes back to the word', closed);
  }

  const live = await page.getAttribute('#wLevel', 'aria-live');
  check('words: the level card is not a live region (it is redrawn as words change)', live == null, String(live));
  const label = await page.getAttribute('#wLevel .lv-col[data-lvl="2"]', 'aria-label');
  check('words: each level band has a spoken name', /^Level 2: the 1,000 most common words\. \d+% marked known$/.test(label || ''), label);
  await page.focus('#wLevel .lv-seg [data-lvl="2"]');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#wLevel .lv-seg [data-lvl="2"]')?.getAttribute('aria-pressed') === 'true');
  const f1 = await page.evaluate(() => document.activeElement.closest('.lv-seg') && document.activeElement.dataset.lvl);
  await page.focus('#wLevel .lv-col[data-lvl="3"]');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#wLevel .lv-col[data-lvl="3"]')?.getAttribute('aria-pressed') === 'true');
  const f2 = await page.evaluate(() => document.activeElement.classList.contains('lv-col') && document.activeElement.dataset.lvl);
  const lvl = await page.evaluate(() => SL.getSettings().then((s) => s.knownLevel.es));
  check('words: a level picked with the keyboard is saved, and the keyboard stays on it', f1 === '2' && f2 === '3' && lvl === 3, `${f1} ${f2} level ${lvl}`);
  await page.click('#wLevel .lv-seg [data-lvl="0"]');
  // Marking a word redraws the graph (its marked share), once.
  const lb1 = await msgs('words.levelBands');
  await page.locator('#wTable .wrow').first().locator('[data-st="3"]').click();
  await page.waitForTimeout(900);
  // (once: the page doesn't load the whole list again when it hears its own change)
  const lb2 = (await msgs('words.levelBands')) - lb1;
  check('words: marking a word updates the level graph', lb2 === 1, `${lb2} requests`);
  // A change from elsewhere (a video tab, sync) is still loaded.
  const other = await page.evaluate(() => [...document.querySelectorAll('#wTable .wrow')][3].dataset.w);
  await sw.evaluate(async (w) => {
    const o = (await chrome.storage.local.get('w:es'))['w:es'];
    o[w] = 3;
    await chrome.storage.local.set({ 'w:es': o });
  }, other);
  await page.waitForTimeout(900);
  const ign = await page.evaluate((w) => document.querySelector(`#wTable .wrow[data-w="${w}"] [data-st="3"]`)?.getAttribute('aria-pressed'), other);
  check('words: a word marked elsewhere shows here', ign === 'true', `${other}: ${ign}`);
  // To learn next: the word is a button, so the keyboard shows its translation too.
  await page.selectOption('#wFilter', 'seen');
  await page.waitForSelector('#wTable .wrow [data-wtr]');
  await page.focus('#wTable .wrow [data-wtr]');
  await page.keyboard.press('Enter');
  const shown = await page.evaluate(() => {
    const b = document.querySelector('#wTable .wrow [data-wtr]');
    const tr = b.closest('.w').querySelector('.tr');
    return { open: b.getAttribute('aria-expanded'), tr: !!tr && document.getElementById(b.getAttribute('aria-controls')) === tr, focus: document.activeElement === b, role: b.tagName };
  });
  await page.keyboard.press('Space');
  const hidden = await page.evaluate(() => {
    const b = document.querySelector('#wTable .wrow [data-wtr]');
    return { open: b.getAttribute('aria-expanded'), tr: !!b.closest('.w').querySelector('.tr') };
  });
  check('words: to learn next, Enter on a word shows its translation and Space hides it', shown.role === 'BUTTON' && shown.open === 'true' && shown.tr && shown.focus && hidden.open === 'false' && !hidden.tr, JSON.stringify({ shown, hidden }));
  await page.selectOption('#wFilter', 'all');
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForTimeout(200);
  const overlap = await page.evaluate(() => {
    const r = [...document.querySelectorAll('#wLevel .lv-r')].map((e) => e.getBoundingClientRect());
    return r.some((a, i) => i && a.left < r[i - 1].right - 1 && a.top < r[i - 1].bottom && a.bottom > r[i - 1].top);
  });
  check('words: the band ranges do not run into each other in a narrow window', !overlap);
  await page.close();
}

// Bookmarks: 3,000 lines in 60 videos.
{
  const page = watch(await ctx.newPage());
  const t0 = Date.now();
  await page.goto(url('library/library.html#bookmarks'));
  await page.waitForSelector('#list .line');
  const n0 = await page.locator('#list .line').count();
  check('bookmarks: 3,000 lines open quickly, a few hundred drawn', n0 <= 300 && Date.now() - t0 < 4000, `${n0} lines, ${Date.now() - t0} ms`);
  check('bookmarks: the summary counts every line', /3,000 lines from 60 videos/.test(await page.textContent('#summary')), await page.textContent('#summary'));
  await page.click('#bmMoreBtn');
  const n1 = await page.locator('#list .line').count();
  check('bookmarks: Show more draws the next ones', n1 > n0, `${n0} → ${n1}`);
  await page.locator('#q').pressSequentially('número 2999', { delay: 20 });
  await page.waitForTimeout(500);
  const hit = await page.locator('#list .line .s').allTextContents();
  check('bookmarks: search as you type finds the line', hit.length === 1 && /2999/.test(hit[0]), hit.join(' | '));
  await page.fill('#q', '');
  await page.selectOption('#lang', 'ar');
  await page.waitForTimeout(300);
  const rtl = await page.evaluate(() => {
    const s = document.querySelector('#list .line .s');
    const a = document.querySelector('#list .vt a');
    return { line: getComputedStyle(s).direction, title: getComputedStyle(a).direction, tr: getComputedStyle(document.querySelector('#list .line .t')).direction };
  });
  check('bookmarks: Arabic lines and titles read right to left, translations left to right', rtl.line === 'rtl' && rtl.title === 'rtl' && rtl.tr === 'ltr', JSON.stringify(rtl));
  await page.screenshot({ path: join(out, 'p1-bookmarks-rtl.png') });
  await page.close();
}

// History and home with data.
{
  const page = watch(await ctx.newPage());
  await page.goto(url('library/library.html#history'));
  await page.waitForSelector('#hList .hrow');
  await page.locator('#hq').pressSequentially('cas', { delay: 20 });
  await page.waitForTimeout(400);
  const h = await page.locator('#hList .hrow').evaluateAll((r) => r.map((x) => x.dataset.hw));
  check('history: search as you type', h.length > 0 && h.every((w) => w.includes('cas')), `${h.length}`);

  await page.goto(url('home/home.html'));
  await page.waitForSelector('#watch .vc');
  const vc = await page.evaluate(() => {
    const c = document.querySelector('#watch .vc');
    return { role: c.getAttribute('role'), tab: c.getAttribute('tabindex'), open: c.querySelector('.vo')?.getAttribute('aria-label') || '', rm: c.querySelector('.rm').getAttribute('aria-label') };
  });
  check('home: a Continue watching card is not a button holding a button', vc.role == null && vc.tab == null && /^Video 0 · /.test(vc.open) && /Remove Video 0/.test(vc.rm), JSON.stringify(vc));
  const dir = await page.evaluate(() => getComputedStyle(document.querySelectorAll('#watch .vc .vt')[1]).direction);
  check('home: an Arabic video title reads right to left', dir === 'rtl', dir);
  await page.focus('#watch .vc .vo');
  const [vp] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), page.keyboard.press('Enter')]);
  check('home: Enter on a Continue watching card opens the video', !!vp && vp.url().startsWith(siteUrl + 'v0'), vp && vp.url());
  if (vp) await vp.close();
  await page.bringToFront();
  await page.focus('#watch .vc .rm');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const left = await page.evaluate(() => [...document.querySelectorAll('#watch .vc')].map((c) => c.dataset.key));
  check('home: the remove button works from the keyboard', !left.includes('r0') && left.length === 5, left.join(' '));
  const seg = await page.evaluate(() => [...document.querySelectorAll('#rangeSeg button')].map((b) => b.getAttribute('aria-pressed')).join(' '));
  await page.click('#rangeSeg [data-v="30"]');
  const seg2 = await page.evaluate(() => [...document.querySelectorAll('#rangeSeg button')].map((b) => b.getAttribute('aria-pressed')).join(' '));
  check('home: the chart range says which is chosen', seg === 'false true false' && seg2 === 'true false false', `${seg} → ${seg2}`);
  await page.close();
}

// Reader: an Arabic text reads right to left.
{
  await sw.evaluate(() => chrome.storage.sync.get('settings').then((g) => chrome.storage.sync.set({ settings: Object.assign(g.settings, { targetLang: 'ar' }) })));
  const page = watch(await ctx.newPage());
  await page.goto(url('reader/reader.html'));
  await page.fill('#text', 'مرحبا بكم في الدرس رقم 5.\n\nهذه جملة ثانية.');
  await page.click('#readBtn');
  await page.waitForSelector('#body p');
  const d = await page.evaluate(() => [...document.querySelectorAll('#body p')].map((p) => getComputedStyle(p).direction));
  check('reader: Arabic paragraphs read right to left', d.length === 2 && d.every((x) => x === 'rtl'), d.join(' '));
  await page.click('#backBtn');
  await page.waitForSelector('#recent .rt');
  const rt = await page.evaluate(() => {
    const r = document.querySelector('#recent .rt');
    return { role: r.getAttribute('role'), open: r.querySelector('button.t') ? 'button' : '', del: r.querySelector('[data-del]').getAttribute('aria-label') };
  });
  check('reader: a recent text opens with a real button, its delete button named', rt.role == null && rt.open === 'button' && /^Delete /.test(rt.del), JSON.stringify(rt));
  await page.focus('#recent .rt button.t');
  await page.keyboard.press('Space');
  await page.waitForSelector('#reading:not([hidden])', { timeout: 3000 }).catch(() => {});
  check('reader: Space on a recent text opens it', await page.isVisible('#reading'));
  await page.close();
  await sw.evaluate(() => chrome.storage.sync.get('settings').then((g) => chrome.storage.sync.set({ settings: Object.assign(g.settings, { targetLang: 'es' }) })));
}

// Reader: keeps the text size, the width, and the place in a long text; the list says how much was read.
{
  const page = watch(await ctx.newPage());
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.goto(url('reader/reader.html'));
  const long = Array.from({ length: 80 }, (_, i) => `Párrafo ${i + 1}. El perro come pan en la cocina y la gata duerme al sol.`).join('\n\n');
  await page.fill('#title', 'Largo');
  await page.fill('#text', long);
  await page.click('#readBtn');
  await page.waitForSelector('#body p');
  await page.click('#sizeSeg [data-d="1"]');
  await page.click('#wideBtn');
  const size = await page.evaluate(() => getComputedStyle(document.getElementById('body')).fontSize);
  await page.evaluate(() => {
    const r = document.getElementById('body').getBoundingClientRect();
    window.scrollTo(0, window.scrollY + r.top + r.height * 0.5);
  });
  await page.waitForTimeout(1200);
  const first = await page.evaluate(() => ([...document.querySelectorAll('#body p')].find((p) => p.getBoundingClientRect().bottom > 150) || { textContent: '' }).textContent.slice(0, 12));
  await page.reload();
  await page.waitForSelector('#body p');
  await page.waitForTimeout(300);
  const again = await page.evaluate(() => ([...document.querySelectorAll('#body p')].find((p) => p.getBoundingClientRect().bottom > 150) || { textContent: '' }).textContent.slice(0, 12));
  const view = await page.evaluate(() => ({ size: getComputedStyle(document.getElementById('body')).fontSize, wide: document.getElementById('wideBtn').getAttribute('aria-pressed') }));
  check('reader: bigger text and the wide column stay after a reload', size === '22px' && view.size === '22px' && view.wide === 'true', JSON.stringify({ size, view }));
  const n = (s) => +((s || '').match(/\d+/) || [0])[0];
  check('reader: a long text opens again where it was left', Math.abs(n(first) - n(again)) <= 1 && n(first) > 20, JSON.stringify({ first, again }));
  await page.click('#backBtn');
  await page.waitForSelector('#recent .rt');
  const pct = await page.textContent('#recent .rt .when');
  check('reader: the list says how much of a text was read', /\d+%/.test(pct), pct);
  await page.evaluate(() => { localStorage.removeItem('sl-reader-size'); localStorage.removeItem('sl-reader-wide'); });
  await page.close();
}

// Popup: large counts stay inside their badges; a quick setting saves.
{
  await sw.evaluate(async () => {
    const w = (await chrome.storage.local.get('w:es'))['w:es'];
    for (let i = 0; i < 112000; i++) w['x' + i] = 2;
    await chrome.storage.local.set({ 'w:es': w });
  });
  const page = watch(await ctx.newPage());
  await page.setViewportSize({ width: 380, height: 600 });
  await page.goto(url('popup/popup.html'));
  await page.waitForFunction(() => document.getElementById('wordsN').textContent !== '');
  const b = await page.evaluate(() => {
    const n = document.getElementById('wordsN');
    const r = n.getBoundingClientRect();
    const cards = document.querySelector('.dock [data-go="cards"] .rb').getBoundingClientRect();
    return { text: n.textContent, title: n.title, clear: r.right <= cards.left + 1 };
  });
  check('popup: a six-figure word count fits its badge (the whole number in its title)', /^124K$/.test(b.text) && /^124,000 saved words$/.test(b.title) && b.clear, JSON.stringify(b));
  await page.selectOption('#trSel', 'blur');
  await page.waitForTimeout(300);
  check('popup: a quick setting saves', (await page.evaluate(() => SL.getSettings().then((s) => s.translationMode))) === 'blur');
  // Ctrl/⌘ K searches everything: a setting opens its page with the row marked; an action runs.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('blur the subtitles');
  await page.waitForFunction(() => /Blur the subtitles/.test((document.querySelector('.pal-i.on') || {}).textContent || ''));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  check('popup: the search opens a setting', await page.evaluate(() => /Blur the subtitles/.test((document.querySelector('.sx-flash') || {}).textContent || '')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('hide the trans');
  await page.waitForFunction(() => /Hide the translation/.test((document.querySelector('.pal-i.on') || {}).textContent || ''));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  check('popup: an action in the search saves', (await page.evaluate(() => SL.getSettings().then((s) => s.translationMode))) === 'hide' && !(await page.$('.pal')));
  await page.close();
}

// Settings: a change on the settings page applies to the other open pages.
{
  const home = watch(await ctx.newPage());
  await home.goto(url('home/home.html'));
  const opt = watch(await ctx.newPage());
  await opt.goto(url('options/options.html#look'));
  await opt.waitForTimeout(300);
  const theme = opt.locator('.seg[data-k="theme"] button[data-v="dark"]');
  if (await theme.count()) {
    await theme.first().click();
    await home.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 3000 }).catch(() => {});
    const t = await home.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor]);
    check('settings: the dark theme applies to the open home page', t[0] === 'dark' && t[1] === 'rgb(28, 28, 30)', t.join(' '));
  } else check('settings: the theme switch is on the settings page', false);
  await opt.close();
  await home.close();
}

// Settings page: the play modes are a radio group the arrow keys move through.
{
  const opt = watch(await ctx.newPage());
  await opt.goto(url('options/options.html#play'));
  await opt.waitForSelector('#modes [aria-checked="true"]');
  const tabStops = await opt.evaluate(() => [...document.querySelectorAll('#modes [role=radio]')].filter((b) => b.tabIndex === 0).map((b) => b.dataset.mode));
  await opt.focus('#modes [aria-checked="true"]');
  await opt.keyboard.press('ArrowDown');
  await opt.waitForTimeout(300);
  const down = await opt.evaluate(() => ({ focus: document.activeElement.dataset.mode, checked: document.querySelector('#modes [aria-checked="true"]').dataset.mode, saved: null }));
  down.saved = await opt.evaluate(() => SL.getSettings().then((s) => s.playMode));
  await opt.keyboard.press('ArrowUp');
  await opt.waitForTimeout(300);
  const up = await opt.evaluate(() => SL.getSettings().then((s) => s.playMode));
  await opt.keyboard.press('End');
  await opt.waitForTimeout(300);
  const end = await opt.evaluate(() => [document.activeElement.dataset.mode, [...document.querySelectorAll('#modes [role=radio]')].pop().dataset.mode]);
  check('settings: one Tab stop in the play modes; ↓ ↑ and End pick a mode and keep the focus on it', tabStops.length === 1 && tabStops[0] === 'default' && down.focus === 'primed' && down.checked === 'primed' && down.saved === 'primed' && up === 'default' && end[0] === end[1], JSON.stringify({ tabStops, down, up, end }));
  await opt.evaluate(() => SL.setSettings({ playMode: 'default' }));

  // Backups leave your own keys out, and a restore keeps the keys this computer has.
  await opt.evaluate(() => SL.setSettings({ deeplKey: 'deepl-secret:fx', libreKey: 'libre-secret', ankiKey: 'anki-secret', subtitleScale: 1.2 }));
  await opt.goto(url('options/options.html#backup'));
  await opt.waitForTimeout(300);
  const [dl] = await Promise.all([opt.waitForEvent('download'), opt.click('#bExport')]);
  const file = readFileSync(await dl.path(), 'utf8');
  const backup = JSON.parse(file);
  check('backup: no translator or AnkiConnect key in the file, the other settings are there', !/secret/.test(file) && !('deeplKey' in backup.settings) && !('ankiKey' in backup.settings) && backup.settings.subtitleScale === 1.2, Object.keys(backup.settings).filter((k) => /key/i.test(k)).join(','));
  // An older backup that carries keys (empty or someone else's) leaves this computer's alone.
  backup.settings = Object.assign({}, backup.settings, { deeplKey: '', libreKey: 'from-the-file', ankiKey: 'from-the-file', subtitleScale: 1.4 });
  const restoreFile = join(mkdtempSync(join(tmpdir(), 'subling-e2e-backup-')), 'backup.json');
  writeFileSync(restoreFile, JSON.stringify(backup));
  await opt.setInputFiles('#bImport', restoreFile);
  await opt.waitForFunction(() => /Restored|Could not/.test(document.getElementById('bOut').textContent), null, { timeout: 5000 }).catch(() => {});
  const after = await opt.evaluate(() => SL.getSettings().then((s) => ({ deeplKey: s.deeplKey, libreKey: s.libreKey, ankiKey: s.ankiKey, subtitleScale: s.subtitleScale, out: document.getElementById('bOut').textContent })));
  check('restore: this computer keeps its own keys, the rest comes back', after.deeplKey === 'deepl-secret:fx' && after.libreKey === 'libre-secret' && after.ankiKey === 'anki-secret' && after.subtitleScale === 1.4, JSON.stringify(after));
  rmSync(dirname(restoreFile), { recursive: true, force: true });
  await opt.evaluate(() => SL.setSettings({ deeplKey: '', libreKey: '', ankiKey: '', subtitleScale: 1 }));
  await opt.close();
}

await B.close();
site.close();
check('no page errors', !errors.length, errors.slice(0, 5).join(' · '));
console.log(failures ? `\n${failures} check(s) failed` : '\nall page checks passed');
process.exit(failures ? 1 : 0);
