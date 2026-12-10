// End-to-end test of the Cards page on its own: the empty state, studying with the keyboard,
// each card front, Undo, editing while studying, the leech pause and the done screen.
// Cards are made in the background directly; no video, no network (the worker's fetch fails).
//   npm run build && node test/e2e/cards.mjs     (or EXT=src node test/e2e/cards.mjs)
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const ext = process.env.EXT ? join(root, process.env.EXT) : join(root, 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};

// Its own profile, so it can run beside other e2e runs.
const profile = mkdtempSync(join(tmpdir(), 'subling-e2e-cards-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1200, height: 860 },
  args: ['--mute-audio', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
await ctx.addInitScript(() => {
  if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = function (u) { setTimeout(() => { try { u.dispatchEvent(new Event('end')); } catch {} }, 30); };
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];
await sw.evaluate(async () => {
  self.fetch = async () => { throw new TypeError('Failed to fetch'); }; // no network
  await chrome.storage.sync.set({ settings: { targetLang: 'es', nativeLang: 'en', onboarded: true, ankiUse: 'off', cardsAutoplay: false, cardsFront: 'read' } });
});
for (const p of ctx.pages()) if (p.url().includes('options')) await p.close();

const cp = await ctx.newPage();
const logs = [];
cp.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
cp.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
const wait = (ms) => cp.waitForTimeout(ms);
const toast = () => cp.evaluate(() => ({ text: document.getElementById('toast').textContent, shown: document.getElementById('toast').classList.contains('show') }));
const face = () => cp.evaluate(() => {
  const m = document.getElementById('rMain');
  const f = m.querySelector('.face');
  return {
    id: f && f.dataset.id,
    mode: m.dataset.mode,
    ans: f ? !f.querySelector('.ans').hidden : false,
    sent: f ? !f.querySelector('.sent').hidden : false,
    text: f ? f.querySelector('.sent').textContent : m.textContent.trim(),
    foot: [...document.querySelectorAll('#rFoot button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    focus: document.activeElement && (document.activeElement.id || document.activeElement.dataset.g || document.activeElement.tagName),
    undo: !document.getElementById('rUndo').disabled,
  };
});
const deck = () => sw.evaluate(async () => (await chrome.storage.local.get('deck')).deck || {});
const study = async () => {
  await cp.click('#study');
  await wait(700);
};

// ---------- empty
await cp.goto(`chrome-extension://${extId}/cards/cards.html#study`);
await wait(1200);
const empty = await cp.evaluate(() => ({ empty: !document.getElementById('empty').hidden, title: document.getElementById('emptyT').textContent, study: document.getElementById('study').disabled, rv: document.getElementById('rv').hidden, msg: document.getElementById('tMsg').textContent }));
const t0 = await toast();
check('empty: no cards yet, Study off, #study says there is nothing to study', empty.empty && empty.title === 'No cards yet' && empty.study && empty.rv && /No Spanish cards yet/.test(empty.msg) && /Nothing to study/.test(t0.text), JSON.stringify({ empty, t0 }));
await cp.keyboard.press('Space');
await cp.keyboard.press('3');
await cp.keyboard.press('z');
await wait(200);
check('empty: study keys do nothing', await cp.evaluate(() => document.getElementById('rv').hidden));
await cp.screenshot({ path: join(out, 'c1-empty.png') });

// ---------- cards
const ids = await sw.evaluate(async () => {
  const add = (o) => SL.cards.add(Object.assign({ lang: 'es', title: 'Vlog', time: 3 }, o)).then((c) => c.id);
  const out = [];
  out.push(await add({ word: 'perro', sentence: 'El perro come pan.', sentenceTranslation: 'The dog eats bread.', wordTranslation: 'dog' }));
  out.push(await add({ word: 'gato', sentence: 'Un gato negro.', wordTranslation: 'cat' }));
  out.push(await add({ word: 'cocina', sentence: 'La cocina está limpia.', sentenceTranslation: 'The kitchen is clean.', wordTranslation: 'kitchen' }));
  out.push(await add({ word: 'hablar', sentence: 'Te hablo mañana.', sentenceTranslation: 'I’ll talk to you tomorrow.', definition: 'to speak' })); // the word isn’t in its line as written
  return out;
});
await cp.goto(`chrome-extension://${extId}/cards/cards.html`);
await wait(1000);
const top = await cp.evaluate(() => ({ tiles: document.querySelectorAll('.tile').length, study: document.getElementById('study').textContent, n: document.getElementById('cNew').textContent }));
check('four new cards listed, Study 4 cards', top.tiles === 4 && top.study === 'Study 4 cards' && top.n === '4', JSON.stringify(top));

// ---------- keyboard flow, Read
await study();
let f = await face();
check('Read: the front first, Show answer focused', !f.ans && f.sent && f.focus === 'rShow' && f.mode === 'read' && !f.undo, JSON.stringify(f));
await cp.keyboard.press('3'); // not before the answer
await wait(300);
check('a grade key before the answer does nothing', (await face()).id === f.id && !(await face()).ans);
await cp.keyboard.press('Space');
await wait(300);
f = await face();
check('Space shows the answer and the four grades, Good focused', f.ans && f.foot.length === 4 && /^Again/.test(f.foot[0]) && /^Easy/.test(f.foot[3]) && f.focus === '3', JSON.stringify(f));
const first = f.id;
await cp.keyboard.press('1');
await wait(600);
f = await face();
check('1 (Again) moves on to the next card', f.id !== first && !f.ans && f.undo, JSON.stringify(f));
const second = f.id;
await cp.keyboard.press('Space');
await wait(250);
// Tab to Hard, then Enter: the focused grade is the one taken.
await cp.evaluate(() => document.querySelector('#rFoot [data-g="2"]').focus());
await cp.keyboard.press('Enter');
await wait(600);
let d = await deck();
check('Enter on a focused grade button takes that grade (Hard), not the suggested one', d[second].srs.state === 'learning' && d[second].srs.due - d[second].srs.last === 6 * 60e3, JSON.stringify(d[second].srs));
// Undo twice: both cards come back as they were.
await cp.keyboard.press('z');
await wait(600);
f = await face();
check('Z brings back the last card answered', f.id === second && !f.ans, JSON.stringify(f));
await cp.keyboard.press('z');
await wait(600);
f = await face();
d = await deck();
check('Z again brings back the one before, schedules put back', f.id === first && d[first].srs.state === 'new' && d[second].srs.state === 'new', JSON.stringify({ f: f.id, a: d[first].srs.state, b: d[second].srs.state }));
const act = await sw.evaluate(async () => ((await SL.home.getActivity({ days: 1, lang: 'es' })).today || {}).reviews || 0);
check('Undo takes the day’s reviews back too', act === 0, String(act));
// E edits the card on screen; Esc closes the editor, not the study.
await cp.keyboard.press('e');
await wait(300);
const ed = await cp.evaluate(() => !document.getElementById('editor').hidden);
await cp.keyboard.press('Escape');
await wait(200);
const after = await cp.evaluate(() => ({ editor: !document.getElementById('editor').hidden, rv: !document.getElementById('rv').hidden }));
check('E opens the editor; Esc closes it and studying goes on', ed && !after.editor && after.rv, JSON.stringify(after));
// An edit synced in while the editor is open stays when only another field is saved.
await cp.keyboard.press('e');
await wait(300);
await sw.evaluate(async (id) => SL.cards.update(id, { wordTranslation: 'from the phone' }), f.id);
await cp.fill('#eForm [name=notes]', 'my note');
await cp.click('#eForm button[type=submit]');
await wait(500);
d = await deck();
const shown = await face();
check('saving an edit keeps a change made elsewhere meanwhile, and the face shows the edit', d[f.id].notes === 'my note' && d[f.id].wordTranslation === 'from the phone' && shown.id === f.id, JSON.stringify({ notes: d[f.id].notes, wt: d[f.id].wordTranslation }));
await cp.keyboard.press('Escape');
await wait(300);
check('Esc stops studying', await cp.evaluate(() => document.getElementById('rv').hidden));
await cp.screenshot({ path: join(out, 'c2-list.png') });

// ---------- each front
const frontOf = async (mode) => {
  await cp.selectOption('#front', mode);
  await wait(250);
  const seen = {};
  await study();
  for (let i = 0; i < 4; i++) {
    const x = await face();
    if (!x.id || seen[x.id]) break;
    seen[x.id] = x;
    // Show the answer (gap: Enter in the box) and take Good, all by keyboard.
    await cp.keyboard.press(x.mode === 'gap' ? 'Enter' : 'Space');
    await wait(250);
    seen[x.id].back = await face();
    await cp.keyboard.press('3');
    await wait(450);
  }
  await cp.keyboard.press('Escape');
  await wait(300);
  // Put the schedules back for the next front.
  await sw.evaluate(async (ids) => { for (const id of ids) await SL.cards.update(id, { reset: true }); }, ids);
  await wait(300);
  return seen;
};
const byWord = (seen, word) => Object.values(seen).find((x) => x.text.includes(word) || (x.back && x.back.text.includes(word)));
let s = await frontOf('listen');
let p = byWord(s, 'perro');
check('Listening: the line hidden on the front, shown with the answer', Object.keys(s).length === 4 && p && p.mode === 'listen' && !p.sent && p.back.sent && p.back.ans, JSON.stringify(p));
s = await frontOf('say');
p = byWord(s, 'perro');
const g = byWord(s, 'gato');
check('Say it: the meaning first; a card without a sentence translation asks from the word’s meaning', p && p.mode === 'say' && !p.sent && p.back.sent && g && g.mode === 'say', JSON.stringify({ p: p && p.mode, g: g && g.mode }));
s = await frontOf('gap');
const k = Object.values(s).find((x) => x.mode === 'gap');
const h = byWord(s, 'hablo');
check('Fill the gap: the box on the front; a word not in its line as written is read', !!k && k.back.ans && h && h.mode === 'read', JSON.stringify({ k: k && k.mode, h: h && h.mode }));
// Editing a card before checking it: the box comes back with the focus, so Enter still checks.
await cp.selectOption('#front', 'gap');
await wait(250);
await study();
for (let i = 0; i < 4 && (await face()).mode !== 'gap'; i++) {
  await cp.keyboard.press('Space');
  await wait(200);
  await cp.keyboard.press('3');
  await wait(400);
}
await cp.click('#rEdit');
await wait(300);
await cp.fill('#eForm [name=notes]', 'edited while studying');
await cp.click('#eForm button[type=submit]');
await wait(400);
const gf = await face();
await cp.keyboard.type('x');
await cp.keyboard.press('Enter');
await wait(300);
const gb = await cp.evaluate(() => (document.querySelector('#rMain .sent mark') || {}).className || '');
check('Fill the gap: after an edit the box has the focus again, and Enter checks it', gf.mode === 'gap' && gf.focus === 'gapIn' && gb === 'gap-wrong', JSON.stringify({ focus: gf.focus, gb }));
await cp.keyboard.press('Escape');
await wait(300);
await sw.evaluate(async (ids) => { for (const id of ids) await SL.cards.update(id, { reset: true }); }, ids);
s = await frontOf('mix');
check('Mix: every card is studied one of the ways, by keyboard', Object.keys(s).length === 4 && Object.values(s).every((x) => ['read', 'listen', 'say', 'gap'].includes(x.mode) && x.back.ans), Object.values(s).map((x) => x.mode).join(','));
await cp.selectOption('#front', 'read');
await wait(250);

// ---------- P pauses the card on screen; Z puts it back
await study();
const pf = await face();
await cp.keyboard.press('p');
await wait(600);
const pa = await face();
let pd = await deck();
const pt = await toast();
check('P pauses the card on screen and the next one comes', pd[pf.id].suspended && pa.id !== pf.id && /paused/i.test(pt.text) && pa.undo, JSON.stringify({ was: pf.id, now: pa.id, t: pt.text }));
await cp.keyboard.press('z');
await wait(600);
const pz = await face();
pd = await deck();
check('Z after P resumes it and shows it again', !pd[pf.id].suspended && pz.id === pf.id && pd[pf.id].srs.state === 'new', JSON.stringify({ now: pz.id }));
await cp.keyboard.press('Escape');
await wait(300);

// ---------- a card removed elsewhere while it is on screen: the next one comes
const extra = await sw.evaluate(async () => (await SL.cards.add({ word: 'pan', sentence: 'Pan con queso.', lang: 'es', wordTranslation: 'bread' })).id);
await study();
for (let i = 0; i < 5 && (await face()).id !== extra; i++) {
  await cp.keyboard.press('Space');
  await wait(200);
  await cp.keyboard.press('3');
  await wait(400);
}
await cp.keyboard.press('Space');
await wait(200);
await sw.evaluate(async (id) => SL.cards.remove(id), extra);
await cp.keyboard.press('3');
await wait(700);
const rm = await face();
const rmt = await toast();
check('a card removed elsewhere while shown: said so, and the next card comes', rm.id !== extra && /removed/.test(rmt.text), JSON.stringify({ id: rm.id, t: rmt.text, h: rm.text }));
await cp.keyboard.press('Escape');
await wait(300);
await sw.evaluate(async (ids) => { for (const id of ids) await SL.cards.update(id, { reset: true }); }, ids);

// ---------- leech, then the done screen
await sw.evaluate(async (ids) => {
  const now = Date.now();
  await SL.cards.update(ids[0], { srs: { state: 'review', due: now - 1000, ivl: 3, ease: 2.3, step: 0, reps: 12, lapses: 7, last: now - 3 * 864e5, stab: 3, diff: 8 } });
  for (const id of ids.slice(1)) await SL.cards.update(id, { srs: { state: 'review', due: Date.now() + 30 * 864e5, ivl: 30, ease: 2.5, step: 0, reps: 5, lapses: 0, last: Date.now(), stab: 30, diff: 5 } });
}, ids);
await cp.reload();
await wait(1000);
await study();
f = await face();
await cp.keyboard.press('Space');
await wait(250);
await cp.keyboard.press('1');
await wait(600);
const lt = await toast();
d = await deck();
const done = await cp.evaluate(() => ({ h: (document.querySelector('#rMain .done h2') || {}).textContent, sum: (document.querySelector('#rMain .sum') || {}).textContent || '', close: document.activeElement && document.activeElement.id }));
check('leech: the 8th lapse pauses the card and says so with Edit', d[ids[0]].suspended && /8 times, so it’s paused/.test(lt.text) && !!(await cp.$('#toast button')), JSON.stringify(lt));
check('leech: a paused card does not come back in the session; done screen', done.h === 'All done for today' && /1Again/.test(done.sum.replace(/\s+/g, '')) && done.close === 'rDone', JSON.stringify(done));
await cp.screenshot({ path: join(out, 'c3-leech-done.png') });
await cp.keyboard.press('z');
await wait(600);
f = await face();
d = await deck();
check('Z on the done screen brings the card back, resumed', f.id === ids[0] && !d[ids[0]].suspended && d[ids[0]].srs.lapses === 7, JSON.stringify({ f: f.id, s: d[ids[0]].suspended }));
await cp.keyboard.press('Space');
await wait(250);
await cp.keyboard.press('3');
await wait(600);
const done2 = await cp.evaluate(() => (document.querySelector('#rMain .sum') || {}).textContent.replace(/\s+/g, ''));
check('the tally counts the answer taken back only once', done2 === '0Again0Hard1Good0Easy', done2);
await cp.keyboard.press('Escape');
await wait(300);
// The Paused filter and the label.
await sw.evaluate(async (id) => SL.cards.update(id, { suspended: true, srs: Object.assign({}, (await SL.cards.get(id)).srs, { lapses: 8 }) }), ids[0]);
await cp.reload();
await wait(1000);
await cp.click('#filter [data-f=suspended]');
await wait(300);
const paused = await cp.evaluate(() => [...document.querySelectorAll('.tile .due')].map((x) => x.textContent));
check('Paused filter lists the leech as Paused · often forgotten', paused.length === 1 && paused[0] === 'Paused · often forgotten', JSON.stringify(paused));

const errs = logs.filter((l) => !/Failed to fetch|ERR_|net::/.test(l));
check('no page errors', !errs.length, errs.join(' | '));

await ctx.close();
rmSync(profile, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
