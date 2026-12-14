import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'shared/settings.js', 'content/parse.js', 'content/tokenize.js', '../ios/web/feed/channels.js', '../ios/web/feed/feed.js');
const F = SL.feed;

test('a channel’s Shorts feed', () => {
  const xml = `<feed><title>Shorts</title><author><name>Ciencia &amp; Más</name></author><entry><yt:videoId>abcdefghijk</yt:videoId><title>¿Qué es &#8220;esto&#8221;?</title><published>2026-12-01T10:00:00+00:00</published></entry><entry><yt:videoId>bad id</yt:videoId></entry></feed>`;
  const r = F.parseRSS(xml);
  assert.equal(r.name, 'Ciencia & Más');
  assert.deepEqual(r.items, [{ id: 'abcdefghijk', title: '¿Qué es “esto”?', at: Date.parse('2026-12-01T10:00:00Z') }]);
  assert.deepEqual(F.parseRSS('').items, []);
});

test('auto captions: every word keeps its own time', () => {
  const j = { events: [
    { tStartMs: 0, dDurationMs: 9000, id: 1 },
    { tStartMs: 1000, dDurationMs: 3000, segs: [{ utf8: 'hola' }, { utf8: ' qué', tOffsetMs: 400 }, { utf8: ' tal', tOffsetMs: 800 }] },
    { tStartMs: 3000, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] },
    { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: '[Música]' }] },
    { tStartMs: 3500, dDurationMs: 2000, segs: [{ utf8: '[Música] muy' }, { utf8: ' bien', tOffsetMs: 500 }] },
  ] };
  const c = F.buildCues(JSON.stringify(j), 'es');
  assert.equal(c.length, 2);
  assert.deepEqual(c[0].words.filter((w) => w.k).map((w) => [w.k, w.at]), [['hola', 1], ['qué', 1.4], ['tal', 1.8]]);
  assert.equal(c[0].e, 3, 'ends where the next line starts');
  assert.deepEqual(c[1].words.filter((w) => w.k).map((w) => [w.k, w.at]), [['muy', 3.5], ['bien', 4]]);
  assert.equal(c[1].text, 'muy bien');
});

/** Automatic captions as YouTube cuts them: lines of words, 0.3 s each. */
const auto = (...lines) => {
  let t = 0;
  return JSON.stringify({ events: lines.map((l) => {
    if (typeof l === 'number') { t += l; return {}; }
    const t0 = t;
    const segs = l.split(/(?= )/).map((w) => { const o = t - t0; t += 300; return { utf8: w, tOffsetMs: o }; });
    return { tStartMs: t0, dDurationMs: t - t0 + 1500, segs };
  }) });
};

test('auto captions become sentences again, not the pieces YouTube cut', () => {
  const texts = (x, l = 'es') => F.buildCues(x, l).map((c) => c.text);
  assert.deepEqual(texts(auto('Adivina mi nivel de español. ¿Qué nivel', 'es? Nivel de español bastante alto.')), ['Adivina mi nivel de español.', '¿Qué nivel es?', 'Nivel de español bastante alto.']);
  assert.deepEqual(texts(auto('¿Cómo? No te', 'entiendo.')), ['¿Cómo? No te entiendo.'], 'a word on its own stays with its neighbour');
  const one = F.buildCues(auto('en español. Escucha bien y dime', 'en qué salón estoy ahora mismo.'), 'es');
  assert.ok(one.every((c) => !/[.?!] \S+ \S+ \S+ \S+ \S+$/.test(c.text)), 'no line ends in the start of the next sentence');
  assert.equal(one.map((c) => c.text).join(' '), 'en español. Escucha bien y dime en qué salón estoy ahora mismo.');
  for (let i = 1; i < one.length; i++) assert.ok(one[i].s >= one[i - 1].e, 'lines never overlap');
  // No punctuation: pauses and length.
  assert.deepEqual(texts(auto('hola buenas tardes a todos', 2000, 'hoy vamos al mercado')), ['hola buenas tardes a todos', 'hoy vamos al mercado']);
  const long = F.buildCues(auto('cuando era pequeño vivía en un pueblo muy bonito, y todos los días', 'iba andando a la escuela con mi hermana'), 'es');
  assert.ok(long.length >= 2 && long.every((c) => c.text.length <= 52), long.map((c) => c.text).join(' | '));
  assert.ok(long.some((c) => c.text.endsWith(',')), 'splits at the comma');
});

