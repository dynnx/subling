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
      assert.ok(F.INTEREST_IDS.includes(c[3]), `${c[1]}: ${c[3]} is an interest`);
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

test('the spoken language comes from YouTube’s automatic captions, not added subtitles', () => {
  const page = (tracks) => `x"playabilityStatus":{"status":"OK","playableInEmbed":true}"captionTracks":[${tracks}],"audioTracks":[{}],"translationLanguages":[{"languageCode":"de"}]`;
  const asr = (l) => `{"baseUrl":"https://y/t?kind=asr&lang=${l}","name":{"simpleText":"x (auto-generated)"},"vssId":"a.${l}","languageCode":"${l}","kind":"asr","isTranslatable":true}`;
  const own = (l) => `{"baseUrl":"https://y/t?lang=${l}","name":{"simpleText":"x"},"vssId":".${l}","languageCode":"${l}","isTranslatable":true}`;
  // An English video with French subtitles added.
  const enWithFr = F.captionTracks(page([own('fr'), asr('en')].join(',')));
  assert.deepEqual(enWithFr, [{ lang: 'fr', asr: false }, { lang: 'en', asr: true }]);
  assert.equal(F.spokenFit(enWithFr, 'fr'), false);
  assert.equal(F.spokenFit(enWithFr, 'fr', true), true); // a channel the person added: subtitles are enough
  // Spoken in French.
  assert.equal(F.spokenFit(F.captionTracks(page(asr('fr'))), 'fr'), true);
  assert.equal(F.spokenFit(F.captionTracks(page([own('en'), asr('fr-CA')].join(','))), 'fr'), true);
  // Only subtitles someone typed: the title has to tell.
  assert.equal(F.spokenFit(F.captionTracks(page(own('fr'))), 'fr'), 'title');
  // No French at all.
  assert.equal(F.spokenFit(F.captionTracks(page(asr('en'))), 'fr'), false);
  assert.equal(F.spokenFit([], 'fr'), false);
  assert.equal(F.spokenFit(null, 'fr'), false);
  // English videos YouTube dubbed into French: French automatic captions, English voice.
  const dubbed = F.captionTracks(page([asr('ar'), asr('en'), asr('fr-FR'), asr('de-DE')].join(',')));
  const audio = '"audioTrack":{"displayName":"French (FR)","id":"fr-FR.10","audioIsDefault":false,"isAutoDubbed":true},"x":1,"audioTrack":{"displayName":"English (US) original","id":"en-US.4","audioIsDefault":true}';
  assert.equal(F.originalAudio(audio), 'en-US');
  assert.equal(F.originalAudio('"audioTrack":{"displayName":"French (FR)","id":"fr-FR.10","audioIsDefault":true,"isAutoDubbed":true}'), null);
  assert.equal(F.originalAudio(page(asr('fr'))), null);
  assert.equal(F.spokenFit(dubbed, 'fr', false, 'en-US'), false);
  assert.equal(F.spokenFit(dubbed, 'fr', false, 'fr'), true); // a French video dubbed into others
  assert.equal(F.spokenFit(dubbed, 'fr'), 'title'); // dubs but no voice named
  // Pages without a track list stay as before.
  assert.equal(F.captionTracks(''), null);
});

