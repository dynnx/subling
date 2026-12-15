// The lines of a live stream, played from what the Mac app's recognizer really sent (48 s of a French
// and of a Chinese stream), the second pass, corrections, hints and the language of one tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';

globalThis.location = { href: 'https://www.twitch.tv/some_streamer' };
globalThis.document = globalThis.document || { querySelectorAll: () => [], querySelector: () => null, addEventListener() {} };
const SL = load('shared/langs.js', 'shared/settings.js', 'content/tokenize.js', 'content/made-lines.js', 'content/stream.js', 'content/fixes.js');
SL.hash = SL.hash || ((s) => s);
SL.S = Object.assign({}, SL.DEFAULTS, { targetLang: 'fr', nativeLang: 'en' });
const live = JSON.parse(readFileSync(new URL('./fixtures/made-live.json', import.meta.url), 'utf8'));
const norm = SL.madeNorm;

function play(lang) {
  const L = new SL.MadeLines({ lang, settle: 1.2 });
  const D = new SL.MadeDraft({ lang });
  const lines = [];
  const shown = [];
  for (const [, final, heard, words] of live[lang]) {
    const r = L.update({ words, final: !!final, heard, loose: !final });
    lines.push(...r.done);
    if (r.done.length) D.reset();
    shown.push({ n: lines.length, text: r.open ? D.next(r.open.text) : '' });
  }
  lines.push(...L.flush());
  return { lines, shown };
}