test('subtitles written by people: no word times, punctuation kept', () => {
  const j = { events: [{ tStartMs: 500, dDurationMs: 1500, segs: [{ utf8: '¿Vienes,\no no?' }] }] };
  const c = F.buildCues(JSON.stringify(j), 'es');
  assert.equal(c[0].words.map((w) => w.t).join(''), '¿Vienes, o no?');
  assert.ok(c[0].words.every((w) => w.at === null));
  assert.equal(F.buildCues('WEBVTT\n\n00:01.000 --> 00:02.000\nBonjour à tous', 'fr')[0].text, 'Bonjour à tous');
});

test('a long line written by a person is cut up, in step with the voice', () => {
  const text = 'cortar pan no tengo un cuchillo de sierra, pues a falta de pan buenas son tortas';
  const c = F.buildCues(JSON.stringify({ events: [{ tStartMs: 4000, dDurationMs: 6000, segs: [{ utf8: text }] }] }), 'es');
  assert.deepEqual(c.map((x) => x.text), ['cortar pan no tengo un cuchillo de sierra,', 'pues a falta de pan buenas son tortas']);
  assert.equal(c[0].s, 4);
  assert.ok(c[1].s > 6.5 && c[1].s < 7.8, String(c[1].s));
  assert.equal(c[1].e, 10);
  assert.ok(c.every((x) => x.words.every((w) => w.at === null)), 'guessed times are not shown word by word');
});

test('share of known words leaves out ignored ones', () => {
  const cues = [{ words: [{ k: 'a' }, { k: 'b' }, { k: 'a' }, { k: '' }, { k: 'c' }] }];
  assert.deepEqual(F.knownShare(cues, (k) => ({ a: 2, b: 0, c: 3 })[k]), { pct: 50, total: 2 });
  assert.deepEqual(F.knownShare([], () => 0), { pct: null, total: 0 });
});

test('the order: liked channels lead, and no channel twice in a row', () => {
  const now = Date.now();
  const pool = [];
  for (const ch of ['A', 'B', 'C']) for (let i = 0; i < 5; i++) pool.push({ id: ch + i, channel: ch, at: now, kind: 'native' });
  const st = { ch: { C: { score: 8 }, A: { score: -8 } } };
  const r = F.rank(pool, st, { now, random: () => 0 });
  assert.equal(r.length, 15);
  assert.equal(new Set(r.map((x) => x.id)).size, 15);
  assert.equal(r[0].channel, 'C');
  for (let i = 1; i < r.length; i++) assert.notEqual(r[i].channel, r[i - 1].channel);
  assert.notEqual(F.rank(pool, st, { now, random: () => 0, recent: ['B', 'C'] })[0].channel, 'C', 'goes on from what just played');
  assert.equal(F.rank(pool.slice(0, 3), {}, { now }).length, 3, 'one channel alone still plays');
  assert.deepEqual(F.rank([], {}, {}), []);
});

test('beginners get clips for learners first; a fitting channel beats one too hard', () => {
  const now = Date.now();
  const pool = [{ id: '1', channel: 'N', at: now, kind: 'native' }, { id: '2', channel: 'L', at: now, kind: 'learn' }];
  assert.equal(F.rank(pool, {}, { now, random: () => 0, known: 10 })[0].id, '2');
  assert.equal(F.rank(pool, { ch: { N: { pct: 91 }, L: { pct: 50 } } }, { now, random: () => 0, known: 5000 })[0].id, '1');
});