test('search leans to the country that speaks the language', () => {
  assert.equal(F.regionFor('fr'), 'FR');
  assert.equal(F.regionFor('pt-BR'), 'BR');
  assert.equal(F.regionFor('es-MX'), 'MX');
  assert.equal(F.regionFor('xx'), '');
  assert.match(F.searchUrl('valorant fr', 'fr'), /&hl=fr&gl=FR$/);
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

// ------------------------------------------------------------------------------ interests, search, Twitch

const IDS = ['gaming', 'valorant', 'cs2', 'fortnite', 'minecraft', 'lol', 'apex', 'streamers', 'sports', 'soccer', 'basketball', 'cars', 'tech', 'anime', 'music', 'comedy', 'food', 'travel', 'science', 'learn', 'language', 'culture', 'news'];

test('the interests: the ids the app knows, a search phrase in every main language', () => {
  assert.deepEqual(SL.FEED_INTERESTS.map((x) => x.id), IDS);
  for (const it of SL.FEED_INTERESTS) {
    for (const l of ['es', 'en', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'ru', 'zh']) assert.ok(F.phraseFor(it.id, l), it.id + ' ' + l);
    if (it.twitch) assert.ok(it.twitch.length && it.twitch.every((g) => typeof g === 'string' && g));
  }
  assert.deepEqual(SL.FEED_INTERESTS.find((x) => x.id === 'cs2').twitch, ['Counter-Strike']);
  assert.equal(F.phraseFor('valorant', 'es'), 'valorant español');
  assert.equal(F.phraseFor('soccer', 'zh-CN'), '足球', 'zh-CN uses zh');
  assert.equal(F.phraseFor('valorant', 'xx'), '');
  assert.equal(F.phraseFor('nope', 'es'), '');
  const H = 3600e3;
  assert.notEqual(F.phraseFor('gaming', 'es', 0), F.phraseFor('gaming', 'es', H), 'several phrases: one an hour');
  assert.equal(F.phraseFor('gaming', 'es', 0), F.phraseFor('gaming', 'es', 2 * H));
});

test('stored interests: known ids only, once, never liked and hidden at once', () => {
  assert.deepEqual(F.cleanInterests({ likes: ['valorant', 'cs2', 'valorant', 'politics', 3], hides: ['news', 'cs2', '__proto__'], set: 1 }), { likes: ['valorant', 'cs2'], hides: ['news'], set: true });
  assert.deepEqual(F.cleanInterests(null), { likes: [], hides: [], set: false });
  assert.deepEqual(F.cleanInterests({ likes: 'gaming' }), { likes: [], hides: [], set: false });
});

test('clip and channel ids from YouTube, Twitch and TikTok, nothing else', () => {
  for (const ok of ['kOSgBjxpM7A', 'tw:StrangeMoldyAirGuitarDxAbomb-4r4jENDAa9Ldojjp', 'tt:7301234567890123456']) assert.ok(F.clipId(ok), ok);
  for (const bad of ['', 'kOSgBjxpM7', 'tw:', 'tw:a b', 'tw:x/../y', 'tt:abc', 'tt:12', 'yt:kOSgBjxpM7A', 'tw:' + 'a'.repeat(101), null, 7]) assert.ok(!F.clipId(bad), String(bad));
  for (const ok of ['UCouyFdE9-Lrjo3M_2idKq1A', 'tw:horcus', 'tw:Sir_Maza', 'tt:some.user_1']) assert.ok(F.channelId(ok), ok);
  for (const bad of ['', 'UCshort', 'tw:a', 'tw:bad-login', 'tw:' + 'a'.repeat(26), 'tt:a', 'tt:bad name', '@horcus', 'horcus']) assert.ok(!F.channelId(bad), bad);
});

test('the order: liked interests come first, the wider interest a bit', () => {
  const now = Date.now();
  const pool = ['news', 'science', 'gaming', 'valorant'].map((topic, i) => ({ id: 'v' + i, channel: 'C' + i, at: now, topic, kind: 'native' }));
  assert.equal(F.rank(pool, {}, { now, random: () => 0, likes: ['valorant'] })[0].topic, 'valorant');
  assert.equal(F.rank(pool, {}, { now, random: () => 0, likes: ['valorant'] })[1].topic, 'gaming', 'likes Valorant: gaming next');
  assert.equal(F.rank(pool, {}, { now, random: () => 0, likes: ['gaming'] })[1].topic, 'valorant', 'likes gaming: Valorant next');
  // Even a much newer clip on a topic not liked comes after one that is.
  const old = [{ id: 'a', channel: 'A', at: now - 90 * 864e5, topic: 'cs2' }, { id: 'b', channel: 'B', at: now, topic: 'science' }];
  assert.equal(F.rank(old, {}, { now, random: () => 0, likes: ['cs2'] })[0].id, 'a');
  // What was watched counts too.
  assert.equal(F.rank(pool, { topics: { science: 8 } }, { now, random: () => 0 })[0].topic, 'science');
  assert.ok(F.topicScore('news', [], { news: -8 }) < 0);
  // Someone new found by search (no date) isn't buried under a known channel's clip of this week.
  const found = [{ id: 'k', channel: 'K', at: now - 7 * 864e5, topic: 'cs2' }, { id: 's', channel: 'S', at: 0, topic: 'cs2', found: 'search' }];
  assert.equal(F.rank(found, {}, { now, random: () => 0, likes: ['cs2'] })[0].id, 's');
});

test('hidden topics are dropped, with the games under a hidden wider one, and political titles', () => {
  const pool = [
    { id: 'a', channel: 'A', topic: 'news', title: 'x' },
    { id: 'b', channel: 'B', topic: 'valorant', title: 'Clutch 1v5' },
    { id: 'c', channel: 'C', topic: 'gaming', title: 'Trump juega Minecraft' },
    { id: 'd', channel: 'D', topic: 'mine', title: 'Las elecciones' },
    { id: 'e', channel: 'E', topic: 'soccer', title: 'Golazo' },
  ];
  assert.deepEqual(F.visible(pool, ['news']).map((x) => x.id), ['b', 'd', 'e'], 'one’s own channels stay');
  assert.deepEqual(F.visible(pool, ['gaming']).map((x) => x.id), ['a', 'd', 'e']);
  assert.deepEqual(F.visible(pool, ['sports']).map((x) => x.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(F.visible(pool, []).length, 5);
  assert.deepEqual(F.rank(pool, {}, { hides: ['news', 'soccer'] }).map((x) => x.id).sort(), ['b', 'd']);
  assert.ok(F.looksPolitical('La política de hoy') && F.looksPolitical('Les élections') && F.looksPolitical('Политика'));
  assert.ok(!F.looksPolitical('valorant clutch') && !F.looksPolitical('apolitical') && !F.looksPolitical('выбор агента'));
});

test('variety: no channel within 4 clips while another is left, at most 2 a batch', () => {
  const now = Date.now();
  const pool = [];
  // One channel far ahead of the rest, and many clips of it.
  for (let i = 0; i < 12; i++) pool.push({ id: 'S' + i, channel: 'STAR', at: now, topic: 'valorant' });
  for (const ch of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) for (let i = 0; i < 3; i++) pool.push({ id: ch + i, channel: ch, at: now - 30 * 864e5, topic: 'science' });
  const r = F.rank(pool, { ch: { STAR: { score: 8 } } }, { now, random: () => 0, likes: ['valorant'], batch: 8 });
  assert.equal(r.length, pool.length);
  assert.equal(r[0].channel, 'STAR');
  for (let i = 0; i < 24; i++) for (let j = Math.max(0, i - 4); j < i; j++) assert.notEqual(r[i].channel, r[j].channel, `clip ${i} repeats ${j}`);
  for (let b = 0; b < 24; b += 8) {
    const n = {};
    for (const x of r.slice(b, b + 8)) n[x.channel] = (n[x.channel] || 0) + 1;
    assert.ok(Object.values(n).every((k) => k <= 2), JSON.stringify(n));
  }
  assert.ok(r.slice(-6).every((x) => x.channel === 'STAR'), 'what is left of it at the end');
  assert.notEqual(F.rank(pool, {}, { now, random: () => 0, recent: ['A', 'B', 'C', 'STAR'] }).slice(0, 1)[0].channel, 'STAR');
  assert.equal(F.rank(pool, {}, { now, limit: 5 }).length, 5);
});

test('Twitch clips mixed in: about 1 in 3 when asked', () => {
  const now = Date.now();
  const pool = [];
  for (let i = 0; i < 20; i++) pool.push({ id: 'y' + i, channel: 'UC' + i, at: now, source: 'youtube', topic: 'valorant' });
  for (let i = 0; i < 20; i++) pool.push({ id: 'tw:clip' + i, channel: 'tw:s' + i, at: now - 864e5, source: 'twitch', topic: 'valorant' });
  const r = F.rank(pool, {}, { now, random: () => 0, twitch: 1 / 3, batch: 9 });
  assert.deepEqual(r.slice(0, 9).map((x) => (x.source === 'twitch' ? 'T' : 'Y')).join(''), 'YYTYYTYYT');
  const yt = F.rank(pool.slice(0, 20), {}, { now, twitch: 1 / 3 });
  assert.equal(yt.length, 20, 'no Twitch at all: YouTube only');
  assert.ok(F.rank(pool, {}, { now, random: () => 0 }).slice(0, 10).every((x) => x.source === 'youtube'), 'no share asked: the order alone');
});

// Trimmed from real answers of YouTube's Shorts search for "valorant español" (2026-12-14): what an
// iPhone gets (m.youtube.com, with the channel's name) and what a computer gets (no name; the
// channel only inside the player params).
const MOBILE = {"contents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"gridShelfViewModel":{"contents":[{"shortsLockupViewModel":{"entityId":"shorts-shelf-item-k-3AdKx6Fqg","onTap":{"innertubeCommand":{"commandMetadata":{"webCommandMetadata":{"url":"/shorts/k-3AdKx6Fqg","webPageType":"WEB_PAGE_TYPE_SHORTS"}},"reelWatchEndpoint":{"videoId":"k-3AdKx6Fqg","params":"CBQwAkoqChUKEwoRdmFsb3JhbnQgZXNwYcOxb2wSEXZhbG9yYW50IGVzcGHDsW9sugEYVUNEOUJPTVdEbjFiSG5IU1p2b011V09B"}}},"overlayMetadata":{"primaryText":{"content":"YOU PROBABLY DIDN'T KNOW THIS | KOI Black"}},"belowThumbnailMetadata":{"primaryText":{"content":"Black Valorant en Español"}}}},{"shortsLockupViewModel":{"entityId":"shorts-shelf-item-67hEGY-WsTQ","onTap":{"innertubeCommand":{"commandMetadata":{"webCommandMetadata":{"url":"/shorts/67hEGY-WsTQ","webPageType":"WEB_PAGE_TYPE_SHORTS"}},"reelWatchEndpoint":{"videoId":"67hEGY-WsTQ","params":"CBQwAkoqChUKEwoRdmFsb3JhbnQgZXNwYcOxb2wSEXZhbG9yYW50IGVzcGHDsW9sugEYVUNKZ2E0Z0tUc0VQZW4xLWdFRlE3Wmhn"}}},"overlayMetadata":{"primaryText":{"content":"Jugando VALORANT en PS5 por primera vez 😭"}},"belowThumbnailMetadata":{"primaryText":{"content":"Buraclone"}}}}]}}]}}]}}};
const DESKTOP = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"gridShelfViewModel":{"contents":[{"shortsLockupViewModel":{"entityId":"shorts-shelf-item-k-3AdKx6Fqg","onTap":{"innertubeCommand":{"commandMetadata":{"webCommandMetadata":{"url":"/shorts/k-3AdKx6Fqg","webPageType":"WEB_PAGE_TYPE_SHORTS"}},"reelWatchEndpoint":{"videoId":"k-3AdKx6Fqg","params":"CBQwAkooChMiEXZhbG9yYW50IGVzcGHDsW9sEhF2YWxvcmFudCBlc3Bhw7FvbLoBGFVDRDlCT01XRG4xYkhuSFNadm9NdVdPQQ%3D%3D"}}},"overlayMetadata":{"primaryText":{"content":"SEGURO QUE NO SABÍAS ESTO | KOI Black"}}}},{"shortsLockupViewModel":{"entityId":"shorts-shelf-item-4lB42M5yHPs","onTap":{"innertubeCommand":{"commandMetadata":{"webCommandMetadata":{"url":"/shorts/4lB42M5yHPs","webPageType":"WEB_PAGE_TYPE_SHORTS"}},"reelWatchEndpoint":{"videoId":"4lB42M5yHPs","params":"CBQwAkooChMiEXZhbG9yYW50IGVzcGHDsW9sEhF2YWxvcmFudCBlc3Bhw7FvbLoBGFVDRDlCT01XRG4xYkhuSFNadm9NdVdPQQ%3D%3D"}}},"overlayMetadata":{"primaryText":{"content":"DEFUSE OMEN TRUCO | KOI Black"}}}}]}}]}}]}}}}};

