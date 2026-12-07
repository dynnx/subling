// Writes ios/SublingTests/Fixtures/merge-cases.json: random document pairs merged by the
// extension's own merge (src/bg/sync.js). The Swift tests merge the same pairs and must agree.
//   node ios/scripts/merge-fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const f of ['shared/langs.js', 'shared/settings.js', 'bg/sync.js']) {
  runInThisContext(readFileSync(join(root, 'src', f), 'utf8'), { filename: f });
}
const { merge } = globalThis.SL.sync;

let seed = 20261207;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const NOW = 1765100000000;
const DAY = 86400000;
const TS = [NOW - 40 * DAY, NOW - 2 * DAY, NOW - DAY, NOW - 5, NOW];

function doc() {
  const d = { format: 'subling-sync', version: 1, updated: pick(TS), words: {}, settings: null, cards: [], sentCards: {} };
  for (const lang of ['es', 'ja', 'zh-CN']) {
    if (rnd() < 0.3) continue;
    const o = {};
    for (const w of ['perro', 'gato', 'casa', '勉強', 'é', 'luz']) if (rnd() < 0.6) o[w] = [pick([0, 1, 2, 3]), pick(TS)];
    if (Object.keys(o).length) d.words[lang] = o;
  }
  if (rnd() < 0.7) {
    d.settings = { _ts: pick(TS), targetLang: pick(['es', 'ja']) };
    if (rnd() < 0.5) d.settings.ankiDeck = pick(['A', 'B']);
    if (rnd() < 0.5) d.settings.ankiDeckByLang = { es: pick(['X', 'Y']) };
    if (rnd() < 0.3) d.settings.subtitleScale = pick([1, 1.25]);
  }
  for (const id of ['c1', 'c2', 'c3', 'c4']) {
    if (rnd() < 0.4) {
      const c = { id, from: 'iphone', note: { deck: pick(['A', 'B']), fields: { Word: id } } };
      if (rnd() < 0.85) c.ts = pick(TS);
      d.cards.push(c);
    }
  }
  for (const id of ['c1', 'c2', 'c5']) if (rnd() < 0.3) d.sentCards[id] = pick(TS);
  return d;
}

const cases = [];
for (let i = 0; i < 300; i++) {
  const local = doc();
  const remote = doc();
  cases.push({ local, remote, now: NOW, merged: merge(local, remote, NOW) });
}
writeFileSync(join(root, 'ios/SublingTests/Fixtures/merge-cases.json'), JSON.stringify(cases));
console.log(`wrote ${cases.length} merge cases`);