test('quiz: the answer is always there, once, with different wrong ones', () => {
  const words = [{ k: 'perro', t: 'perro', gloss: 'dog' }, { k: 'gato', t: 'gato', gloss: 'cat' }, { k: 'no', t: 'no', gloss: 'no' }, { k: 'can', t: 'can', gloss: 'Dog' }];
  const q = F.makeQuiz(words, ['house', 'cat', 'tree']);
  assert.deepEqual(q.map((x) => x.k), ['perro', 'gato', 'can']);
  for (const x of q) {
    assert.equal(x.choices.filter((c) => c.toLowerCase() === x.answer.toLowerCase()).length, 1);
    assert.equal(new Set(x.choices.map((c) => c.toLowerCase())).size, x.choices.length);
    assert.ok(x.choices.length >= 3);
  }
  assert.deepEqual(F.makeQuiz([{ k: 'perro', t: 'perro', gloss: 'dog' }], []), [], 'no question without wrong answers');
});

test('channel links', () => {
  const id = 'UCouyFdE9-Lrjo3M_2idKq1A';
  assert.deepEqual(F.parseLink(id), { channel: id });
  assert.deepEqual(F.parseLink(`https://www.youtube.com/channel/${id}/shorts`), { channel: id });
  assert.deepEqual(F.parseLink('youtube.com/@EasyGerman/shorts'), { handle: '@EasyGerman' });
  assert.deepEqual(F.parseLink('@EasyGerman'), { handle: '@EasyGerman' });
  assert.deepEqual(F.parseLink('https://youtube.com/shorts/kOSgBjxpM7A?feature=share'), { video: 'kOSgBjxpM7A' });
  for (const bad of ['', 'hello', 'https://example.com/@x', 'https://evilyoutube.com/@abc']) assert.equal(F.parseLink(bad), null, bad);
});

test('the built-in channels are well formed', () => {
  for (const [lang, list] of Object.entries(SL.FEED_CHANNELS)) {
    assert.equal(SL.normLang(lang), lang);
    assert.equal(new Set(list.map((c) => c[0])).size, list.length, lang);
    for (const c of list) {
      assert.match(c[0], /^UC[\w-]{22}$/, c[1]);
      assert.ok(['learn', 'native'].includes(c[2]));
    }
  }
});

test('which clips have subtitles, from YouTube’s page', () => {
  const page = (o) => `x"playabilityStatus":{"status":"${o.st || 'OK'}","playableInEmbed":${o.embed ?? true}}${o.c || ''}`;
  const c = '"captionTracks":[{"baseUrl":"https://y/t?a=[1]","name":{"runs":[{"text":"J"}]},"languageCode":"ja"},{"languageCode":"pt-BR"}],"audioTracks":[{}],"translationLanguages":[{"languageCode":"es"}]';
  assert.deepEqual(F.subtitleLangs(page({ c })), ['ja', 'pt-BR']);
  assert.deepEqual(F.subtitleLangs(page({})), []);
  assert.deepEqual(F.subtitleLangs(page({ c, embed: false })), []);
  assert.deepEqual(F.subtitleLangs(page({ st: 'ERROR' })), []);
  assert.equal(F.subtitleLangs(page({ st: 'LOGIN_REQUIRED' })), null);
  assert.equal(F.subtitleLangs(''), null);
});

test('only clips with subtitles get in, in order; one that can’t be checked does too', async () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  const r = await F.pickGood(list, 4, async (i) => {
    if (i === 7) throw new Error('offline');
    return i % 3 === 0;
  });
  assert.deepEqual(r.ok, [0, 3, 6, 7]);
  assert.ok(!r.bad.includes(7) && r.bad.includes(1));
  assert.deepEqual(await F.pickGood(list, 4, () => false, 12), { ok: [], bad: list.slice(0, 12), left: 18 });
});