test('YouTube search results: Shorts with their channel, from every kind of page', () => {
  const want = [
    { id: 'k-3AdKx6Fqg', title: "YOU PROBABLY DIDN'T KNOW THIS | KOI Black", channel: 'UCD9BOMWDn1bHnHSZvoMuWOA', channelName: 'Black Valorant en Español' },
    { id: '67hEGY-WsTQ', title: 'Jugando VALORANT en PS5 por primera vez 😭', channel: 'UCJga4gKTsEPen1-gEFQ7Zhg', channelName: 'Buraclone' },
  ];
  const m = JSON.stringify(MOBILE);
  assert.deepEqual(F.parseSearch(`<script nonce="x">var a=1;</script><script id="yt-initial-data" type="application/json" nonce="E">${m}</script><script>x</script>`), want);
  // Older mobile pages: the same JSON as a JavaScript string, every sign escaped.
  const js = m.replace(/[^A-Za-z0-9 ]/g, (c) => (c.charCodeAt(0) < 256 ? '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0') : c));
  assert.deepEqual(F.parseSearch(`<script nonce="n">var ytInitialData = '${js}';</script>`), want);
  const d = F.parseSearch(`<script nonce="n">var ytInitialData = ${JSON.stringify(DESKTOP)};</script><script>`);
  assert.deepEqual(d.map((x) => [x.id, x.channel, x.channelName]), [['k-3AdKx6Fqg', 'UCD9BOMWDn1bHnHSZvoMuWOA', ''], ['4lB42M5yHPs', 'UCD9BOMWDn1bHnHSZvoMuWOA', '']]);
  assert.equal(d[0].title, 'SEGURO QUE NO SABÍAS ESTO | KOI Black');
  // The older kinds of result, and plain videos (only Shorts count).
  const old = { contents: [
    { reelItemRenderer: { videoId: 'abcdefghijk', headline: { simpleText: 'Ace' }, navigationEndpoint: { browseEndpoint: { browseId: 'UCouyFdE9-Lrjo3M_2idKq1A' }, reelWatchEndpoint: { videoId: 'abcdefghijk' } } } },
    { videoRenderer: { videoId: 'bcdefghijkl', title: { runs: [{ text: 'Long video' }] }, ownerText: { runs: [{ text: 'X', navigationEndpoint: { browseEndpoint: { browseId: 'UCouyFdE9-Lrjo3M_2idKq1A' } } }] }, navigationEndpoint: { watchEndpoint: { videoId: 'bcdefghijkl' } } } },
    { videoRenderer: { videoId: 'cdefghijklm', title: { runs: [{ text: 'A ' }, { text: 'Short' }] }, ownerText: { runs: [{ text: 'Y', navigationEndpoint: { browseEndpoint: { browseId: 'UCfG2VhlQgy5bHGmkpeKcjVA' } } }] }, navigationEndpoint: { reelWatchEndpoint: { videoId: 'cdefghijklm' } } } },
    { reelItemRenderer: { videoId: 'abcdefghijk' } },
    { reelItemRenderer: { videoId: 'no-channel1' } },
  ] };
  assert.deepEqual(F.parseSearch(`var ytInitialData = ${JSON.stringify(old)};</script>`), [
    { id: 'abcdefghijk', title: 'Ace', channel: 'UCouyFdE9-Lrjo3M_2idKq1A', channelName: '' },
    { id: 'cdefghijklm', title: 'A Short', channel: 'UCfG2VhlQgy5bHGmkpeKcjVA', channelName: 'Y' },
  ]);
  for (const bad of ['', '<html>nothing</html>', 'var ytInitialData = {broken;</script>', '<script id="yt-initial-data">nope</script>']) assert.deepEqual(F.parseSearch(bad), []);
  assert.equal(F.channelInParams('not base64 !!'), '');
  assert.match(F.searchUrl('valorant español', 'es'), /^https:\/\/www\.youtube\.com\/results\?search_query=valorant%20espa%C3%B1ol&sp=EgIQCQ%3D%3D&hl=es&gl=ES$/);
});