for (const lang of ['fr', 'zh-CN'])
  test(`live ${lang}: every word once, no fragments, and the line being said grows calmly`, () => {
    const { lines, shown } = play(lang);
    const said = live[lang].filter((x) => x[1]).flatMap((x) => x[3]).map((w) => w[0]).join('');
    assert.ok(lines.length > 5);
    // what was kept is what was finally heard, but for a few words changed at the last moment
    const a = [...norm(lines.map((l) => l.text).join(''))];
    const b = [...norm(said)];
    assert.ok(Math.abs(a.length - b.length) <= b.length * 0.06, `${a.length} of ${b.length} letters`);
    for (const l of lines) {
      if (lang === 'fr') {
        assert.ok(!/(^|[\s'])(le|la|les|de|du|des|que|un|une|et|c'est)$/i.test(l.text), l.text);
        assert.ok(/\s/.test(l.text) || /[.!?…]$/.test(l.text), `alone: ${l.text}`);
      }
      assert.ok(l.sid != null && l.end >= l.start);
    }
    // words already on screen are seldom taken back
    let back = 0;
    for (let i = 1; i < shown.length; i++) if (shown[i].n === shown[i - 1].n && !norm(shown[i].text).startsWith(norm(shown[i - 1].text))) back++;
    assert.ok(back <= shown.length * 0.15, `${back} of ${shown.length}`);
  });

test('the words of a better second pass go to the lines they belong to', () => {
  const lines = [
    { text: 'Bon on lance les beaux tout de suite.', start: 10, end: 12 },
    { text: 'Ils sont pas mauvais en fait.', start: 12.4, end: 14 },
  ];
  const text = 'Bon, on lance les bots tout de suite. Ils sont pas mauvais, en fait.'.split(' ');
  const words = text.map((w, i) => [(i ? ' ' : '') + w, 10.2 + i * 0.28, 10.2 + (i + 1) * 0.28]);
  const want = ['Bon, on lance les bots tout de suite.', 'Ils sont pas mauvais, en fait.'];
  assert.deepEqual(SL.madeShare(lines, words, 'fr'), want);
  assert.deepEqual(SL.madeShare(lines, words.map(([w, a, b]) => [w.trim(), a, b]), 'fr'), want); // without the spaces
  assert.deepEqual(SL.madeShare(lines, [], 'fr'), ['', '']);
  assert.ok(SL.madeSame('Bon, on y va !', 'bon on y va'));
});

test('a correction: whole words, capitals kept, the channel before everywhere, never twice', () => {
  SL.S = Object.assign({}, SL.S, {
    madeFixes: { fr: { 'twitch:a': { beaux: 'bots', 'flippe riz sept': 'flip reset' }, '*': { beaux: 'beauf', bots: 'robots', "l'aimé": 'les MMR' } }, 'zh-CN': { '*': { 白银之陈: '白银之城', 陈: '城' } } },
  });
  assert.equal(SL.Fixes.apply('Les beaux, Beaux et BEAUX ! beauxarts', 'fr', 'twitch:a'), 'Les bots, Bots et BOTS ! beauxarts');
  assert.equal(SL.Fixes.apply('un Flippe  riz sept', 'fr', 'twitch:a'), 'un Flip reset');
  assert.equal(SL.Fixes.apply('les beaux', 'fr', '*'), 'les beauf');
  assert.equal(SL.Fixes.apply('L’aimé monte', 'fr', '*'), 'les MMR monte');
  assert.equal(SL.Fixes.apply('我在玩白银之陈', 'zh-CN', '*'), '我在玩白银之城');
  assert.equal(SL.Fixes.apply('les beaux', 'es', 'twitch:a'), 'les beaux');
  const info = SL.Stream.info;
  SL.Stream.info = () => ({ game: 'Rocket League' });
  assert.equal(SL.Fixes.apply('avec les bottes', 'fr', 'twitch:b'), 'avec les bots');
  SL.Stream.info = () => ({ game: 'Just Chatting' });
  assert.equal(SL.Fixes.apply('avec les bottes', 'fr', 'twitch:b'), 'avec les bottes');
  SL.Stream.info = info;
  assert.deepEqual(SL.Fixes.rights('fr', 'twitch:a').includes('flip reset'), true);
});

test('what changed in a line becomes corrections, an everyday word with its neighbour', () => {
  assert.deepEqual(SL.Fixes.changes('on joue contre les baux ce soir', 'on joue contre les bots ce soir', 'fr').map(({ heard, right }) => [heard, right]), [['baux', 'bots']]);
  assert.deepEqual(SL.Fixes.changes('il a un de vitesse', 'il a un boost de vitesse', 'fr').map(({ heard, right }) => [heard, right]), [['un de', 'un boost de']]);
  assert.deepEqual(SL.Fixes.changes('de', 'des', 'fr'), []); // would change every “de”
  assert.deepEqual(SL.Fixes.changes('Même texte.', 'même texte', 'fr'), []);
});

test('corrections from elsewhere are cleaned', () => {
  const bad = JSON.parse('{"fr":{"twitch:a":{"x":5,"__proto__":"y","ok":"d\\u0000one"},"evil key":{"a":"b"}},"<b>":{"*":{"a":"b"}},"es":[]}');
  assert.deepEqual(SL.Fixes.clean(bad), { fr: { 'twitch:a': { proto: 'y', ok: 'done' } } });
  assert.deepEqual(SL.Fixes.clean(null), {});
});

test('which stream an address is, and what to listen for there', () => {
  const W = SL.Stream.where;
  assert.deepEqual(W('https://www.twitch.tv/Mawkzy_?x=1'), { site: 'twitch', channel: 'mawkzy_' });
  assert.deepEqual(W('https://m.twitch.tv/videos/123'), { site: 'twitch', vod: '123' });
  assert.deepEqual(W('https://player.twitch.tv/?channel=abc&parent=x'), { site: 'twitch', channel: 'abc' });
  assert.equal(W('https://www.twitch.tv/directory/following'), null);
  assert.equal(W('https://kick.com/browse'), null);
  assert.equal(W('https://kick.com/xqc').channel, 'xqc');
  assert.equal(W('https://www.youtube.com/watch?v=abcdefghijk').id, 'abcdefghijk');
  assert.equal(W('https://example.com/a'), null);
  assert.equal(SL.Stream.key(), 'twitch:some_streamer');
});