test('Twitch: languages, the question, and its clips', () => {
  assert.equal(F.twitchLang('es'), 'ES');
  assert.equal(F.twitchLang('zh-TW'), 'ZH');
  assert.equal(F.twitchLang('pt'), 'PT');
  assert.equal(F.twitchLang('he'), null);
  const wants = F.twitchWants(['valorant', 'science', 'gaming'], 20);
  assert.deepEqual(wants.map((w) => [w.key, w.game]), [['valorant', 'VALORANT'], ['gaming', 'Grand Theft Auto V'], ['gaming', 'Fortnite'], ['gaming', 'Minecraft'], ['gaming', 'Counter-Strike']]);
  assert.equal(wants[0].first, 20);
  assert.equal(wants[1].first, 5);
  const q = F.twitchClipsQuery(wants.slice(0, 2), 'es');
  assert.match(q, /^\{ g0: game\(name:"VALORANT"\)\{ clips\(first:20, criteria:\{period:LAST_WEEK, languages:\[ES\]\}\)/);
  assert.match(q, / g1: game\(name:"Grand Theft Auto V"\)/);
  assert.match(F.twitchClipsQuery(wants.slice(0, 1), 'sv'), /period:LAST_MONTH, languages:\[SV\]/, 'fewer clips in smaller languages: a month');
  assert.equal(F.twitchClipsQuery(wants, 'he'), '');
  assert.ok(F.twitchClipsQuery([{ game: 'a"} evil { x' }], 'es').includes('game(name:"a\\"} evil { x")'), 'game names are quoted');
  // Trimmed from Twitch's answer (2026-12-14).
  const node = (slug, login, name, d, title, at) => ({ node: { slug, title, createdAt: at, durationSeconds: d, language: 'ES', broadcaster: { login, displayName: name }, thumbnailURL: 'https://static-cdn.jtvnw.net/twitch-video-assets/x/thumb-0000000000-1920x1080.jpg' } });
  const json = { data: {
    g0: { clips: { edges: [
      node('StrangeMoldyAirGuitarDxAbomb-4r4jENDAa9Ldojjp', 'sirmaza', 'SirMaza', 33, 'Neon wintrader??', '2026-12-09T15:58:08Z'),
      node('TooLong-abc', 'horcus', 'Horcus', 61, 'long', '2026-12-08T18:51:36Z'),
      node('bad slug!', 'horcus', 'Horcus', 20, 'x', '2026-12-08T18:51:36Z'),
      node('BadLogin-abc', 'not a login', 'X', 20, 'x', '2026-12-08T18:51:36Z'),
      { node: null },
    ] } },
    g1: null,
  } };
  const per = F.parseTwitchClips(json, wants.slice(0, 2));
  assert.equal(per.length, 2);
  assert.deepEqual(per[1], []);
  assert.deepEqual(per[0], [{ id: 'tw:StrangeMoldyAirGuitarDxAbomb-4r4jENDAa9Ldojjp', source: 'twitch', channel: 'tw:sirmaza', channelName: 'SirMaza', title: 'Neon wintrader??', at: Date.parse('2026-12-09T15:58:08Z'), topic: 'valorant', kind: 'native', duration: 33, thumb: 'https://static-cdn.jtvnw.net/twitch-video-assets/x/thumb-0000000000-1920x1080.jpg' }]);
  assert.deepEqual(F.parseTwitchClips({ errors: [{}] }, wants.slice(0, 1)), [[]]);
});

test('Twitch: a clip’s playable address, signed', () => {
  const value = '{"authorization":{"forbidden":false,"reason":""},"clip_slug":"StrangeMoldyAirGuitarDxAbomb-4r4jENDAa9Ldojjp","device_id":null,"expires":1797372224,"user_id":"","version":3}';
  const base = 'https://d1ndex63qxojbr.cloudfront.net/nauth/510b6a98-9087-433e-8b74-6a078e60c2c1/landscape/h264/';
  const json = { data: { clip: { durationSeconds: 33, videoQualities: ['1080', '720', '480', '360'].map((q) => ({ quality: q, sourceURL: base + q + '/index.mp4' })), playbackAccessToken: { signature: '6ac5229e84b82242185909c53dff74da9a0ccd3c', value } } } };
  const r = F.twitchClipUrl(json);
  assert.equal(r.duration, 33);
  assert.equal(r.url, base + '720/index.mp4?sig=6ac5229e84b82242185909c53dff74da9a0ccd3c&token=' + encodeURIComponent(value));
  json.data.clip.videoQualities = [{ quality: '1080', sourceURL: base + '1080/index.mp4' }];
  assert.match(F.twitchClipUrl(json).url, /\/1080\/index\.mp4\?sig=/, 'only better than 720: the best there is');
  assert.equal(F.twitchClipUrl({ data: { clip: null } }), null);
  assert.equal(F.twitchClipUrl({ data: { clip: { videoQualities: [], playbackAccessToken: { signature: 's', value: 'v' } } } }), null);
  assert.match(F.twitchClipQuery('abc-DEF_1'), /clip\(slug:"abc-DEF_1"\)\{ durationSeconds videoQualities\{ quality sourceURL \} playbackAccessToken\(params:\{platform:"web",playerBackend:"mediaplayer",playerType:"site"\}\)\{ signature value \} \}/);
});
